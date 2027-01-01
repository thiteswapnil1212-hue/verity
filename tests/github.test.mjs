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
