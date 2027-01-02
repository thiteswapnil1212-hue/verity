import "server-only";

/** Proper RAG over the student's own public GitHub work.
 *
 * Pipeline: ingest (README, source files, commit messages, pull
 * requests) -> chunk -> embed -> store (Neon, per verification) ->
 * retrieve (hybrid vector + keyword, cited excerpts) -> agents and the
 * viva reason only over retrieved evidence.
 *
 * Privacy: documents carry repo names and file paths, so they are
 * student/server-only. Recruiters receive `RagSummary` counts only —
 * never repo names, paths, or excerpts. Anything the index does not
 * contain is NOT OBSERVED, never guessed.
 *
 * Embeddings: Gemini embedding model when GEMINI_API_KEY is set.
 * Otherwise a deterministic hashing embedding (labelled honestly as
 * "hashing") so retrieval still works with no key and no quota burn.
 * The LLM never controls scores or issuance — retrieval only grounds
 * agent judgement and viva questions. */

export type RagDocKind = "readme" | "code" | "commit" | "pull_request" | "repo";

export type RagDocument = {
  id: string;
  kind: RagDocKind;
  repo: string; // student-only, never recruiter-facing
  path?: string; // student-only
  title: string;
  text: string;
};

export type RagChunk = {
  id: string;
  docId: string;
  kind: RagDocKind;
  repo: string;
  path?: string;
  title: string;
  text: string;
  embedding: number[];
};

export type EmbeddingSource = "gemini" | "hashing";

export type RagIndex = {
  chunks: RagChunk[];
  embeddingSource: EmbeddingSource;
  documentCount: number;
};

/** Recruiter-safe summary: counts and coverage only, no names or text. */
export type RagSummary = {
  documents: number;
  chunks: number;
  kindsObserved: RagDocKind[];
  kindsNotObserved: RagDocKind[];
  embeddingSource: EmbeddingSource;
  note: string;
};

const ALL_KINDS: RagDocKind[] = ["readme", "code", "commit", "pull_request", "repo"];
const CHUNK_CHARS = 1100;
const CHUNK_OVERLAP = 180;
export const MAX_RAG_CHUNKS = 160;

export function chunkDocuments(documents: readonly RagDocument[]): Omit<RagChunk, "embedding">[] {
  const chunks: Omit<RagChunk, "embedding">[] = [];
  for (const doc of documents) {
    const text = doc.text.replace(/\r\n/g, "\n").trim();
    if (text.length < 20) continue;
    let start = 0;
    let part = 0;
    while (start < text.length && chunks.length < MAX_RAG_CHUNKS) {
      let end = Math.min(start + CHUNK_CHARS, text.length);
      if (end < text.length) {
        // Prefer a line break near the end so code chunks stay readable.
        const breakAt = text.lastIndexOf("\n", end);
        if (breakAt > start + CHUNK_CHARS * 0.55) end = breakAt;
      }
      const slice = text.slice(start, end).trim();
      if (slice.length >= 20) {
        chunks.push({
          id: `${doc.id}#${part}`, docId: doc.id, kind: doc.kind,
          repo: doc.repo, ...(doc.path ? { path: doc.path } : {}),
          title: doc.title, text: slice,
        });
        part += 1;
      }
      if (end >= text.length) break;
      start = Math.max(end - CHUNK_OVERLAP, start + 1);
    }
    if (chunks.length >= MAX_RAG_CHUNKS) break;
  }
  return chunks;
}

// --- Embeddings -----------------------------------------------------------

const HASH_DIMS = 256;

function tokenize(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9_]+/).filter((t) => t.length > 1);
}

/** Deterministic signed hashing embedding with sublinear term weight.
 *  Honest fallback, not a semantic model — labelled wherever shown. */
export function hashingEmbedding(text: string): number[] {
  const vector = new Array<number>(HASH_DIMS).fill(0);
  const counts = new Map<string, number>();
  for (const token of tokenize(text)) counts.set(token, (counts.get(token) ?? 0) + 1);
  for (const [token, count] of counts) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const index = Math.abs(hash) % HASH_DIMS;
    const sign = (hash & 0x8000) === 0 ? 1 : -1;
    vector[index] += sign * (1 + Math.log(count));
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map((v) => v / norm);
}

