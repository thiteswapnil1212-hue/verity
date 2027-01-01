import { z } from "zod";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { errorResponse, json, rateLimit, readJson, tooMany } from "../../../../lib/api.ts";
import { markGitHubVerified, setGitHubVerificationCode, updateProfile } from "../../../../lib/db.ts";
import { verifyGitHubOwnership } from "../../../../lib/github.ts";
const Body = z.object({ githubUsername: z.string().trim().min(1).max(39).regex(/^[A-Za-z0-9-]+$/), check: z.boolean().default(false) });
export async function POST(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  if (!account || account.role !== "student") return errorResponse(401, "unauthorized", "Sign in as a student first, then prove this GitHub is yours.");
  if (!(await rateLimit(request, "github-verify", 20))) return tooMany();
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const username = parsed.value.githubUsername;
  await updateProfile(account.id, { displayName: account.displayName, skill: account.skill, githubUsername: username, company: account.company });
  let code = account.githubVerificationCode;
  if (!code) { code = `verity-${crypto.randomUUID().slice(0, 8)}`; await setGitHubVerificationCode(account.id, code); }
  if (!parsed.value.check) return json({ code, verified: account.githubVerified && account.githubUsername.toLowerCase() === username.toLowerCase() });
  const found = await verifyGitHubOwnership(username, code);
  if (!found) return json({ code, verified: false, message: "We could not find your code yet. Put it in your GitHub bio or profile README, save, then check again." });
  await markGitHubVerified(account.id, username);
  return json({ code, verified: true, message: "GitHub ownership verified. This work is yours." });
}
