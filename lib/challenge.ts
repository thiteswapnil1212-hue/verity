import "server-only";

import { z } from "zod";
import { ChallengeAttemptTokenSchema, type ChallengeResult } from "./contracts.ts";

export const CHALLENGE_ID = "bounded-positive-sum-v1";
const RUBRIC_VERSION = "bounded-positive-sum-rubric-v1";
const MAX_ATTEMPT_MS = 30 * 60 * 1000;

// Server-only hidden cases. The module is guarded by `server-only` and does
// not export the cases or an accessor that reveals them.
const HIDDEN_CASES: readonly { values: readonly number[]; expected: number; edge: boolean }[] = [
  { values: [2, 4, 1], expected: 7, edge: false },
  { values: [-3, 5, -1], expected: 5, edge: false },
  { values: [], expected: 0, edge: true },
  { values: [-8, -2], expected: 0, edge: true },
  { values: [0, 0, 3], expected: 3, edge: true },
  { values: [2, 2, 2], expected: 6, edge: true },
  { values: [Number.MAX_SAFE_INTEGER, 0], expected: Number.MAX_SAFE_INTEGER, edge: true },
];

const SubmissionSchema = z.object({
  operation: z.literal("sum_values_above_threshold"),
  threshold: z.number().finite().min(-1_000_000).max(1_000_000),
  explanation: z.string().trim().min(1).max(2_000),
});
export type ChallengeSubmission = z.infer<typeof SubmissionSchema>;

type StoredAttempt = z.infer<typeof ChallengeAttemptTokenSchema>;

export type ChallengeAttemptStore = {
  readonly attempts: Map<string, StoredAttempt>;
};

export function createChallengeAttemptStore(): ChallengeAttemptStore {
  return { attempts: new Map<string, StoredAttempt>() };
}

async function digestToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function issueChallengeAttempt(
  store: ChallengeAttemptStore,
  pseudonymousSubject: string,
  now: Date,
  lifetimeMs = MAX_ATTEMPT_MS,
): Promise<{ token: string; expiresAt: string }> {
  if (!pseudonymousSubject.trim()) throw new Error("A pseudonymous subject is required.");
  if (!Number.isFinite(now.getTime())) throw new Error("The issue time is invalid.");
  if (!Number.isInteger(lifetimeMs) || lifetimeMs < 1 || lifetimeMs > MAX_ATTEMPT_MS) {
    throw new Error("The attempt lifetime is outside the allowed bound.");
  }

  const token = crypto.randomUUID();
  const issuedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + lifetimeMs).toISOString();
  const tokenDigest = await digestToken(token);
  store.attempts.set(tokenDigest, ChallengeAttemptTokenSchema.parse({
    tokenDigest,
    challengeId: CHALLENGE_ID,
    pseudonymousSubject,
    issuedAt,
    expiresAt,
    consumedAt: null,
  }));
  return { token, expiresAt };
}

export type ChallengeScoreBreakdown = {
  correctness: number;
  edgeCases: number;
  explanationRubric: number;
};

function runBoundedRule(values: readonly number[], threshold: number): number {
  return values.reduce((sum, value) => value > threshold ? sum + value : sum, 0);
}

function scoreExplanation(explanation: string): number {
  const normalized = explanation.toLocaleLowerCase("en-US");
  const concepts = ["positive", "zero", "empty", "negative"];
  return concepts.filter((concept) => normalized.includes(concept)).length / concepts.length;
}

export async function evaluateChallengeAttempt(
  store: ChallengeAttemptStore,
  token: string,
  submission: unknown,
  now: Date,
): Promise<{ result: ChallengeResult; breakdown: ChallengeScoreBreakdown }> {
  if (!Number.isFinite(now.getTime())) throw new Error("The evaluation time is invalid.");
  const parsed = SubmissionSchema.safeParse(submission);
  if (!parsed.success) throw new Error("The bounded challenge submission is invalid.");

  const tokenDigest = await digestToken(token);
  const attempt = store.attempts.get(tokenDigest);
  if (attempt === undefined || attempt.consumedAt !== null) throw new Error("The challenge attempt is invalid or already used.");
  if (Date.parse(attempt.expiresAt) <= now.getTime()) throw new Error("The challenge attempt has expired.");

  // Consume before scoring so retries cannot replay a token after an error.
  store.attempts.set(tokenDigest, ChallengeAttemptTokenSchema.parse({ ...attempt, consumedAt: now.toISOString() }));

  const correctCount = HIDDEN_CASES.filter((testCase) =>
    runBoundedRule(testCase.values, parsed.data.threshold) === testCase.expected,
  ).length;
  const edgeCases = HIDDEN_CASES.filter((testCase) => testCase.edge);
  const edgeCorrect = edgeCases.filter((testCase) =>
    runBoundedRule(testCase.values, parsed.data.threshold) === testCase.expected,
  ).length;
  const breakdown: ChallengeScoreBreakdown = {
    correctness: correctCount / HIDDEN_CASES.length,
    edgeCases: edgeCorrect / edgeCases.length,
    explanationRubric: scoreExplanation(parsed.data.explanation),
  };
  const score = breakdown.correctness * 0.65 + breakdown.edgeCases * 0.2 + breakdown.explanationRubric * 0.15;

  return {
    result: {
      challengeId: CHALLENGE_ID,
      status: "scored",
      score,
      rubricVersion: RUBRIC_VERSION,
    },
    breakdown,
  };
}
