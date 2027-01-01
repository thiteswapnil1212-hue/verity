import { z } from "zod";
import { SYNTHETIC_PERSONAS } from "../../../../lib/data.ts";
import { calculateMetrics } from "../../../../lib/metrics.ts";
import { assessIntegrity } from "../../../../lib/integrity.ts";
import { runVerification } from "../../../../lib/graph.ts";
import { apiState, auth, errorResponse, json, makeReviewCaseToken, rateLimit, readJson, tooMany } from "../../../../lib/api.ts";
import { signStatelessToken } from "../../../../lib/credential.ts";
import { CHALLENGE_ID, visibleChallenge } from "../../../../lib/challenge.ts";
import { recordAudit, recordConsent, recordReviewCase, recordVerification } from "../../../../lib/db.ts";
import type { VerificationInput } from "../../../../lib/graph.ts";
// Evidence + integrity agents with provider fallback need more than the
// default function budget; LLM calls themselves are timeout-bounded.
export const maxDuration = 60;
type Runner = (input: VerificationInput, threadId: string) => Promise<Awaited<ReturnType<typeof runVerification>>>;
let runner: Runner = runVerification;
export function setVerificationRunnerForTest(testRunner: Runner): void { runner = testRunner; }
const Body = z.object({ personaId: z.string().min(1), consent: z.literal(true), displayName: z.string().trim().max(60).optional() });
export async function POST(request: Request): Promise<Response> {
  const subject = auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  if (!(await rateLimit(request, "verification-start", 20))) return tooMany();
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const persona = SYNTHETIC_PERSONAS.find((entry) => entry.id === parsed.value.personaId); if (!persona) return errorResponse(404, "not_found", "Synthetic persona not found.");
  // Student may put their own name on the card; blank falls back to
  // "Your name". The work record stays sample data either way.
  const displayName = parsed.value.displayName?.replace(/[<>"']/g, "").trim() || "Your name";
  await recordConsent(subject, displayName);
  const id = crypto.randomUUID();
  const records = persona.records.map((r, i) => ({ ...r, id: `${persona.id}-${i}`, witnessStatus: r.witnessRecord.status, edited: r.edited, revisionCount: r.revisionCount }));
  const metrics = calculateMetrics({ skillId: persona.skill, records: persona.records, asOf: new Date().toISOString() });
  let result: Awaited<ReturnType<typeof runVerification>>;
  try {
    result = await runner({ verificationId: id, sources: [{ id: "synthetic-activity", kind: "activity_record", origin: "synthetic fixture", observedAt: new Date().toISOString(), recordIds: records.map((r) => r.id), synthetic: true }], records: persona.records, integrityRecords: records, requiredSourceKinds: ["activity_record"], evidenceScore: metrics.skillEvidence.aggregateScore ?? 0, evidenceConfidence: metrics.evidenceConfidence.score, explanation: "" }, id);
  } catch (error) { console.error("verification start failed", error); return errorResponse(503, "verification_unavailable", "Verification could not be started."); }
  const interruptions = (result as unknown as { __interrupt__?: Array<{ value?: { kind?: string } }> }).__interrupt__;
  const challengeRequired = interruptions?.some((item) => item.value?.kind === "challenge_required") ?? false;
  const challenge = visibleChallenge(CHALLENGE_ID);
  let attempt: { token: string; expiresAt: string } | undefined;
  if (challengeRequired && challenge) {
    // Signed attempt token: verifiable on any serverless instance, carries
    // the context needed to finish without shared memory.
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const token = await signStatelessToken({ kind: "challenge_attempt", verificationId: id, personaId: persona.id, displayName, subject, challengeId: challenge.id, retries: 0, expiresAt });
    attempt = { token, expiresAt };
    apiState.tokenVerification.set(token, id);
  }
  const integrity = assessIntegrity({ records });
  const row = { id, subject, persona: persona.id, displayName, outcome: challengeRequired ? "challenge_required" : result.outcome ?? "human_review", trace: result.trace, reasons: integrity.reasonCodes.length ? [...integrity.reasonCodes] : result.trace.map((event) => event.event), evidenceReferences: records.map((record) => `activity:${record.id}`) };
  apiState.verifications.set(id, row);
  // Persist when PostgreSQL is configured; signed tokens remain the
  // fallback when it is not (helpers return false, never throw).
  await recordVerification({ id: row.id, subject: row.subject, personaId: row.persona, displayName: row.displayName, outcome: row.outcome, reasons: row.reasons, evidenceReferences: row.evidenceReferences, trace: row.trace });
  if (row.outcome === "human_review") {
    await recordReviewCase({ verificationId: id, personaId: persona.id, displayName: row.displayName, reasons: row.reasons, evidenceReferences: row.evidenceReferences });
  }
  await recordAudit(subject, "verification_started", id, { personaId: persona.id, outcome: row.outcome });
  const reviewCaseToken = row.outcome === "human_review"
    ? await makeReviewCaseToken({ verificationId: id, personaId: persona.id, displayName: row.displayName, reasons: row.reasons, evidenceReferences: row.evidenceReferences, synthetic: true })
    : undefined;
  return json({ synthetic: true, personaId: persona.id, persona: { displayName, headline: persona.headline, story: persona.story, skill: persona.skill }, metrics, integrity, ...(reviewCaseToken ? { reviewCaseToken } : {}), evidence: persona.records.map((r) => ({ date: r.date, hours: r.hours, tasks: r.tasks, difficulty: r.difficulty, errors: r.errors, witnessStatus: r.witnessRecord.status })), verificationId: id, traceId: row.trace.at(-1)?.id ?? id, outcome: row.outcome, ...(attempt && challenge ? { challenge: { challengeId: challenge.id, operation: challenge.operation, prompt: challenge.prompt, visibleTests: challenge.visibleExamples, ...attempt } } : {}), trace: row.trace });
}
