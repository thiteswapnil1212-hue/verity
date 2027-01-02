-- RAG evidence chunks for a verification: README/code/commit/PR chunks
-- with embeddings, read back only for that student's agents and viva.
-- Repo names/paths inside are student/server-only, never recruiter-facing.
CREATE TABLE IF NOT EXISTS rag_chunks (
  verification_id TEXT NOT NULL, chunk_id TEXT NOT NULL,
  kind TEXT NOT NULL, repo TEXT NOT NULL, path TEXT, title TEXT NOT NULL,
  text TEXT NOT NULL, embedding JSONB NOT NULL, embedding_source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (verification_id, chunk_id)
);
CREATE INDEX IF NOT EXISTS idx_rag_chunks_verification ON rag_chunks(verification_id);
