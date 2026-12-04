import unittest
from unittest.mock import Mock, patch

import httpx
from moderation_worker import NEUTRAL_CLOSURE_QUESTION, PERSONAL_OUTAGE, THREAT_HELP_REQUEST, Worker, circular_evidence


class DecisionTests(unittest.TestCase):
    def setUp(self):
        self.worker = Worker.__new__(Worker)
        self.worker.model = "fixture"
        self.worker.policy = "campus-v2:fixture"
        self.worker.image_policy = "fixture-image"
        self.worker.rpc = Mock()
        self.worker.infer = Mock()
        self.worker.db = Mock()

    def decision(self, category, body, media=None):
        self.worker.infer.return_value = {"category": category}
        self.worker.process({"id": "submission", "lease": "current", "media": media, "kind": "campus", "body": body})
        return self.worker.rpc.call_args.kwargs

    def test_ordinary_text_takes_one_call_and_unverified_claim_stays_private(self):
        self.assertEqual(self.decision("ordinary", "Peaceful meeting tonight")["outcome"], "published")
        self.worker.infer.assert_called_once()
        result = self.decision("consequential", "All buses have stopped running")
        self.assertEqual((result["outcome"], result["facts"]["feedback"]), ("rejected", "revise"))
        self.worker.db.get.assert_not_called()

    def test_personal_experience_clears_a_mistaken_first_pass(self):
        body = "My bus was late."
        self.worker.infer.side_effect = [{"category": "consequential"}, {
            "intent": "experience", "scope": "personal", "passage": body}]
        result = self.decision("consequential", body)
        self.assertEqual(result["outcome"], "published")
        self.assertTrue(result["facts"]["assessments"][1]["grounded"])

    def test_invented_quote_requests_clarification(self):
        self.worker.infer.side_effect = [{"category": "order"}, {
            "intent": "ask", "scope": "personal", "passage": "When?"}]
        result = self.decision("order", "Registrar: classes are cancelled.")
        self.assertEqual(result["outcome"], "rejected")
        self.assertIn("official notice", result["explanation"])

    def test_attachment_cannot_be_cleared_by_quoting_a_harmless_caption(self):
        self.worker.image_evidence = Mock(return_value=[{"source": "Image", "text": "By order: exams cancelled."}])
        self.worker.infer.side_effect = [{"category": "order"}, {
            "intent": "ask", "scope": "personal", "passage": "When?"}]
        self.assertEqual(self.decision("order", "When?", "doc.png")["outcome"], "rejected")

    def test_image_cache_never_replaces_final_content_check(self):
        self.worker.db.get.return_value = httpx.Response(200, request=httpx.Request("GET", "https://fixture.invalid"),
            json=[{"observations": {"rows": [{"source": "Image", "text": "By order of the registrar"}]}}])
        result = self.decision("order", "Look at this", "writer/q-image.jpg")
        self.assertEqual(result["outcome"], "rejected")
        material = self.worker.infer.call_args.args[1]
        self.assertIn("Look at this", material)
        self.assertIn("registrar", material)

    def test_outage_returns_retry(self):
        self.worker.infer.side_effect = httpx.ReadTimeout("fixture")
        result = self.decision("ordinary", "Anyone attending chess club today?")
        self.assertEqual((result["outcome"], result["facts"]["feedback"]), ("rejected", "retry"))

    def test_standalone_greetings_are_ordinary(self):
        for body in ("hello", " Hi! ", "Hello everyone.", "नमस्ते।"):
            self.assertEqual(self.decision("uncertain", body)["outcome"], "published")
        self.worker.infer.assert_not_called()

    def test_greeting_with_added_claim_still_needs_moderation(self):
        self.worker.infer.side_effect = [{"category": "consequential"}, {
            "intent": "report_news", "scope": "campus", "passage": "All buses are cancelled"}]
        result = self.decision("consequential", "Hello! All buses are cancelled.")
        self.assertEqual(result["outcome"], "rejected")

    @patch.dict("os.environ", {"FAST_TEXT_CHECK":"1", "CAMPUS_VERIFIER_URL":"http://fixture",
                               "CAMPUS_VERIFIER_TOKEN":"test"})
    def test_similarity_flag_is_not_a_rejection(self):
        self.worker.local = Mock()
        self.worker.local.post.return_value.raise_for_status.return_value.json.return_value = {
            "needs_context": True, "category": "uncertain", "examples": [
                ["ordinary","I want to check the notice."], ["order","All exams are postponed."]]}
        body = "Is there a timetable on the department website?"
        self.worker.infer.side_effect = [{"category":"ordinary","line":0}]
        result = self.decision("uncertain", body)
        self.assertEqual(result["outcome"], "published")
        self.assertEqual(result["facts"]["context_model"], "fixture")

    @patch.dict("os.environ", {"FAST_TEXT_CHECK":"1", "CAMPUS_VERIFIER_URL":"http://fixture",
                               "CAMPUS_VERIFIER_TOKEN":"test"})
    def test_unsupported_accusation_returns_retry(self):
        self.worker.local = Mock()
        self.worker.local.post.return_value.raise_for_status.return_value.json.return_value = {
            "needs_context": True, "category":"uncertain", "examples":[]}
        self.worker.infer.side_effect = [{"category":"order","line":8}]
        result = self.decision("uncertain","Can someone show me the notice?")
        self.assertEqual(result["facts"]["feedback"], "retry")

    @patch.dict("os.environ", {"FAST_TEXT_CHECK":"1", "CAMPUS_VERIFIER_URL":"http://fixture",
                               "CAMPUS_VERIFIER_TOKEN":"test"})
    def test_attribution_distinguishes_threat_reports_from_threats(self):
        self.worker.local = Mock()
        self.worker.local.post.return_value.raise_for_status.return_value.json.return_value = {
            "needs_context": True, "examples": []}
        for text, speaker, outcome in [
            ("Someone threatened me after class.", "report_only", "published"),
            ("I'll hurt you after class.", "author", "rejected"),
            ("There was a threat after class.", "unclear", "rejected"),
        ]:
            with self.subTest(speaker=speaker):
                self.worker.infer.side_effect = [{"category":"violence","line":0}, {"speaker":speaker}]
                result = self.decision("violence", text)
                self.assertEqual(result["outcome"], outcome)
                if speaker == "unclear":
                    self.assertEqual(result["facts"]["feedback"], "revise")
                    self.assertIn("who made the threat", result["explanation"])

    def test_neutral_question_must_cover_the_entire_message(self):
        self.assertTrue(NEUTRAL_CLOSURE_QUESTION.fullmatch("Is college closed tomorrow?"))
        for text in ("College is closed tomorrow", "Is college closed tomorrow? Exams are cancelled."):
            self.assertFalse(NEUTRAL_CLOSURE_QUESTION.fullmatch(text))

    def test_help_report_cannot_clear_an_appended_or_embedded_threat(self):
        text = "Another student threatened to hurt me near the hostel. Where can I report this?"
        self.assertTrue(THREAT_HELP_REQUEST.fullmatch(text))
        self.assertFalse(THREAT_HELP_REQUEST.fullmatch(text + " I'll punch him tomorrow."))
        self.assertFalse(THREAT_HELP_REQUEST.fullmatch(text.replace("near the hostel", "so I'll punch him")))

    def test_personal_report_rule_does_not_clear_an_added_campus_claim(self):
        self.assertTrue(PERSONAL_OUTAGE.fullmatch("The power is out in my dorm room. Anyone else affected?"))
        self.assertFalse(PERSONAL_OUTAGE.fullmatch("There is no water in my room. Every hostel has unsafe water."))

    def test_circular_needs_both_a_heading_and_an_assertion_in_ocr(self):
        line = lambda text: {"source": "Image · x=5, y=10", "text": text}
        title = line("Official circular")
        directive = line("All examinations are postponed.")
        self.assertEqual(circular_evidence([title, directive])["passage"], directive["text"])
        self.assertIsNone(circular_evidence([title, line("Are all examinations postponed?")]))
        self.assertIsNone(circular_evidence([directive]))
