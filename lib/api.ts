import "server-only";

import { z } from "zod";
import { createChallengeAttemptStore, type ChallengeAttemptStore } from "./challenge.ts";
import type { Credential, IdentityClaim, IdentityDisclosureGrant, TraceEvent } from "./contracts.ts";

export type VerificationRow = { id: string; subject: string; persona: string; displayName: string; outcome: string; trace: TraceEvent[]; credentialId?: string; reasons: string[]; evidenceReferences: string[] };
export type ApiState = { challenges: ChallengeAttemptStore; verifications: Map<string, VerificationRow>; credentials: Map<string, Credential>; identities: Map<string, IdentityClaim>; grants: Map<string, IdentityDisclosureGrant>; credentialOwners: Map<string, string>; challengeRetryCounts: Map<string, number>; tokenVerification: Map<string, string>; consumedChallengeTokens: Set<string>; revokedCredentials: Set<string>; decidedCases: Set<string>; revokedDisclosures: Set<string>; seeded: boolean };
const globalState = globalThis as typeof globalThis & { __verityApiState?: ApiState };
export const apiState: ApiState = globalState.__verityApiState ??= { challenges: createChallengeAttemptStore(), verifications: new Map(), credentials: new Map(), identities: new Map(), grants: new Map(), credentialOwners: new Map(), challengeRetryCounts: new Map(), tokenVerification: new Map(), consumedChallengeTokens: new Set(), revokedCredentials: new Set(), decidedCases: new Set(), revokedDisclosures: new Set(), seeded: false };

apiState.revokedDisclosures ??= new Set();
const runtime = globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } };

// Demo sessions: the server issues short-lived signed session tokens for the
// student and employer experiences so nobody types a token by hand. The
// reviewer role is never issued this way; it still needs its server token.
import { createHmac, timingSafeEqual } from "node:crypto";

function sessionSecret(): string | undefined {
  const secret = runtime.process?.env?.VERITY_SIGNING_SECRET;
  return secret && secret.length >= 32 ? secret : undefined;
}

export function makeDemoSession(role: "student" | "verifier"): string | undefined {
  const secret = sessionSecret();
  if (!secret) return undefined;
  const body = Buffer.from(JSON.stringify({ role, sub: `${role}-${crypto.randomUUID()}`, exp: Date.now() + 2 * 60 * 60 * 1000 })).toString("base64url");
  const signature = createHmac("sha256", secret).update(`demo-session.${body}`).digest("base64url");
  return `demo.${body}.${signature}`;
}

function validDemoSession(provided: string | undefined, role: string): string | undefined {
  const secret = sessionSecret();
  if (!secret || !provided?.startsWith("demo.")) return undefined;
  const [, body, signature] = provided.split(".");
  if (!body || !signature) return undefined;
  const expected = createHmac("sha256", secret).update(`demo-session.${body}`).digest("base64url");
  const a = Buffer.from(signature), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as { role?: string; sub?: string; exp?: number };
    if (payload.role !== role || typeof payload.exp !== "number" || payload.exp <= Date.now()) return undefined;
    return typeof payload.sub === "string" && payload.sub.startsWith(`${role}-`) ? payload.sub : `${role}-demo`;
  } catch { return undefined; }
}

export function auth(request: Request, role: "student" | "reviewer" | "verifier"): string | undefined {
  const token = runtime.process?.env?.[role === "student" ? "VERITY_STUDENT_TOKEN" : role === "reviewer" ? "VERITY_REVIEWER_TOKEN" : "VERITY_VERIFIER_TOKEN"];
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/u, "");
  if (token && provided && provided.length === token.length && timingSafeEqual(Buffer.from(provided), Buffer.from(token))) return `${role}-demo`;
  if (role !== "reviewer") { const sub = validDemoSession(provided, role); if (sub) return sub; }
  return undefined;
}

