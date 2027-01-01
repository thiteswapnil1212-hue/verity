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

export const EvidenceConfidenceSchema = z.object({
  score: z.number().min(0).max(1),
  band: z.enum(["low", "moderate", "high"]),
  factors: z.array(z.string()),
});
export type EvidenceConfidence = z.infer<typeof EvidenceConfidenceSchema>;

export const ParameterResultSchema = z.object({
  parameter: z.enum([
    "consistency",
    "depth_of_work",
    "error_and_correction",
    "ownership",
    "live_challenge",
    "recency",
  ]),
  score: z.number().min(0).max(1),
  evidenceReferences: z.array(z.string().min(1)),
  confidence: EvidenceConfidenceSchema,
  contributesToSkillEvidence: z.boolean(),
  calculationVersion: z.string().min(1),
});
export type ParameterResult = z.infer<typeof ParameterResultSchema>;

export const SkillEvidenceSchema = z.object({
  skillId: z.string().min(1),
  parameters: z.array(ParameterResultSchema),
  aggregateScore: z.number().min(0).max(1).nullable(),
});
export type SkillEvidence = z.infer<typeof SkillEvidenceSchema>;

export const IntegrityResultSchema = z.object({
  risk: z.enum(["low", "moderate", "high", "unknown"]),
  indicators: z.array(z.string()),
  reasonCodes: z.array(z.enum([
    "activity_pattern_compression",
    "hours_without_corresponding_work",
    "cross_source_mismatch",
    "record_edit_metadata",
  ])),
  evidenceReferences: z.array(z.string().min(1)),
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
  issuer: z.string().min(1),
  pseudonymousSubject: z.string().min(1),
  skill: z.string().min(1),
  evidencePeriod: z.object({
    start: z.string().date(),
    end: z.string().date(),
  }),
  // Optional so cards issued before this field existed still verify.
  workScore: z.number().min(0).max(1).nullable().optional(),
  // Optional so older cards still verify. Evidence only, no labels,
  // no repo names — safe for a recruiter to read.
  parameters: z.array(z.object({
    label: z.string().min(1).max(60),
    score: z.number().min(0).max(1),
    evidence: z.string().min(1).max(300),
    reason: z.string().min(1).max(400),
  })).max(12).optional(),
  scoreReasons: z.array(z.string().min(1).max(500)).max(4).optional(),
  confidence: EvidenceConfidenceSchema,
  integrityStatus: IntegrityResultSchema.shape.risk,
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime().nullable(),
  version: z.string().min(1),
  signature: z.string().min(1),
});
export type Credential = z.infer<typeof CredentialSchema>;

export const ChallengeAttemptTokenSchema = z.object({
  tokenDigest: z.string().min(1),
  challengeId: z.string().min(1),
  pseudonymousSubject: z.string().min(1),
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  consumedAt: z.string().datetime().nullable(),
});
export type ChallengeAttemptToken = z.infer<typeof ChallengeAttemptTokenSchema>;

export const IdentityClaimSchema = z.object({
  pseudonymousSubject: z.string().min(1),
  displayName: z.string().min(1),
});
export type IdentityClaim = z.infer<typeof IdentityClaimSchema>;

export const IdentityDisclosureGrantSchema = z.object({
  pseudonymousSubject: z.string().min(1),
  verifierId: z.string().min(1),
  expiresAt: z.string().datetime(),
  revokedAt: z.string().datetime().nullable(),
});
export type IdentityDisclosureGrant = z.infer<typeof IdentityDisclosureGrantSchema>;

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

export const LlmUnavailableSchema = z.object({
  status: z.literal("unavailable"),
  reason: z.enum(["missing_api_key", "invalid_output", "provider_error", "timeout"]),
  retryCount: z.number().int().min(0).max(1),
  providersAttempted: z.array(z.enum(["groq", "gemini"])),
  modelsAttempted: z.array(z.string().min(1)).optional(),
});
export type LlmUnavailable = z.infer<typeof LlmUnavailableSchema>;

const AgentCommonShape = {
  reasonCodes: z.array(z.string().min(1)),
  evidenceReferences: z.array(z.string().min(1)),
  rationale: z.string().min(1).max(1200),
};

export const EvidenceAgentOutputSchema = z.object({
  ...AgentCommonShape,
  recommendation: z.enum(["collect_more", "proceed", "human_review"]),
  missingSources: z.array(z.string().min(1)),
});
export type EvidenceAgentOutput = z.infer<typeof EvidenceAgentOutputSchema>;

export const IntegrityAgentOutputSchema = z.object({
  ...AgentCommonShape,
  recommendation: z.enum(["clear", "deeper_check", "human_review"]),
  integrity: IntegrityResultSchema,
});
export type IntegrityAgentOutput = z.infer<typeof IntegrityAgentOutputSchema>;

export const AssessmentAgentOutputSchema = z.object({
  ...AgentCommonShape,
  challengeDifficulty: z.enum(["introductory", "standard", "advanced"]),
  recommendation: z.enum(["pass", "retry_different_task", "human_review"]),
  explanationScore: z.number().min(0).max(1),
});
export type AssessmentAgentOutput = z.infer<typeof AssessmentAgentOutputSchema>;
