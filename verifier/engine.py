"""Evidence selection and decision policy, shared by the endpoint and benchmarks."""
import re
from contextlib import nullcontext
from dataclasses import dataclass

from corpus import connect, related, retrieve
from language import clauses, compatible, compare, facts, interpret, scope, tokens

MATCH, CONTRA, OLD, NONE = "Matches", "Contradicts", "Outdated", "No official record found"
STOP = tokens("the what when which does have has for all years year first second third fourth cse ece a an of is are"
              " it on in at from by to and as was were later now than earlier starts start open closes for begin"
              " takes place January February March April May June July August September October November December"
              " jan feb mar apr jun jul aug sep oct nov dec rs room not postponed required compulsory")
PREDICATES = [
    {"exam", "midterms", "mid", "semester"}, {"fee", "deposit", "costs", "pass", "award"},
    {"venue", "room", "hall"}, {"deadline", "close", "closes"}, {"opens", "start", "starts", "begin", "begins"},
    {"postponed", "postpone"}, {"departs", "leaves"}, {"available", "eligible"},
]


class InvalidForward(ValueError):
    pass


def headline(results):
    labels = {row["verdict"] for row in results}
    if CONTRA in labels:
        return "False"
    if OLD in labels:
        return "Outdated"
    if labels == {MATCH}:
        return "True"
    if labels == {NONE}:
        return NONE
    return "Clarification needed" if labels == {None} else "Unverified"


def quote(row):
    return {"notice_id": row["id"], "title": row["title"], "issue_date": row["issued_at"].isoformat(),
            "excerpt": row["body"]}


def result(verdict, reason, rows=(), confidence="medium", question=None):
    label = {MATCH: "True", CONTRA: "False", OLD: "Outdated", NONE: "Unverified", None: "Needs clarification"}[verdict]
    return {"verdict": verdict, "label": label, "confidence": confidence, "reason": reason,
            "evidence": [quote(r) for r in rows], "question": question}


def applicable(words, row):
    doc = row["title"] + " " + row["body"]
    claim_scope, doc_scope = scope(words), scope(doc + " " + row["audience"])
    if not compatible(claim_scope, doc_scope):
        return False
    # A referenced department/year must be established by this notice, or explicitly universal.
    if any(claim_scope[k] and not doc_scope[k] for k in claim_scope) and row["audience"] != "All":
        return False
    generic = tokens("fee fees pass deposit award scholarship exam semester year starts workshop deadline time"
                     " costs date hall venue notice take place trip compulsory practical on includes applications"
                     " room revised rupees gate meeting moved scheduled and semester renewal january")
    # The fee, amount and department can all agree while the events differ (lab versus workshop).
    shared = (tokens(words) & tokens(doc)) - STOP - generic
    if "workshop" in tokens(words) and "workshop" in tokens(doc):
        shared.add("workshop")
    return any(len(w) > 1 and not w.isdigit() for w in shared)


@dataclass
class Thresholds:
    entailment: float = .85
    contradiction: float = .85


def relation(words, row, probs, thresholds):
    own, notice = facts(words), facts(row["body"])
    if not applicable(words, row):
        return None
    qscope, nscope = scope(words), scope(row["audience"] + " " + row["body"])
    narrower = any(nscope[k] and not qscope[k] for k in nscope)
    universal = bool(re.search(r"\b(all|every|each)\b", words))
    # A matching number alone cannot support an unrelated predicate, extra requirement or negation.
    if own:
        if own.keys() - notice.keys():
            return None
        if any(len(vals) != 1 for vals in own.values()):
            return None
        mismatch = [k for k in own if not compare(k, own[k], notice[k])]
        neg = lambda s: bool(re.search(r"\b(not|never|no)\b", s))
        if mismatch and (universal or not narrower) and (probs["neutral"] < .75 or "postponement" in own):
            if neg(words) and "postponement" not in own:
                return None
            return CONTRA
        if mismatch or narrower:
            return None
        if neg(words) != neg(row["body"].lower()) and "postponement" not in own:
            return CONTRA if probs["contradiction"] >= thresholds.contradiction else None
        if probs["entailment"] >= thresholds.entailment:
            return MATCH
        # Constrained structured paraphrases: every material word must be accounted for.
        material = tokens(words) - STOP - tokens("ko hai hain fee begins starts costs last date reopens is should "
             "mid semester departs exam exam postponed visit opens tomorrow place in the deb ate revised "
             "available from takes on of")
        covered = tokens(row["body"] + " " + row["title"]) | tokens("per")
        for synonyms in PREDICATES:
            if covered & synonyms:
                covered |= synonyms
        if (material - covered) <= {v for v in material if v.isdigit()}:
            return MATCH
        return None
    if probs["entailment"] >= thresholds.entailment and not narrower:
        return MATCH
    if probs["contradiction"] >= thresholds.contradiction and (not narrower or universal):
        return CONTRA
    return None


