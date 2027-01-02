import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Phase 2 vector store. No DATABASE_URL here: the pgvector path must
// report unavailable honestly so retrieval falls back to JSONB +
// in-memory scoring, exactly like before this phase.
delete process.env.DATABASE_URL;
delete process.env.GEMINI_API_KEY;

const vector = await import("../lib/vector-store.ts");
const rag = await import("../lib/rag.ts");
const db = await import("../lib/db.ts");

test("pgvector literal accepts only supported finite embeddings", () => {
  assert.equal(vector.toPgVectorLiteral(new Array(256).fill(0.5)).startsWith("[0.5,0.5"), true);
  assert.equal(vector.toPgVectorLiteral(new Array(768).fill(0)).endsWith(",0]"), true);
  assert.equal(vector.toPgVectorLiteral([0.1, 0.2]), undefined); // unsupported dims
  assert.equal(vector.toPgVectorLiteral([]), undefined);
  const nan = new Array(256).fill(0); nan[3] = Number.NaN;
  assert.equal(vector.toPgVectorLiteral(nan), undefined);
  const inf = new Array(768).fill(0); inf[0] = Number.POSITIVE_INFINITY;
  assert.equal(vector.toPgVectorLiteral(inf), undefined);
  assert.equal(vector.vectorColumnForDims(256), "embedding_256");
  assert.equal(vector.vectorColumnForDims(768), "embedding_768");
  assert.equal(vector.vectorColumnForDims(384), undefined);
});

test("vector schema creates extension, typed columns, backfill and HNSW cosine indexes", () => {
  const sql = vector.VECTOR_SCHEMA_SQL;
  assert.ok(sql.includes("CREATE EXTENSION IF NOT EXISTS vector"));
  assert.ok(sql.includes("embedding_256 vector(256)"));
  assert.ok(sql.includes("embedding_768 vector(768)"));
  assert.ok(sql.includes("embedding::text::vector(256)"));
  assert.ok(sql.includes("embedding::text::vector(768)"));
  assert.equal((sql.match(/USING hnsw/g) ?? []).length, 2);
  assert.equal((sql.match(/vector_cosine_ops/g) ?? []).length, 2);
  // Migration file carries the same DDL the runtime applies.
  const migration = readFileSync(new URL("../db/migrations/006_pgvector_rag.sql", import.meta.url), "utf8");
  assert.ok(migration.includes(sql.trim()), "migration 006 must stay in sync with VECTOR_SCHEMA_SQL");
});

test("vector search SQL is scoped to one verification, unexpired, same source", () => {
  for (const dims of [256, 768]) {
    const sql = vector.vectorSearchSql(dims);
    assert.ok(sql.includes(`embedding_${dims} <=> $2::vector(${dims})`));
    assert.ok(sql.includes("verification_id = $1"));
    assert.ok(sql.includes("expires_at > now()"));
    assert.ok(sql.includes("embedding_source = $3"));
    assert.ok(sql.includes(`embedding_${dims} IS NOT NULL`));
    assert.ok(sql.includes("LIMIT $4"));
    // The other size's column is never searched: sizes never mix.
    assert.ok(!sql.includes(dims === 256 ? "embedding_768" : "embedding_256"));
  }
  assert.equal(vector.vectorSearchSql(384), undefined);
});

test("hybrid ranking over vector candidates: keyword boost, per-doc cap, citations", () => {
  const chunk = (id, docId, text, vectorScore) => ({
    id, docId, kind: "code", repo: "secret-repo", title: id, text,
    embedding: [], vectorScore,
  });
  const candidates = [
    chunk("a#0", "a", "session token expiry bug fix in login", 0.9),
    chunk("a#1", "a", "session token refresh rotation", 0.85),
    chunk("a#2", "a", "session token cookie settings", 0.8),
    chunk("b#0", "b", "unrelated styling and layout notes", 0.95),
  ];
  const hits = rag.rankVectorCandidates(candidates, "session token expiry bug", 4);
  assert.equal(hits[0].citation, "E1");
  assert.ok(hits[0].excerpt.includes("expiry"), "keyword match must lift the exact chunk");
  assert.ok(hits.filter((h) => h.excerpt.includes("session token")).length <= 2,
    "at most two chunks per document");
  assert.deepEqual(rag.rankVectorCandidates([], "anything", 4), []);
});

test("vector store falls back honestly without a database", async () => {
  assert.equal(await db.ensureVectorSchema(), false);
  assert.equal(await db.ragVectorInfo("v1"), undefined);
  assert.equal(await db.searchRagChunksByVector("v1", new Array(256).fill(0.1), "hashing"), undefined);
  assert.equal(await db.searchRagChunksByVector("v1", [0.1, 0.2], "hashing"), undefined);
});
