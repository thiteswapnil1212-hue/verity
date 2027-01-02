-- Phase 2 vector store: pgvector columns on rag_chunks so RAG
-- nearest-neighbour search runs in Postgres (cosine, HNSW) instead of
-- app memory. Two typed columns because two embedding sizes exist
-- (256 hashing fallback, 768 Gemini) and they must never be mixed.
-- The JSONB embedding stays the source of truth; this backfills the
-- vector columns from it. Keep in sync with VECTOR_SCHEMA_SQL in
-- lib/vector-store.ts, which applies the same DDL best-effort at
-- runtime and falls back to JSONB retrieval if the extension is
-- unavailable. Retention (30-day expiry) is unchanged.
CREATE EXTENSION IF NOT EXISTS vector;
ALTER TABLE rag_chunks ADD COLUMN IF NOT EXISTS embedding_256 vector(256);
ALTER TABLE rag_chunks ADD COLUMN IF NOT EXISTS embedding_768 vector(768);
UPDATE rag_chunks SET embedding_256 = embedding::text::vector(256)
  WHERE embedding_256 IS NULL AND jsonb_typeof(embedding) = 'array'
    AND jsonb_array_length(embedding) = 256;
UPDATE rag_chunks SET embedding_768 = embedding::text::vector(768)
  WHERE embedding_768 IS NULL AND jsonb_typeof(embedding) = 'array'
    AND jsonb_array_length(embedding) = 768;
CREATE INDEX IF NOT EXISTS idx_rag_chunks_embedding_256_hnsw
  ON rag_chunks USING hnsw (embedding_256 vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_rag_chunks_embedding_768_hnsw
  ON rag_chunks USING hnsw (embedding_768 vector_cosine_ops);
