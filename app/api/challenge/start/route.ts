import { z } from "zod";
import { visibleChallenge } from "../../../../lib/challenge.ts";
import { apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
import { signStatelessToken } from "../../../../lib/credential.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
const Body = z.object({ challengeId: z.enum(["bounded-positive-sum-v1", "bounded-range-count-v1", "clamped-sum-v1"]), verificationId: z.string().min(1) });
export async function POST(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const subject = account?.role === "student" ? account.id : auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const row = apiState.verifications.get(parsed.value.verificationId);
  if (!row) return errorResponse(404, "not_found", "Verification not found.");
  if (row.subject !== subject) return errorResponse(403, "forbidden", "Verification belongs to another student.");
  if (row.outcome !== "challenge_required") return errorResponse(409, "invalid_state", "This verification is not waiting for a challenge.");
  const retries = apiState.challengeRetryCounts.get(row.id) ?? 0;
  if (retries >= 2) return errorResponse(409, "retry_limit", "Challenge retry limit reached.");
  const challenge = visibleChallenge(parsed.value.challengeId); if (!challenge) return errorResponse(404, "not_found", "Challenge not found.");
  try {
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const token = await signStatelessToken({ kind: "challenge_attempt", verificationId: row.id, personaId: row.persona, displayName: row.displayName, subject, challengeId: challenge.id, retries, expiresAt });
    apiState.tokenVerification.set(token, row.id);
    return json({ challengeId: challenge.id, operation: challenge.operation, prompt: challenge.prompt, visibleTests: challenge.visibleExamples, token, expiresAt });
  } catch { return errorResponse(400, "challenge_unavailable", "Challenge could not be started."); }
}
