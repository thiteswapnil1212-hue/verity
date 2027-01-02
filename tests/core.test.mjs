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
import { LlmUnavailableSchema, EvidenceAgentOutputSchema } from "../lib/contracts.ts";
import { invokeValidated, runWithFallback, MODEL_CHAIN } from "../lib/llm.ts";
import { runVerification } from "../lib/graph.ts";
import { Command } from "@langchain/langgraph";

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
    edited: record.edited,
    revisionCount: record.revisionCount,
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
    issuedAt: "2026-12-01T00:00:00.000Z",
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

test("invalid structured LLM output fails honestly without retrying the same model", async () => {
  let calls = 0;
  const failed = await invokeValidated(EvidenceAgentOutputSchema, async () => {
    calls += 1;
    return { recommendation: "made-up" };
  });
  assert.equal(calls, 1); // the next model in the chain gets the chance, not a retry
  assert.equal(LlmUnavailableSchema.parse(failed).reason, "invalid_output");
});

test("Groq success returns the provider and validated shared schema", async () => {
  const result = await runWithFallback(EvidenceAgentOutputSchema, [{ provider: "groq", invoke: async () => ({
    recommendation: "proceed", reasonCodes: ["enough"], evidenceReferences: ["ev-1"], missingSources: [], rationale: "Evidence is sufficient.",
  }) }]);
  assert.equal(result.status, "available");
  assert.equal(result.provider, "groq");
  assert.equal(result.value.recommendation, "proceed");
});

test("Groq failure falls back once to Gemini and returns Gemini provider", async () => {
  let groqCalls = 0;
  let geminiCalls = 0;
  const result = await runWithFallback(EvidenceAgentOutputSchema, [
    { provider: "groq", invoke: async () => { groqCalls += 1; throw new Error("rate limited"); } },
    { provider: "gemini", invoke: async () => { geminiCalls += 1; return { recommendation: "proceed", reasonCodes: ["ok"], evidenceReferences: ["ev-2"], missingSources: [], rationale: "Validated by fallback." }; } },
  ]);
  assert.equal(groqCalls, 1); // provider errors are not retried: quota is precious
  assert.equal(geminiCalls, 1);
  assert.equal(result.status, "available");
  assert.equal(result.provider, "gemini");
});

test("fallback chain walks every model once before giving up", async () => {
  const calls = [];
  const adapters = MODEL_CHAIN.map((slot) => ({
    ...slot,
    invoke: async () => { calls.push(slot.model); throw new Error("quota exhausted"); },
  }));
  const result = await runWithFallback(EvidenceAgentOutputSchema, adapters);
  assert.equal(result.status, "unavailable");
  assert.deepEqual(calls, MODEL_CHAIN.map((slot) => slot.model));
  assert.deepEqual(result.modelsAttempted, MODEL_CHAIN.map((slot) => slot.model));
  assert.equal(new Set(calls).size, calls.length); // no model is ever retried
});

test("a late model in the chain can still answer after earlier quotas fail", async () => {
  const adapters = MODEL_CHAIN.map((slot, index) => ({
    ...slot,
    invoke: async () => {
      if (index < MODEL_CHAIN.length - 1) throw new Error("rate limited");
      return { recommendation: "proceed", reasonCodes: ["ok"], evidenceReferences: ["ev-9"], missingSources: [], rationale: "Last model answered." };
    },
  }));
  const result = await runWithFallback(EvidenceAgentOutputSchema, adapters);
  assert.equal(result.status, "available");
  assert.equal(result.model, MODEL_CHAIN.at(-1).model);
  assert.equal(result.provider, MODEL_CHAIN.at(-1).provider);
});

test("both providers unavailable returns an explicit unavailable state", async () => {
  const result = await runWithFallback(EvidenceAgentOutputSchema, [
    { provider: "groq", invoke: async () => { throw new Error("offline"); } },
    { provider: "gemini", invoke: async () => { throw new Error("offline"); } },
  ]);
  assert.equal(LlmUnavailableSchema.parse(result).status, "unavailable");
  assert.deepEqual(result.providersAttempted, ["groq", "gemini"]);
});

test("missing provider key routes the graph to human review honestly", async () => {
  delete process.env.OPENAI_API_KEY;
  const result = await runVerification({
    verificationId: "test-run",
    sources: [], records: [], integrityRecords: [], requiredSourceKinds: ["activity_record"],
    evidenceScore: 0, evidenceConfidence: 0, explanation: "",
  }, "thread-test-run");
  assert.equal(result.outcome, "human_review");
  assert.equal(result.llmUnavailable, true);
});