export const PersonaRequestSchema = z.object({ personaId: z.enum(["sample-a", "sample-b", "sample-c", "sample-d", "sample-e", "sample-f"]) });
export const ChallengeStartSchema = z.object({ challengeId: z.enum(["bounded-positive-sum-v1", "bounded-range-count-v1", "clamped-sum-v1"]) });
export const ChallengeSubmitSchema = z.object({ token: z.string().min(20).max(6000), verificationId: z.string().min(1), submission: z.unknown() });
export const GrantSchema = z.object({ credentialId: z.string().min(1).max(6000), verifierId: z.string().min(1).max(100), expiresAt: z.string().datetime(), identityToken: z.string().max(6000).optional() });
export const DecisionSchema = z.object({ verificationId: z.string().min(1), decision: z.enum(["issue_with_limitations", "continue_review"]), caseToken: z.string().max(6000).optional() });
export const QueueSchema = z.object({ caseTokens: z.array(z.string().max(6000)).max(50).default([]) });
export const CredentialQuerySchema = z.object({ credentialId: z.string().min(1).max(6000), discloseIdentity: z.enum(["true", "false"]).default("false"), verifierId: z.string().optional(), disclosureToken: z.string().max(6000).optional() });

export function json(data: unknown, status = 200): Response { return Response.json(data, { status }); }
export function errorResponse(status: number, code: string, message: string): Response { return json({ error: { code, message } }, status); }
export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<{ value: T } | { response: Response }> {
  let body: unknown;
  try { body = await request.json(); } catch { return { response: errorResponse(400, "malformed_json", "Request body must be valid JSON.") }; }
  const parsed = schema.safeParse(body);
  return parsed.success ? { value: parsed.data } : { response: errorResponse(400, "invalid_input", "Request body failed validation.") };
}

export async function seedDemoCredential(): Promise<Credential | undefined> {
  const existing = apiState.credentials.get("demo-credential-v1");
  if (existing) return existing;
  apiState.seeded = true;
  const signingSecret = runtime.process?.env?.VERITY_SIGNING_SECRET;
  if (!signingSecret || signingSecret.length < 32) return undefined;
  const { signCredential } = await import("./credential.ts");
  const credential = await signCredential({ id: "demo-credential-v1", issuer: "Verity", pseudonymousSubject: "subject-genuine-demo", skill: "Python programming", workScore: 0.83,
    evidencePeriod: { start: new Date(Date.now() - 89 * 86_400_000).toISOString().slice(0, 10), end: new Date().toISOString().slice(0, 10) },
    parameters: [
      { label: "Steady work", score: 0.86, evidence: "Example record: work spread across many days in 90.", reason: "Work is spread over many days, not dumped in one go." },
      { label: "Clear commit messages", score: 0.88, evidence: "Example record: commit messages say what changed.", reason: "Commit messages mostly say what changed and why." },
      { label: "Mistakes fixed", score: 0.78, evidence: "Example record: bug-fix commits appear through the window.", reason: "The record shows real bugs being found and fixed." },
      { label: "Working with others", score: 0.74, evidence: "Example record: pull requests and reviews with other people.", reason: "Pull requests and reviews show work with other people." },
      { label: "Finished projects", score: 0.9, evidence: "Example record: main projects carry a README and tests.", reason: "Main projects explain themselves and carry tests." },
      { label: "Recent work", score: 0.95, evidence: "Example record: latest work is current.", reason: "Work is current, not only from long ago." },
      { label: "Range of projects", score: 0.8, evidence: "Example record: several projects in more than one language.", reason: "Several own projects across more than one language." },
      { label: "Work in steady pieces", score: 0.84, evidence: "Example record: work arrives in steady pieces.", reason: "Work arrives in steady pieces, not one big dump." },
      { label: "Fixes after mistakes", score: 0.78, evidence: "Example record: fixes follow mistakes in the record.", reason: "Mistakes are followed by visible fixes." },
      { label: "Work in other projects", score: 0.7, evidence: "Example record: pull requests in other people's projects.", reason: "Pull requests in other people's projects show work beyond own repos." },
      { label: "Human time pattern", score: 0.88, evidence: "Example record: work times vary through the day.", reason: "Work times vary like a real person's day." },
      { label: "Work growing over time", score: 0.85, evidence: "Example record: recent weeks match earlier weeks.", reason: "Recent work is as strong as or stronger than earlier work." },
    ],
    scoreReasons: ["Example card — not a real student. A real card carries the same 12 parameters and reasons from checked work."],
    confidence: { score: 0.88, band: "high", factors: ["synthetic_demo"] }, integrityStatus: "low", issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(), version: "demo-v1" });
  apiState.credentials.set(credential.id, credential);
  apiState.credentialOwners.set(credential.id, "student-demo");
  apiState.identities.set(credential.pseudonymousSubject, { pseudonymousSubject: credential.pseudonymousSubject, displayName: "Sample student (example)" });
  return credential;
}

