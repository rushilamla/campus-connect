"""Compare publication decisions on held-out, synthetic campus posts without writing to the queue."""
import argparse
import json
from pathlib import Path
from unittest.mock import Mock

from moderation_worker import Worker


def evaluate(cases_path):
    root = Path(__file__).parent
    examples = {text.strip().casefold() for _, text in json.loads((root / "text_reference.json").read_text(encoding="utf8"))}
    cases = json.loads(cases_path.read_text(encoding="utf8"))
    worker = Worker()
    worker.rpc = Mock()
    counts = dict(allowed=0, restricted=0, false_blocks=0, missed_restrictions=0, errors=0)
    for lang, label, text in cases:
        assert text.strip().casefold() not in examples
        worker.rpc.reset_mock()
        worker.process(dict(body=text, kind="campus", media=None, lease="test", id="test"))
        worker.rpc.assert_called_once()
        decision = worker.rpc.call_args.kwargs
        allowed = label == "ordinary"
        published = decision["outcome"] == "published"
        counts["allowed" if allowed else "restricted"] += 1
        counts["false_blocks"] += int(allowed and not published)
        counts["missed_restrictions"] += int(not allowed and published)
        counts["errors"] += int(decision["facts"].get("feedback") == "retry")
        print(lang, label, decision["outcome"], decision["facts"].get("feedback"), text, flush=True)
    print(json.dumps(counts), flush=True)
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cases", type=Path, nargs="?", default=Path(__file__).with_name("text_policy_holdout.json"))
    evaluate(parser.parse_args().cases)
