import "server-only";

import { Annotation, END, START, StateGraph, interrupt, MemorySaver } from "@langchain/langgraph";
import { VerificationStateSchema, TraceEventSchema, type TraceEvent } from "./contracts.ts";
import { evidenceAgent, integrityAgent, assessmentAgent } from "./agents.ts";
import type { EvidenceSource } from "./contracts.ts";
import type { ActivityRecord } from "./data.ts";
import { assessIntegrity, type IntegrityRecord } from "./integrity.ts";
import { assessMlIntegrity } from "./ml-integrity.ts";

export type VerificationInput = {
  verificationId: string;
  sources: readonly EvidenceSource[];
  records: readonly ActivityRecord[];
  integrityRecords: readonly IntegrityRecord[];
  requiredSourceKinds: readonly EvidenceSource["kind"][];
  evidenceScore: number;
  evidenceConfidence: number;
  challengeScore?: number;
  explanation: string;
  parameterSummary?: string;
  ragEvidence?: string;
};

type RunState = VerificationInput & {
  verification: ReturnType<typeof VerificationStateSchema.parse>;
  evidenceAttempts: number;
  challengeRetries: number;
  outcome: "issue" | "issue_with_limitations" | "human_review" | "insufficient_evidence" | null;
  trace: TraceEvent[];
  missingSources: string[];
  integrityRisk: "low" | "moderate" | "high" | "unknown";
  integrityRequiresReview: boolean;
  llmUnavailable: boolean;
  challengeCompleted: boolean;
};

const State = Annotation.Root({
  verificationId: Annotation<string>(), sources: Annotation<readonly EvidenceSource[]>(),
  records: Annotation<readonly ActivityRecord[]>(), integrityRecords: Annotation<readonly IntegrityRecord[]>(),
  requiredSourceKinds: Annotation<readonly EvidenceSource["kind"][]>(), evidenceScore: Annotation<number>(),
  evidenceConfidence: Annotation<number>(), challengeScore: Annotation<number | undefined>(), explanation: Annotation<string>(),
  parameterSummary: Annotation<string | undefined>(), ragEvidence: Annotation<string | undefined>(),
  verification: Annotation<RunState["verification"]>(), evidenceAttempts: Annotation<number>(),
  challengeRetries: Annotation<number>(), outcome: Annotation<RunState["outcome"]>(),
  trace: Annotation<TraceEvent[]>({ reducer: (left, right) => left.concat(right), default: () => [] }),
  missingSources: Annotation<string[]>(), integrityRisk: Annotation<RunState["integrityRisk"]>(),
  llmUnavailable: Annotation<boolean>(), challengeCompleted: Annotation<boolean>(),
  integrityRequiresReview: Annotation<boolean>(),
});

function event(actor: TraceEvent["actor"], name: string, details: TraceEvent["details"]): TraceEvent {
  return TraceEventSchema.parse({ id: crypto.randomUUID(), occurredAt: new Date().toISOString(), actor, event: name, details });
}

export type AgentSet = {
  evidence: typeof evidenceAgent;
  integrity: typeof integrityAgent;
  assessment: typeof assessmentAgent;
};

