-- Security hardening: reviewer cases carry the student subject so an
-- approved card is owned by that student (never a shared demo owner),
-- and RAG chunks get the 30-day retention expiry on existing databases.
ALTER TABLE review_cases ADD COLUMN IF NOT EXISTS subject TEXT;
ALTER TABLE rag_chunks ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days');
CREATE INDEX IF NOT EXISTS idx_rag_chunks_expiry ON rag_chunks(expires_at);
DELETE FROM rag_chunks WHERE expires_at <= now();
