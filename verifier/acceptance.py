"""End-to-end checks against the running local HTTP service and actual weights."""
import json
from urllib.request import Request, urlopen
from corpus import records

docs = {n["id"]:n for n in records("notices.jsonl")}
cases = [
    ("Third-year CSE mid-semester exams start on 12 January 2027.", ["Matches"]),
    ("Sab years ke mid sem 5 Jan 2027 se start hain. Admit card compulsory hai.", ["Contradicts","No official record found"]),
    ("CSE physics practical postpone nhi hua.", ["Matches"]),
    ("CSE physics practical postpone hua kya?", ["Contradicts"]),
    ("The CSE lab fee is ₹15,000.", ["Contradicts"]),
    ("The CSE lab fee is ₹1,500.", ["Matches"]),
    ("The CSE lab fee is ₹1,200.", ["Outdated"]),
    ("ECE placement briefing is on 20 March 2027.", ["No official record found"]),
    ("Kal wala paper?", [None]),
    ("The research seminar is in room K10.", [None]),
]
if __name__ == "__main__":
    for message, expected in cases:
        request = Request("http://127.0.0.1:8039/verify",data=json.dumps({"message":message}).encode(),
                          headers={"Content-Type":"application/json"})
        with urlopen(request,timeout=60) as resp:
            result = json.load(resp)
        actual = [r["verdict"] for r in result["claims"]]
        assert actual == expected, (message, expected, actual, result)
        if len(expected) > 1:
            assert result["summary"] == "False"
            assert "midsema" in {e["notice_id"] for e in result["claims"][0]["evidence"]}
        for claim in result["claims"]:
            for evidence in claim["evidence"]:
                assert evidence["excerpt"] in docs[evidence["notice_id"]]["body"]
            if claim["verdict"]=="Outdated":
                assert len(claim["evidence"])>=2
            if claim["verdict"] is None:
                assert claim["question"]
        print("PASS", expected)
