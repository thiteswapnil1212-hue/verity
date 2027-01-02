import test from "node:test";
import assert from "node:assert/strict";
process.env.VERITY_SIGNING_SECRET ||= "test-signing-secret";
const { mapGitHubEvents, gitHubHeaders } = await import("../lib/github.ts");
const { assessIntegrity } = await import("../lib/integrity.ts");

test("public GitHub events map to 90 daily records without the username", () => {
  const asOf = new Date("2027-01-01T12:00:00.000Z");
  const result = mapGitHubEvents([
    { type: "PushEvent", created_at: "2027-01-01T10:00:00Z", repo: { name: "someone/project" }, payload: { size: 3 } },
    { type: "PullRequestEvent", created_at: "2026-12-31T10:00:00Z", repo: { name: "someone/other" }, payload: { action: "opened" } },
    { type: "WatchEvent", created_at: "2027-01-01T11:00:00Z", payload: {} },
    { type: "PushEvent", created_at: "2026-09-01T10:00:00Z", payload: { size: 9 } },
  ], "TypeScript programming", asOf);
  assert.equal(result.records.length, 90);
  assert.equal(result.activeDays, 2);
  assert.equal(result.totalTasks, 5);
  assert.equal(result.records.at(-1).tasks, 3);
  assert.ok(result.records.every((r) => r.hours === 0 && r.witnessRecord.reference === "github-public"));
  assert.ok(!JSON.stringify(result).includes("someone"));
});

test("sparse GitHub history is thin evidence, not a machine pattern", () => {
  const asOf = new Date("2027-01-01T12:00:00.000Z");
  const { records, activeDays } = mapGitHubEvents([
    { type: "PushEvent", created_at: "2026-12-20T10:00:00Z", repo: { name: "someone/a" }, payload: { size: 4 } },
    { type: "PushEvent", created_at: "2026-12-27T10:00:00Z", repo: { name: "someone/a" }, payload: { size: 4 } },
    { type: "PushEvent", created_at: "2027-01-01T10:00:00Z", repo: { name: "someone/a" }, payload: { size: 4 } },
  ], "TypeScript programming", asOf);
  assert.equal(activeDays, 3);
  const integrity = assessIntegrity({ records: records.map((r, i) => ({ ...r, id: `gh-${i}`, witnessStatus: r.witnessRecord.status })) });
  assert.deepEqual(integrity.reasonCodes, []);
  assert.equal(integrity.requiresHumanReview, false);
  assert.equal(integrity.risk, "low");
});

test("heavy GitHub days keep real counts, not a capped same pattern", () => {
  const asOf = new Date("2027-01-01T12:00:00.000Z");
  // Five heavy genuine days, each above the old 30-task daily cap with a
  // different real total. Capping made all five read exactly 30, and the
  // identical signatures were flagged as a scripted pattern.
  const sizes = [31, 45, 38, 52, 41];
  const dates = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"];
  const { records, activeDays } = mapGitHubEvents(sizes.map((size, i) => ({
    type: "PushEvent",
    created_at: `${dates[i]}T10:00:00Z`,
    repo: { name: "someone/a" },
    payload: { size },
  })), "TypeScript programming", asOf);
  assert.equal(activeDays, 5);
  assert.deepEqual(records.filter((r) => r.tasks > 0).map((r) => r.tasks), sizes);
  const integrity = assessIntegrity({ records: records.map((r, i) => ({ ...r, id: `gh-${i}`, witnessStatus: r.witnessRecord.status })) });
  assert.deepEqual(integrity.reasonCodes, []);
  assert.equal(integrity.requiresHumanReview, false);
  assert.equal(integrity.risk, "low");
});

test("GitHub record source keeps only the last 90 days", () => {
  const asOf = new Date("2027-01-01T12:00:00.000Z");
  const result = mapGitHubEvents([
    { type: "PushEvent", created_at: "2026-09-01T10:00:00Z", payload: { size: 9 } },
  ], "TypeScript programming", asOf);
  assert.equal(result.records.length, 90);
  assert.equal(result.activeDays, 0);
  assert.equal(result.totalTasks, 0);
});

