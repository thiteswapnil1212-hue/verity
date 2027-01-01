import test from "node:test";
import assert from "node:assert/strict";
process.env.VERITY_SIGNING_SECRET ||= "test-signing-secret";
const { mapGitHubEvents } = await import("../lib/github.ts");

test("public GitHub events map to 30 daily records without the username", () => {
  const asOf = new Date("2027-01-01T12:00:00.000Z");
  const result = mapGitHubEvents([
    { type: "PushEvent", created_at: "2027-01-01T10:00:00Z", repo: { name: "someone/project" }, payload: { size: 3 } },
    { type: "PullRequestEvent", created_at: "2026-12-31T10:00:00Z", repo: { name: "someone/other" }, payload: { action: "opened" } },
    { type: "WatchEvent", created_at: "2027-01-01T11:00:00Z", payload: {} },
    { type: "PushEvent", created_at: "2026-11-01T10:00:00Z", payload: { size: 9 } },
  ], "TypeScript programming", asOf);
  assert.equal(result.records.length, 30);
  assert.equal(result.activeDays, 2);
  assert.equal(result.totalTasks, 5);
  assert.equal(result.records.at(-1).tasks, 3);
  assert.ok(result.records.every((r) => r.hours === 0 && r.witnessRecord.reference === "github-public"));
  assert.ok(!JSON.stringify(result).includes("someone"));
});
