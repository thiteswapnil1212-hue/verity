import { errorResponse, json, rateLimit, tooMany } from "../../../../lib/api.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { searchBlindProfiles } from "../../../../lib/db.ts";
// Blind search: skill and verified work only. No name, college or GitHub.
export async function GET(request: Request) {
  const account = await accountFromRequest(request);
  if (!account || account.role !== "recruiter") return errorResponse(401, "unauthorized", "Recruiter sign-in required.");
  if (!(await rateLimit(request, "recruiter-search", 120))) return tooMany();
  const skill = (new URL(request.url).searchParams.get("skill") ?? "").slice(0, 60);
  const profiles = await searchBlindProfiles(account.id, skill);
  return profiles ? json({ profiles }) : errorResponse(503, "unavailable", "Search is not available right now.");
}
