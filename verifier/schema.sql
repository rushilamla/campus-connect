CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS verifier_notices (
 id text PRIMARY KEY, family text NOT NULL, title text NOT NULL, body text NOT NULL,
 issued_at timestamptz NOT NULL, audience text NOT NULL,
 supersedes text REFERENCES verifier_notices(id), embedding vector(384) NOT NULL,
 baseline vector(384) NOT NULL,
 keywords tsvector GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || body)) STORED
);
CREATE INDEX IF NOT EXISTS notice_words ON verifier_notices USING gin(keywords);
CREATE INDEX IF NOT EXISTS notice_semantics ON verifier_notices USING hnsw(embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS notice_baseline ON verifier_notices USING hnsw(baseline vector_cosine_ops);
CREATE INDEX IF NOT EXISTS notice_family ON verifier_notices(family);
ALTER TABLE verifier_notices ADD COLUMN IF NOT EXISTS academic_term text;
