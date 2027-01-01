import { z } from "zod";
import { errorResponse, json, rateLimit, readJson, tooMany } from "../../../../lib/api.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { createRevealRequest, credentialOwner, recordAudit } from "../../../../lib/db.ts";
const Body = z.object({ credentialId: z.string().min(1).max(200) });
export async function POST(request: Request) {
  const account = await accountFromRequest(request);
  if (!account || account.role !== "recruiter") return errorResponse(401, "unauthorized", "Recruiter sign-in required.");
  if (!(await rateLimit(request, "reveal-request", 60))) return tooMany();
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const owner = await credentialOwner(parsed.value.credentialId);
  if (!owner) return errorResponse(404, "not_found", "This card is not available.");
  const ok = await createRevealRequest(`reveal-${crypto.randomUUID()}`, parsed.value.credentialId, account.id, owner.owner);
  if (!ok) return errorResponse(503, "unavailable", "Request could not be sent.");
  await recordAudit(account.id, "reveal_requested", parsed.value.credentialId, { company: account.company });
  return json({ requested: true, message: "Name requested. The student decides — you will see the name here only if they approve." });
}