def decide(words, rows, probs, limits, live=False):
    scores = {r["id"]: relation(words, r, p, limits) for r, p in zip(rows, probs)}
    earlier = set()
    if live:
        # Only compare notices that address this claim for the same audience.
        # Separate scoped counterexamples can still disprove a universal forward.
        groups = {}
        for r in rows:
            audience = tuple(tuple(sorted(v)) for v in scope(r["body"]).values())
            # A broad claim may cover several events with the same audience.
            event = r["family"] if re.search(r"\b(all|every|each)\b", words) else None
            if scores[r["id"]]:
                groups.setdefault((audience, event), []).append(r)
        for group in groups.values():
            newest = max(r["issued_at"] for r in group)
            current = [r for r in group if r["issued_at"] == newest]
            if len({scores[r["id"]] for r in current}) > 1:
                return result(None, "Conflicting announcements have the same publication time.", current, "low",
                              "Can the issuing department confirm which applies?")
            earlier.update(r["id"] for r in group if r["issued_at"] < newest)
        remaining = [(r,p) for r,p in zip(rows, probs) if r["id"] not in earlier]
        rows = [r for r,_ in remaining]
        probs = [p for _,p in remaining]
    replaced = {r["supersedes"] for r in rows if r["supersedes"]}
    active = [r for r in rows if r["id"] not in replaced and scores[r["id"]]]
    applicable_current = [r for r in rows if r["id"] not in replaced]
    for i, first in enumerate(applicable_current):
        for other in applicable_current[i+1:]:
            if (first["family"], first["audience"], first["academic_term"], scope(first["body"])) != (
                other["family"], other["audience"], other["academic_term"], scope(other["body"])):
                continue
            left, right = facts(first["body"]), facts(other["body"])
            if any(not compare(k, left[k], right[k]) for k in facts(words).keys() & left.keys() & right.keys()):
                return result(None, "Two applicable notices give different details.", [first, other], "low",
                              "Can the issuing department confirm which notice applies?")
    for a in active:
        for b in active:
            if a["family"] == b["family"] and a["audience"] == b["audience"] and (
                scope(a["body"]) == scope(b["body"]) and
                scores[a["id"]] != scores[b["id"]]):
                return result(None, "Applicable official notices disagree.", [a, b], "low",
                              "Can the issuing department confirm which notice applies?")
    for old in rows:
        if scores[old["id"]] != MATCH or old["id"] not in replaced:
            continue
        chain = [old]
        while True:
            children = [r for r in rows if r["supersedes"] == chain[-1]["id"]]
            if len(children) != 1 or children[0] in chain:
                break
            chain.extend(children)
        latest = chain[-1]
        if latest in active and scores[latest["id"]] == CONTRA:
            return result(OLD, "The forward matches the earlier notice. Its explicit replacement changes the stated detail.", chain)
    for verdict in (CONTRA, MATCH):
        evidence = [r for r in active if scores[r["id"]] == verdict]
        if evidence:
            r = evidence[0]
            universal = verdict == CONTRA and re.search(r"\b(all|every|each)\b", words)
            cited = evidence if universal else [r]
            reason = ("The published detail conflicts with the claim" if verdict == CONTRA else
                      "The published notice supports the checked detail")
            label = "entailment" if verdict == MATCH else "contradiction"
            prob = probs[rows.index(r)][label]
            confidence = "high" if prob >= .95 and facts(words) else "medium"
            audience = ", ".join(dict.fromkeys(n["audience"] for n in cited))
            reason += " for " + audience + "."
            if earlier:
                reason += " This uses the latest applicable announcement by publication time."
            if universal:
                reason += " The quoted notices establish only the listed groups' details."
            return result(verdict, reason, cited, confidence)
    return result(NONE, "The indexed notices provide insufficient applicable evidence for this claim.", confidence="low")


