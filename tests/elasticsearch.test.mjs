import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

// Phase 4 Elasticsearch student search. No ELASTICSEARCH_URL here by
// default: Elasticsearch must report unavailable honestly so Find
// Students falls back to the in-process relevance search. A fake
// Elasticsearch over real HTTP below proves the wire protocol
// without a cluster.
delete process.env.ELASTICSEARCH_URL;
delete process.env.ELASTICSEARCH_API_KEY;
delete process.env.ELASTICSEARCH_USERNAME;
delete process.env.ELASTICSEARCH_PASSWORD;
delete process.env.ELASTICSEARCH_INDEX;

const es = await import("../lib/elasticsearch-search.ts");
const { sampleStudentProfiles, searchProfiles } = await import("../lib/find-students.ts");
const { GET: statusRoute } = await import("../app/api/status/route.ts");

const config = { baseUrl: "https://search.example.com:9200", index: "verity-students", apiKey: "test-key" };

function profile(id, skill, workScore, level, extra = {}) {
  return {
    credentialId: id,
    skill,
    workScore,
    confidence: 0.9,
    integrityStatus: "low",
    evidencePeriod: { start: "2026-10-01T00:00:00.000Z", end: "2026-12-30T00:00:00.000Z" },
    issuedAt: "2026-12-30T00:00:00.000Z",
    expiresAt: "2027-12-30T00:00:00.000Z",
    shortlisted: true,
    revealStatus: "approved",
    revealedName: "Secret Student Name",
    level,
    strongest: [{ label: "Steady work", score: 0.9 }],
    probe: [{ label: "Working with others", score: 0.4 }],
    ...extra,
  };
}

test("elasticsearch config parsing accepts env auth and rejects malformed config", () => {
  assert.deepEqual(es.parseElasticsearchConfig({ ELASTICSEARCH_URL: "https://search.example.com:9200/" }), {
    baseUrl: "https://search.example.com:9200",
    index: "verity-students",
  });
  assert.deepEqual(
    es.parseElasticsearchConfig({
      ELASTICSEARCH_URL: "http://localhost:9200",
      ELASTICSEARCH_INDEX: "verity-students-v2",
      ELASTICSEARCH_API_KEY: "k",
    }),
    { baseUrl: "http://localhost:9200", index: "verity-students-v2", apiKey: "k" },
  );
  assert.deepEqual(
    es.parseElasticsearchConfig({
      ELASTICSEARCH_URL: "https://search.example.com",
      ELASTICSEARCH_USERNAME: "elastic",
      ELASTICSEARCH_PASSWORD: "pw",
    }),
    { baseUrl: "https://search.example.com", index: "verity-students", username: "elastic", password: "pw" },
  );
  for (const env of [
    {},
    { ELASTICSEARCH_URL: "not a url" },
    { ELASTICSEARCH_URL: "ftp://search.example.com" },
    { ELASTICSEARCH_URL: "https://user:pw@search.example.com" }, // credentials never in the URL
    { ELASTICSEARCH_URL: "https://search.example.com", ELASTICSEARCH_INDEX: "Bad Index" },
    { ELASTICSEARCH_URL: "https://search.example.com", ELASTICSEARCH_INDEX: "_hidden" },
    { ELASTICSEARCH_URL: "https://search.example.com", ELASTICSEARCH_USERNAME: "elastic" }, // half a login
    {
      ELASTICSEARCH_URL: "https://search.example.com",
      ELASTICSEARCH_API_KEY: "k",
      ELASTICSEARCH_USERNAME: "elastic",
      ELASTICSEARCH_PASSWORD: "pw",
    },
  ]) {
    assert.equal(es.parseElasticsearchConfig(env), undefined, `expected undefined for ${JSON.stringify(env)}`);
  }
  assert.equal(es.isElasticsearchConfigured(), false);
  assert.equal(es.isValidIndexName("verity-students"), true);
  assert.equal(es.isValidIndexName("a..b"), false);
});

