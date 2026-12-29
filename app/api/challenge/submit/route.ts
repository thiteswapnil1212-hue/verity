import { apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
import { ChallengeSubmitSchema } from "../../../../lib/api.ts";
import { evaluateChallengeAttempt } from "../../../../lib/challenge.ts";
import { resumeVerification } from "../../../../lib/graph.ts";
import { issueCredential } from "../../../../lib/credential.ts";
type Resumer = typeof resumeVerification;
let resumer: Resumer = resumeVerification;
export function setVerificationResumerForTest(testResumer: Resumer): void { resumer = testResumer; }
export async function POST(request: Request): Promise<Response> {
  const subject = auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  const parsed = await readJson(request, ChallengeSubmitSchema); if ("response" in parsed) return parsed.response;
  if (!apiState.verifications.has(parsed.value.verificationId)) return errorResponse(404, "not_found", "Verification not found.");
  if (apiState.tokenVerification.get(parsed.value.token) !== parsed.value.verificationId) return errorResponse(400, "invalid_attempt", "Challenge attempt is invalid or belongs to another verification.");
  const retries = apiState.challengeRetryCounts.get(parsed.value.verificationId) ?? 0;
  if (retries >= 2) return errorResponse(409, "retry_limit", "Challenge retry limit reached.");
  try {
    const scored = await evaluateChallengeAttempt(apiState.challenges, parsed.value.token, parsed.value.submission, new Date());
    apiState.challengeRetryCounts.set(parsed.value.verificationId, retries + 1);
    apiState.tokenVerification.delete(parsed.value.token);
    const resumed = await resumer(parsed.value.verificationId, scored.result.score ?? 0);
    const row = apiState.verifications.get(parsed.value.verificationId);
    if (row) { row.outcome = resumed.outcome ?? "human_review"; row.trace = resumed.trace; }
    let credential: { id: string; signature: string } | undefined;
    if (resumed.outcome === "issue" || resumed.outcome === "issue_with_limitations") {
      const issued = await issueCredential({ issuer: "Verity synthetic demo", pseudonymousSubject: row?.subject ?? subject, skill: "sample-skill", evidencePeriod: { start: "2026-01-01", end: new Date().toISOString().slice(0, 10) }, confidence: { score: resumed.evidenceConfidence ?? 0.5, band: (resumed.evidenceConfidence ?? 0.5) >= 0.75 ? "high" : (resumed.evidenceConfidence ?? 0.5) >= 0.4 ? "moderate" : "low", factors: ["server_computed"] }, integrityStatus: resumed.integrityRisk ?? "unknown", expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() });
      apiState.credentials.set(issued.id, issued); credential = { id: issued.id, signature: issued.signature }; if (row) row.credentialId = issued.id;
    }
    return json({ result: scored.result, finalDecision: resumed.outcome ?? "human_review", ...(credential ? { credential } : {}), trace: resumed.trace });
  }
  catch { return errorResponse(400, "invalid_attempt", "Challenge attempt is invalid, expired, or already consumed."); }
}
