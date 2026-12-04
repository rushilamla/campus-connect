"""Small, deliberately inspectable Roman Hinglish grammar; preserve original spans."""
import re
from datetime import date, timedelta

MONTHS = {m[:3].lower(): i for i, m in enumerate(
    "January February March April May June July August September October November December".split(), 1)}
DATE = re.compile(r"\b(\d{1,2})\s+(" + "|".join(k + "[a-z]*" for k in MONTHS) + r")(?:\s+(\d{4}))?\b", re.I)
RULES = [
    (r"postpone\s+(?:nahi|nahin|nhi|nai)\s+(?:hua|hui)", "not postponed"),
    (r"postpone\s+(?:hua|hui)", "postponed"),
    (r"(?:nahi|nahin|nhi|nai)", "not"), (r"(?:sab|saare|sare)\s+(?:years?|saal)", "all years"),
    (r"(?:teesra|tisra|third|3rd)[ -](?:saal|year)", "third year"),
    (r"(?:dusra|doosra|second|2nd)[ -](?:saal|year)", "second year"),
    (r"(?:pehla|first|1st)[ -](?:saal|year)", "first year"),
    (r"mid[ -]?(?:sems?|terms?|semesters?)", "mid-semester"),
    (r"(\d[\d,]*)\s*(?:rupaye|rupees|rs)", r"₹\1"),
    (r"(?:rs\.?|inr)\s*(\d[\d,]*)", r"₹\1"),
    (r"ch+h?u[t]+i", "holiday"), (r"last date", "deadline"), (r"fees", "fee"),
    (r"nashta", "breakfast"), (r"khana", "meal"), (r"chahiye|zaroori", "required"),
    (r"khuleg[ai]", "opens"), (r"nikalti", "departs"), (r"milegi|milega", "available"),
    (r"ke saath", "includes"), (r"ke liye", "for"), (r"paper", "exam"),
    (r"se start", "starts"), (r"\b(?:mein|me)\b", "in"),
    (r"(?:ki|ka|ke|ko|pe|se|hai|hain|hua|hui|kya|wali|wala|bhi)", ""),
]


def tokens(text):
    return set(re.findall(r"[a-z]+|\d+", text.lower()))


def clauses(message):
    parts = re.split(r"(?<=[!?;])\s*|(?<!\bRs)(?<!\brs)(?<=\.)\s+(?=[^\d])|\n+|\s+(?:and|aur)\s+(?=.{1,100}\b(?:fee|compulsory|required|cancelled|postponed|deadline|hai|hain)\b)", message.strip())
    return [p.strip() for p in parts if p.strip()]


def interpret(original, sent=None):
    text = original.lower().strip(" !?.;")
    if re.search(r"[\u0900-\u097f]", text):
        return text, "Can you restate the claim in English or Roman Hinglish?"
    if re.search(r"\b(?:woh|us|that)\s+(?:wala|wali|one)\b", text):
        return text, "Which named event and audience does this refer to?"
    relative = re.search(r"\b(kal|tomorrow|yesterday)\b", text)
    if relative:
        word = relative[1]
        if not sent or (word == "kal" and not re.search(r"\b(hoga|hogi|tha|thi)\b", text)):
            return text, "Which event and exact calendar date does this refer to?"
        past = word == "yesterday" or re.search(r"\b(tha|thi)\b", text)
        resolved = sent + timedelta(days=-1 if past else 1)
        text = text.replace(word, resolved.strftime("%d %B %Y").lower())
    for pattern, replacement in RULES:
        text = re.sub(r"(?<!\w)(?:" + pattern + r")(?!\w)", replacement, text)
    text = re.sub(r"\b(?:hoga|hogi|tha|thi)\b", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    if not text or tokens(text) <= {"exam", "it", "the", "that", "which", "was", "postponed", "not"}:
        return text, "Which exam or event, and which department or year, do you mean?"
    return text, None


def facts(text):
    text = text.lower()
    values = {}
    for key, pattern in (("amount", r"(?:₹|rs\.?\s*|inr\s*)(\d[\d,]*)"),
                         ("room", r"\broom\s+([a-z]+\d+)\b"),
                         ("time", r"\b(\d{1,2}:\d{2})\b")):
        found = re.findall(pattern, text)
        if found:
            values[key] = {v.replace(",", "") for v in found}
    dates = set()
    for d, m, y in DATE.findall(text):
        try:
            date(int(y or 2000), MONTHS[m[:3]], int(d))
            dates.add((int(d), MONTHS[m[:3]], int(y) if y else None))
        except ValueError:
            dates.add((0, 0, None))
    if dates:
        values["date"] = dates
    if "postpon" in text:
        values["postponement"] = {"unchanged" if re.search(r"\b(?:not|never)\b.{0,16}postpon", text) else "postponed"}
    return values


def scope(text):
    return {dim: set(re.findall(pattern, text.lower().replace("-", " "))) for dim, pattern in [
        ("department", r"\b(cse|ece|mech|civil|it department)\b"),
        ("year", r"\b(first|second|third|fourth) year\b"),
        ("gate", r"\b(east|west|north|south) gate\b"),
        ("sport", r"\b(football|cricket)\b"),
        ("batch", r"\bbatch\s+([a-z0-9]+)\b")]}


def compatible(left, right):
    return all(not (left[k] and right[k] and left[k].isdisjoint(right[k])) for k in left)


def compare(key, left, right):
    if key != "date":
        return left == right
    return all(any(d == e and m == n and (not y or not z or y == z) for e, n, z in right)
               for d, m, y in left)
