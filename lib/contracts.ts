import { z } from "zod";

export const VerificationStateSchema = z.object({
  status: z.enum(["queued", "collecting", "assessing", "needs_human_review", "verified", "inconclusive"]),
  phase: z.enum(["intake", "evidence", "integrity", "challenge", "decision", "complete"]),
  updatedAt: z.string().datetime(),
});
export type VerificationState = z.infer<typeof VerificationStateSchema>;

export const EvidenceSourceSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["activity_record", "witness_record", "challenge_submission", "external_reference"]),
  origin: z.string().min(1),
  observedAt: z.string().datetime(),
  recordIds: z.array(z.string().min(1)),
  synthetic: z.boolean(),
});
export type EvidenceSource = z.infer<typeof EvidenceSourceSchema>;

export const ParameterResultSchema = z.object({
  parameter: z.string().min(1),
  value: z.number().finite(),
  unit: z.string().min(1),
  sourceIds: z.array(z.string().min(1)),
  calculationVersion: z.string().min(1),
});
export type ParameterResult = z.infer<typeof ParameterResultSchema>;

export const SkillEvidenceSchema = z.object({
  skillId: z.string().min(1),
  parameters: z.array(ParameterResultSchema),
});
export type SkillEvidence = z.infer<typeof SkillEvidenceSchema>;

export const EvidenceConfidenceSchema = z.object({
  score: z.number().min(0).max(1),
  band: z.enum(["low", "moderate", "high"]),
  factors: z.array(z.string()),
});
export type EvidenceConfidence = z.infer<typeof EvidenceConfidenceSchema>;

export const IntegrityResultSchema = z.object({
  risk: z.enum(["low", "moderate", "high", "unknown"]),
  indicators: z.array(z.string()),
  requiresHumanReview: z.boolean(),
});
export type IntegrityResult = z.infer<typeof IntegrityResultSchema>;

export const ChallengeResultSchema = z.object({
  challengeId: z.string().min(1),
  status: z.enum(["not_started", "in_progress", "submitted", "scored", "needs_review"]),
  score: z.number().min(0).max(1).nullable(),
  rubricVersion: z.string().min(1).nullable(),
});
export type ChallengeResult = z.infer<typeof ChallengeResultSchema>;

export const CredentialSchema = z.object({
  id: z.string().min(1),
  subjectId: z.string().min(1),
  skillId: z.string().min(1),
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime().nullable(),
  evidenceDigest: z.string().min(1),
  signature: z.string().min(1),
});
export type Credential = z.infer<typeof CredentialSchema>;

export const AgentOutputSchema = z.object({
  verification: VerificationStateSchema,
  skillEvidence: SkillEvidenceSchema,
  evidenceConfidence: EvidenceConfidenceSchema,
  integrity: IntegrityResultSchema,
  challenge: ChallengeResultSchema,
  explanation: z.string(),
});
export type AgentOutput = z.infer<typeof AgentOutputSchema>;

export const TraceEventSchema = z.object({
  id: z.string().min(1),
  occurredAt: z.string().datetime(),
  actor: z.enum(["system", "captain", "evidence", "integrity", "assessment", "human_reviewer"]),
  event: z.string().min(1),
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});
export type TraceEvent = z.infer<typeof TraceEventSchema>;