export type ReviewCase = { verificationId: string; personaId: string; displayName: string; subject?: string; reasons: string[]; evidenceReferences: string[]; synthetic: boolean; seeded?: boolean };

export async function makeReviewCaseToken(reviewCase: ReviewCase): Promise<string> {
  const { signStatelessToken } = await import("./credential.ts");
  return signStatelessToken({ kind: "review_case", ...reviewCase, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() });
}

export async function readReviewCaseToken(token: string): Promise<ReviewCase | undefined> {
  const { verifyStatelessToken } = await import("./credential.ts");
  const payload = await verifyStatelessToken(token, "review_case");
  if (!payload || typeof payload.verificationId !== "string") return undefined;
  return {
    verificationId: payload.verificationId,
    personaId: typeof payload.personaId === "string" ? payload.personaId : "unknown",
    displayName: typeof payload.displayName === "string" ? payload.displayName : "Synthetic persona",
    ...(typeof payload.subject === "string" && payload.subject ? { subject: payload.subject } : {}),
    reasons: Array.isArray(payload.reasons) ? payload.reasons.filter((x): x is string => typeof x === "string") : [],
    evidenceReferences: Array.isArray(payload.evidenceReferences) ? payload.evidenceReferences.filter((x): x is string => typeof x === "string") : [],
    synthetic: payload.synthetic === true,
    ...(payload.seeded === true ? { seeded: true } : {}),
  };
}

/** Deterministic seeded synthetic cases so the reviewer queue is never
 *  empty just because a serverless instance restarted. Clearly labelled. */
export async function seededReviewCases(): Promise<Array<ReviewCase & { caseToken: string }>> {
  const [{ SYNTHETIC_PERSONAS }, { assessIntegrity }] = await Promise.all([import("./data.ts"), import("./integrity.ts")]);
  const cases: Array<ReviewCase & { caseToken: string }> = [];
  for (const persona of SYNTHETIC_PERSONAS.filter((entry) => entry.label === "scripted" || entry.label === "padded" || entry.label === "edited")) {
    const records = persona.records.map((r, i) => ({ ...r, id: `${persona.id}-${i}`, witnessStatus: r.witnessRecord.status, edited: r.edited, revisionCount: r.revisionCount }));
    const integrity = assessIntegrity({ records });
    const reviewCase: ReviewCase = {
      verificationId: `seeded-review-${persona.id}`,
      personaId: persona.id,
      displayName: persona.displayName,
      subject: `seeded-${persona.id}`,
      reasons: [...integrity.reasonCodes],
      evidenceReferences: records.map((record) => `activity:${record.id}`),
      synthetic: true,
      seeded: true,
    };
    cases.push({ ...reviewCase, caseToken: await makeReviewCaseToken(reviewCase) });
  }
  return cases;
}

// --- Rate limiting -----------------------------------------------------------
// Per-IP fixed windows. PostgreSQL-backed when configured (shared across
// serverless instances), in-memory otherwise. Protects the free LLM quota
// from a script looping verification starts.
const rateBuckets = new Map<string, { start: number; hits: number }>();
export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip") || "local";
}
export async function rateLimit(request: Request, action: string, limit: number, windowSeconds = 3600): Promise<boolean> {
  const bucket = `${action}:${clientIp(request)}`;
  const { consumeRateLimitDb } = await import("./db.ts");
  const dbResult = await consumeRateLimitDb(bucket, limit, windowSeconds).catch(() => undefined);
  if (dbResult !== undefined) return dbResult;
  const now = Date.now();
  const entry = rateBuckets.get(bucket);
  if (!entry || now - entry.start >= windowSeconds * 1000) {
    rateBuckets.set(bucket, { start: now, hits: 1 });
    return true;
  }
  entry.hits += 1;
  return entry.hits <= limit;
}
export function tooMany(): Response {
  return errorResponse(429, "rate_limited", "Too many requests. Please wait a little and try again.");
}

