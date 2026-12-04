import unittest
from datetime import date
from collections import Counter

from corpus import records
from engine import Thresholds, decide
from language import clauses, compare, facts, interpret


class DataAndRules(unittest.TestCase):
    def test_corpus_and_split(self):
        notices, forwards = records("notices.jsonl"), records("forwards.jsonl")
        self.assertEqual((len(notices), len(forwards)), (40, 96))
        self.assertEqual(Counter(c["language"] for c in forwards), {"en":48,"hi-Latn":48})
        ids = {n["id"] for n in notices}
        splits = {}
        for c in forwards:
            self.assertEqual(splits.setdefault(c["family"], c["split"]), c["split"])
            self.assertEqual(len(clauses(c["message"])), len(c["claims"]))
            for g in c["claims"]:
                self.assertTrue(set(g["evidence"]) <= ids)

    def test_amount_and_negation(self):
        self.assertNotEqual(facts("₹1,500"), facts("₹15,000"))
        self.assertNotEqual(facts(interpret("CSE practical postpone nhi hua")[0]),
                            facts(interpret("CSE practical postpone hua")[0]))

    def test_relative_date(self):
        self.assertTrue(interpret("kal wala paper?")[1])
        self.assertIn("11 april 2027", interpret("museum visit kal hoga", date(2027,4,10))[0])
        self.assertTrue(interpret("kal wala paper?",date(2027,4,10))[1])

    def test_date_equivalence(self):
        self.assertTrue(compare("date", facts("12 Jan 2027")["date"], facts("12 January 2027")["date"]))

    def test_named_replacement(self):
        from datetime import datetime
        rows = [dict(n, issued_at=datetime.fromisoformat(n["issued_at"])) for n in records("notices.jsonl") if n["family"]=="labfee"]
        p=[{"entailment":.99,"neutral":0,"contradiction":.01},{"entailment":0,"contradiction":1,"neutral":0}]
        answer=decide("cse lab fee is ₹1200",rows,p,Thresholds())
        self.assertEqual(answer["verdict"],"Outdated")
        self.assertEqual([x["excerpt"] for x in answer["evidence"]],[r["body"] for r in rows])

    def test_outages_do_not_become_verdicts(self):
        from unittest.mock import Mock, patch
        from fastapi import HTTPException
        from app import app, verify, Forward
        for failure in (RuntimeError("db offline"), ValueError("model unavailable")):
            backend = Mock()
            backend.verify.side_effect = failure
            with patch.object(app.state, "engine", backend, create=True):
                with self.assertRaises(HTTPException) as raised:
                    verify(Forward(message="Check the lab fee"))
                self.assertEqual(raised.exception.status_code,503)


if __name__ == "__main__":
    unittest.main()
