import { z } from "zod";
import { SYNTHETIC_PERSONAS } from "../../../../lib/data.ts";
import { calculateMetrics } from "../../../../lib/metrics.ts";
import { assessIntegrity } from "../../../../lib/integrity.ts";
import { runVerification } from "../../../../lib/graph.ts";
import { apiState, auth, errorResponse, json, makeReviewCaseToken, consumeCheckUsage, rateLimit, readJson, tooMany } from "../../../../lib/api.ts";
import { signStatelessToken } from "../../../../lib/credential.ts";
import { CHALLENGE_ID, visibleChallenge } from "../../../../lib/challenge.ts";
import { fetchGitHubEvidence } from "../../../../lib/github.ts";
import { calculateWorkParameters, parameterSummary, scoreReasons } from "../../../../lib/parameters.ts";
import { firstVivaQuestion, VIVA_QUESTIONS } from "../../../../lib/viva.ts";
import { recordAudit, recordConsent, recordReviewCase, recordVerification, saveRagChunks } from "../../../../lib/db.ts";
import { buildRagIndex, buildRagPacks, type RagPacks } from "../../../../lib/rag.ts";
import type { VerificationInput } from "../../../../lib/graph.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { updateProfile } from "../../../../lib/db.ts";
// Evidence + integrity agents with provider fallback need more than the
// default function budget; LLM calls themselves are timeout-bounded.
export const maxDuration = 60;
type Runner = (input: VerificationInput, threadId: string) => Promise<Awaited<ReturnType<typeof runVerification>>>;
let runner: Runner = runVerification;
export function setVerificationRunnerForTest(testRunner: Runner): void { runner = testRunner; }
const Body = z.object({ personaId: z.string().min(1), consent: z.literal(true), displayName: z.string().trim().max(60).optional(), githubUsername: z.string().trim().max(39).regex(/^[A-Za-z0-9-]*$/).optional() });
export async function POST(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const subject = account?.role === "student" ? account.id : auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  if (!(await rateLimit(request, "verification-start", 60))) return tooMany();
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const persona = SYNTHETIC_PERSONAS.find((entry) => entry.id === parsed.value.personaId); if (!persona) return errorResponse(404, "not_found", "Synthetic persona not found.");
  // Real path: public GitHub activity with consent. Username stays on the
  // server; only daily counts reach the agents and the card.
  const githubUsername = parsed.value.githubUsername?.trim();
  let github: Awaited<ReturnType<typeof fetchGitHubEvidence>> | undefined;
  if (githubUsername) {
    // Ownership code removed by product decision: direct check. Honest
    // limitation: account ownership of the GitHub username is not proven.
    try { github = await fetchGitHubEvidence(githubUsername); }
    catch (error) { return errorResponse(422, "github_unavailable", error instanceof Error ? error.message : "GitHub did not answer."); }
    if (github.activeDays === 0) return errorResponse(422, "github_no_activity", "No public GitHub work found in the last 90 days. Make some work public, or use a sample case below.");
  }
  // Visible daily allowance: 20 checks per student per day, enforced here
  // and shown in the UI from the same counter. Consumed only for a valid
  // check that is about to run.
  const { allowed, usage } = await consumeCheckUsage(subject);
  if (!allowed) return json({ error: { code: "daily_limit_reached", message: "You have used all 20 checks for today. Your checks come back tomorrow." }, usage }, 429);
  const sourceRecords = github ? github.records : persona.records;
  const skill = github ? github.skill : persona.skill;
  const personaId = github ? "github" : persona.id;
  // Student may put their own name on the card; blank falls back to
  // "Your name". The work record stays sample data either way.
  // Sample cases never touch the signed-in student's profile or card:
  // they run under a separate sample subject, labelled as sample.
  const runSubject = github ? subject : `sample:${persona.id}:${subject}`;
  const displayName = github ? (parsed.value.displayName?.replace(/[<>"']/g, "").trim() || account?.displayName || "Your name") : "Sample student (example)";
  if (github && account?.role === "student") await updateProfile(account.id, { displayName, skill: github.skill, githubUsername: githubUsername ?? account.githubUsername, company: account.company });
  await recordConsent(runSubject, displayName);
  const id = crypto.randomUUID();
  const records = sourceRecords.map((r, i) => ({ ...r, id: `${personaId}-${i}`, witnessStatus: r.witnessRecord.status, edited: r.edited, revisionCount: r.revisionCount }));
  const metrics = calculateMetrics({ skillId: skill, records: sourceRecords, asOf: new Date().toISOString() });
  // 12 deterministic work parameters with evidence and plain reasons.
  const parameters = github ? calculateWorkParameters(github.records, github.detail) : undefined;
  // Proper RAG: ingest README/code/commits/PRs -> chunk -> embed ->
  // retrieve cited evidence for the agents and the viva. Best-effort:
  // failure leaves NOT OBSERVED evidence, never blocks the check.
  let rag: RagPacks | undefined;
  if (github) {
    try {
      const index = await buildRagIndex(github.documents);
      rag = await buildRagPacks(index);
      await saveRagChunks(id, index.chunks, index.embeddingSource);
    } catch (error) { console.error("rag indexing failed", error); }
  }
  const reasons = parameters && github ? scoreReasons(parameters, github.activeDays, metrics.evidenceConfidence.score) : undefined;
  let result: Awaited<ReturnType<typeof runVerification>>;
  try {
    result = await runner({ verificationId: id, sources: [{ id: github ? "github-public" : "synthetic-activity", kind: "activity_record", origin: github ? "GitHub public activity" : "synthetic fixture", observedAt: new Date().toISOString(), recordIds: records.map((r) => r.id), synthetic: !github }], records: sourceRecords, integrityRecords: records, requiredSourceKinds: ["activity_record"], evidenceScore: metrics.skillEvidence.aggregateScore ?? 0, evidenceConfidence: metrics.evidenceConfidence.score, explanation: "", parameterSummary: parameters ? parameterSummary(parameters) : undefined, ragEvidence: rag?.agentPack }, id);
  } catch (error) { console.error("verification start failed", error); return errorResponse(503, "verification_unavailable", "Verification could not be started."); }
  const interruptions = (result as unknown as { __interrupt__?: Array<{ value?: { kind?: string } }> }).__interrupt__;
  const challengeRequired = interruptions?.some((item) => item.value?.kind === "challenge_required") ?? false;
  const challenge = visibleChallenge(CHALLENGE_ID);
  let attempt: { token: string; expiresAt: string } | undefined;
  let viva: { token: string; expiresAt: string; question: string; total: number; project: string } | undefined;
  if (challengeRequired && github && parameters && reasons) {
    // Own-work viva: 5 sequential questions about the student's project.
    // The signed token carries the compact context (daily counts,
    // parameters, seeds) so any instance can continue it. Seeds are the
    // student's own project — never shown to a recruiter.
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const token = await signStatelessToken({ kind: "viva_attempt", verificationId: id, displayName, subject: runSubject, retries: 0, expiresAt, skill, dailyTasks: github.records.map((r) => r.tasks), dailyDifficulty: github.records.map((r) => r.difficulty), periodStart: github.records[0].date, parameters, scoreReasons: reasons, seeds: github.seeds, ...(rag ? { rag: { summary: rag.summary, stagePacks: rag.stagePacks.map((pack) => pack.slice(0, 1500)), assessmentPack: rag.assessmentPack.slice(0, 2200) } } : {}) });
    viva = { token, expiresAt, question: firstVivaQuestion(github.seeds), total: VIVA_QUESTIONS, project: github.seeds.project };
  } else if (challengeRequired && challenge) {
    // Signed attempt token: verifiable on any serverless instance, carries
    // the context needed to finish without shared memory.
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const token = await signStatelessToken({ kind: "challenge_attempt", verificationId: id, personaId, displayName, subject: runSubject, challengeId: challenge.id, retries: 0, expiresAt, ...(github ? { skill, dailyTasks: github.records.map((r) => r.tasks), dailyDifficulty: github.records.map((r) => r.difficulty), periodStart: github.records[0].date } : {}) });
    attempt = { token, expiresAt };
    apiState.tokenVerification.set(token, id);
  }
  const integrity = assessIntegrity({ records });
  const row = { id, subject: runSubject, persona: personaId, displayName, outcome: challengeRequired ? "challenge_required" : result.outcome ?? "human_review", trace: result.trace, reasons: integrity.reasonCodes.length ? [...integrity.reasonCodes] : result.trace.map((event) => event.event), evidenceReferences: records.map((record) => `activity:${record.id}`) };
  apiState.verifications.set(id, row);
  // Persist when PostgreSQL is configured; signed tokens remain the
  // fallback when it is not (helpers return false, never throw).
  await recordVerification({ id: row.id, subject: row.subject, personaId: row.persona, displayName: row.displayName, outcome: row.outcome, reasons: row.reasons, evidenceReferences: row.evidenceReferences, trace: row.trace });
  if (row.outcome === "human_review") {
    await recordReviewCase({ verificationId: id, personaId: persona.id, displayName: row.displayName, subject: runSubject, reasons: row.reasons, evidenceReferences: row.evidenceReferences });
  }
  await recordAudit(runSubject, "verification_started", id, { personaId, source: github ? "github" : "sample", outcome: row.outcome, ...(rag ? { ragDocuments: rag.summary.documents, ragChunks: rag.summary.chunks, ragEmbedding: rag.summary.embeddingSource } : {}) });
  const reviewCaseToken = row.outcome === "human_review"
    ? await makeReviewCaseToken({ verificationId: id, personaId: persona.id, displayName: row.displayName, subject: runSubject, reasons: row.reasons, evidenceReferences: row.evidenceReferences, synthetic: true })
    : undefined;
  return json({ synthetic: !github, source: github ? "github" : "sample", personaId, persona: { displayName, headline: github ? "GitHub public work" : persona.headline, story: persona.story, skill }, metrics, integrity, ...(reviewCaseToken ? { reviewCaseToken } : {}), evidence: sourceRecords.map((r) => ({ date: r.date, hours: r.hours, tasks: r.tasks, difficulty: r.difficulty, errors: r.errors, witnessStatus: r.witnessRecord.status })), verificationId: id, traceId: row.trace.at(-1)?.id ?? id, outcome: row.outcome, ...(attempt && challenge ? { challenge: { challengeId: challenge.id, operation: challenge.operation, prompt: challenge.prompt, visibleTests: challenge.visibleExamples, ...attempt } } : {}), ...(viva ? { viva } : {}), ...(parameters ? { parameters } : {}), ...(rag ? { rag: rag.summary } : {}), ...(reasons ? { scoreReasons: reasons } : {}), trace: row.trace, usage });
}
