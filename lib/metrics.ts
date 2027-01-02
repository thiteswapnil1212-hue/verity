import {
  type EvidenceConfidence,
  type ParameterResult,
  type SkillEvidence,
} from "./contracts.ts";
import type { ActivityRecord } from "./data.ts";

const CALCULATION_VERSION = "verity-metrics-v1";

export type LiveChallengeInput = {
  score: number;
  evidenceReferences: readonly string[];
  confidence: number;
};

export type MetricsInput = {
  skillId: string;
  records: readonly ActivityRecord[];
  asOf: string;
  liveChallenge?: LiveChallengeInput;
};

export type MetricsResult = {
  skillEvidence: SkillEvidence;
  evidenceConfidence: EvidenceConfidence;
};

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function confidence(score: number, factors: readonly string[]): EvidenceConfidence {
  const bounded = clamp(score);
  const band = bounded >= 0.75 ? "high" : bounded >= 0.4 ? "moderate" : "low";
  return { score: bounded, band, factors: [...factors] };
}

function evidenceReferences(records: readonly ActivityRecord[]): string[] {
  return records.map((record) => `activity:${record.date}`);
}

function parameter(
  name: ParameterResult["parameter"],
  score: number,
  refs: readonly string[],
  confidenceScore: number,
  factors: readonly string[],
  contributesToSkillEvidence: boolean,
): ParameterResult {
  return {
    parameter: name,
    score: clamp(score),
    evidenceReferences: [...refs],
    confidence: confidence(confidenceScore, factors),
    contributesToSkillEvidence,
    calculationVersion: CALCULATION_VERSION,
  };
}

function recordCoverage(records: readonly ActivityRecord[]): number {
  // Completeness counts days with actual work, not the window length:
  // a 90-day window with 4 active days is a thin record, not a full one.
  const engaged = records.filter((record) => record.tasks > 0 || record.errors > 0).length;
  return clamp(engaged / 30);
}

/** Pure metric calculation. Consistency and recency only adjust record completeness, never aggregate skill evidence. */
export function calculateMetrics(input: MetricsInput): MetricsResult {
  const ordered = [...input.records].sort((left, right) => left.date.localeCompare(right.date));
  const refs = evidenceReferences(ordered);
  const engagedRecords = ordered.filter((record) => record.tasks > 0 || record.errors > 0);
  const coverage = recordCoverage(ordered);
  const witnessCoverage = ordered.length === 0
    ? 0
    : ordered.filter((record) => record.witnessRecord.status === "confirmed").length / ordered.length;
  const baseConfidence = clamp(coverage * (0.65 + witnessCoverage * 0.35));
  const activeDays = ordered.filter((record) => record.tasks > 0 || record.hours > 0).length;
  const dailyWork = ordered.map((record) => record.tasks + record.hours);
  const workMean = mean(dailyWork);
  const variance = mean(dailyWork.map((value) => (value - workMean) ** 2));
  const coefficientOfVariation = workMean === 0 ? 1 : Math.sqrt(variance) / workMean;
  const consistencyScore = clamp(1 - Math.min(1, coefficientOfVariation));

  const depthScore = mean(engagedRecords.map((record) =>
    (record.difficulty / 5) * Math.min(record.tasks / 3, 1),
  ));

  const correctionOpportunities = engagedRecords.reduce((total, record) => total + record.errors, 0);
  const correctionEvidence = engagedRecords.reduce((total, record) =>
    total + (record.errors > 0 && record.fixTimeMinutes > 0 ? record.errors : 0), 0,
  );
  const correctionScore = correctionOpportunities === 0
    ? (engagedRecords.length > 0 ? 0.75 : 0)
    : correctionEvidence / correctionOpportunities;

  const ownershipScore = mean(engagedRecords.map((record) => {
    const taskEvidence = Math.min(record.tasks / Math.max(record.hours, 1), 1);
    const repairEvidence = record.errors > 0 && record.fixTimeMinutes > 0 ? 1 : 0;
    return clamp(taskEvidence * 0.75 + repairEvidence * 0.25);
  }));

  const challenge = input.liveChallenge;
  const challengeIsValid = challenge !== undefined
    && Number.isFinite(challenge.score)
    && challenge.score >= 0
    && challenge.score <= 1
    && Number.isFinite(challenge.confidence)
    && challenge.confidence >= 0
    && challenge.confidence <= 1;
  const challengeScore = challengeIsValid ? challenge.score : 0;
  const challengeConfidence = challengeIsValid ? challenge.confidence : 0;
  const challengeRefs = challengeIsValid ? [...challenge.evidenceReferences] : [];

  const asOfMs = Date.parse(input.asOf);
  const latestMs = ordered.length === 0 ? Number.NaN : Date.parse(ordered.at(-1)?.date ?? "");
  const ageDays = Number.isFinite(asOfMs) && Number.isFinite(latestMs)
    ? Math.max(0, (asOfMs - latestMs) / 86_400_000)
    : Number.POSITIVE_INFINITY;
  const recencyScore = Number.isFinite(ageDays) ? Math.exp(-ageDays / 30) : 0;

  const parameters: ParameterResult[] = [
    parameter("consistency", consistencyScore, refs, coverage, ["record_coverage"], false),
    parameter("depth_of_work", depthScore, refs, baseConfidence, ["record_coverage", "witness_coverage"], true),
    parameter("error_and_correction", correctionScore, refs, baseConfidence, ["correction_observations", "record_coverage"], true),
    parameter("ownership", ownershipScore, refs, baseConfidence, ["task_and_repair_observations", "record_coverage"], true),
    parameter("live_challenge", challengeScore, challengeRefs, challengeConfidence, challengeIsValid ? ["challenge_input"] : ["challenge_not_provided"], challengeIsValid),
    parameter("recency", recencyScore, refs, coverage, ["evidence_age", "record_coverage"], false),
  ];

  const skillParameters = parameters.filter((item) => item.contributesToSkillEvidence);
  const aggregateScore = skillParameters.length === 0 ? null : mean(skillParameters.map((item) => item.score));
  const confidenceScore = clamp(
    baseConfidence * 0.7
      + recencyScore * 0.15
      + consistencyScore * 0.15,
  );

  return {
    skillEvidence: { skillId: input.skillId, parameters, aggregateScore },
    evidenceConfidence: confidence(confidenceScore, ["record_coverage", "recency", "consistency"]),
  };
}