test("indexed document is a blind whitelist: no name, reveal state or shortlist", () => {
  const doc = es.studentSearchDocument(profile("cred-1", "TypeScript programming", 0.83, "strong"));
  assert.deepEqual(Object.keys(doc).sort(), [
    "credentialId", "expiresAt", "integrityStatus", "issuedAt", "level", "levelLabel",
    "probeLabels", "recordCompleteness", "skill", "strongestLabels", "workScore",
  ]);
  const serialized = JSON.stringify(doc);
  assert.ok(!serialized.includes("Secret Student Name"));
  assert.ok(!serialized.includes("revealedName"));
  assert.ok(!serialized.includes("shortlisted"));
  assert.ok(!serialized.includes("revealStatus"));
  // Strict mapping rejects unexpected fields at the cluster too.
  assert.equal(es.STUDENT_INDEX_MAPPING.mappings.dynamic, "strict");
  assert.equal(es.STUDENT_INDEX_MAPPING.mappings.properties.level.type, "keyword");
});

test("search query: synonyms, fuzzy typos, prefix, level filter, empty shows everyone", () => {
  const ts = JSON.stringify(es.buildStudentSearchQuery("ts", ""));
  assert.ok(ts.includes('"typescript"'), "ts expands like the in-process search");
  assert.ok(ts.includes('"fuzziness":"AUTO"'), "small typos tolerated");
  assert.ok(ts.includes("match_phrase_prefix"), "partial words match");
  assert.ok(ts.includes('"skill^3"'), "skill boosted over parameter labels");
  const ml = JSON.stringify(es.buildStudentSearchQuery("ml", "strong"));
  assert.ok(ml.includes('"machine"') && ml.includes('"learning"'), "ml expands to machine/learning like the fallback");
  assert.ok(ml.includes('"term":{"level":"strong"}'), "level is an exact filter");
  const empty = es.buildStudentSearchQuery("", "");
  assert.ok(JSON.stringify(empty).includes("match_all"));
  assert.deepEqual(empty.sort, [{ workScore: { order: "desc", missing: "_last" } }]);
  assert.equal(es.buildStudentSearchQuery("python", "", 9999).size, 50, "result size capped");
  assert.equal(es.buildStudentSearchQuery("python", "bogus-level").query.bool.filter.length, 0);
});

test("ranked ids hydrate in Elasticsearch order; stale ids and wrong level drop", async () => {
  es.resetElasticsearchStateForTests();
  const profiles = [
    profile("cred-ts", "TypeScript programming", 0.7, "solid"),
    profile("cred-py", "Python programming", 0.9, "strong"),
    profile("cred-ts-strong", "TypeScript programming", 0.85, "strong"),
  ];
  const seen = [];
  const transport = async (_config, request) => {
    seen.push(request);
    if (request.method === "PUT") return { status: 200, body: { acknowledged: true } };
    if (request.path.includes("_bulk")) return { status: 200, body: { errors: false, items: [] } };
    // Ranked best-first, with a stale revoked id and a duplicate.
    return {
      status: 200,
      body: { hits: { hits: [
        { _id: "cred-ts-strong", _score: 9 },
        { _id: "cred-revoked-stale", _score: 8 },
        { _id: "cred-ts", _score: 7 },
        { _id: "cred-ts", _score: 7 },
      ] } },
    };
  };
  const ranked = await es.searchRealProfilesElastic(profiles, "ts", "", { config, transport });
  assert.deepEqual(ranked.map((p) => p.credentialId), ["cred-ts-strong", "cred-ts"]);
  // Bulk body carries blind documents only.
  const bulk = seen.find((r) => r.path.includes("_bulk"));
  assert.ok(bulk.body.includes('"skill":"TypeScript programming"'));
  assert.ok(!bulk.body.includes("Secret Student Name"));
  assert.ok(bulk.path.includes("refresh=wait_for"));
  // Level re-checked at hydration even if the index returns more.
  const strongOnly = await es.searchRealProfilesElastic(profiles, "ts", "strong", { config, transport });
  assert.deepEqual(strongOnly.map((p) => p.credentialId), ["cred-ts-strong"]);
});

test("already-exists index is success; empty result is real, not a fallback", async () => {
  es.resetElasticsearchStateForTests();
  const transport = async (_config, request) => {
    if (request.method === "PUT") {
      return { status: 400, body: { error: { type: "resource_already_exists_exception" } } };
    }
    if (request.path.includes("_bulk")) return { status: 200, body: { errors: false, items: [] } };
    return { status: 200, body: { hits: { hits: [] } } };
  };
  const profiles = [profile("cred-1", "Go programming", 0.8, "strong")];
  assert.deepEqual(await es.searchRealProfilesElastic(profiles, "rust", "", { config, transport }), []);
});