async function geminiEmbeddings(texts: readonly string[], apiKey: string): Promise<number[][] | undefined> {
  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents",
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model: "models/gemini-embedding-001",
            content: { parts: [{ text: text.slice(0, 4000) }] },
            outputDimensionality: 768,
          })),
        }),
      },
    );
    if (!response.ok) return undefined;
    const data = await response.json() as { embeddings?: { values?: number[] }[] };
    const vectors = data.embeddings?.map((e) => e.values ?? []);
    if (!vectors || vectors.length !== texts.length || vectors.some((v) => v.length === 0)) return undefined;
    return vectors.map((v) => {
      const norm = Math.hypot(...v) || 1;
      return v.map((x) => x / norm);
    });
  } catch {
    return undefined;
  }
}

/** Embed in one batch where possible. Query and chunks must share a
 *  source, so callers embed queries through the same function with the
 *  index's source forced. */
export async function embedTexts(
  texts: readonly string[],
  forceSource?: EmbeddingSource,
): Promise<{ vectors: number[][]; source: EmbeddingSource }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (forceSource !== "hashing" && apiKey && texts.length > 0) {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += 50) {
      const batch = await geminiEmbeddings(texts.slice(i, i + 50), apiKey);
      if (!batch) break;
      vectors.push(...batch);
    }
    if (vectors.length === texts.length) return { vectors, source: "gemini" };
  }
  return { vectors: texts.map(hashingEmbedding), source: "hashing" };
}

export async function buildRagIndex(documents: readonly RagDocument[]): Promise<RagIndex> {
  const raw = chunkDocuments(documents);
  const { vectors, source } = await embedTexts(raw.map((c) => `${c.title}\n${c.text}`));
  return {
    chunks: raw.map((chunk, i) => ({ ...chunk, embedding: vectors[i] })),
    embeddingSource: source,
    documentCount: documents.length,
  };
}

export function ragSummary(index: RagIndex): RagSummary {
  const observed = ALL_KINDS.filter((kind) => index.chunks.some((c) => c.kind === kind));
  return {
    documents: index.documentCount,
    chunks: index.chunks.length,
    kindsObserved: observed,
    kindsNotObserved: ALL_KINDS.filter((kind) => !observed.includes(kind)),
    embeddingSource: index.embeddingSource,
    note: index.chunks.length
      ? `Agents read ${index.chunks.length} evidence chunks from ${index.documentCount} public work documents (README, code, commits, pull requests). Repo names and file paths are never shared with recruiters.`
      : "NOT OBSERVED — no readable public work documents were found, so document evidence is unavailable, not failed.",
  };
}

// --- Retrieval ------------------------------------------------------------

function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot; // vectors are L2-normalised at embed time
}

function keywordScore(queryTokens: ReadonlySet<string>, text: string): number {
  if (queryTokens.size === 0) return 0;
  const tokens = new Set(tokenize(text));
  let hits = 0;
  for (const token of queryTokens) if (tokens.has(token)) hits += 1;
  return hits / queryTokens.size;
}

export type RetrievedEvidence = {
  citation: string; // E1, E2, ...
  kind: RagDocKind;
  repo: string;
  path?: string;
  title: string;
  excerpt: string;
  score: number;
};

/** A chunk with its vector similarity already computed — by the
 *  pgvector store in the database, or in memory below. */
export type VectorCandidate = RagChunk & { vectorScore: number };

/** Hybrid ranking shared by both retrieval paths: vector similarity +
 *  keyword overlap, at most two chunks per document so one big file
 *  cannot crowd out the rest. */
export function rankVectorCandidates(
  candidates: readonly VectorCandidate[],
  query: string,
  limit = 5,
): RetrievedEvidence[] {
  const queryTokens = new Set(tokenize(query).filter((t) => t.length > 2));
  const scored = candidates
    .map((chunk) => ({
      chunk,
      score: 0.7 * Math.max(chunk.vectorScore, 0)
        + 0.3 * keywordScore(queryTokens, `${chunk.title} ${chunk.text}`),
    }))
    .sort((a, b) => b.score - a.score);
  const picked: RetrievedEvidence[] = [];
  const perDoc = new Map<string, number>();
  for (const { chunk, score } of scored) {
    if (picked.length >= limit) break;
    if (score < 0.04 && picked.length > 0) break;
    const used = perDoc.get(chunk.docId) ?? 0;
    if (used >= 2) continue;
    perDoc.set(chunk.docId, used + 1);
    picked.push({
      citation: `E${picked.length + 1}`,
      kind: chunk.kind, repo: chunk.repo,
      ...(chunk.path ? { path: chunk.path } : {}),
      title: chunk.title,
      excerpt: chunk.text.slice(0, 520),
      score: Math.round(score * 1000) / 1000,
    });
  }
  return picked;
}

