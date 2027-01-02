import { z } from "zod";
import { apiState, auth, errorResponse, json, makeReviewCaseToken, rateLimit, readJson, tooMany } from "../../../../lib/api.ts";
import { signStatelessToken, verifyStatelessToken } from "../../../../lib/credential.ts";
import { runVerification } from "../../../../lib/graph.ts";
import { calculateMetrics } from "../../../../lib/metrics.ts";
import { parameterSummary, type WorkParameter } from "../../../../lib/parameters.ts";
import { assessViva, nextVivaQuestion, VIVA_QUESTIONS, type VivaTurn } from "../../../../lib/viva.ts";
import type { VivaSeeds } from "../../../../lib/github.ts";
import { issueProofCard } from "../../../../lib/finish.ts";
import { consumeTokenDb, isDatabaseConfigured, loadRagChunks, ragVectorInfo, recordAudit, recordReviewCase, recordVerification, searchRagChunksByVector } from "../../../../lib/db.ts";
import { embedTexts, evidencePackText, rankVectorCandidates, retrieveEvidence, type EmbeddingSource, type RagChunk } from "../../../../lib/rag.ts";
import { createHash } from "node:crypto";
import { accountFromRequest } from "../../../../lib/auth.ts";
export const maxDuration = 60;

const Body = z.object({
  token: z.string().min(20).max(20000),
  verificationId: z.string().min(1),
  turns: z.array(z.object({ question: z.string().min(1).max(500), answer: z.string().trim().min(1).max(2000) })).min(1).max(VIVA_QUESTIONS),
});

/** Own-work viva, one answer at a time. Answers 1-4 return the next
 *  follow-up question (Agent 3, built-in template fallback). Answer 5
 *  runs Agent 3 assessment + the Captain's deterministic gate: card,
 *  one retry viva, or human review — never an auto-rejection. */
