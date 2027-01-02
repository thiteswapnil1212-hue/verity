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
    id: "v1", subject: "student-demo", personaId: "sample-a",
    displayName: "Synthetic genuine persona", outcome: "human_review",
    reasons: [], evidenceReferences: [], trace: [],
  }), false);
  assert.equal(await db.findCredential("missing"), undefined);
  assert.equal(await db.findGrantDisplayName("subject", "verifier"), undefined);
  assert.equal(await db.listOpenReviewCases(), undefined);
  assert.equal(await db.grantRevoked("subject", "verifier"), undefined);
  assert.equal(await db.saveRagChunks("v1", [{ id: "d#0", docId: "d", kind: "code", repo: "r", title: "t", text: "x".repeat(30), embedding: [0.1] }], "hashing"), false);
  assert.equal(await db.deleteRagChunks("v1"), false);
  assert.equal(await db.recordReviewDecision("v1", "continue_review"), false);
});

const auth = await import("../lib/auth.ts");
test("passwords are hashed and verified, never stored plain", () => {
  const stored = auth.hashPassword("correct horse battery");
  assert.ok(stored.startsWith("scrypt:"));
  assert.ok(!stored.includes("correct horse"));
  assert.equal(auth.verifyPassword("correct horse battery", stored), true);
  assert.equal(auth.verifyPassword("wrong password", stored), false);
});