/** In-memory retrieval over a freshly built index (verification start,
 *  and the fallback when the pgvector store is unavailable). */
export async function retrieveEvidence(
  index: RagIndex,
  query: string,
  limit = 5,
): Promise<RetrievedEvidence[]> {
  if (index.chunks.length === 0) return [];
  const { vectors } = await embedTexts([query], index.embeddingSource);
  const queryVector = vectors[0];
  return rankVectorCandidates(
    index.chunks.map((chunk) => ({ ...chunk, vectorScore: cosine(queryVector, chunk.embedding) })),
    query, limit);
}

/** Cited evidence pack for an agent prompt. Empty retrieval is stated
 *  as NOT OBSERVED so the model cannot invent project facts. */
export function evidencePackText(evidence: readonly RetrievedEvidence[]): string {
  if (evidence.length === 0) {
    return "Retrieved work evidence: NOT OBSERVED — the student's public documents contained nothing matching this query. Do not invent project facts.";
  }
  const lines = evidence.map((e) =>
    `[${e.citation}] (${e.kind}) ${e.repo}${e.path ? `/${e.path}` : ""} — ${e.title}\n${e.excerpt}`);
  return `Retrieved work evidence (cite as [E1], [E2]...; use only this, anything else is NOT OBSERVED):\n${lines.join("\n---\n")}`;
}

/** Compact packs carried in the signed viva token, so retrieval still
 *  grounds the viva on any instance even before/without the database. */
export type RagPacks = {
  summary: RagSummary;
  agentPack: string;
  stagePacks: string[];
  assessmentPack: string;
};

/** Citation validation: model text may only cite [E1]..[En] that were
 *  actually in the retrieved pack. Invented citations are stripped so
 *  a rationale never points at evidence that was not supplied. */
export function citationCountInPack(pack: string | undefined): number {
  if (!pack) return 0;
  const found = [...pack.matchAll(/^\[E(\d+)\]/gmu)].map((m) => Number(m[1]));
  return found.length ? Math.max(...found) : 0;
}
export function validateCitations(text: string, pack: string | undefined): string {
  const max = citationCountInPack(pack);
  return text.replace(/\[E(\d+)\]/gu, (whole, n: string) =>
    Number(n) >= 1 && Number(n) <= max ? whole : "").replace(/ {2,}/gu, " ").trim();
}
export function validateEvidenceReferences(refs: readonly string[], pack: string | undefined): string[] {
  const max = citationCountInPack(pack);
  return refs.filter((ref) => {
    const m = /^\[?E(\d+)\]?$/u.exec(ref.trim());
    return !m || (Number(m[1]) >= 1 && Number(m[1]) <= max);
  });
}

export const VIVA_STAGE_QUERIES = [
  "what the project does, who it is for, main features and purpose",
  "architecture choices, tools, libraries, design decisions and why",
  "bugs, errors, crashes, fixes and debugging in the code",
  "limitations, trade-offs, missing tests, unfinished parts",
  "how to extend or change a feature safely, tests and structure",
] as const;

export async function buildRagPacks(index: RagIndex): Promise<RagPacks> {
  const [agent, assessment, ...stages] = await Promise.all([
    retrieveEvidence(index, "project purpose architecture main features code structure tests fixes", 6),
    retrieveEvidence(index, "implementation details architecture decisions bugs fixes tests limitations", 6),
    ...VIVA_STAGE_QUERIES.map((query) => retrieveEvidence(index, query, 4)),
  ]);
  return {
    summary: ragSummary(index),
    agentPack: evidencePackText(agent),
    stagePacks: stages.map(evidencePackText),
    assessmentPack: evidencePackText(assessment),
  };
}
