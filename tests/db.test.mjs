import assert from "node:assert/strict";
import test from "node:test";

// No DATABASE_URL in the test environment: every helper must report the
// honest fallback (false/undefined) instead of throwing, so the signed
// stateless-token flow keeps working before the database is connected.
delete process.env.DATABASE_URL;

const db = await import("../lib/db.ts");

test("database helpers fall back honestly without DATABASE_URL", async () => {
  assert.equal(db.isDatabaseConfigured(), false);
  assert.deepEqual(await db.databaseStatus(), { configured: false, reachable: false });
  assert.equal(await db.ensureSchema(), false);
  assert.equal(await db.recordAudit("student-demo", "test", "subject"), false);
  assert.equal(await db.recordVerification({
    id: "v1", subject: "student-demo", personaId: "persona-genuine",
    displayName: "Synthetic genuine persona", outcome: "human_review",
    reasons: [], evidenceReferences: [], trace: [],
  }), false);
  assert.equal(await db.findCredential("missing"), undefined);
  assert.equal(await db.findGrantDisplayName("subject", "verifier"), undefined);
  assert.equal(await db.listOpenReviewCases(), undefined);
  assert.equal(await db.recordReviewDecision("v1", "continue_review"), false);
});
