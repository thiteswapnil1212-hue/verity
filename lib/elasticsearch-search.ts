import "server-only";

import {
  LEVEL_LABELS,
  SEARCH_SYNONYMS,
  isEvidenceLevel,
  searchTokens,
  type EvidenceLevel,
  type FindProfile,
} from "./find-students.ts";

/** Phase 4 Elasticsearch student search (branch `feature/mcp-server`).
 *
 * Find Students already had relevance search in-process
 * (`searchProfiles`: synonyms, prefix, small typos). This phase puts
 * the same search on a real Elasticsearch index when
 * `ELASTICSEARCH_URL` is configured, so ranking runs in the search
 * engine instead of loading every profile into one serverless
 * instance. The query builder shares the synonym map and tokenizer
 * with the in-process search, so "ts" and "pythn" mean the same
 * thing on both paths.
 *
 * Privacy is the design constraint, not an afterthought. Only blind
 * fields are indexed — skill, evidence level, scores, parameter
 * labels — built by an explicit whitelist below. Name, college,
 * GitHub username, repo names, shortlist and reveal state never
 * enter the index; reveal state is per-recruiter and is hydrated
 * from PostgreSQL after Elasticsearch returns ranked credential
 * ids. Hydration also drops ids PostgreSQL no longer returns
 * (revoked, expired, no longer a student), so a stale document in
 * the index can never resurrect a card.
 *
 * Honest fallback: if Elasticsearch is not configured, is
 * unreachable, times out, or answers nonsense, every helper here
 * returns `undefined` and the caller runs the exact in-process
 * search that existed before this phase. The route reports which
 * engine actually answered. Nothing claims Elasticsearch searched
 * when it did not.
 *
 * No new dependency: this speaks the Elasticsearch REST API with
 * `fetch`, which is all index/bulk/search need.
 */

export type ElasticsearchConfig = {
  /** Base URL without trailing slash, e.g. https://search.example.com:9200 */
  baseUrl: string;
  index: string;
  apiKey?: string;
  username?: string;
  password?: string;
};

export type ElasticsearchRequest = {
  method: "GET" | "PUT" | "POST";
  path: string;
  body?: string;
  contentType?: string;
};

export type ElasticsearchResponse = { status: number; body: unknown };

/** Sends one REST request. Injectable so tests can drive the search
 *  without an Elasticsearch cluster. */
export type ElasticsearchTransport = (
  config: ElasticsearchConfig,
  request: ElasticsearchRequest,
) => Promise<ElasticsearchResponse>;

export type ElasticsearchOptions = {
  config?: ElasticsearchConfig;
  transport?: ElasticsearchTransport;
  timeoutMs?: number;
};

const DEFAULT_INDEX = "verity-students";
const DEFAULT_TIMEOUT_MS = 1500;
const CIRCUIT_COOLDOWN_MS = 30_000;
const MAX_RESULTS = 50;

/** Index names follow Elasticsearch rules: lowercase, no leading
 *  `-`, `_` or `+`, no `* ? " < > | , # :` or spaces. A bad name is
 *  "not configured", never a request that fails at search time. */
export function isValidIndexName(name: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,254}$/u.test(name) && !name.includes("..");
}

/** Parse `ELASTICSEARCH_URL` (+ index/auth env). Anything malformed
 *  returns undefined, which callers treat as "not configured" and
 *  fall back — a typo in the environment must never break search.
 *  Credentials in the URL are rejected: they belong in
 *  `ELASTICSEARCH_API_KEY` or `ELASTICSEARCH_USERNAME` /
 *  `ELASTICSEARCH_PASSWORD`, never in a URL that might be logged. */
