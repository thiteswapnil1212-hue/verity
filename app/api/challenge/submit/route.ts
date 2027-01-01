import { apiState, auth, errorResponse, json, makeReviewCaseToken, rateLimit, readJson, tooMany } from "../../../../lib/api.ts";
import { ChallengeSubmitSchema } from "../../../../lib/api.ts";
import { CHALLENGE_VARIANT_IDS, evaluateChallengeAttempt, evaluateChallengeSubmission, visibleChallenge } from "../../../../lib/challenge.ts";
import { resumeVerification, runVerification } from "../../../../lib/graph.ts";
import { encodeCredentialToken, issueCredential, signStatelessToken, verifyStatelessToken } from "../../../../lib/credential.ts";
import { SYNTHETIC_PERSONAS } from "../../../../lib/data.ts";
import { calculateMetrics } from "../../../../lib/metrics.ts";
import { consumeTokenDb, recordAudit, recordCredential, recordReviewCase, recordVerification } from "../../../../lib/db.ts";
import { createHash } from "node:crypto";
import { accountFromRequest } from "../../../../lib/auth.ts";
export const maxDuration = 60;
type Resumer = typeof resumeVerification;
let resumer: Resumer = resumeVerification;
export function setVerificationResumerForTest(testResumer: Resumer): void { resumer = testResumer; }

type GitHubCarry = { skill: string; dailyTasks: number[]; dailyDifficulty: number[]; periodStart: string };
function githubCarry(payload: Record<string, unknown> | undefined): GitHubCarry | undefined {
  if (!payload || !Array.isArray(payload.dailyTasks) || typeof payload.skill !== "string" || typeof payload.periodStart !== "string") return undefined;
  return { skill: payload.skill, dailyTasks: payload.dailyTasks.map(Number), dailyDifficulty: Array.isArray(payload.dailyDifficulty) ? payload.dailyDifficulty.map(Number) : [], periodStart: payload.periodStart };
}
function githubRecords(carry: GitHubCarry) {
  const start = new Date(`${carry.periodStart}T00:00:00.000Z`);
  return carry.dailyTasks.map((tasks, i) => { const d = new Date(start); d.setUTCDate(start.getUTCDate() + i);
    return { date: d.toISOString().slice(0, 10), hours: 0, tasks, difficulty: carry.dailyDifficulty[i] ?? 2, errors: 0, fixTimeMinutes: 0, witnessRecord: { status: "confirmed" as const, reference: "github-public" } }; });
}
async function freshAssessment(verificationId: string, personaId: string, score: number, explanation: string, carry?: GitHubCarry) {
  // The graph thread lived in another instance's memory. Re-run the Captain
  // with the server-scored challenge result preset; agents re-inspect the
  // same synthetic evidence, so no judgement is fabricated.
  const persona = SYNTHETIC_PERSONAS.find((entry) => entry.id === personaId);
  if (!persona && !carry) throw new Error("Persona unavailable for stateless resume.");
  const sourceRecords = carry ? githubRecords(carry) : persona!.records;
  const skill = carry ? carry.skill : persona!.skill;
  const records = sourceRecords.map((r, i) => ({ ...r, id: `${personaId}-${i}`, witnessStatus: r.witnessRecord.status, edited: "edited" in r ? r.edited : undefined, revisionCount: "revisionCount" in r ? r.revisionCount : undefined }));
  const metrics = calculateMetrics({ skillId: skill, records: sourceRecords, asOf: new Date().toISOString() });
  return runVerification({ verificationId, sources: [{ id: carry ? "github-public" : "synthetic-activity", kind: "activity_record", origin: carry ? "GitHub public activity" : "synthetic fixture", observedAt: new Date().toISOString(), recordIds: records.map((r) => r.id), synthetic: !carry }], records: sourceRecords, integrityRecords: records, requiredSourceKinds: ["activity_record"], evidenceScore: metrics.skillEvidence.aggregateScore ?? 0, evidenceConfidence: metrics.evidenceConfidence.score, challengeScore: score, explanation }, verificationId);
}