function testAgents(records, assessmentRecommendation = "pass") {
  return {
    evidence: async () => ({ status: "available", provider: "groq", value: { recommendation: "proceed", reasonCodes: ["sources_sufficient"], evidenceReferences: ["source-1"], missingSources: [], rationale: "test supplied evidence" } }),
    integrity: async () => {
      const integrity = assessIntegrity({ records });
      return { status: "available", provider: "groq", value: { recommendation: integrity.risk === "moderate" || integrity.risk === "high" || integrity.risk === "unknown" ? "human_review" : "clear", reasonCodes: integrity.reasonCodes, evidenceReferences: integrity.evidenceReferences, rationale: "deterministic integrity review", integrity } };
    },
    assessment: async () => ({ status: "available", provider: "groq", value: { recommendation: assessmentRecommendation, reasonCodes: ["rubric_checked"], evidenceReferences: ["challenge-1"], rationale: "test rubric result", challengeDifficulty: "standard", explanationScore: 1 } }),
  };
}

function graphInput(persona, confidence = 0.9) {
  const integrity = integrityRecords(persona);
  return { verificationId: persona.id, sources: [{ id: "source-1", kind: "activity_record", origin: "synthetic fixture", observedAt: "2026-12-30T00:00:00.000Z", recordIds: integrity.map((record) => record.id), synthetic: true }], records: persona.records, integrityRecords: integrity, requiredSourceKinds: ["activity_record"], evidenceScore: 0.8, evidenceConfidence: confidence, challengeScore: 0.95, explanation: "positive zero empty negative" };
}

test("persona routes: genuine challenge then issue; scripted review; irregular with limitations", async () => {
  const genuine = SYNTHETIC_PERSONAS.find((persona) => persona.label === "genuine");
  const scripted = SYNTHETIC_PERSONAS.find((persona) => persona.label === "scripted");
  const irregular = SYNTHETIC_PERSONAS.find((persona) => persona.label === "irregular_genuine");
  assert.ok(genuine && scripted && irregular);
  const genuineRun = await runVerification(graphInput(genuine), "route-genuine", testAgents(integrityRecords(genuine)));
  assert.equal(genuineRun.outcome, "issue");
  assert.deepEqual(genuineRun.trace.map((entry) => entry.event), ["evidence_recommendation", "integrity_recommendation", "challenge_evaluated", "assessment_recommendation"]);
  const scriptedRun = await runVerification(graphInput(scripted), "route-scripted", testAgents(integrityRecords(scripted)));
  assert.equal(scriptedRun.outcome, "human_review");
  const irregularRun = await runVerification(graphInput(irregular, 0.5), "route-irregular", testAgents(integrityRecords(irregular)));
  assert.equal(irregularRun.outcome, "issue_with_limitations");
  assert.equal(irregularRun.evidenceScore, 0.8);
});

test("evidence and challenge retry limits terminate further attempts", async () => {
  const genuine = SYNTHETIC_PERSONAS.find((persona) => persona.label === "genuine");
  assert.ok(genuine);
  let evidenceCalls = 0;
  const retryEvidence = testAgents(integrityRecords(genuine));
  retryEvidence.evidence = async () => { evidenceCalls += 1; return { status: "available", provider: "groq", value: { recommendation: "collect_more", reasonCodes: ["missing"], evidenceReferences: [], missingSources: ["witness_record"], rationale: "missing witness" } }; };
  const insufficient = await runVerification({ ...graphInput(genuine), requiredSourceKinds: ["activity_record", "witness_record"] }, "retry-evidence", retryEvidence);
  assert.equal(evidenceCalls, 1); // second pass is deterministic, no repeat LLM call
  assert.equal(insufficient.outcome, "insufficient_evidence");

  let assessmentCalls = 0;
  const retryChallenge = testAgents(integrityRecords(genuine));
  retryChallenge.assessment = async () => { assessmentCalls += 1; return { status: "available", provider: "groq", value: { recommendation: "retry_different_task", reasonCodes: ["retry"], evidenceReferences: ["challenge"], rationale: "retry once", challengeDifficulty: "standard", explanationScore: 0.5 } }; };
  const retryGraph = (await import("../lib/graph.ts")).createVerificationGraph(retryChallenge);
  const retryConfig = { configurable: { thread_id: "retry-challenge" } };
  const pausedRetry = await retryGraph.invoke({ ...graphInput(genuine), verification: { status: "queued", phase: "intake", updatedAt: "2026-12-30T00:00:00.000Z" }, evidenceAttempts: 0, challengeRetries: 0, outcome: null, trace: [], missingSources: [], integrityRisk: "unknown", integrityRequiresReview: false, llmUnavailable: false, challengeCompleted: false }, retryConfig);
  assert.equal(pausedRetry.__interrupt__[0].value.kind, "challenge_required");
  assert.equal(pausedRetry.outcome, null);
  const reviewed = await retryGraph.invoke(new Command({ resume: { score: 0.9, explanation: "lower upper inclusive empty" } }), retryConfig);
  assert.equal(assessmentCalls, 2);
  assert.equal(reviewed.challengeRetries, 1);
  assert.equal(reviewed.outcome, "human_review");
});

