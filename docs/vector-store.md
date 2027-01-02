# Verity vector store (Phase 2)

Branch-only for now (`feature/mcp-server`); the live site does not use
it yet. RAG evidence chunks already lived in Neon `rag_chunks` with the
embedding stored as JSONB, and retrieval loaded every chunk into app
memory to score it. This phase adds a real vector store — pgvector
inside the same Postgres — so nearest-neighbour search runs in the
database.

## How it works

- Two embedding sizes exist and never mix: 256 dims for the
  deterministic hashing fallback, 768 dims for the Gemini embedding
  model. Each gets a typed column (`embedding_256`, `embedding_768`)
  with an HNSW cosine index.
- `saveRagChunks` writes the JSONB embedding and the matching vector
  column in the same transaction. JSONB stays the source of truth.
- Migration `006_pgvector_rag.sql` (also applied best-effort at
  runtime from `lib/vector-store.ts`) creates the extension, the
  columns and indexes, and backfills existing chunks from JSONB, so
  old verifications become searchable without re-ingesting.
- Viva retrieval asks the store first: `ragVectorInfo` reads which
  source/size the stored chunks use, the query is embedded the same
  way, and `searchRagChunksByVector` returns the nearest candidates
  (`<=>` cosine distance). The shared hybrid ranking (0.7 vector +
  0.3 keyword, at most two chunks per document) then picks cited
  evidence exactly as before.

## Honest fallback

If the pgvector extension cannot be created, or the database is not
configured, every vector helper reports unavailable and retrieval
falls back to loading chunks and scoring in memory, then to the
signed-token evidence packs. Nothing claims a vector search happened
when it did not.

## Privacy and limits

Search is scoped to a single verification and unexpired rows only;
chunk text carries repo names and file paths, so it stays
student/server-only and is never recruiter-facing. The 30-day
retention is unchanged. This is not a hosted vector database service
and no new dependency or account was added — it is the Postgres
extension Neon already offers. The LLM still decides nothing here:
retrieval only grounds agent judgement and viva questions.