export async function POST(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const subject = account?.role === "student" ? account.id : auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  if (!(await rateLimit(request, "challenge-submit", 30))) return tooMany();
  const parsed = await readJson(request, ChallengeSubmitSchema); if ("response" in parsed) return parsed.response;

  // Signed attempt tokens verify on any instance; legacy in-memory attempts
  // still work within the instance that issued them.
  const attemptPayload = parsed.value.token.includes(".")
    ? await verifyStatelessToken(parsed.value.token, "challenge_attempt")
    : undefined;
  if (parsed.value.token.includes(".") && !attemptPayload) return errorResponse(400, "invalid_attempt", "Challenge attempt is invalid or expired.");
  if (attemptPayload && attemptPayload.verificationId !== parsed.value.verificationId) return errorResponse(400, "invalid_attempt", "Challenge attempt belongs to another verification.");
  if (attemptPayload && attemptPayload.subject !== subject) return errorResponse(403, "forbidden", "Verification belongs to another student.");
  if (apiState.consumedChallengeTokens.has(parsed.value.token)) return errorResponse(400, "invalid_attempt", "Challenge attempt was already consumed.");
  // Cross-instance single use: the first instance to consume the token
  // wins in PostgreSQL; a replay on another instance is rejected.
  const tokenHash = createHash("sha256").update(parsed.value.token).digest("hex");
  if ((await consumeTokenDb(tokenHash)) === false) return errorResponse(400, "invalid_attempt", "Challenge attempt was already consumed.");

  let row = apiState.verifications.get(parsed.value.verificationId);
  if (!row && attemptPayload) {
    row = { id: parsed.value.verificationId, subject, persona: String(attemptPayload.personaId ?? "unknown"), displayName: String(attemptPayload.displayName ?? "Synthetic persona"), outcome: "challenge_required", trace: [], reasons: [], evidenceReferences: [] };
    apiState.verifications.set(row.id, row);
  }
  if (!row) return errorResponse(404, "not_found", "Verification not found.");
  if (row.subject !== subject) return errorResponse(403, "forbidden", "Verification belongs to another student.");
  if (!attemptPayload && apiState.tokenVerification.get(parsed.value.token) !== parsed.value.verificationId) return errorResponse(400, "invalid_attempt", "Challenge attempt is invalid or belongs to another verification.");
  const retries = typeof attemptPayload?.retries === "number" ? attemptPayload.retries : apiState.challengeRetryCounts.get(parsed.value.verificationId) ?? 0;
  if (retries >= 2) return errorResponse(409, "retry_limit", "Challenge retry limit reached.");
  try {
    const scored = attemptPayload
      ? evaluateChallengeSubmission(String(attemptPayload.challengeId), parsed.value.submission)
      : await evaluateChallengeAttempt(apiState.challenges, parsed.value.token, parsed.value.submission, new Date());
    apiState.consumedChallengeTokens.add(parsed.value.token);
    apiState.challengeRetryCounts.set(parsed.value.verificationId, retries + 1);
    apiState.tokenVerification.delete(parsed.value.token);

    let resumed: Awaited<ReturnType<typeof resumeVerification>>;
    try {
      resumed = await resumer(parsed.value.verificationId, { score: scored.result.score ?? 0, explanation: scored.explanation });
      // An unknown thread resumes into an empty state on a fresh instance;
      // detect that and re-run honestly instead of trusting it.
      const resumedInterrupt = (resumed as unknown as { __interrupt__?: unknown[] }).__interrupt__;
      if (!resumed.trace?.length && !resumedInterrupt?.length && resumed.outcome == null && (row.persona.startsWith("sample-") || row.persona === "github")) throw new Error("thread_not_in_this_instance");
    } catch {
      resumed = await freshAssessment(parsed.value.verificationId, row.persona, scored.result.score ?? 0, scored.explanation, githubCarry(attemptPayload));
    }
    row.trace = resumed.trace;

    // Updated metrics so the live-challenge parameter shows the real score.
    const persona = SYNTHETIC_PERSONAS.find((entry) => entry.id === row.persona);
    const carry = githubCarry(attemptPayload);
    const metrics = (persona || carry) ? calculateMetrics({ skillId: carry ? carry.skill : persona!.skill, records: carry ? githubRecords(carry) : persona!.records, asOf: new Date().toISOString(), liveChallenge: { score: scored.result.score ?? 0, confidence: 0.9, evidenceReferences: [`challenge:${scored.result.challengeId}`] } }) : undefined;

    const interruptions = (resumed as unknown as { __interrupt__?: Array<{ value?: { kind?: string } }> }).__interrupt__;
    const challengeRequired = interruptions?.some((item) => item.value?.kind === "challenge_required") ?? false;
    if (challengeRequired) {
      row.outcome = "challenge_required";
      const nextId = CHALLENGE_VARIANT_IDS.find((id) => id !== scored.result.challengeId) ?? scored.result.challengeId;
      const challenge = visibleChallenge(nextId);
      if (!challenge) return errorResponse(503, "challenge_unavailable", "Retry challenge is unavailable.");
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const token = await signStatelessToken({ kind: "challenge_attempt", verificationId: row.id, personaId: row.persona, displayName: row.displayName, subject, challengeId: challenge.id, retries: retries + 1, expiresAt, ...(carry ?? {}) });
      apiState.tokenVerification.set(token, row.id);
      return json({ result: scored.result, finalDecision: "challenge_required", ...(metrics ? { metrics } : {}), challenge: { challengeId: challenge.id, operation: challenge.operation, prompt: challenge.prompt, visibleTests: challenge.visibleExamples, token, expiresAt }, trace: resumed.trace });
    }

    row.outcome = resumed.outcome ?? "human_review";
    let credential: Record<string, unknown> | undefined;
    if (resumed.outcome === "issue" || resumed.outcome === "issue_with_limitations") {
      const issued = await issueCredential({ issuer: "Verity", pseudonymousSubject: row.subject, skill: carry?.skill ?? persona?.skill ?? "Python programming", evidencePeriod: { start: carry?.periodStart ?? persona?.records[0]?.date ?? new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10), end: persona?.records.at(-1)?.date ?? new Date().toISOString().slice(0, 10) }, workScore: metrics?.skillEvidence.aggregateScore ?? null, confidence: { score: resumed.evidenceConfidence ?? 0.5, band: (resumed.evidenceConfidence ?? 0.5) >= 0.75 ? "high" : (resumed.evidenceConfidence ?? 0.5) >= 0.4 ? "moderate" : "low", factors: ["server_computed"] }, integrityStatus: resumed.integrityRisk ?? "unknown", expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() });
      apiState.credentials.set(issued.id, issued);
      apiState.credentialOwners.set(issued.id, subject);
      apiState.identities.set(issued.pseudonymousSubject, { pseudonymousSubject: issued.pseudonymousSubject, displayName: row.displayName });
      // Self-contained signed credential token: any instance can verify it.
      // Identity is a separate signed claim held by the student only.
      const identityToken = await signStatelessToken({ kind: "identity_claim", expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(), pseudonymousSubject: issued.pseudonymousSubject, displayName: row.displayName, owner: subject, credentialId: issued.id });
      const shareToken = await encodeCredentialToken(issued);
      await recordCredential(issued, subject, row.displayName, shareToken);
      credential = { id: shareToken, credentialId: issued.id, signature: issued.signature, identityToken, skill: issued.skill, workScore: issued.workScore ?? null, evidencePeriod: issued.evidencePeriod, confidence: issued.confidence, integrityStatus: issued.integrityStatus, issuedAt: issued.issuedAt, expiresAt: issued.expiresAt, issuer: issued.issuer };
      row.credentialId = issued.id;
    }
    await recordVerification({ id: row.id, subject: row.subject, personaId: row.persona, displayName: row.displayName, outcome: row.outcome, reasons: row.reasons, evidenceReferences: row.evidenceReferences, trace: row.trace, ...(row.credentialId ? { credentialId: row.credentialId } : {}) });
    if (row.outcome === "human_review") {
      await recordReviewCase({ verificationId: row.id, personaId: row.persona, displayName: row.displayName, reasons: row.reasons, evidenceReferences: row.evidenceReferences });
    }
    await recordAudit(subject, "challenge_submitted", row.id, { outcome: row.outcome, score: scored.result.score });
    const reviewCaseToken = row.outcome === "human_review"
      ? await makeReviewCaseToken({ verificationId: row.id, personaId: row.persona, displayName: row.displayName, reasons: row.reasons, evidenceReferences: row.evidenceReferences, synthetic: true })
      : undefined;
    return json({ result: scored.result, finalDecision: resumed.outcome ?? "human_review", ...(metrics ? { metrics } : {}), ...(credential ? { credential } : {}), ...(reviewCaseToken ? { reviewCaseToken } : {}), trace: resumed.trace });
  } catch { return errorResponse(400, "invalid_attempt", "Challenge attempt is invalid, expired, or already consumed."); }
}
