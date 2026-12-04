"""Request-scoped search over the member-visible Announcements snapshot."""
from collections import Counter
from math import log1p
import re

from language import DATE, facts, tokens


def subject(body):
    text = DATE.sub(" ", body.lower())
    text = re.sub(r"\broom\s+[a-z]+\d+\b|(?:₹|rs\.?|inr)\s*[\d,]+|\b\d+:\d+\b", " ", text)
    filler = tokens("the a an is are was were will be has have been for on of to at in now new "
                    "update updated revised correction rescheduled moved scheduled held take takes place "
                    "from instead not never no")
    return tuple(sorted(tokens(text) - filler))


class CampusNotices:
    def __init__(self, notices, models):
        self.rows = []
        self.vectors = []
        self.words = []
        self.frequency = Counter()
        for post in notices:
            body = post.body.strip()
            key = str(post.id)
            family = (subject(body), tuple(sorted(facts(body))))
            self.rows.append(dict(id=key, family=family, title="Official announcement", body=body,
                                  issued_at=post.created_at, audience="the audience in the announcement",
                                  academic_term=None, supersedes=None))
            terms = tokens(body)
            self.words.append(terms)
            self.frequency.update(terms)
        for start in range(0, len(self.rows), 16):
            texts = [row["body"] for row in self.rows[start:start+16]]
            self.vectors.extend(models.embed(texts, query=False))

    def current_candidates(self, words, hits):
        """Include later updates even when an old notice is a closer textual match."""
        from engine import applicable
        direct = [r for r in hits if applicable(words, r)]
        families = {r["family"] for r in direct}
        return [r for r in self.rows if r["family"] in families and applicable(words, r)]

    def search(self, words, vector):
        query = tokens(words)
        count = len(self.rows)
        lexical = [sum(log1p(count / self.frequency[t]) for t in query & terms) for terms in self.words]
        semantic = [sum(a*b for a,b in zip(vector, v)) for v in self.vectors]
        ranks = Counter()
        for scores, positive_only in [(lexical, True), (semantic, False)]:
            for rank, i in enumerate(sorted(range(count), key=scores.__getitem__, reverse=True)[:20], 1):
                if not positive_only or scores[i] > 0:
                    ranks[i] += 1 / (60 + rank)
        return [self.rows[i] for i, _ in ranks.most_common(20)]