export function parseElasticsearchConfig(env: Record<string, string | undefined>): ElasticsearchConfig | undefined {
  const raw = env.ELASTICSEARCH_URL;
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (!url.hostname || url.username || url.password || url.search || url.hash) return undefined;
  const index = env.ELASTICSEARCH_INDEX?.trim() || DEFAULT_INDEX;
  if (!isValidIndexName(index)) return undefined;
  const apiKey = env.ELASTICSEARCH_API_KEY?.trim() || undefined;
  const username = env.ELASTICSEARCH_USERNAME?.trim() || undefined;
  const password = env.ELASTICSEARCH_PASSWORD || undefined;
  if (apiKey && (username || password)) return undefined; // one auth method, not both
  if (Boolean(username) !== Boolean(password)) return undefined; // half a login is a typo
  const baseUrl = `${url.origin}${url.pathname.replace(/\/+$/u, "")}`;
  return {
    baseUrl,
    index,
    ...(apiKey ? { apiKey } : {}),
    ...(username && password ? { username, password } : {}),
  };
}

function envConfig(): ElasticsearchConfig | undefined {
  return parseElasticsearchConfig(process.env);
}

/** True when the Elasticsearch env parses. Says nothing about
 *  reachability — the status route reports it exactly that way. */
export function isElasticsearchConfigured(): boolean {
  return envConfig() !== undefined;
}

