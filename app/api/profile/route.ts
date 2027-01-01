import { z } from "zod";
import { errorResponse, json, readJson } from "../../../lib/api.ts";
import { accountFromRequest } from "../../../lib/auth.ts";
import { updateProfile } from "../../../lib/db.ts";
const Body = z.object({ name: z.string().trim().min(1).max(60), skill: z.string().trim().max(60).default(""),
  githubUsername: z.string().trim().max(39).regex(/^[A-Za-z0-9-]*$/).default(""), company: z.string().trim().max(80).default("") });
export async function PATCH(request: Request) {
  const account = await accountFromRequest(request);
  if (!account) return errorResponse(401, "unauthorized", "Please sign in first.");
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const updated = await updateProfile(account.id, { displayName: parsed.value.name, skill: parsed.value.skill, githubUsername: parsed.value.githubUsername, company: parsed.value.company });
  return updated ? json({ account: updated }) : errorResponse(503, "unavailable", "Profile could not be saved.");
}