export function createVerificationGraph(agents: AgentSet = { evidence: evidenceAgent, integrity: integrityAgent, assessment: assessmentAgent }) {
  const graph = new StateGraph(State)
    .addNode("evidence", async (state) => {
      // Second pass with sources still missing: deterministic, no second
      // LLM call burned on the same missing evidence.
      const presentEarly = new Set(state.sources.map((source) => source.kind));
      const missingEarly = state.requiredSourceKinds.filter((kind) => !presentEarly.has(kind));
      if (state.evidenceAttempts >= 1 && missingEarly.length > 0) {
        return { missingSources: missingEarly, evidenceAttempts: state.evidenceAttempts + 1,
          verification: { status: "collecting" as const, phase: "evidence" as const, updatedAt: new Date().toISOString() },
          trace: [event("evidence", "evidence_still_missing", { missingSources: missingEarly.join(",") })], outcome: null };
      }
      const result = await agents.evidence({ sources: state.sources, requiredSourceKinds: state.requiredSourceKinds, parameterSummary: state.parameterSummary, ragEvidence: state.ragEvidence });
      // Missing-source detection is deterministic; never let an LLM
      // invent or hide missing evidence, and never loop on its say-so.
      const presentKinds = new Set(state.sources.map((source) => source.kind));
      const missingSources = state.requiredSourceKinds.filter((kind) => !presentKinds.has(kind));
      if (result.status === "unavailable") {
        // Honest fallback: no LLM judgement is claimed. Deterministic
        // evidence presence decides routing; missing evidence still
        // goes to a human, present evidence proceeds to integrity.
        const blocked = missingSources.length > 0;
        return {
          llmUnavailable: true,
          missingSources,
          evidenceAttempts: state.evidenceAttempts + 1,
          outcome: blocked ? "human_review" as const : null,
          verification: { status: blocked ? "needs_human_review" as const : "collecting" as const, phase: "evidence" as const, updatedAt: new Date().toISOString() },
          trace: [event("evidence", "llm_unavailable", { reason: result.reason, modelsAttempted: (result.modelsAttempted ?? []).join(","), fallback: "deterministic_evidence_presence", missingSources: missingSources.join(",") })],
        };
      }
      return {
        missingSources,
        evidenceAttempts: state.evidenceAttempts + 1,
        verification: { status: "collecting" as const, phase: "evidence" as const, updatedAt: new Date().toISOString() },
        trace: [event("evidence", "evidence_recommendation", { provider: result.provider, model: result.model ?? "unknown", recommendation: result.value.recommendation, reasonCodes: result.value.reasonCodes.join(","), evidenceReferences: result.value.evidenceReferences.join(",") })],
        outcome: result.value.recommendation === "human_review" ? "human_review" as const : null,
      };
    })
    .addNode("integrity", async (state) => {
      // Deterministic integrity signal is authoritative: an LLM "clear"
      // recommendation can never override requiresHumanReview.
      const deterministic = assessIntegrity({ records: state.integrityRecords });
      // ML suspicion may only add a human review; it never clears a
      // deterministic flag and never rejects.
      const ml = assessMlIntegrity(state.integrityRecords);
      const result = await agents.integrity({ records: state.integrityRecords, priorIntegrity: deterministic, parameterSummary: state.parameterSummary, ragEvidence: state.ragEvidence });
      if (result.status === "unavailable") return { llmUnavailable: true,
        // Deterministic integrity is authoritative either way: flagged
        // records go to a human, clean records proceed to the challenge.
        outcome: deterministic.requiresHumanReview || ml.requiresHumanReview ? "human_review" as const : null,
        integrityRisk: deterministic.risk, integrityRequiresReview: deterministic.requiresHumanReview || ml.requiresHumanReview,
        verification: { status: deterministic.requiresHumanReview || ml.requiresHumanReview ? "needs_human_review" as const : "assessing" as const, phase: "integrity" as const, updatedAt: new Date().toISOString() },
        trace: [event("integrity", "llm_unavailable", { reason: result.reason, modelsAttempted: (result.modelsAttempted ?? []).join(","), deterministicRisk: deterministic.risk, fallback: "deterministic_integrity", reasonCodes: deterministic.reasonCodes.join(","), mlSuspicion: ml.suspicionScore, mlBand: ml.band, mlRequiresReview: ml.requiresHumanReview })] };
      const requiresReview = deterministic.requiresHumanReview
        || ml.requiresHumanReview
        || result.value.integrity.requiresHumanReview
        || result.value.recommendation === "human_review";
      return { integrityRisk: deterministic.risk,
        integrityRequiresReview: requiresReview,
        outcome: requiresReview ? "human_review" as const : null,
        verification: { status: requiresReview ? "needs_human_review" as const : "assessing" as const, phase: "integrity" as const, updatedAt: new Date().toISOString() },
        trace: [event("integrity", "integrity_recommendation", { provider: result.provider, model: result.model ?? "unknown", recommendation: result.value.recommendation, risk: deterministic.risk, deterministicRequiresReview: deterministic.requiresHumanReview, reasonCodes: deterministic.reasonCodes.join(","), evidenceReferences: deterministic.evidenceReferences.join(","), mlSuspicion: ml.suspicionScore, mlBand: ml.band, mlRequiresReview: ml.requiresHumanReview, mlTopReasons: ml.topReasons.join("; ") })] };
    })
    .addNode("challenge", async (state) => {
      const resumed = state.challengeScore === undefined
        ? interrupt({ kind: "challenge_required", verificationId: state.verificationId, retry: state.challengeRetries })
        : undefined;
      const payload = typeof resumed === "number"
        ? { score: resumed, explanation: state.explanation }
        : resumed as { score: number; explanation?: string } | undefined;
      const score = payload?.score ?? state.challengeScore ?? 0;
      return { challengeScore: score, challengeCompleted: true,
        explanation: payload?.explanation ?? state.explanation,
        trace: [event("assessment", "challenge_evaluated", { score, retry: state.challengeRetries })],
        verification: { status: "assessing" as const, phase: "challenge" as const, updatedAt: new Date().toISOString() } };
    })
    .addNode("assessment", async (state) => {
      const result = await agents.assessment({
        confidence: { score: state.evidenceConfidence, band: state.evidenceConfidence >= 0.75 ? "high" : state.evidenceConfidence >= 0.4 ? "moderate" : "low", factors: [] },
        integrity: { risk: state.integrityRisk, indicators: [], reasonCodes: [], evidenceReferences: [], requiresHumanReview: state.integrityRequiresReview },
        challengeScore: state.challengeScore, explanation: state.explanation, parameterSummary: state.parameterSummary, ragEvidence: state.ragEvidence,
      });
      if (result.status === "unavailable") {
        // Deterministic fallback on the server-scored challenge only.
        // A strong score with clean integrity may issue; anything else
        // goes to a human. No LLM judgement is claimed in the trace.
        const score = state.challengeScore ?? 0;
        // Same retry rule as the LLM path: one more round before a human.
        const retry = !state.integrityRequiresReview && score < 0.7 && state.challengeRetries < 1;
        const outcome = retry ? null
          : state.integrityRequiresReview || score < 0.7 ? "human_review" as const
          : state.evidenceScore < 0.35 ? "insufficient_evidence" as const
            : state.evidenceConfidence < 0.55 || state.integrityRisk === "moderate" ? "issue_with_limitations" as const : "issue" as const;
        return { llmUnavailable: true, outcome,
          challengeScore: retry ? undefined : state.challengeScore,
          challengeRetries: state.challengeRetries + (retry ? 1 : 0),
          verification: { status: outcome === "human_review" ? "needs_human_review" as const : outcome === null ? "assessing" as const : "verified" as const, phase: outcome === null ? "challenge" as const : "complete" as const, updatedAt: new Date().toISOString() },
          trace: [event("assessment", "llm_unavailable", { reason: result.reason, modelsAttempted: (result.modelsAttempted ?? []).join(","), fallback: "deterministic_challenge_score", challengeScore: score, outcome: outcome ?? "challenge_retry" })] };
      }
      // Deterministic score gate on every path: an LLM "pass" can never
      // issue a card on a failing server-scored challenge, and an integrity
      // flag can never be talked away. Low score retries once, then human.
      const score = state.challengeScore ?? 0;
      const gated = state.integrityRequiresReview || score < 0.7;
      const recommendation = gated
        ? (score < 0.7 && !state.integrityRequiresReview && state.challengeRetries < 1 ? "retry_different_task" : "human_review")
        : result.value.recommendation === "retry_different_task" && state.challengeRetries >= 1 ? "human_review" : result.value.recommendation;
      const outcome = recommendation === "retry_different_task" ? null
        : recommendation === "human_review" ? "human_review" as const
        : state.evidenceScore < 0.35 ? "insufficient_evidence" as const
          : state.evidenceConfidence < 0.55 || state.integrityRisk === "moderate" ? "issue_with_limitations" as const : "issue" as const;
      return { outcome, challengeScore: recommendation === "retry_different_task" ? undefined : state.challengeScore,
        challengeRetries: state.challengeRetries + (recommendation === "retry_different_task" && state.challengeRetries < 1 ? 1 : 0),
        verification: { status: outcome === "human_review" ? "needs_human_review" as const : outcome === null ? "assessing" as const : "verified" as const, phase: outcome === null ? "challenge" as const : "complete" as const, updatedAt: new Date().toISOString() },
        trace: [event("assessment", "assessment_recommendation", { provider: result.provider, model: result.model ?? "unknown", recommendation, challengeScore: score, scoreGate: gated ? "applied" : "passed", outcome: outcome ?? "challenge_retry", reasonCodes: result.value.reasonCodes.join(","), evidenceReferences: result.value.evidenceReferences.join(",") })] };
    })
    .addNode("human_review", async (state) => {
      const decision = interrupt({ kind: "human_review", message: "Review uncertain verification evidence." });
      const outcome = decision === "issue_with_limitations" ? "issue_with_limitations" as const : "human_review" as const;
      return { outcome, verification: { status: outcome === "human_review" ? "needs_human_review" as const : "verified" as const, phase: "complete" as const, updatedAt: new Date().toISOString() },
        trace: [event("human_reviewer", "review_decision", { outcome, verificationId: state.verificationId })] };
    })
    .addConditionalEdges(START, () => "evidence", { evidence: "evidence" })
    .addNode("insufficient", async () => ({ outcome: "insufficient_evidence" as const }))
    .addConditionalEdges("evidence", (state) => state.outcome !== null ? "review" : state.missingSources.length > 0 ? state.evidenceAttempts >= 2 ? "insufficient" : "collect" : "integrity", { review: "human_review", insufficient: "insufficient", collect: "evidence", integrity: "integrity" })
    .addConditionalEdges("integrity", (state) => state.outcome !== null || state.integrityRequiresReview ? "review" : "challenge", { review: "human_review", challenge: "challenge" })
    .addEdge("challenge", "assessment")
    .addConditionalEdges("assessment", (state) => state.outcome === "human_review" ? "review" : state.outcome === null ? "retry" : "finish", { review: "human_review", retry: "challenge", finish: END })
    .addEdge("human_review", END)
    .addEdge("insufficient", END);
  return graph.compile({ checkpointer: new MemorySaver() });
}

const defaultGraph = createVerificationGraph();

export async function runVerification(input: VerificationInput, threadId: string, agents?: AgentSet) {
  const initial: RunState = { ...input,
    verification: VerificationStateSchema.parse({ status: "queued", phase: "intake", updatedAt: new Date().toISOString() }),
    evidenceAttempts: 0, challengeRetries: 0, outcome: null, trace: [], missingSources: [], integrityRisk: "unknown", integrityRequiresReview: false, llmUnavailable: false, challengeCompleted: false };
  return (agents ? createVerificationGraph(agents) : defaultGraph).invoke(initial, { configurable: { thread_id: threadId } });
}

export async function resumeVerification(threadId: string, decision: "issue_with_limitations" | "continue_review" | number | { score: number; explanation: string }) {
  const { Command } = await import("@langchain/langgraph");
  return defaultGraph.invoke(new Command({ resume: decision }), { configurable: { thread_id: threadId } });
}