function timeoutFromEnv(): number {
  const parsed = Number(process.env.ELASTICSEARCH_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(5000, Math.max(100, Math.floor(parsed)));
}

/** The only document shape that may enter the index. Built field by
 *  field from a blind profile: even if a profile object later grows
 *  a name or username field, it cannot leak into Elasticsearch
 *  unless someone adds it here on purpose. */
export type StudentSearchDocument = {
  credentialId: string;
  skill: string;
  level: EvidenceLevel;
  levelLabel: string;
  workScore: number | null;
  recordCompleteness: number | null;
  integrityStatus: string;
  strongestLabels: string[];
  probeLabels: string[];
  issuedAt: string;
  expiresAt?: string;
};

export function studentSearchDocument(profile: FindProfile): StudentSearchDocument {
  return {
    credentialId: profile.credentialId,
    skill: profile.skill,
    level: profile.level,
    levelLabel: LEVEL_LABELS[profile.level],
    workScore: profile.workScore,
    recordCompleteness: profile.confidence,
    integrityStatus: profile.integrityStatus,
    strongestLabels: profile.strongest.map((p) => p.label),
    probeLabels: profile.probe.map((p) => p.label),
    issuedAt: profile.issuedAt,
    ...(profile.expiresAt ? { expiresAt: profile.expiresAt } : {}),
  };
}

/** Index mapping: skill text boosted at query time, level as a
 *  keyword for exact filtering, scores numeric for sorting.
 *  `dynamic: "strict"` so a document carrying an unexpected field
 *  (say, a name) is rejected by Elasticsearch instead of indexed. */
export const STUDENT_INDEX_MAPPING = {
  mappings: {
    dynamic: "strict",
    properties: {
      credentialId: { type: "keyword" },
      skill: { type: "text" },
      level: { type: "keyword" },
      levelLabel: { type: "text" },
      workScore: { type: "float" },
      recordCompleteness: { type: "float" },
      integrityStatus: { type: "keyword" },
      strongestLabels: { type: "text" },
      probeLabels: { type: "text" },
      issuedAt: { type: "date" },
      expiresAt: { type: "date" },
    },
  },
} as const;

const SEARCH_FIELDS = ["skill^3", "strongestLabels", "probeLabels^0.5", "levelLabel"] as const;

/** Build the search body. Each query token must match (synonym
 *  alternatives are OR-ed inside the token), matching is fuzzy for
 *  small typos and phrase-prefix for partial words, exactly like
 *  the in-process fallback. An empty query is "show everyone",
 *  strongest work first. Level is an exact filter, never scored. */
export function buildStudentSearchQuery(query: string, level: string, size = MAX_RESULTS): Record<string, unknown> {
  const cappedSize = Math.min(MAX_RESULTS, Math.max(1, Math.floor(size) || MAX_RESULTS));
  const filter = isEvidenceLevel(level) ? [{ term: { level } }] : [];
  const tokens = searchTokens(query.slice(0, 60));
  if (!tokens.length) {
    return {
      size: cappedSize,
      query: { bool: { must: [{ match_all: {} }], filter } },
      sort: [{ workScore: { order: "desc", missing: "_last" } }],
      _source: false,
    };
  }
  const must = tokens.map((token) => {
    const alternatives = SEARCH_SYNONYMS[token] ?? [token];
    return {
      bool: {
        should: alternatives.flatMap((alternative) => [
          {
            multi_match: {
              query: alternative,
              fields: [...SEARCH_FIELDS],
              operator: "and",
              fuzziness: "AUTO",
              prefix_length: 1,
              max_expansions: 20,
            },
          },
          { match_phrase_prefix: { skill: { query: alternative, boost: 2 } } },
        ]),
        minimum_should_match: 1,
      },
    };
  });
  return {
    size: cappedSize,
    query: { bool: { must, filter } },
    sort: [{ _score: { order: "desc" } }, { workScore: { order: "desc", missing: "_last" } }],
    _source: false,
  };
}

// After a failure, skip Elasticsearch for a short cooldown so an
// outage adds one timeout per half minute, not one per search.
// Keyed by target so a config change is never blocked by an old
// failure. The ensured-index cache follows the same keying.
const circuitOpenUntil = new Map<string, number>();
const ensuredIndexes = new Set<string>();

/** Test hook: forget circuit-breaker and ensured-index state. */
export function resetElasticsearchStateForTests(): void {
  circuitOpenUntil.clear();
  ensuredIndexes.clear();
}

function circuitKey(config: ElasticsearchConfig): string {
  return `${config.baseUrl}/${config.index}`;
}

function authHeaders(config: ElasticsearchConfig): Record<string, string> {
  if (config.apiKey) return { authorization: `ApiKey ${config.apiKey}` };
  if (config.username && config.password) {
    return { authorization: `Basic ${Buffer.from(`${config.username}:${config.password}`).toString("base64")}` };
  }
  return {};
}

function fetchTransport(timeoutMs: number): ElasticsearchTransport {
  return async (config, request) => {
    const response = await fetch(`${config.baseUrl}${request.path}`, {
      method: request.method,
      headers: {
        ...authHeaders(config),
        ...(request.body !== undefined ? { "content-type": request.contentType ?? "application/json" } : {}),
      },
      ...(request.body !== undefined ? { body: request.body } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined; // nonsense body: callers treat it as unavailable
    }
    return { status: response.status, body };
  };
}

async function send(request: ElasticsearchRequest, options: ElasticsearchOptions): Promise<ElasticsearchResponse | undefined> {
  const config = options.config ?? envConfig();
  if (!config) return undefined;
  const key = circuitKey(config);
  if ((circuitOpenUntil.get(key) ?? 0) > Date.now()) return undefined;
  const transport = options.transport ?? fetchTransport(options.timeoutMs ?? timeoutFromEnv());
  try {
    const response = await transport(config, request);
    if (response.status >= 500) throw new Error(`Elasticsearch ${response.status}`);
    circuitOpenUntil.delete(key);
    return response;
  } catch {
    circuitOpenUntil.set(key, Date.now() + CIRCUIT_COOLDOWN_MS);
    ensuredIndexes.delete(key);
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Create the index with the strict mapping if it does not exist.
 *  An already-exists answer is success; anything else unexpected is
 *  unavailable and the caller falls back. Cached per process so a
 *  search does not pay for it every time. */
export async function ensureStudentIndex(options: ElasticsearchOptions = {}): Promise<boolean> {
  const config = options.config ?? envConfig();
  if (!config) return false;
  const key = circuitKey(config);
  if (ensuredIndexes.has(key)) return true;
  const response = await send(
    { method: "PUT", path: `/${config.index}`, body: JSON.stringify(STUDENT_INDEX_MAPPING) },
    options,
  );
  if (!response) return false;
  if (response.status === 200) {
    ensuredIndexes.add(key);
    return true;
  }
  const errorType = isRecord(response.body) && isRecord(response.body.error) ? response.body.error.type : undefined;
  if (response.status === 400 && errorType === "resource_already_exists_exception") {
    ensuredIndexes.add(key);
    return true;
  }
  return false;
}

/** Upsert blind documents in one bulk request. `refresh=wait_for`
 *  so the search that follows sees them. A bulk answer with any
 *  per-document error is unavailable, never a partial index the
 *  caller believes is complete. */
export async function indexStudentProfiles(
  profiles: readonly FindProfile[],
  options: ElasticsearchOptions = {},
): Promise<boolean> {
  const config = options.config ?? envConfig();
  if (!config || profiles.length === 0) return false;
  if (!(await ensureStudentIndex(options))) return false;
  const lines: string[] = [];
  for (const profile of profiles) {
    lines.push(JSON.stringify({ index: { _index: config.index, _id: profile.credentialId } }));
    lines.push(JSON.stringify(studentSearchDocument(profile)));
  }
  const response = await send(
    { method: "POST", path: `/${config.index}/_bulk?refresh=wait_for`, body: `${lines.join("\n")}\n`, contentType: "application/x-ndjson" },
    options,
  );
  return response?.status === 200 && isRecord(response.body) && response.body.errors === false;
}

/** Ranked credential ids from Elasticsearch, best first. Undefined
 *  when Elasticsearch is not configured, unreachable, or answers a
 *  shape this code does not recognise. An empty array is a real
 *  "searched, found nobody" and is not a fallback trigger. */
export async function searchStudentIds(
  query: string,
  level: string,
  options: ElasticsearchOptions = {},
): Promise<string[] | undefined> {
  const config = options.config ?? envConfig();
  if (!config) return undefined;
  const response = await send(
    { method: "POST", path: `/${config.index}/_search`, body: JSON.stringify(buildStudentSearchQuery(query, level)) },
    options,
  );
  if (!response || response.status !== 200 || !isRecord(response.body) || !isRecord(response.body.hits)) return undefined;
  const hits = response.body.hits.hits;
  if (!Array.isArray(hits)) return undefined;
  const ids: string[] = [];
  for (const hit of hits) {
    if (!isRecord(hit) || typeof hit._id !== "string" || !hit._id) return undefined;
    if (hit._score !== null && hit._score !== undefined && typeof hit._score !== "number") return undefined;
    if (!ids.includes(hit._id)) ids.push(hit._id);
  }
  return ids;
}

/** Search real profiles through Elasticsearch: sync the blind
 *  documents PostgreSQL just returned, ask Elasticsearch for the
 *  ranking, then hydrate ids back to those same profiles in ranked
 *  order. Ids PostgreSQL did not return (revoked, expired, stale)
 *  are dropped, and the level filter is re-checked here so the
 *  result is correct even if the index is behind. Undefined means
 *  "Elasticsearch did not answer — use the in-process search". */
export async function searchRealProfilesElastic<T extends FindProfile>(
  profiles: readonly T[],
  query: string,
  level: string,
  options: ElasticsearchOptions = {},
): Promise<T[] | undefined> {
  if (profiles.length === 0) return undefined;
  if (!(await indexStudentProfiles(profiles, options))) return undefined;
  const ids = await searchStudentIds(query, level, options);
  if (ids === undefined) return undefined;
  const byId = new Map(profiles.map((p) => [p.credentialId, p]));
  const out: T[] = [];
  for (const id of ids) {
    const profile = byId.get(id);
    if (profile && (!isEvidenceLevel(level) || profile.level === level)) out.push(profile);
  }
  return out;
}
