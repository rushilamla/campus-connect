import json
from collections import defaultdict
from contextlib import contextmanager
from pathlib import Path

import psycopg
from psycopg.rows import dict_row
from psycopg import sql

ROOT = Path(__file__).resolve().parent
# Dedicated fictional corpus. The social app's URL, tokens and DB are never consulted.
DSN = "postgresql://verifier:fictional-local-only@127.0.0.1:55439/notice_verifier"
FIELDS = "id, family, title, body, audience, issued_at, supersedes, academic_term"


def records(name):
    return [json.loads(line) for line in (ROOT / "data" / name).read_text(encoding="utf8").splitlines()]


@contextmanager
def connect():
    with psycopg.connect(DSN, row_factory=dict_row, connect_timeout=4) as conn:
        yield conn


def seed():
    from models import Models
    rows = records("notices.jsonl")
    models = Models(("e5", "mini"))
    vectors = {}
    for name in ("e5", "mini"):
        vectors[name] = []
        for offset in range(0, len(rows), 8):
            texts = [r["title"] + ". " + r["body"] for r in rows[offset:offset + 8]]
            vectors[name].extend(models.embed(texts, name, query=False))
    with connect() as conn:
        conn.execute((ROOT / "schema.sql").read_text())
        for i, row in enumerate(rows):
            conn.execute("""INSERT INTO verifier_notices VALUES
              (%(id)s,%(family)s,%(title)s,%(body)s,%(issued_at)s,%(audience)s,%(supersedes)s,
               %(embedding)s::vector,%(baseline)s::vector,DEFAULT,%(academic_term)s)
              ON CONFLICT(id) DO UPDATE SET title=excluded.title, body=excluded.body,
              family=excluded.family, audience=excluded.audience, issued_at=excluded.issued_at,
              supersedes=excluded.supersedes, embedding=excluded.embedding, baseline=excluded.baseline,
              academic_term=excluded.academic_term""",
                         {**row, "embedding": str(vectors["e5"][i]), "baseline": str(vectors["mini"][i])})
    print(f"Indexed {len(rows)} fictional notices.")


def retrieve(conn, words, vector, mode, encoder):
    lists = []
    if mode != "vector":
        # OR allows partial lexical overlap and uses English stemming on both sides.
        hits = conn.execute(f"""WITH q AS (SELECT to_tsquery('english',
            string_agg(quote_literal(lexeme), ' | ')) AS query
            FROM unnest(tsvector_to_array(to_tsvector('english', %s))) AS lexeme)
            SELECT {FIELDS} FROM verifier_notices, q WHERE keywords @@ query
            ORDER BY ts_rank_cd(keywords, query) DESC, id LIMIT 20""", (words,)).fetchall()
        lists.append(hits)
    if mode != "keyword":
        column = sql.Identifier("embedding" if encoder == "e5" else "baseline")
        hits = conn.execute(sql.SQL(f"SELECT {FIELDS} FROM verifier_notices ORDER BY {{}} <=> %s::vector, id LIMIT 20").format(column),
                            (str(vector),)).fetchall()
        lists.append(hits)
    ranks = defaultdict(float)
    rows = {}
    for hits in lists:
        for rank, row in enumerate(hits, 1):
            rows[row["id"]] = row
            ranks[row["id"]] += 1 / (60 + rank)
    return [rows[k] for k in sorted(rows, key=lambda k: (-ranks[k], k))[:20]]


def related(conn, families):
    return conn.execute(f"SELECT {FIELDS} FROM verifier_notices WHERE family = ANY(%s) ORDER BY issued_at, id",
                        (sorted(families),)).fetchall()


if __name__ == "__main__":
    seed()
