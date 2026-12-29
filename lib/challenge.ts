import "server-only";

import { z } from "zod";
import { ChallengeAttemptTokenSchema, type ChallengeResult } from "./contracts.ts";

const MAX_ATTEMPT_MS = 30 * 60 * 1000;

type HiddenCase = { values: readonly number[]; expected: number; edge: boolean };
type TaskVariant = {
  id: string;
  rubricVersion: string;
  submissionSchema: z.ZodType<ChallengeSubmission>;
  hiddenCases: readonly HiddenCase[];
  run: (testCase: HiddenCase, submission: ChallengeSubmission) => number;
};

const SubmissionSchema = z.object({
  operation: z.enum(["sum_values_above_threshold", "count_values_in_range", "sum_clamped_values"]),
  threshold: z.number().finite().min(-1_000_000).max(1_000_000).optional(),
  lower: z.number().finite().min(-1_000_000).max(1_000_000).optional(),
  upper: z.number().finite().min(-1_000_000).max(1_000_000).optional(),
  explanation: z.string().trim().min(1).max(2_000),
});
export type ChallengeSubmission = z.infer<typeof SubmissionSchema>;

// Registry keeps task-specific validation, hidden cases, and evaluation logic
// together. Add future variants here without changing attempt lifecycle code.
// Hidden cases stay private inside this server-only module.
const TASK_VARIANTS: ReadonlyMap<string, TaskVariant> = new Map([
  ["bounded-positive-sum-v1", {
    id: "bounded-positive-sum-v1",
    rubricVersion: "bounded-positive-sum-rubric-v1",
    submissionSchema: SubmissionSchema,
    hiddenCases: [
      { values: [2, 4, 1], expected: 7, edge: false },
      { values: [-3, 5, -1], expected: 5, edge: false },
      { values: [], expected: 0, edge: true },
      { values: [-8, -2], expected: 0, edge: true },
      { values: [0, 0, 3], expected: 3, edge: true },
      { values: [2, 2, 2], expected: 6, edge: true },
      { values: [Number.MAX_SAFE_INTEGER, 0], expected: Number.MAX_SAFE_INTEGER, edge: true },
    ],
    run: (testCase, submission) => testCase.values.reduce(
      (sum, value) => value > (submission.threshold ?? 0) ? sum + value : sum,
      0,
    ),
  }],
  ["bounded-range-count-v1", {
    id: "bounded-range-count-v1", rubricVersion: "bounded-range-count-rubric-v1", submissionSchema: SubmissionSchema,
    hiddenCases: [
      { values: [1, 4, 9], expected: 2, edge: false },
      { values: [], expected: 0, edge: true },
      { values: [-2, 0, 2], expected: 1, edge: true },
    ],
    run: (testCase, submission) => testCase.values.filter((value) => value >= (submission.lower ?? 0) && value <= (submission.upper ?? 0)).length,
  }],
  ["clamped-sum-v1", {
    id: "clamped-sum-v1", rubricVersion: "clamped-sum-rubric-v1", submissionSchema: SubmissionSchema,
    hiddenCases: [
      { values: [-4, 3, 9], expected: 8, edge: false },
      { values: [], expected: 0, edge: true },
      { values: [2, 2], expected: 4, edge: true },
    ],
    run: (testCase, submission) => testCase.values.reduce((sum, value) => sum + Math.min(submission.upper ?? 0, Math.max(submission.lower ?? 0, value)), 0),
  }],
]);

export const CHALLENGE_ID = "bounded-positive-sum-v1";
export function visibleChallenge(challengeId: string): { id: string; prompt: string; visibleExamples: readonly { input: number[]; expected: number }[] } | undefined {
  if (!TASK_VARIANTS.has(challengeId)) return undefined;
  return { id: challengeId, prompt: "Submit the bounded operation and explain handling of edge cases.", visibleExamples: [{ input: [2, 4, 1], expected: 7 }] };
}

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
  challengeId = CHALLENGE_ID,
): Promise<{ token: string; expiresAt: string }> {
  if (!TASK_VARIANTS.has(challengeId)) throw new Error("Challenge variant is unavailable.");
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
    challengeId,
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
  const tokenDigest = await digestToken(token);
  const attempt = store.attempts.get(tokenDigest);
  if (attempt === undefined || attempt.consumedAt !== null) throw new Error("The challenge attempt is invalid or already used.");
  if (Date.parse(attempt.expiresAt) <= now.getTime()) throw new Error("The challenge attempt has expired.");
  const variant = TASK_VARIANTS.get(attempt.challengeId);
  if (variant === undefined) throw new Error("The challenge variant is unavailable.");
  const parsed = variant.submissionSchema.safeParse(submission);
  if (!parsed.success) throw new Error("The bounded challenge submission is invalid.");

  // Consume before scoring so retries cannot replay a token after an error.
  store.attempts.set(tokenDigest, ChallengeAttemptTokenSchema.parse({ ...attempt, consumedAt: now.toISOString() }));

  const correctCount = variant.hiddenCases.filter((testCase) =>
    variant.run(testCase, parsed.data) === testCase.expected,
  ).length;
  const edgeCases = variant.hiddenCases.filter((testCase) => testCase.edge);
  const edgeCorrect = edgeCases.filter((testCase) =>
    variant.run(testCase, parsed.data) === testCase.expected,
  ).length;
  const breakdown: ChallengeScoreBreakdown = {
    correctness: correctCount / variant.hiddenCases.length,
    edgeCases: edgeCorrect / edgeCases.length,
    explanationRubric: scoreExplanation(parsed.data.explanation),
  };
  const score = breakdown.correctness * 0.65 + breakdown.edgeCases * 0.2 + breakdown.explanationRubric * 0.15;

  return {
    result: {
      challengeId: variant.id,
      status: "scored",
      score,
      rubricVersion: variant.rubricVersion,
    },
    breakdown,
  };
}
