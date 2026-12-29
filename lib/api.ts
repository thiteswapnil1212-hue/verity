import "server-only";

import { z } from "zod";
import { createChallengeAttemptStore, type ChallengeAttemptStore } from "./challenge.ts";
import type { Credential, IdentityClaim, IdentityDisclosureGrant, TraceEvent } from "./contracts.ts";

export type VerificationRow = { id: string; subject: string; persona: string; displayName: string; outcome: string; trace: TraceEvent[]; credentialId?: string; reasons: string[]; evidenceReferences: string[] };
export type ApiState = { challenges: ChallengeAttemptStore; verifications: Map<string, VerificationRow>; credentials: Map<string, Credential>; identities: Map<string, IdentityClaim>; grants: Map<string, IdentityDisclosureGrant>; credentialOwners: Map<string, string>; challengeRetryCounts: Map<string, number>; tokenVerification: Map<string, string>; seeded: boolean };
const globalState = globalThis as typeof globalThis & { __verityApiState?: ApiState };
export const apiState: ApiState = globalState.__verityApiState ??= { challenges: createChallengeAttemptStore(), verifications: new Map(), credentials: new Map(), identities: new Map(), grants: new Map(), credentialOwners: new Map(), challengeRetryCounts: new Map(), tokenVerification: new Map(), seeded: false };

const runtime = globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } };
export function auth(request: Request, role: "student" | "reviewer" | "verifier"): string | undefined {
  const token = runtime.process?.env?.[role === "student" ? "VERITY_STUDENT_TOKEN" : role === "reviewer" ? "VERITY_REVIEWER_TOKEN" : "VERITY_VERIFIER_TOKEN"];
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/u, "");
  return token && provided === token ? `${role}-demo` : undefined;
}

export const PersonaRequestSchema = z.object({ personaId: z.enum(["persona-genuine", "persona-edited", "persona-scripted", "persona-padded", "persona-irregular_genuine", "persona-sync_mismatch"]) });
export const ChallengeStartSchema = z.object({ challengeId: z.enum(["bounded-positive-sum-v1", "bounded-range-count-v1", "clamped-sum-v1"]) });
export const ChallengeSubmitSchema = z.object({ token: z.string().min(20).max(200), verificationId: z.string().min(1), submission: z.unknown() });
export const GrantSchema = z.object({ credentialId: z.string().min(1), verifierId: z.string().min(1).max(100), expiresAt: z.string().datetime() });
export const DecisionSchema = z.object({ verificationId: z.string().min(1), decision: z.enum(["issue_with_limitations", "continue_review"]) });
export const CredentialQuerySchema = z.object({ credentialId: z.string().min(1), discloseIdentity: z.enum(["true", "false"]).default("false"), verifierId: z.string().optional() });

export function json(data: unknown, status = 200): Response { return Response.json(data, { status }); }
export function errorResponse(status: number, code: string, message: string): Response { return json({ error: { code, message } }, status); }
export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<{ value: T } | { response: Response }> {
  let body: unknown;
  try { body = await request.json(); } catch { return { response: errorResponse(400, "malformed_json", "Request body must be valid JSON.") }; }
  const parsed = schema.safeParse(body);
  return parsed.success ? { value: parsed.data } : { response: errorResponse(400, "invalid_input", "Request body failed validation.") };
}

export async function seedDemoCredential(): Promise<Credential | undefined> {
  if (apiState.seeded) return [...apiState.credentials.values()][0];
  apiState.seeded = true;
  const signingSecret = runtime.process?.env?.VERITY_SIGNING_SECRET;
  if (!signingSecret || signingSecret.length < 32) return undefined;
  const { signCredential } = await import("./credential.ts");
  const credential = await signCredential({ id: "demo-credential-v1", issuer: "Verity synthetic demo", pseudonymousSubject: "subject-genuine-demo", skill: "sample-skill", evidencePeriod: { start: "2026-11-30", end: "2026-12-29" }, confidence: { score: 0.8, band: "high", factors: ["synthetic_demo"] }, integrityStatus: "low", issuedAt: "2026-12-29T00:00:00.000Z", expiresAt: "2030-01-01T00:00:00.000Z", version: "demo-v1" });
  apiState.credentials.set(credential.id, credential);
  apiState.credentialOwners.set(credential.id, "student-demo");
  apiState.identities.set(credential.pseudonymousSubject, { pseudonymousSubject: credential.pseudonymousSubject, displayName: "Synthetic Genuine Persona" });
  return credential;
}