test("review interrupt resumes with a structured decision and terminates without rejection", async () => {
  const scripted = SYNTHETIC_PERSONAS.find((persona) => persona.label === "scripted");
  assert.ok(scripted);
  const graph = (await import("../lib/graph.ts")).createVerificationGraph(testAgents(integrityRecords(scripted)));
  const config = { configurable: { thread_id: "review-resume" } };
  const paused = await graph.invoke({ ...graphInput(scripted), verification: { status: "queued", phase: "intake", updatedAt: "2026-12-30T00:00:00.000Z" }, evidenceAttempts: 0, challengeRetries: 0, outcome: null, trace: [], missingSources: [], integrityRisk: "unknown", integrityRequiresReview: false, llmUnavailable: false, challengeCompleted: false }, config);
  assert.equal(paused.__interrupt__.length, 1);
  const resumed = await graph.invoke(new Command({ resume: "issue_with_limitations" }), config);
  assert.equal(resumed.outcome, "issue_with_limitations");
  assert.equal(resumed.trace.at(-1).actor, "human_reviewer");
  assert.ok(!["reject", "rejected", "auto_reject"].includes(resumed.outcome));
});

test("edited persona carries edit metadata and is flagged deterministically", () => {
  const edited = SYNTHETIC_PERSONAS.find((persona) => persona.label === "edited");
  assert.ok(edited);
  assert.ok(edited.records.some((record) => record.edited === true && record.revisionCount > 1));
  const result = assessIntegrity({ records: integrityRecords(edited) });
  assert.ok(result.reasonCodes.includes("record_edit_metadata"));
  assert.equal(result.requiresHumanReview, true);
});

test("deterministic integrity review overrides an LLM clear recommendation", async () => {
  const scripted = SYNTHETIC_PERSONAS.find((persona) => persona.label === "scripted");
  assert.ok(scripted);
  const agents = testAgents(integrityRecords(scripted));
  agents.integrity = async () => ({ status: "available", provider: "groq", value: { recommendation: "clear", reasonCodes: [], evidenceReferences: [], rationale: "looks fine", integrity: { risk: "low", indicators: [], reasonCodes: [], evidenceReferences: [], requiresHumanReview: false } } });
  const run = await runVerification(graphInput(scripted), "deterministic-override", agents);
  assert.equal(run.outcome, "human_review");
  assert.equal(run.integrityRequiresReview, true);
});

test("LLM timeout returns honest unavailable instead of hanging", async () => {
  const result = await invokeValidated(EvidenceAgentOutputSchema, () => new Promise(() => {}), 20);
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "timeout");
});

test("LLM unavailable falls back to deterministic routing honestly", async () => {
  const genuine = SYNTHETIC_PERSONAS.find((persona) => persona.label === "genuine");
  const scripted = SYNTHETIC_PERSONAS.find((persona) => persona.label === "scripted");
  assert.ok(genuine && scripted);
  const unavailable = async () => ({ status: "unavailable", reason: "timeout", retryCount: 0, providersAttempted: ["groq", "gemini"] });
  const agents = { evidence: unavailable, integrity: unavailable, assessment: unavailable };
  const genuineRun = await runVerification(graphInput(genuine), "fallback-genuine", agents);
  assert.equal(genuineRun.outcome, "issue");
  assert.equal(genuineRun.llmUnavailable, true);
  assert.ok(genuineRun.trace.every((entry) => entry.event !== "evidence_recommendation"));
  const scriptedRun = await runVerification(graphInput(scripted), "fallback-scripted", agents);
  assert.equal(scriptedRun.outcome, "human_review");
  assert.equal(scriptedRun.integrityRequiresReview, true);
});

