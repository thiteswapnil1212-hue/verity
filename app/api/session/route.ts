import { errorResponse, json, makeDemoSession, rateLimit, tooMany } from "../../../lib/api.ts";

// Issues short-lived demo sessions for the student and employer experiences.
// Reviewer access is deliberately not issued here.
export async function GET(request: Request) {
  if (!(await rateLimit(request, "session", 60))) return tooMany();
  const student = makeDemoSession("student");
  const verifier = makeDemoSession("verifier");
  if (!student || !verifier) return errorResponse(503, "unavailable", "Demo sessions are not available right now.");
  return json({ student, verifier });
}
