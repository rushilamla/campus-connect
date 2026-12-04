"""Export blind worksheets; compare two independently completed copies before adjudication."""
import argparse
import json
from collections import Counter
from pathlib import Path

from corpus import records

VERDICTS = {"Matches","Contradicts","Outdated","No official record found",None}


def read_review(path, cases, notice_ids):
    rows = [json.loads(s) for s in Path(path).read_text(encoding="utf8").splitlines()]
    if Counter(r["id"] for r in rows) != Counter(c["id"] for c in cases):
        raise ValueError("Each fixture ID must occur exactly once")
    result = {}
    for row in rows:
        claims = row["claims"]
        if not isinstance(claims,list) or not claims:
            raise ValueError("Complete every claim for " + row["id"])
        for c in claims:
            if c["verdict"] not in VERDICTS or not set(c["evidence"]) <= notice_ids:
                raise ValueError("Invalid verdict or evidence for " + row["id"])
        result[row["id"]] = [(c["verdict"],sorted(c["evidence"])) for c in claims]
    return result


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    opts=parser.add_mutually_exclusive_group(required=True)
    opts.add_argument("--blank",action="store_true")
    opts.add_argument("--compare",nargs=2,metavar=("A","B"))
    args=parser.parse_args()
    cases=records("forwards.jsonl")
    if args.blank:
        for c in cases:
            print(json.dumps({k:c[k] for k in ("id","message","original_message_date")} | {"claims":[]}))
    else:
        ids={n["id"] for n in records("notices.jsonl")}
        a,b=[read_review(p,cases,ids) for p in args.compare]
        diff=[k for k in a if a[k]!=b[k]]
        print(json.dumps({"disagreements":diff,"agreed":len(a)-len(diff)}))
        raise SystemExit(bool(diff))
