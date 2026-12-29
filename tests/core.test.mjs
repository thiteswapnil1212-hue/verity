import assert from "node:assert/strict";
import test from "node:test";

import { SYNTHETIC_PERSONAS } from "../lib/data.ts";
import { calculateMetrics } from "../lib/metrics.ts";
import { assessIntegrity } from "../lib/integrity.ts";
import {
  createChallengeAttemptStore,
  evaluateChallengeAttempt,
  issueChallengeAttempt,
} from "../lib/challenge.ts";
import {
  credentialSummary,
  discloseIdentity,
  issueCredential,
  verifyCredential,
} from "../lib/credential.ts";

function integrityRecords(persona) {
  return persona.records.map((record, index) => ({
    id: `${persona.id}-${index}`,
    date: record.date,
    hours: record.hours,
    tasks: record.tasks,
    difficulty: record.difficulty,
    errors: record.errors,
    fixTimeMinutes: record.fixTimeMinutes,
    witnessStatus: record.witnessRecord.status,
  }));
}

test("normal and scripted records produce six typed parameters and a compression signal", () => {
  const genuine = SYNTHETIC_PERSONAS.find((persona) => persona.label === "genuine");
  const scripted = SYNTHETIC_PERSONAS.find((persona) => persona.label === "scripted");
  assert.ok(genuine);
  assert.ok(scripted);

  const metrics = calculateMetrics({ skillId: "sample-skill", records: genuine.records, asOf: "2026-12-30T00:00:00.000Z" });
  assert.equal(metrics.skillEvidence.parameters.length, 6);
  assert.ok(metrics.skillEvidence.aggregateScore !== null && metrics.skillEvidence.aggregateScore > 0);
  assert.ok(metrics.evidenceConfidence.score >= 0 && metrics.evidenceConfidence.score <= 1);
  assert.ok(metrics.skillEvidence.parameters
    .filter((parameter) => parameter.parameter !== "live_challenge")
    .every((parameter) => parameter.evidenceReferences.length > 0));

  const integrity = assessIntegrity({ records: integrityRecords(scripted) });
  assert.ok(integrity.reasonCodes.includes("activity_pattern_compression"));
  assert.equal(integrity.requiresHumanReview, true);
});

test("padded activity is flagged for review, not classified as confirmed fraud", () => {
  const padded = SYNTHETIC_PERSONAS.find((persona) => persona.label === "padded");
  assert.ok(padded);
  const result = assessIntegrity({ records: integrityRecords(padded) });
  assert.ok(result.reasonCodes.includes("hours_without_corresponding_work"));
  assert.equal(result.requiresHumanReview, true);
  assert.ok(!("fraudConfirmed" in result));
});

test("irregular genuine activity does not reduce skill evidence through consistency or recency", () => {
  const irregular = SYNTHETIC_PERSONAS.find((persona) => persona.label === "irregular_genuine");
  assert.ok(irregular);
  const engaged = irregular.records.filter((record) => record.tasks > 0 || record.errors > 0);
  const withIdleDays = calculateMetrics({ skillId: "sample-skill", records: irregular.records, asOf: "2026-12-30T00:00:00.000Z" });
  const withoutIdleDays = calculateMetrics({ skillId: "sample-skill", records: engaged, asOf: "2026-12-30T00:00:00.000Z" });
  assert.equal(withIdleDays.skillEvidence.aggregateScore, withoutIdleDays.skillEvidence.aggregateScore);
  assert.equal(withIdleDays.skillEvidence.parameters.find((item) => item.parameter === "consistency")?.contributesToSkillEvidence, false);
  assert.equal(withIdleDays.skillEvidence.parameters.find((item) => item.parameter === "recency")?.contributesToSkillEvidence, false);
  const stale = engaged.map((record, index) => ({
    ...record,
    date: new Date(Date.parse(`${record.date}T00:00:00.000Z`) - 180 * 86_400_000).toISOString().slice(0, 10),
    witnessRecord: { ...record.witnessRecord },
  }));
  const staleMetrics = calculateMetrics({ skillId: "sample-skill", records: stale, asOf: "2026-12-30T00:00:00.000Z" });
  assert.equal(staleMetrics.skillEvidence.aggregateScore, withoutIdleDays.skillEvidence.aggregateScore);
  assert.ok(staleMetrics.evidenceConfidence.score < withoutIdleDays.evidenceConfidence.score);
});

