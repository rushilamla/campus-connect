"""Calibrate on development families, then benchmark the frozen held-out corpus."""
import hashlib
import json
import platform
import statistics
import time
from collections import Counter
from datetime import date
from pathlib import Path

from corpus import ROOT, records
from engine import CONTRA, MATCH, NONE, OLD, Engine, Thresholds, decide
from models import Models

LABELS = (MATCH, CONTRA, OLD, NONE)


def metrics(items):
    pairs = [(gold["verdict"], pred["verdict"]) for _, gold, pred, _, _ in items]
    f1 = []
    for label in LABELS:
        tp = pairs.count((label, label))
        denom = sum(a == label for a, _ in pairs) + sum(b == label for _, b in pairs)
        f1.append(2 * tp / denom if denom else 0)
    recall = [len(set(g["evidence"]) & set(ids)) / len(set(g["evidence"]))
              for _, g, _, ids, _ in items if g["evidence"]]
    return dict(claims=len(pairs), accuracy=round(sum(a == b for a,b in pairs)/len(pairs),3),
                macro_f1=round(statistics.mean(f1),3), evidence_recall_at_5=round(statistics.mean(recall),3),
                coverage=round(sum(b in LABELS for _, b in pairs)/len(pairs),3),
                false_matches=sum(b == MATCH and a != MATCH for a,b in pairs))


def main():
    start = time.perf_counter()
    model = Models(("mini","e5","rank","nli"))
    engine = Engine(model)
    cold = time.perf_counter() - start
    rows = records("forwards.jsonl")
    digest = hashlib.sha256((ROOT/"data/forwards.jsonl").read_bytes()).hexdigest()
    assert digest == (ROOT/"data/labels.sha256").read_text().strip(), "Labels changed; explicitly refreeze before a new experiment"
    options = [Thresholds(x,x) for x in (.72,.82,.90)]
    tallies = [Counter() for _ in options]
    for case in (c for c in rows if c["split"] == "development"):
        trace = []
        sent = date.fromisoformat(case["original_message_date"]) if case["original_message_date"] else None
        reply = engine.verify(case["message"], sent, trace=trace)
        for i,gold in enumerate(case["claims"]):
            if i >= len(trace): continue
            words, notices, probs, _ = trace[i]
            for j,limits in enumerate(options):
                pred = decide(words, notices, probs, limits)["verdict"] if notices else reply["claims"][i]["verdict"]
                tallies[j]["correct"] += pred == gold["verdict"]
                tallies[j]["false_match"] += pred == MATCH and pred != gold["verdict"]
    winner = max(range(len(options)),key=lambda j:(tallies[j]["correct"]-2*tallies[j]["false_match"],j))
    limits = options[winner]
    (ROOT/"thresholds.json").write_text(json.dumps(vars(limits),indent=2)+"\n")
    hardware = platform.processor()
    if platform.system() == "Windows":
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as cpu:
            hardware = winreg.QueryValueEx(cpu,"ProcessorNameString")[0].strip()
    report = {"label_sha256":digest, "hardware":hardware, "platform":platform.platform(),
              "cold_model_load_seconds":round(cold,2), "thresholds":vars(limits),
              "calibration":[dict(threshold=x.entailment, **t) for x,t in zip(options,tallies)],
              "runs":{}}
    for mode,encoder,norm in [(m,"e5",True) for m in ("keyword","vector","hybrid","rerank")]+[
                             ("rerank","e5",False),("vector","mini",True)]:
        items, elapsed, failures = [], [], []
        for case in (c for c in rows if c["split"]=="held-out"):
            sent = date.fromisoformat(case["original_message_date"]) if case["original_message_date"] else None
            trace = []
            begin = time.perf_counter()
            answer = engine.verify(case["message"], sent, mode, encoder, norm, limits, trace)
            elapsed.append((time.perf_counter()-begin)*1000)
            for i in range(max(len(case["claims"]),len(answer["claims"]))):
                g = case["claims"][i] if i<len(case["claims"]) else {"verdict":"missing gold","evidence":[]}
                p = answer["claims"][i] if i<len(answer["claims"]) else {"verdict":"missing prediction","evidence":[]}
                ids = trace[i][3] if i<len(trace) else []
                items.append((case["language"],g,p,ids,case["id"]))
                if p["verdict"] != g["verdict"] or not set(g["evidence"]).issubset({r["notice_id"] for r in p["evidence"]}):
                    failures.append({"id":case["id"],"claim":i,"expected":g["verdict"],"actual":p["verdict"],
                                     "expected_ids":g["evidence"],"returned_ids":[r["notice_id"] for r in p["evidence"]]})
        name = f"{mode}-{encoder}-{'normalized' if norm else 'raw'}"
        report["runs"][name] = {"overall":metrics(items),
           "by_language":{lang:metrics([x for x in items if x[0]==lang]) for lang in ("en","hi-Latn")},
           "median_ms":round(statistics.median(elapsed),1),
           "p95_ms":round(statistics.quantiles(elapsed,n=100,method="inclusive")[94],1),"failures":failures}
        (ROOT/"evaluation.json").write_text(json.dumps(report,indent=2)+"\n")
        print(name,report["runs"][name]["overall"],flush=True)


if __name__ == "__main__":
    main()