test("optional GitHub token is sent only when configured", () => {
  assert.equal(gitHubHeaders("test-token").authorization, "Bearer test-token");
  assert.equal(gitHubHeaders("  test-token  ").authorization, "Bearer test-token");
  assert.equal("authorization" in gitHubHeaders(""), false);
  assert.equal("authorization" in gitHubHeaders("   "), false);
});

test("12 work parameters carry evidence and reasons, no repo names", async () => {
  const { mapGitHubDetail } = await import("../lib/github.ts");
  const { calculateWorkParameters, scoreReasons } = await import("../lib/parameters.ts");
  const asOf = new Date("2027-01-01T12:00:00.000Z");
  const { records } = mapGitHubEvents([
    { type: "PushEvent", created_at: "2026-12-30T10:00:00Z", repo: { name: "someone/secret-repo" }, payload: { size: 5 } },
    { type: "PushEvent", created_at: "2027-01-01T18:00:00Z", repo: { name: "someone/secret-repo" }, payload: { size: 3 } },
  ], "TypeScript programming", asOf);
  const detail = mapGitHubDetail({
    events: [], records,
    repos: [{ name: "secret-repo", language: "TypeScript", fork: false, pushedAt: "2027-01-01", hasReadme: true, hasTests: false, checked: true }],
    commits: [{ message: "fix login crash when token expires", date: "2027-01-01" }, { message: "update", date: "2026-12-30" }],
    externalPrs: 1,
  });
  const params = calculateWorkParameters(records, detail);
  assert.equal(params.length, 12);
  assert.ok(params.every((p) => p.score >= 0 && p.score <= 1 && p.evidence.length > 5 && p.reason.length > 5));
  assert.ok(!JSON.stringify(params).includes("secret-repo"));
  const reasons = scoreReasons(params, 2, 0.85);
  assert.ok(reasons[0].includes("only 2 active days"));
});

test("viva rubric rewards substance and project detail", async () => {
  const { deterministicVivaScore } = await import("../lib/viva.ts");
  const seeds = { project: "verity", language: "TypeScript", recentWork: ["fix login crash"] };
  const strong = deterministicVivaScore([
    { question: "q", answer: "Verity checks GitHub work because recruiters cannot trust a resume. When a user shares a card, the data is verified and the name stays hidden until the student approves it for the user." },
  ], seeds);
  const weak = deterministicVivaScore([{ question: "q", answer: "good project" }], seeds);
  assert.ok(strong > 0.7, `strong=${strong}`);
  assert.ok(weak < 0.3, `weak=${weak}`);
});

test("card parameters are sealed: editing one breaks verification", async () => {
  process.env.VERITY_SIGNING_SECRET = "test-signing-secret-at-least-32-chars-long";
  const { issueCredential, verifyCredential } = await import("../lib/credential.ts");
  const card = await issueCredential({
    issuer: "Verity", pseudonymousSubject: "s1", skill: "TypeScript programming",
    evidencePeriod: { start: "2026-10-04", end: "2027-01-01" }, workScore: 0.78,
    confidence: { score: 0.85, band: "high", factors: ["server_computed"] },
    integrityStatus: "low", expiresAt: "2028-01-01T00:00:00.000Z",
    parameters: [{ label: "Steady work", score: 0.4, evidence: "5 active days in 90.", reason: "Thin record." }],
    scoreReasons: ["Trust is 85% because only 5 active days were visible."],
  });
  assert.equal((await verifyCredential(card, new Date())).valid, true);
  const edited = { ...card, parameters: [{ ...card.parameters[0], score: 0.99 }] };
  assert.equal((await verifyCredential(edited, new Date())).valid, false);
});