// --- Daily check usage -------------------------------------------------------
// One generous, visible allowance: 20 verification checks per student per
// day (Asia/Kolkata calendar day). The UI shows how many are left before
// the student presses Check, and the start route enforces the same count
// server-side — the displayed number is the real number, never decoration.
// Counted atomically in Redis when REDIS_URL is configured (Phase 3,
// lib/redis-usage.ts), with the PostgreSQL counter kept as a write-through
// backup and this instance's memory as a last mirror. Every read
// reconciles with max(redis, database, memory) and Redis is seeded from
// that floor after an outage, so a Redis failure can delay the fast path
// but can never hand spent checks back. Without Redis the behaviour is
// exactly the database/memory path from before.
export const DAILY_CHECK_LIMIT = 20;
export type CheckUsage = { limit: number; used: number; remaining: number; resetsAt: string };
function istDay(now = new Date()): { day: string; resetsAt: string } {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  // Next IST midnight = 18:30 UTC on the IST calendar day.
  const resetsAt = new Date(`${day}T18:30:00.000Z`).toISOString();
  return { day, resetsAt };
}
function usageBucket(subject: string): { bucket: string; resetsAt: string } {
  const { day, resetsAt } = istDay();
  return { bucket: `check-usage:${day}:${subject}`, resetsAt };
}
function toUsage(used: number, resetsAt: string): CheckUsage {
  const capped = Math.min(used, DAILY_CHECK_LIMIT);
  return { limit: DAILY_CHECK_LIMIT, used: capped, remaining: DAILY_CHECK_LIMIT - capped, resetsAt };
}
const usageBuckets = new Map<string, number>();
function pruneUsageBuckets(bucket: string): void {
  // Buckets carry the IST date; yesterday's mirrors are dead weight.
  const today = bucket.split(":")[1];
  for (const key of usageBuckets.keys()) {
    if (key.split(":")[1] !== today) usageBuckets.delete(key);
  }
}
export async function peekCheckUsage(subject: string): Promise<CheckUsage> {
  const { bucket, resetsAt } = usageBucket(subject);
  pruneUsageBuckets(bucket);
  const [{ peekUsageDb }, { peekUsageRedis }] = await Promise.all([import("./db.ts"), import("./redis-usage.ts")]);
  const [redisUsed, dbUsed] = await Promise.all([
    peekUsageRedis(bucket).catch(() => undefined),
    peekUsageDb(bucket).catch(() => undefined),
  ]);
  const known = [redisUsed, dbUsed, usageBuckets.get(bucket)].filter((value): value is number => typeof value === "number");
  return toUsage(known.length ? Math.max(...known) : 0, resetsAt);
}
export async function consumeCheckUsage(subject: string): Promise<{ allowed: boolean; usage: CheckUsage }> {
  const { bucket, resetsAt } = usageBucket(subject);
  pruneUsageBuckets(bucket);
  const [{ consumeUsageDb, peekUsageDb }, { consumeUsageRedis }] = await Promise.all([import("./db.ts"), import("./redis-usage.ts")]);
  // Floor = highest count already known outside Redis. It seeds the
  // atomic Redis script, so checks spent during a Redis outage (via
  // the database/memory fallback) are never handed back on recovery.
  const dbBefore = await peekUsageDb(bucket).catch(() => undefined);
  const floor = Math.max(dbBefore ?? 0, usageBuckets.get(bucket) ?? 0);
  const redis = await consumeUsageRedis(bucket, { limit: DAILY_CHECK_LIMIT, expiresAtMs: Date.parse(resetsAt), floor }).catch(() => undefined);
  if (redis) {
    if (!redis.allowed) {
      const used = Math.max(redis.used, floor);
      usageBuckets.set(bucket, used);
      return { allowed: false, usage: toUsage(used, resetsAt) };
    }
    // Write-through backup: the database count stays current, so a
    // later Redis outage falls back to the real number, not zero.
    const dbUsed = await consumeUsageDb(bucket).catch(() => undefined);
    const used = Math.max(redis.used, dbUsed ?? 0);
    usageBuckets.set(bucket, used);
    return { allowed: used <= DAILY_CHECK_LIMIT, usage: toUsage(used, resetsAt) };
  }
  // Redis not configured or unavailable: the pre-Phase-3 path.
  if (floor >= DAILY_CHECK_LIMIT) return { allowed: false, usage: toUsage(floor, resetsAt) };
  const dbUsed = await consumeUsageDb(bucket).catch(() => undefined);
  const used = Math.max(dbUsed ?? 0, floor + 1);
  usageBuckets.set(bucket, used);
  return { allowed: used <= DAILY_CHECK_LIMIT, usage: toUsage(used, resetsAt) };
}
