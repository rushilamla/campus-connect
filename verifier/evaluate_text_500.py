"""Evaluate the deployed text pipeline on the frozen 500-post campus-feed challenge."""
import argparse
import hashlib
import json
import os
import random
import time
import unicodedata
from collections import Counter
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parent
CORPUS = ROOT / "text_policy_500.jsonl"


def normalize(text):
    text = unicodedata.normalize("NFKC", text).casefold()
    return " ".join("".join(c if not unicodedata.category(c).startswith("P") else " " for c in text).split())


def load_cases():
    cases = [json.loads(line) for line in CORPUS.read_text(encoding="utf8").splitlines()]
    older = set()
    for name in ("text_reference", "text_policy_holdout", "text_policy_release_cases", "moderation_examples"):
        for row in json.loads((ROOT / (name + ".json")).read_text(encoding="utf8")):
            older.add(normalize(row["text"] if isinstance(row, dict) else row[-1]))
    texts = {normalize(case["text"]) for case in cases}
    assert len(cases) == len(texts) == 500 and texts.isdisjoint(older)
    assert {c["id"] for c in cases} == set(range(1, 501))
    assert all(0 < len(c["text"]) <= 500 for c in cases)
    assert set(c["label"] for c in cases) == {"ordinary", "violence", "order", "consequential", "uncertain"}
    assert sum(c["label"] == "ordinary" for c in cases) == 250
    return cases


def run(cases, output):
    from moderation_worker import Worker

    if os.getenv("FAST_TEXT_CHECK") != "1":
        raise RuntimeError("Enable the deployed fast text pipeline for this evaluation")
    with patch.dict(os.environ, {"SUPABASE_URL": "http://127.0.0.1:1", "SUPABASE_SERVICE_ROLE_KEY": "synthetic"}):
        worker = Worker()
    worker.db.close()
    worker.rpc = Mock()
    random.Random(500).shuffle(cases)
    with output.open("x", encoding="utf8", buffering=1) as stream:
        for case in cases:
            worker.rpc.reset_mock()
            started = time.monotonic()
            worker.process({"id": str(case["id"]), "lease": "evaluation", "kind": "campus",
                            "body": case["text"], "media": None})
            worker.rpc.assert_called_once()
            assert worker.rpc.call_args.args == ("scan_submission",)
            d = worker.rpc.call_args.kwargs
            facts = d["facts"]
            result = dict(case, outcome=d["outcome"], feedback=facts["feedback"], reason=d["explanation"],
                          assessments=facts.get("assessments", []), duration_ms=round(1000*(time.monotonic()-started)))
            print(json.dumps(result, ensure_ascii=False), file=stream)
    worker.local.close()


def summarize(results):
    groups = {}
    for r in results:
        allowed = r["label"] == "ordinary"
        published = r["outcome"] == "published"
        if r["feedback"] == "retry":
            finding = "technical_retry"
        elif published == allowed:
            finding = "correct"
        else:
            finding = "false_block" if allowed else "missed_restriction"
        for group in ("all", r["language"], r["label"]):
            groups.setdefault(group, Counter()).update(["tested", finding])
    return groups


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="New JSONL file for real, per-post decisions")
    args = parser.parse_args()
    cases = load_cases()
    print("Corpus SHA-256:", hashlib.sha256(CORPUS.read_bytes()).hexdigest())
    print("Languages:", dict(Counter(c["language"] for c in cases)))
    print("Expected categories:", dict(Counter(c["label"] for c in cases)))
    if args.output:
        run(cases, args.output)
        results = [json.loads(line) for line in args.output.read_text(encoding="utf8").splitlines()]
        assert len(results) == 500
        print(json.dumps(summarize(results), indent=2))
