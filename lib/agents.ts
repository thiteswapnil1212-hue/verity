import "server-only";

import type { EvidenceSource, EvidenceConfidence, IntegrityResult } from "./contracts.ts";
import {
  EvidenceAgentOutputSchema,
  IntegrityAgentOutputSchema,
  AssessmentAgentOutputSchema,
  type EvidenceAgentOutput,
  type IntegrityAgentOutput,
  type AssessmentAgentOutput,
} from "./contracts.ts";
import type { LlmResult } from "./llm.ts";
import { runStructured } from "./llm.ts";
import { assessIntegrity, type IntegrityRecord } from "./integrity.ts";

export type EvidenceAgentInput = { sources: readonly EvidenceSource[]; requiredSourceKinds: readonly EvidenceSource["kind"][] };
export type IntegrityAgentInput = { records: readonly IntegrityRecord[]; priorIntegrity?: IntegrityResult };
export type AssessmentAgentInput = {
  confidence: EvidenceConfidence;
  integrity: IntegrityResult;
  challengeScore?: number;
  explanation: string;
};

export async function evidenceAgent(input: EvidenceAgentInput): Promise<LlmResult<EvidenceAgentOutput>> {
  const presentKinds = new Set(input.sources.map((source) => source.kind));
  const missingSources = input.requiredSourceKinds.filter((kind) => !presentKinds.has(kind));
  return runStructured(EvidenceAgentOutputSchema,
    `Evidence Agent. Decide sufficiency and whether to collect more evidence, proceed, or require human review.\n` +
    `Input: ${JSON.stringify({ sources: input.sources, missingSources })}. Cite only supplied evidence IDs. Do not infer facts.`);
}

export async function integrityAgent(input: IntegrityAgentInput): Promise<LlmResult<IntegrityAgentOutput>> {
  const deterministic = assessIntegrity({ records: input.records });
  return runStructured(IntegrityAgentOutputSchema,
    `Integrity Agent. Investigate only these deterministic signals and recommend clear, deeper_check, or human_review. ` +
    `Suspicion is not proof. Never reject. Few active days alone is thin evidence, not a machine pattern — empty days are not repeated activity. Input: ${JSON.stringify({ deterministic, priorIntegrity: input.priorIntegrity })}. ` +
    `Use reason codes and evidence references from supplied data.`);
}

export async function assessmentAgent(input: AssessmentAgentInput): Promise<LlmResult<AssessmentAgentOutput>> {
  return runStructured(AssessmentAgentOutputSchema,
    `Assessment Agent. Select challenge difficulty from evidence strength, assess the supplied explanation against the rubric, ` +
    `and recommend pass, retry_different_task, or human_review. Do not change deterministic challenge scores or authorize issuance. ` +
    `Input: ${JSON.stringify(input)}. Return only cited evidence references.`);
}