test("edited and cross-source conflicting records return separate review indicators", () => {
  const edited = integrityRecords(SYNTHETIC_PERSONAS[0]);
  edited[0].edited = true;
  const conflicting = integrityRecords(SYNTHETIC_PERSONAS[0]);
  conflicting[1].witnessStatus = "mismatch";
  const editedResult = assessIntegrity({ records: edited });
  const conflictResult = assessIntegrity({ records: conflicting });
  assert.ok(editedResult.reasonCodes.includes("record_edit_metadata"));
  assert.ok(conflictResult.reasonCodes.includes("cross_source_mismatch"));
  assert.equal(editedResult.requiresHumanReview, true);
  assert.equal(conflictResult.requiresHumanReview, true);
});

test("ambiguous absence of records routes to human review", () => {
  const result = assessIntegrity({ records: [] });
  assert.equal(result.risk, "unknown");
  assert.equal(result.requiresHumanReview, true);
});

test("challenge scoring is bounded, deterministic, single-use, and expires", async () => {
  const store = createChallengeAttemptStore();
  const now = new Date("2026-12-30T10:00:00.000Z");
  const issued = await issueChallengeAttempt(store, "subject-pseudo", now, 60_000);
  const evaluated = await evaluateChallengeAttempt(store, issued.token, {
    operation: "sum_values_above_threshold",
    threshold: 0,
    explanation: "Sum positive values; empty input gives zero, negative values are ignored.",
  }, new Date(now.getTime() + 1));
  assert.equal(evaluated.result.score, 1);
  await assert.rejects(() => evaluateChallengeAttempt(store, issued.token, {
    operation: "sum_values_above_threshold",
    threshold: 0,
    explanation: "retry",
  }, new Date(now.getTime() + 2)));

  const expiring = await issueChallengeAttempt(store, "subject-pseudo", now, 1);
  await assert.rejects(() => evaluateChallengeAttempt(store, expiring.token, {
    operation: "sum_values_above_threshold",
    threshold: 0,
    explanation: "expired attempt",
  }, new Date(now.getTime() + 2)));
});

test("credential tampering fails verification and identity stays hidden without a valid grant", async () => {
  process.env.VERITY_SIGNING_SECRET = "test-only-secret-value-with-more-than-32-chars";
  const credential = await issueCredential({
    issuer: "verity-test",
    pseudonymousSubject: "subject-pseudo",
    skill: "sample-skill",
    evidencePeriod: { start: "2026-11-01", end: "2026-11-30" },
    confidence: { score: 0.8, band: "high", factors: ["test-fixture"] },
    integrityStatus: "low",
    expiresAt: "2027-01-30T00:00:00.000Z",
  });
  const now = new Date("2026-12-30T00:00:00.000Z");
  assert.deepEqual(await verifyCredential(credential, now), { valid: true, reason: "valid" });

  const expired = await issueCredential({
    issuer: credential.issuer,
    pseudonymousSubject: credential.pseudonymousSubject,
    skill: credential.skill,
    evidencePeriod: credential.evidencePeriod,
    confidence: credential.confidence,
    integrityStatus: credential.integrityStatus,
    issuedAt: "2026-12-01T00:00:00.000Z",
    expiresAt: "2026-12-29T00:00:00.000Z",
  });
  assert.deepEqual(await verifyCredential(expired, now), { valid: false, reason: "expired" });

  const tampered = { ...credential, skill: "changed-skill" };
  assert.deepEqual(await verifyCredential(tampered, now), { valid: false, reason: "signature_mismatch" });
  assert.deepEqual(await verifyCredential(credential, now, "revoked"), { valid: false, reason: "revoked" });

  const identity = { pseudonymousSubject: "subject-pseudo", displayName: "Test Person" };
  const hidden = await discloseIdentity(identity, credential, "verifier-a", () => undefined, now);
  assert.equal(hidden, undefined);
  const grant = {
    pseudonymousSubject: "subject-pseudo",
    verifierId: "verifier-a",
    expiresAt: "2027-01-01T00:00:00.000Z",
    revokedAt: null,
  };
  assert.deepEqual(await discloseIdentity(identity, credential, "verifier-a", () => grant, now), identity);
  assert.equal(credentialSummary(credential, "en").doesNotProve.length > 0, true);
  assert.equal(credentialSummary(credential, "hi").language, "hi");
});
