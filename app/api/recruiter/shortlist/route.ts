import { z } from "zod";
import { errorResponse, json, readJson } from "../../../../lib/api.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { setShortlist } from "../../../../lib/db.ts";
const Body = z.object({ credentialId: z.string().min(1).max(200), save: z.boolean() });
export async function POST(request: Request) {
  const account = await accountFromRequest(request);
  if (!account || account.role !== "recruiter") return errorResponse(401, "unauthorized", "Recruiter sign-in required.");
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const ok = await setShortlist(account.id, parsed.value.credentialId, parsed.value.save);
  return ok ? json({ saved: parsed.value.save }) : errorResponse(503, "unavailable", "Shortlist could not be saved.");
}
