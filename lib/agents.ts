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
import { assessMlIntegrity } from "./ml-integrity.ts";
import { validateCitations, validateEvidenceReferences } from "./rag.ts";

function validated<T extends { rationale: string; evidenceReferences: string[] }>(result: LlmResult<T>, pack?: string): LlmResult<T> {
  if (result.status !== "available") return result;
  return { ...result, value: { ...result.value, rationale: validateCitations(result.value.rationale, pack) || result.value.rationale.replace(/\[E\d+\]/gu, "").trim() || "Evidence reviewed.", evidenceReferences: validateEvidenceReferences(result.value.evidenceReferences, pack) } };
}

export type EvidenceAgentInput = { sources: readonly EvidenceSource[]; requiredSourceKinds: readonly EvidenceSource["kind"][]; parameterSummary?: string; ragEvidence?: string };
export type IntegrityAgentInput = { records: readonly IntegrityRecord[]; priorIntegrity?: IntegrityResult; parameterSummary?: string; ragEvidence?: string };
export type AssessmentAgentInput = {
  confidence: EvidenceConfidence;
  integrity: IntegrityResult;
  challengeScore?: number;
  explanation: string;
  parameterSummary?: string; ragEvidence?: string;
};

export async function evidenceAgent(input: EvidenceAgentInput): Promise<LlmResult<EvidenceAgentOutput>> {
  const presentKinds = new Set(input.sources.map((source) => source.kind));
  const missingSources = input.requiredSourceKinds.filter((kind) => !presentKinds.has(kind));
  return validated(await runStructured(EvidenceAgentOutputSchema,
    `Evidence Agent. Decide sufficiency and whether to collect more evidence, proceed, or require human review.\n` +
    `Work parameters (deterministic evidence, no labels): ${input.parameterSummary ?? "not provided"}. ` +
    `${input.ragEvidence ?? "Retrieved work evidence: NOT OBSERVED."} ` +
    `Input: ${JSON.stringify({ sources: input.sources, missingSources })}. Cite only supplied evidence IDs. Do not infer facts. Never label the student; evidence only.`), input.ragEvidence);
}

export async function integrityAgent(input: IntegrityAgentInput): Promise<LlmResult<IntegrityAgentOutput>> {
  const deterministic = assessIntegrity({ records: input.records });
  const ml = assessMlIntegrity(input.records);
  return validated(await runStructured(IntegrityAgentOutputSchema,
    `Integrity Agent. Investigate only these deterministic signals and recommend clear, deeper_check, or human_review. ` +
    `ML suspicion (logistic model trained on synthetic patterns, not a probability about this student): ${JSON.stringify({ suspicionScore: ml.suspicionScore, band: ml.band, topReasons: ml.topReasons })}. ` +
    `Suspicion is not proof. Never reject. Few active days alone is thin evidence, not a machine pattern — empty days are not repeated activity. Input: ${JSON.stringify({ deterministic, priorIntegrity: input.priorIntegrity })}. ` +
    `Work parameters (deterministic evidence): ${input.parameterSummary ?? "not provided"}. ` +
    `${input.ragEvidence ?? "Retrieved work evidence: NOT OBSERVED."} ` +
    `Use reason codes and evidence references from supplied data. Never label the student; evidence only.`), input.ragEvidence);
}

export async function assessmentAgent(input: AssessmentAgentInput): Promise<LlmResult<AssessmentAgentOutput>> {
  return validated(await runStructured(AssessmentAgentOutputSchema,
    `Assessment Agent. Select challenge difficulty from evidence strength, assess the supplied explanation against the rubric, ` +
    `and recommend pass, retry_different_task, or human_review. Do not change deterministic challenge scores or authorize issuance. ` +
    `The explanation may be 5 viva answers about the student's own project. Judge understanding, not AI use. ` +
    `${input.ragEvidence ?? "Retrieved work evidence: NOT OBSERVED."} ` +
    `Input: ${JSON.stringify({ ...input, ragEvidence: undefined })}. Cite retrieved evidence as [E1] etc. Return only cited evidence references. Never label the student; evidence only.`), input.ragEvidence);
}
