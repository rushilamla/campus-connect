"""Evaluate the installed campus model against the pilot text fixtures."""
import json
from pathlib import Path

from moderation_worker import TEXT_POLICY, Worker

if __name__ == "__main__":
    worker = Worker()
    failed = 0
    for row in json.loads(Path(__file__).with_name("moderation_examples.json").read_text(encoding="utf-8")):
        result = worker.infer(TEXT_POLICY, row["text"], category_only=True)
        actual = result.get("category")
        print(f"{row['category']} / {actual}   {row['text']}")
        failed += actual != row["category"]
    raise SystemExit(int(bool(failed)))
