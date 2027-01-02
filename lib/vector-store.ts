import "server-only";

/** Phase 2 vector store: pgvector inside the same Neon Postgres.
 *
 * RAG chunks already live in `rag_chunks` with the embedding as JSONB.
 * This layer adds real vector columns so nearest-neighbour search runs
 * in the database (`<=>` cosine distance, HNSW index) instead of
 * loading every chunk into app memory and scoring it there.
 *
 * Two embedding sizes exist today and they must never be mixed:
 *  - 256 dims: deterministic hashing fallback (labelled "hashing")
 *  - 768 dims: Gemini embedding model
 * Each size gets its own typed column; a query only ever searches the
 * column matching its own embedding source and dimension.
 *
 * Honest fallback: if the pgvector extension cannot be created (older
 * Postgres, missing permission), every helper here reports unavailable
 * and callers keep using the JSONB column + in-memory retrieval. The
 * JSONB embedding stays the source of truth either way, so turning the
 * vector layer on or off never loses a chunk. */

export const VECTOR_DIMS = [256, 768] as const;
export type VectorDims = (typeof VECTOR_DIMS)[number];

export function isVectorDims(dims: number): dims is VectorDims {
  return (VECTOR_DIMS as readonly number[]).includes(dims);
}

/** Typed pgvector column for an embedding size, or undefined when the
 *  size is not one we store as a vector (caller falls back to JSONB). */
export function vectorColumnForDims(dims: number): string | undefined {
  return isVectorDims(dims) ? `embedding_${dims}` : undefined;
}

/** Validate an embedding and format it as a pgvector literal
 *  (`[0.1,-0.2,...]`). Returns undefined for empty, non-finite, or
 *  unsupported-dimension vectors — never a silently truncated vector. */
export function toPgVectorLiteral(embedding: readonly number[]): string | undefined {
  if (!isVectorDims(embedding.length)) return undefined;
  if (embedding.some((v) => typeof v !== "number" || !Number.isFinite(v))) return undefined;
  return `[${embedding.join(",")}]`;
}

/** Idempotent pgvector setup. Kept in sync with
 *  db/migrations/006_pgvector_rag.sql. Run best-effort, separately from
 *  the main schema: a failure here must never block the product, it
 *  only means retrieval stays on the JSONB fallback. Backfill copies
 *  existing JSONB embeddings into the vector columns so chunks saved
 *  before this phase become searchable without re-ingesting. */
export const VECTOR_SCHEMA_SQL = `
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
`;

/** Nearest-neighbour search over one verification's chunks.
 *  Parameters: $1 verification_id, $2 query vector literal,
 *  $3 embedding_source, $4 candidate limit.
 *  Scoped to a single verification and unexpired rows only: chunk text
 *  carries repo names and paths, so it stays student/server-only and
 *  one student's evidence can never surface in another's retrieval.
 *  Returns undefined for an unsupported dimension. */
export function vectorSearchSql(dims: number): string | undefined {
  const column = vectorColumnForDims(dims);
  if (!column || !isVectorDims(dims)) return undefined;
  return `SELECT chunk_id, kind, repo, path, title, text, embedding, embedding_source,
       1 - (${column} <=> $2::vector(${dims})) AS vector_score
     FROM rag_chunks
     WHERE verification_id = $1 AND expires_at > now()
       AND embedding_source = $3 AND ${column} IS NOT NULL
     ORDER BY ${column} <=> $2::vector(${dims})
     LIMIT $4`;
}