test("RAG chunks, embeds and retrieves cited evidence; summary hides repo names", async () => {
  delete process.env.GEMINI_API_KEY;
  const { buildRagIndex, buildRagPacks, retrieveEvidence, evidencePackText, ragSummary } = await import("../lib/rag.ts");
  const docs = [
    { id: "readme:secret-repo", kind: "readme", repo: "secret-repo", path: "README", title: "secret-repo README",
      text: "Verity checks real student work. Recruiters see evidence first and the name stays hidden until the student reveals it. ".repeat(6) },
    { id: "code:secret-repo:lib/auth.ts", kind: "code", repo: "secret-repo", path: "lib/auth.ts", title: "lib/auth.ts",
      text: "export function verifySession(token) { if (!token) throw new Error('missing session'); return hashToken(token); } // session expiry bug fixed here ".repeat(4) },
    { id: "commits:secret-repo", kind: "commit", repo: "secret-repo", title: "Recent commits",
      text: "fix login crash when token expires\n---\nadd blind recruiter search with name hidden\n---\n".repeat(3) },
  ];
  const index = await buildRagIndex(docs);
  assert.equal(index.embeddingSource, "hashing"); // no key in test: honest fallback
  assert.ok(index.chunks.length >= 3);
  assert.ok(index.chunks.every((c) => c.embedding.length === 256));
  const hits = await retrieveEvidence(index, "session token expiry bug fix login crash", 3);
  assert.ok(hits.length > 0);
  assert.ok(hits[0].excerpt.toLowerCase().includes("token"));
  assert.equal(hits[0].citation, "E1");
  const pack = evidencePackText(hits);
  assert.ok(pack.includes("[E1]"));
  assert.ok(evidencePackText([]).includes("NOT OBSERVED"));
  const summary = ragSummary(index);
  assert.ok(!JSON.stringify(summary).includes("secret-repo"), "recruiter summary must hide repo names");
  assert.ok(summary.kindsNotObserved.includes("pull_request"));
  const packs = await buildRagPacks(index);
  assert.equal(packs.stagePacks.length, 5);
  assert.ok(packs.agentPack.includes("[E1]"));
});

test("RAG code-path ranking prefers logic and tests, skips junk", async () => {
  const { rankCodePaths } = await import("../lib/github.ts");
  const ranked = rankCodePaths([
    { path: "package-lock.json", size: 50000 },
    { path: "node_modules/x/index.js", size: 5000 },
    { path: "lib/agents.ts", size: 4000 },
    { path: "tests/core.test.mjs", size: 3000 },
    { path: "app/page.tsx", size: 9000 },
    { path: "README.md", size: 2000 },
  ]);
  assert.equal(ranked[0], "lib/agents.ts");
  assert.ok(!ranked.some((p) => p.includes("node_modules") || p.includes("lock")));
});

test("thin record reads thin: completeness, growth and PR wording stay consistent", async () => {
  const { mapGitHubDetail } = await import("../lib/github.ts");
  const { calculateWorkParameters } = await import("../lib/parameters.ts");
  const { calculateMetrics } = await import("../lib/metrics.ts");
  const asOf = new Date("2027-01-02T12:00:00.000Z");
  const { records } = mapGitHubEvents([0, 1, 2, 3].map((d) => ({
    type: "PushEvent", created_at: `2026-12-${29 + d}T10:00:00Z`, payload: { size: 5 },
  })), "TypeScript programming", asOf);
  // 90-day window, 4 active days: completeness must not read near-full.
  const metrics = calculateMetrics({ skillId: "ts", records, asOf: asOf.toISOString() });
  assert.ok(metrics.evidenceConfidence.score < 0.55, `completeness=${metrics.evidenceConfidence.score}`);
  const detail = mapGitHubDetail({ events: [], records, repos: [], commits: [], externalPrs: 30 });
  const params = calculateWorkParameters(records, detail);
  const byId = Object.fromEntries(params.map((p) => [p.id, p]));
  assert.ok(byId.growth.score <= 0.6, "a few recent days is not strong growth");
  assert.ok(!byId.consistency.evidence.includes("longest gap 0"), byId.consistency.evidence);
  assert.ok(byId.outside_work.evidence.includes("first 30"), byId.outside_work.evidence);
  assert.ok(!byId.outside_work.reason.includes("accepted"), byId.outside_work.reason);
  assert.equal(byId.error_correction.score, byId.fix_speed.score);
});
