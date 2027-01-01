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
