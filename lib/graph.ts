import "server-only";

import { Annotation, END, START, StateGraph, interrupt, MemorySaver } from "@langchain/langgraph";
import { VerificationStateSchema, TraceEventSchema, type TraceEvent } from "./contracts.ts";
import { evidenceAgent, integrityAgent, assessmentAgent } from "./agents.ts";
import type { EvidenceSource } from "./contracts.ts";
import type { ActivityRecord } from "./data.ts";
import type { IntegrityRecord } from "./integrity.ts";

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
};

type RunState = VerificationInput & {
  verification: ReturnType<typeof VerificationStateSchema.parse>;
  evidenceAttempts: number;
  challengeRetries: number;
  outcome: "issue" | "issue_with_limitations" | "human_review" | "insufficient_evidence" | null;
  trace: TraceEvent[];
  missingSources: string[];
  integrityRisk: "low" | "moderate" | "high" | "unknown";
  llmUnavailable: boolean;
  challengeCompleted: boolean;
};

const State = Annotation.Root({
  verificationId: Annotation<string>(), sources: Annotation<readonly EvidenceSource[]>(),
  records: Annotation<readonly ActivityRecord[]>(), integrityRecords: Annotation<readonly IntegrityRecord[]>(),
  requiredSourceKinds: Annotation<readonly EvidenceSource["kind"][]>(), evidenceScore: Annotation<number>(),
  evidenceConfidence: Annotation<number>(), challengeScore: Annotation<number | undefined>(), explanation: Annotation<string>(),
  verification: Annotation<RunState["verification"]>(), evidenceAttempts: Annotation<number>(),
  challengeRetries: Annotation<number>(), outcome: Annotation<RunState["outcome"]>(),
  trace: Annotation<TraceEvent[]>({ reducer: (left, right) => left.concat(right), default: () => [] }),
  missingSources: Annotation<string[]>(), integrityRisk: Annotation<RunState["integrityRisk"]>(),
  llmUnavailable: Annotation<boolean>(), challengeCompleted: Annotation<boolean>(),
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
      const result = await agents.evidence({ sources: state.sources, requiredSourceKinds: state.requiredSourceKinds });
      if (result.status === "unavailable") return {
        llmUnavailable: true,
        outcome: "human_review" as const,
        verification: { status: "needs_human_review" as const, phase: "evidence" as const, updatedAt: new Date().toISOString() },
        trace: [event("evidence", "llm_unavailable", { reason: result.reason, retryCount: result.retryCount })],
      };
      return {
        missingSources: result.value.missingSources,
        evidenceAttempts: state.evidenceAttempts + 1,
        verification: { status: "collecting" as const, phase: "evidence" as const, updatedAt: new Date().toISOString() },
        trace: [event("evidence", "evidence_recommendation", { provider: result.provider, recommendation: result.value.recommendation, reasonCodes: result.value.reasonCodes.join(","), evidenceReferences: result.value.evidenceReferences.join(",") })],
        outcome: result.value.recommendation === "human_review" ? "human_review" as const : null,
      };
    })
    .addNode("integrity", async (state) => {
      const result = await agents.integrity({ records: state.integrityRecords });
      if (result.status === "unavailable") return { llmUnavailable: true, outcome: "human_review" as const,
        verification: { status: "needs_human_review" as const, phase: "integrity" as const, updatedAt: new Date().toISOString() },
        trace: [event("integrity", "llm_unavailable", { reason: result.reason })] };
      return { integrityRisk: result.value.integrity.risk,
        outcome: result.value.recommendation === "human_review" ? "human_review" as const : null,
        verification: { status: "assessing" as const, phase: "integrity" as const, updatedAt: new Date().toISOString() },
        trace: [event("integrity", "integrity_recommendation", { provider: result.provider, recommendation: result.value.recommendation, risk: result.value.integrity.risk, reasonCodes: result.value.reasonCodes.join(","), evidenceReferences: result.value.evidenceReferences.join(",") })] };
    })
    .addNode("challenge", async (state) => {
      const score = state.challengeScore ?? interrupt({ kind: "challenge_required", verificationId: state.verificationId });
      return { challengeScore: score as number, challengeCompleted: true,
        trace: [event("assessment", "challenge_evaluated", { score: score as number, retry: state.challengeRetries })],
        verification: { status: "assessing" as const, phase: "challenge" as const, updatedAt: new Date().toISOString() } };
    })
    .addNode("assessment", async (state) => {
      const result = await agents.assessment({
        confidence: { score: state.evidenceConfidence, band: state.evidenceConfidence >= 0.75 ? "high" : state.evidenceConfidence >= 0.4 ? "moderate" : "low", factors: [] },
        integrity: { risk: state.integrityRisk, indicators: [], reasonCodes: [], evidenceReferences: [], requiresHumanReview: state.integrityRisk !== "low" },
        challengeScore: state.challengeScore, explanation: state.explanation,
      });
      if (result.status === "unavailable") return { llmUnavailable: true, outcome: "human_review" as const,
        verification: { status: "needs_human_review" as const, phase: "challenge" as const, updatedAt: new Date().toISOString() },
        trace: [event("assessment", "llm_unavailable", { reason: result.reason })] };
      const recommendation = result.value.recommendation === "retry_different_task" && state.challengeRetries >= 1 ? "human_review" : result.value.recommendation;
      const outcome = recommendation === "human_review" ? "human_review" as const
        : state.evidenceScore < 0.35 ? "insufficient_evidence" as const
          : state.evidenceConfidence < 0.55 || state.integrityRisk === "moderate" ? "issue_with_limitations" as const : "issue" as const;
      return { outcome, challengeScore: recommendation === "retry_different_task" ? undefined : state.challengeScore,
        challengeRetries: state.challengeRetries + (result.value.recommendation === "retry_different_task" && state.challengeRetries < 1 ? 1 : 0),
        verification: { status: outcome === "human_review" ? "needs_human_review" as const : "verified" as const, phase: "complete" as const, updatedAt: new Date().toISOString() },
        trace: [event("assessment", "assessment_recommendation", { provider: result.provider, recommendation, outcome, reasonCodes: result.value.reasonCodes.join(","), evidenceReferences: result.value.evidenceReferences.join(",") })] };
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
    .addConditionalEdges("integrity", (state) => state.outcome !== null ? "review" : state.integrityRisk === "high" || state.integrityRisk === "unknown" ? "review" : "challenge", { review: "human_review", challenge: "challenge" })
    .addEdge("challenge", "assessment")
    .addConditionalEdges("assessment", (state) => state.outcome === "human_review" ? "review" : state.challengeRetries > 0 && state.challengeRetries <= 1 ? "retry" : "finish", { review: "human_review", retry: "challenge", finish: END })
    .addEdge("human_review", END)
    .addEdge("insufficient", END);
  return graph.compile({ checkpointer: new MemorySaver() });
}

const defaultGraph = createVerificationGraph();

export async function runVerification(input: VerificationInput, threadId: string, agents?: AgentSet) {
  const initial: RunState = { ...input,
    verification: VerificationStateSchema.parse({ status: "queued", phase: "intake", updatedAt: new Date().toISOString() }),
    evidenceAttempts: 0, challengeRetries: 0, outcome: null, trace: [], missingSources: [], integrityRisk: "unknown", llmUnavailable: false, challengeCompleted: false };
  return (agents ? createVerificationGraph(agents) : defaultGraph).invoke(initial, { configurable: { thread_id: threadId } });
}

export async function resumeVerification(threadId: string, decision: "issue_with_limitations" | "continue_review" | number) {
  const { Command } = await import("@langchain/langgraph");
  return defaultGraph.invoke(new Command({ resume: decision }), { configurable: { thread_id: threadId } });
}