test("low challenge score cannot issue even when the model says pass", async () => {
  const genuine = SYNTHETIC_PERSONAS.find((entry) => entry.label === "genuine");
  const graph = (await import("../lib/graph.ts")).createVerificationGraph(testAgents(integrityRecords(genuine), "pass"));
  const run = await graph.invoke({ ...graphInput(genuine), challengeScore: 0.2, verification: { status: "queued", phase: "intake", updatedAt: new Date().toISOString() }, evidenceAttempts: 0, challengeRetries: 1, outcome: null, trace: [], missingSources: [], integrityRisk: "unknown", integrityRequiresReview: false, llmUnavailable: false, challengeCompleted: false }, { configurable: { thread_id: "low-score-gate" } });
  assert.notEqual(run.outcome, "issue");
  assert.notEqual(run.outcome, "issue_with_limitations");
});

test("LLM unavailable with a low viva score retries once before human review", async () => {
  const genuine = SYNTHETIC_PERSONAS.find((persona) => persona.label === "genuine");
  const unavailable = async () => ({ status: "unavailable", reason: "timeout", retryCount: 0, providersAttempted: ["groq", "gemini"] });
  const agents = { evidence: unavailable, integrity: unavailable, assessment: unavailable };
  const run = await runVerification({ ...graphInput(genuine), challengeScore: 0.6 }, "fallback-low-retry", agents);
  const interrupts = run.__interrupt__ ?? [];
  assert.ok(interrupts.some((item) => item.value?.kind === "challenge_required"), JSON.stringify(run.outcome));
  assert.notEqual(run.outcome, "human_review");
});

import { filterProfiles, levelForScore, sampleStudentProfiles, searchProfiles, strongestProbe, suggestedSkills } from "../lib/find-students.ts";

test("find students: level, strongest/probe and labelled samples", () => {
  assert.equal(levelForScore(0.86), "strong");
  assert.equal(levelForScore(0.7), "solid");
  assert.equal(levelForScore(0.55), "developing");
  assert.equal(levelForScore(0.4), "limited");
  assert.equal(levelForScore(null), "limited");
  const { strongest, probe } = strongestProbe([
    { label: "Steady work", score: 0.9 }, { label: "Recent work", score: 0.8 },
    { label: "Working with others", score: 0.3 }, { label: "Range of projects", score: 0.45 },
  ]);
  assert.deepEqual(strongest.map((p) => p.label), ["Steady work", "Recent work"]);
  assert.deepEqual(probe.map((p) => p.label), ["Working with others", "Range of projects"]);
  const samples = sampleStudentProfiles();
  assert.ok(samples.length >= 50, "at least 50 sample profiles so search shows real choice");
  assert.equal(new Set(samples.map((p) => p.credentialId)).size, samples.length, "sample ids unique");
  for (const level of ["strong", "solid", "developing", "limited"]) {
    assert.ok(samples.filter((p) => p.level === level).length >= 10, `samples at ${level} level`);
  }
  assert.ok(searchProfiles(samples, "ts", "").every((p) => p.skill.includes("TypeScript")), "synonym ts");
  assert.ok(searchProfiles(samples, "pythn", "").length >= 4, "small typo still finds Python");
  assert.ok(searchProfiles(samples, "ml", "").every((p) => p.skill.includes("Machine learning")), "synonym ml");
  assert.ok(searchProfiles(samples, "type", "").length >= 4, "prefix match");
  assert.ok(searchProfiles(samples, "", "").length >= 50, "empty search shows everyone");
  assert.ok(searchProfiles(samples, "typescript", "strong").every((p) => p.level === "strong"));
  assert.ok(samples.every((p) => p.sample === true), "every sample is labelled sample");
  assert.ok(samples.every((p) => !p.revealedName), "samples never carry a name");
  assert.ok(filterProfiles(samples, "typescript", "strong").every((p) => p.level === "strong"));
  assert.ok(filterProfiles(samples, "cobol", "").length === 0);
  assert.ok(suggestedSkills([], samples).includes("TypeScript"));
});