test("unavailable Elasticsearch is undefined so the in-process search runs", async () => {
  const profiles = [profile("cred-1", "Python programming", 0.9, "strong")];
  // Not configured at all.
  es.resetElasticsearchStateForTests();
  assert.equal(await es.searchRealProfilesElastic(profiles, "python", ""), undefined);
  assert.equal(await es.searchRealProfilesElastic([], "python", "", { config }), undefined);
  // Transport throws, bulk reports per-document errors, search shape
  // is nonsense: every one is unavailable, never a partial ranking.
  for (const transport of [
    async () => { throw new Error("connection refused"); },
    async (_c, request) => request.method === "PUT"
      ? { status: 200, body: { acknowledged: true } }
      : { status: 200, body: { errors: true, items: [{ index: { error: { type: "strict_dynamic_mapping_exception" } } }] } },
    async (_c, request) => {
      if (request.method === "PUT") return { status: 200, body: { acknowledged: true } };
      if (request.path.includes("_bulk")) return { status: 200, body: { errors: false, items: [] } };
      return { status: 200, body: { hits: { hits: [{ _id: 42 }] } } };
    },
    async () => ({ status: 503, body: { error: "unavailable" } }),
  ]) {
    es.resetElasticsearchStateForTests();
    assert.equal(await es.searchRealProfilesElastic(profiles, "python", "", { config, transport }), undefined);
  }
  // The fallback itself still finds the student, typo included.
  assert.ok(searchProfiles(sampleStudentProfiles(), "pythn", "").length >= 4);
});

test("circuit breaker skips a dead cluster instead of timing out every search", async () => {
  es.resetElasticsearchStateForTests();
  let calls = 0;
  const transport = async () => { calls += 1; throw new Error("down"); };
  const profiles = [profile("cred-1", "Python programming", 0.9, "strong")];
  assert.equal(await es.searchRealProfilesElastic(profiles, "python", "", { config, transport }), undefined);
  assert.equal(await es.searchRealProfilesElastic(profiles, "python", "", { config, transport }), undefined);
  assert.equal(calls, 1, "second search inside the cooldown does not retry the cluster");
});

test("real HTTP round trip: auth header, bulk NDJSON and ranked search", async () => {
  es.resetElasticsearchStateForTests();
  const requests = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.setHeader("content-type", "application/json");
      if (req.method === "PUT") return res.end(JSON.stringify({ acknowledged: true }));
      if (req.url.includes("_bulk")) return res.end(JSON.stringify({ errors: false, items: [] }));
      return res.end(JSON.stringify({ hits: { hits: [{ _id: "cred-py", _score: 5 }] } }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address();
    const httpConfig = { baseUrl: `http://127.0.0.1:${port}`, index: "verity-students", apiKey: "wire-key" };
    const profiles = [
      profile("cred-ts", "TypeScript programming", 0.7, "solid"),
      profile("cred-py", "Python programming", 0.9, "strong"),
    ];
    const ranked = await es.searchRealProfilesElastic(profiles, "pythn", "", { config: httpConfig });
    assert.deepEqual(ranked.map((p) => p.credentialId), ["cred-py"]);
    assert.ok(requests.every((r) => r.auth === "ApiKey wire-key"), "API key sent, never in the URL");
    assert.ok(requests.every((r) => !r.url.includes("wire-key")));
    const bulk = requests.find((r) => r.url.includes("_bulk"));
    const lines = bulk.body.trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(lines.length, 4, "one action + one document per profile");
    assert.equal(lines[0].index._id, "cred-ts");
    assert.ok(!bulk.body.includes("Secret Student Name"));
    const search = requests.find((r) => r.url.includes("_search"));
    assert.ok(search.body.includes('"fuzziness":"AUTO"'));
  } finally {
    server.close();
  }
});

test("status reports elasticsearch configured honestly, without probing", async () => {
  const response = await statusRoute();
  const body = await response.json();
  assert.deepEqual(body.elasticsearch, { configured: false, availability: "not_probed" });
});
