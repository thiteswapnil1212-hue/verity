import { z } from "zod";
import { issueChallengeAttempt, visibleChallenge } from "../../../../lib/challenge.ts";
import { apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
const Body = z.object({ challengeId: z.enum(["bounded-positive-sum-v1", "bounded-range-count-v1", "clamped-sum-v1"]), verificationId: z.string().min(1) });
export async function POST(request: Request): Promise<Response> {
  const subject = auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  if (!apiState.verifications.has(parsed.value.verificationId)) return errorResponse(404, "not_found", "Verification not found.");
  const challenge = visibleChallenge(parsed.value.challengeId); if (!challenge) return errorResponse(404, "not_found", "Challenge not found.");
  try { const attempt = await issueChallengeAttempt(apiState.challenges, subject, new Date(), 30 * 60 * 1000, challenge.id); apiState.tokenVerification.set(attempt.token, parsed.value.verificationId); return json({ challengeId: challenge.id, operation: challenge.operation, prompt: challenge.prompt, visibleTests: challenge.visibleExamples, ...attempt }); }
  catch { return errorResponse(400, "challenge_unavailable", "Challenge could not be started."); }
}