class Engine:
    def __init__(self, models):
        self.models = models

    def verify(self, message, sent=None, mode="rerank", encoder="e5", normalize=True, limits=None, trace=None, campus=None):
        with (connect() if campus is None else nullcontext()) as conn:
            if campus is None and not conn.execute("SELECT EXISTS(SELECT 1 FROM verifier_notices) AS ready").fetchone()["ready"]:
                raise RuntimeError("Fixture index is empty")
            results = []
            previous = ""
            for original in clauses(message):
                words, question = interpret(original, sent)
                if previous and re.match(r"^(?:it|its|the same|woh|uski)\b", words):
                    words = re.sub(r"^(?:it|its|the same|woh|uski)\b", previous, words)
                # Inherit the event phrase for an elliptical second date or amount.
                if previous and re.match(r"^(?:the )?(?:fee|deadline|venue|time)\b", words):
                    words = previous + " " + words
                historical = "last semester" in words
                term = None
                if historical and sent:
                    term = f"{sent.year}-H1" if sent.month > 6 else f"{sent.year-1}-H2"
                    words = words.replace("last semester", "").strip(" ,")
                original_words = (words + " (term " + term + ")") if term else words
                if not normalize:
                    words = original.lower()
                prediction, ids = None, []
                if question:
                    prediction = result(None, "The forward lacks enough context.", confidence="low", question=question)
                elif historical and not term:
                    prediction = result(None, "The original academic term is unspecified.", confidence="low",
                                        question="Which academic term or dated notice are you referring to?")
                else:
                    vector = None if mode == "keyword" else self.models.embed([original], encoder)[0]
                    hits = retrieve(conn, words, vector, mode, encoder) if campus is None else campus.search(words, vector)
                    if mode == "rerank":
                        ranks = self.models.scores("rank", [(words, h["body"]) for h in hits])
                        hits = [r for _, r in sorted(zip(ranks, hits), key=lambda pair: -pair[0])]
                    top = hits[:5]
                    ids = [r["id"] for r in top]
                    direct = [r for r in top if applicable(words, r)]
                    families = {r["family"] for r in direct}
                    siblings = related(conn, families) if campus is None and families else direct
                    rows = [r for r in siblings if applicable(words, r) and any(
                        r["family"] == hit["family"] and r["audience"] == hit["audience"]
                        and scope(r["body"]) == scope(hit["body"]) for hit in direct
                    )] if families else []
                    if campus is not None:
                        rows = campus.current_candidates(words, hits)
                    if term:
                        rows = [r for r in rows if r["academic_term"] == term]
                    # Only expand a retrieved event for revisions/conflicts, never use gold labels.
                    by_id = {r["id"]: r for r in rows}
                    ordered = [by_id.pop(i) for i in ids if i in by_id]
                    rows = ordered + list(by_id.values())
                    probs = self.models.scores("nli", [(r["body"], words) for r in rows])
                    if trace is not None:
                        trace.append((words, rows, probs, ids))
                    prediction = decide(words, rows, probs, limits or Thresholds(), live=campus is not None)
                    if prediction["evidence"]:
                        previous = prediction["evidence"][0]["title"].lower()
                if trace is not None and (question or (historical and not term)):
                    trace.append((words, [], [], ids))
                results.append({"original": original, "interpretation": original_words, **prediction})
            if not results:
                raise InvalidForward("Enter a factual claim.")
            return {"summary": headline(results), "claims": results}