export async function POST(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const subject = account?.role === "student" ? account.id : auth(request, "student");
  if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  if (!(await rateLimit(request, "viva-answer", 40))) return tooMany();
  const parsed = await readJson(request, Body);
  if ("response" in parsed) return parsed.response;
  const payload = await verifyStatelessToken(parsed.value.token, "viva_attempt");
  if (!payload) return errorResponse(400, "invalid_attempt", "Viva attempt is invalid or expired.");
  if (payload.verificationId !== parsed.value.verificationId) return errorResponse(400, "invalid_attempt", "Viva attempt belongs to another verification.");
  if (payload.subject !== subject) return errorResponse(403, "forbidden", "Verification belongs to another student.");
  const seeds = payload.seeds as VivaSeeds;
  const turns: VivaTurn[] = parsed.value.turns;
  // RAG grounding: fresh retrieval from Neon chunks against the
  // student's last answer; signed-token packs are the fallback.
  const verificationId = parsed.value.verificationId;
  const ragToken = (payload.rag ?? {}) as { stagePacks?: string[]; assessmentPack?: string };
  async function ragPackFor(query: string, fallback?: string): Promise<string | undefined> {
    try {
      // Phase 2: pgvector nearest-neighbour search in Neon first.
      // Undefined/empty means unavailable or no match — fall through
      // to loading chunks and scoring in memory, then token packs.
      const info = await ragVectorInfo(verificationId);
      if (info) {
        const { vectors, source } = await embedTexts([query], info.embeddingSource as EmbeddingSource);
        if (vectors[0]?.length === info.dims) {
          const candidates = await searchRagChunksByVector(verificationId, vectors[0], source, 24);
          if (candidates?.length) {
            const evidence = rankVectorCandidates(candidates as (RagChunk & { vectorScore: number })[], query, 4);
            if (evidence.length) return evidencePackText(evidence);
          }
        }
      }
      const stored = await loadRagChunks(verificationId);
      if (stored) {
        const index = { chunks: stored.chunks as RagChunk[], embeddingSource: stored.embeddingSource as EmbeddingSource, documentCount: 0 };
        const evidence = await retrieveEvidence(index, query, 4);
        if (evidence.length) return evidencePackText(evidence);
      }
    } catch (error) { console.error("rag retrieval failed", error); }
    return fallback;
  }
  if (turns.length < VIVA_QUESTIONS) {
    const pack = await ragPackFor(`${turns.at(-1)?.answer ?? ""} ${seeds.project} implementation decisions bugs tests`,
      ragToken.stagePacks?.[turns.length]);
    const next = await nextVivaQuestion(turns.length, seeds, turns, pack);
    return json({ viva: { question: next.question, step: turns.length + 1, total: VIVA_QUESTIONS, source: next.source, ...(next.model ? { model: next.model } : {}) } });
  }
  // Final answer: single-use token, cross-instance.
  const tokenHash = createHash("sha256").update(parsed.value.token).digest("hex");
  if (apiState.consumedChallengeTokens.has(parsed.value.token)) return errorResponse(400, "invalid_attempt", "Viva attempt was already used.");
  const consumed = await consumeTokenDb(tokenHash);
  if (consumed === false) return errorResponse(400, "invalid_attempt", "Viva attempt was already used.");
  if (consumed === undefined && isDatabaseConfigured()) return errorResponse(503, "replay_check_unavailable", "This attempt could not be checked safely. Please try again in a moment.");
  apiState.consumedChallengeTokens.add(parsed.value.token);
  const retries = typeof payload.retries === "number" ? payload.retries : 0;
  const dailyTasks = Array.isArray(payload.dailyTasks) ? payload.dailyTasks.map(Number) : [];
  const dailyDifficulty = Array.isArray(payload.dailyDifficulty) ? payload.dailyDifficulty.map(Number) : [];
  const periodStart = String(payload.periodStart ?? new Date().toISOString().slice(0, 10));
  const start = new Date(`${periodStart}T00:00:00.000Z`);
  const records = dailyTasks.map((tasks, i) => {
    const d = new Date(start); d.setUTCDate(start.getUTCDate() + i);
    return { date: d.toISOString().slice(0, 10), hours: 0, tasks, difficulty: dailyDifficulty[i] ?? 2, errors: 0, fixTimeMinutes: 0, witnessRecord: { status: "confirmed" as const, reference: "github-public" } };
  });
  const skill = String(payload.skill ?? "Software development");
  const parameters = Array.isArray(payload.parameters) ? payload.parameters as WorkParameter[] : undefined;
  const reasons = Array.isArray(payload.scoreReasons) ? payload.scoreReasons.map(String) : undefined;
  const assessmentPack = await ragPackFor(turns.map((t) => t.answer).join(" "), ragToken.assessmentPack);
  const assessment = await assessViva(turns, seeds, assessmentPack);
  const explanation = turns.map((t, i) => `Q${i + 1}: ${t.question}\nA${i + 1}: ${t.answer}`).join("\n");
  const metrics = calculateMetrics({ skillId: skill, records, asOf: new Date().toISOString(), liveChallenge: { score: assessment.score, confidence: 0.9, evidenceReferences: ["viva:own-work"] } });
  const integrityRecords = records.map((r, i) => ({ ...r, id: `github-${i}`, witnessStatus: r.witnessRecord.status, edited: undefined, revisionCount: undefined }));
  // Captain re-runs with the viva score preset; agents re-inspect the
  // same evidence and parameters, deterministic gate decides issuance.
  const resumed = await runVerification({
    verificationId: parsed.value.verificationId,
    sources: [{ id: "github-public", kind: "activity_record", origin: "GitHub public activity", observedAt: new Date().toISOString(), recordIds: integrityRecords.map((r) => r.id), synthetic: false }],
    records, integrityRecords, requiredSourceKinds: ["activity_record"],
    evidenceScore: metrics.skillEvidence.aggregateScore ?? 0,
    evidenceConfidence: metrics.evidenceConfidence.score,
    challengeScore: assessment.score, explanation,
    parameterSummary: parameters ? parameterSummary(parameters) : undefined, ragEvidence: assessmentPack,
  }, parsed.value.verificationId);
  const interruptions = (resumed as unknown as { __interrupt__?: Array<{ value?: { kind?: string } }> }).__interrupt__;
  const retryRequired = interruptions?.some((item) => item.value?.kind === "challenge_required") ?? false;
  const displayName = String(payload.displayName ?? "Your name");
  if (retryRequired && retries < 1) {
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const token = await signStatelessToken({ ...payload, kind: "viva_attempt", retries: retries + 1, expiresAt });
    return json({
      result: { score: assessment.score, rationale: assessment.rationale, source: assessment.source },
      finalDecision: "challenge_required", metrics, trace: resumed.trace,
      viva: { token, expiresAt, question: `One more round about ${seeds.project}. Explain the hardest part you built, in your own words.`, step: 1, total: VIVA_QUESTIONS, retry: true },
    });
  }
  const outcome = retryRequired ? "human_review" : resumed.outcome ?? "human_review";
  let credential: Record<string, unknown> | undefined;
  if (outcome === "issue" || outcome === "issue_with_limitations") {
    credential = await issueProofCard({
      subject, displayName, skill, periodStart,
      periodEnd: records.at(-1)?.date ?? new Date().toISOString().slice(0, 10),
      workScore: metrics.skillEvidence.aggregateScore ?? null,
      confidenceScore: resumed.evidenceConfidence ?? metrics.evidenceConfidence.score,
      integrityRisk: resumed.integrityRisk ?? "unknown",
      parameters, scoreReasons: reasons,
    });
  }
  const row = apiState.verifications.get(parsed.value.verificationId);
  if (row) { row.outcome = outcome; row.trace = resumed.trace; if (credential) row.credentialId = String(credential.credentialId); }
  await recordVerification({
    id: parsed.value.verificationId, subject, personaId: "github", displayName, outcome,
    reasons: reasons ?? [], evidenceReferences: integrityRecords.map((r) => `activity:${r.id}`),
    trace: resumed.trace, ...(credential ? { credentialId: String(credential.credentialId) } : {}),
  });
  if (outcome === "human_review") {
    await recordReviewCase({ verificationId: parsed.value.verificationId, personaId: "github", displayName, subject, reasons: reasons ?? [], evidenceReferences: integrityRecords.map((r) => `activity:${r.id}`) });
  }
  // Viva answers persist in Neon audit detail for the reviewer/student.
  await recordAudit(subject, "viva_completed", parsed.value.verificationId, {
    outcome, score: assessment.score, source: assessment.source, rationale: assessment.rationale, turns,
  });
  const reviewCaseToken = outcome === "human_review"
    ? await makeReviewCaseToken({ verificationId: parsed.value.verificationId, personaId: "github", displayName, subject, reasons: reasons ?? [], evidenceReferences: [], synthetic: false })
    : undefined;
  return json({
    result: { score: assessment.score, rationale: assessment.rationale, source: assessment.source },
    finalDecision: outcome, metrics, trace: resumed.trace,
    ...(credential ? { credential } : {}),
    ...(reviewCaseToken ? { reviewCaseToken } : {}),
  });
}
