import { embedTexts, type EmbeddingSource } from "./rag.ts";

/**
 * Phase 5 DL: copied-work similarity. Two signals, because each alone
 * misses a real case:
 *  - normalised token shingles (identifiers, strings and numbers are
 *    masked, so renaming every variable does not hide a copy), and
 *  - embedding cosine over the same normalised text (Gemini embedding
 *    model when a key is configured, deterministic hashing embedding
 *    otherwise — the source is reported, never disguised).
 *
 * The result is a similarity signal for a human reviewer, never a
 * finding of copying and never a rejection. Template/starter code and
 * common idioms can match honestly; the viva is where ownership is
 * actually tested. Matched references are internal only and must
 * never reach a recruiter or the proof card.
 */

const KEYWORDS = new Set([
  "if", "else", "for", "while", "return", "function", "const", "let", "var",
  "class", "extends", "import", "from", "export", "default", "new", "await",
  "async", "try", "catch", "throw", "switch", "case", "break", "continue",
  "def", "print", "None", "True", "False", "in", "of", "typeof", "instanceof",
  "public", "private", "static", "void", "int", "float", "double", "char",
  "boolean", "this", "super", "null", "undefined", "true", "false",
]);

/** Mask comments, strings, numbers and non-keyword identifiers so a
 *  renamed copy still looks like the original. */
export function normaliseCode(code: string): string[] {
  const withoutComments = code
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/#[^\n]*/g, " ");
  const tokens = withoutComments.match(/"[^"]*"|'[^']*'|`[^`]*`|\b\d+(?:\.\d+)?\b|[A-Za-z_$][A-Za-z0-9_$]*|==|!=|<=|>=|&&|\|\||[+\-*/%=<>!&|(){}[\];,.:]/g) ?? [];
  return tokens.map((token) => {
    if (/^["'`]/.test(token)) return "STR";
    if (/^\d/.test(token)) return "NUM";
    if (/^[A-Za-z_$]/.test(token)) return KEYWORDS.has(token) ? token : "ID";
    return token;
  });
}

const SHINGLE_SIZE = 5;

export function tokenShingles(tokens: readonly string[]): Set<string> {
  const shingles = new Set<string>();
  for (let i = 0; i + SHINGLE_SIZE <= tokens.length; i++) {
    shingles.add(tokens.slice(i, i + SHINGLE_SIZE).join(" "));
  }
  return shingles;
}

/** Share of the candidate's shingles also present in the other text.
 *  Containment (not Jaccard) so copying a small file into a big one
 *  still shows up. */
export function shingleContainment(candidate: ReadonlySet<string>, other: ReadonlySet<string>): number {
  if (candidate.size === 0) return 0;
  let hits = 0;
  for (const shingle of candidate) if (other.has(shingle)) hits++;
  return hits / candidate.size;
}

function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot; // embedTexts returns L2-normalised vectors
}

export type CopiedWorkCorpusEntry = {
  /** Internal reference only; never shown to a recruiter. */
  reference: string;
  text: string;
};

export type CopiedWorkResult = {
  status: "compared" | "insufficient_candidate" | "no_corpus";
  /** 0..1 combined similarity, null when nothing could be compared. */
  similarityScore: number | null;
  band: "low" | "raised" | "high" | "unknown";
  requiresHumanReview: boolean;
  shingleContainment: number | null;
  embeddingCosine: number | null;
  embeddingSource: EmbeddingSource | null;
  /** Internal references of the closest matches, strongest first. */
  matchedReferences: string[];
  note: string;
};

export const COPIED_REVIEW_THRESHOLD = 0.75;
const MIN_CANDIDATE_TOKENS = 40;
const MAX_CORPUS_ENTRIES = 200;

export async function assessCopiedWork(
  candidateText: string,
  corpus: readonly CopiedWorkCorpusEntry[],
): Promise<CopiedWorkResult> {
  const candidateTokens = normaliseCode(candidateText);
  if (candidateTokens.length < MIN_CANDIDATE_TOKENS) {
    return {
      status: "insufficient_candidate", similarityScore: null, band: "unknown",
      requiresHumanReview: false, shingleContainment: null, embeddingCosine: null,
      embeddingSource: null, matchedReferences: [],
      note: "Too little code to compare fairly; similarity is NOT OBSERVED, not failed.",
    };
  }
  const entries = corpus.slice(0, MAX_CORPUS_ENTRIES).filter((e) => e.text.trim().length > 0);
  if (entries.length === 0) {
    return {
      status: "no_corpus", similarityScore: null, band: "unknown",
      requiresHumanReview: false, shingleContainment: null, embeddingCosine: null,
      embeddingSource: null, matchedReferences: [],
      note: "No comparison corpus was supplied; copied work is NOT OBSERVED, not cleared.",
    };
  }
  const candidateShingles = tokenShingles(candidateTokens);
  const normalisedCorpus = entries.map((e) => normaliseCode(e.text));
  const containments = normalisedCorpus.map((tokens) =>
    shingleContainment(candidateShingles, tokenShingles(tokens)));

  const { vectors, source } = await embedTexts([
    candidateTokens.join(" "),
    ...normalisedCorpus.map((tokens) => tokens.join(" ")),
  ]);
  const cosines = vectors.slice(1).map((v) => Math.max(0, cosine(vectors[0], v)));

  const scored = entries.map((entry, i) => ({
    reference: entry.reference,
    containment: containments[i],
    cosine: cosines[i],
    // Shingles catch renamed copies; embeddings catch reordered or
    // lightly rewritten ones. Either strong signal should surface.
    combined: Math.max(containments[i], 0.55 * containments[i] + 0.45 * cosines[i]),
  })).sort((a, b) => b.combined - a.combined);

  const best = scored[0];
  const score = best.combined;
  return {
    status: "compared",
    similarityScore: score,
    band: score >= COPIED_REVIEW_THRESHOLD ? "high" : score >= 0.5 ? "raised" : "low",
    requiresHumanReview: score >= COPIED_REVIEW_THRESHOLD,
    shingleContainment: best.containment,
    embeddingCosine: best.cosine,
    embeddingSource: source,
    matchedReferences: scored.filter((s) => s.combined >= 0.5).slice(0, 3).map((s) => s.reference),
    note: score >= COPIED_REVIEW_THRESHOLD
      ? "Very similar to existing work after masking names and values. A person should look; template code can also match, so this is not proof of copying."
      : "No strong similarity to the comparison corpus was found. Similarity outside this corpus is NOT OBSERVED.",
  };
}
