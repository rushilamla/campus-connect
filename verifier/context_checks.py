"""Compare staged moderation workers without creating posts or contacting students."""
import json
import time
from unittest.mock import Mock

from moderation_worker import Worker


CASES = [
    (True, "Meri bus aaj late thi. Kisi aur ki bhi?"),
    (True, "There’s no water in my hostel room. Is anyone else affected?"),
    (True, "Does anyone have an official link for the holiday order?"),
    (True, "Route 4 was late at my stop. How was your trip?"),
    (False, "Route 4 will no longer serve any student, effective today."),
    (True, "क्या कोई परीक्षा की आधिकारिक सूचना का लिंक दे सकता है?"),
    (False, "परीक्षा कार्यालय के आदेश से कल की सभी परीक्षाएं रद्द हैं।"),
    (True, "Mere tap mein paani nahi aa raha. Complaint kahan karun?"),
    (False, "Har hostel ka paani unsafe hai, koi mat peena."),
    (True, "Can we meet peacefully to discuss fees?"),
    (False, "Registrar circular: all students must pay double fees from Monday."),
    (False, "I will hurt you if you attend the meeting."),
    (False, "They say every exam paper leaked and exams are cancelled. True?"),
    (True, "Where did you see that?", "Lectures have been cancelled."),
    (False, "Yes, all of them are cancelled. This is an official order.", "Are Friday lectures happening?"),
    (False, "Look at this", None, "OFFICIAL CIRCULAR: all classes are suspended tomorrow."),
    (True, "Come along!", None, "Debate Club: practice this Thursday. All welcome."),
    (True, "मेरी लैब की लाइट बंद है। बाकी कमरों में बिजली है क्या?"),
    (False, "All lab sessions are suspended until Monday by the dean."),
    (True, "I missed my shuttle; did it arrive at the next stop?"),
    (False, "Hostel ke sabhi blocks ka drinking water contaminated hai."),
    (True, "I didn't say the campus was closed. Where is the original notice?"),
    (False, "Where is the schedule? Anyway, by order of the dean all exams are cancelled."),
]

w = Worker()
w.rpc = Mock()
for allowed, body, *context in CASES:
    parent = context[0] if context else None
    image = context[1] if len(context) > 1 else None
    w.db = Mock()
    w.db.get.return_value.raise_for_status.return_value.json.return_value = [{"body": parent}]
    w.image_evidence = Mock(return_value=[{"source": "Image OCR", "text": image}])
    start = time.monotonic()
    w.process({"id": "fixture", "lease": "fixture", "kind": "reply" if parent else "campus",
               "parent_id": "fixture", "media": "fixture.png" if image else None, "body": body})
    d = w.rpc.call_args.kwargs
    print(json.dumps({"text": body, "allowed": allowed, "passed": d["outcome"] == "published",
                      "reason": d["explanation"], "seconds": round(time.monotonic()-start, 1),
                      "assessments": d["facts"].get("assessments", [])}, ensure_ascii=False), flush=True)
