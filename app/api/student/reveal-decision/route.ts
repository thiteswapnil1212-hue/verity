import { z } from "zod";
import { errorResponse, json, readJson } from "../../../../lib/api.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { credentialOwner, decideRevealRequest, recordAudit, recordGrant } from "../../../../lib/db.ts";
const Body = z.object({ requestId: z.string().min(1).max(200), approve: z.boolean() });
export async function POST(request: Request) {
  const account = await accountFromRequest(request);
  if (!account || account.role !== "student") return errorResponse(401, "unauthorized", "Student sign-in required.");
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const decided = await decideRevealRequest(parsed.value.requestId, account.id, parsed.value.approve);
  if (!decided) return errorResponse(404, "not_found", "This request is no longer pending.");
  if (parsed.value.approve) {
    const owner = await credentialOwner(decided.credentialId);
    if (owner) await recordGrant(owner.subject, decided.recruiterId, account.displayName, new Date(Date.now() + 24 * 3600_000).toISOString());
  }
  await recordAudit(account.id, parsed.value.approve ? "disclosure_granted" : "reveal_denied", decided.credentialId, { recruiterId: decided.recruiterId });
  return json({ decided: true, approved: parsed.value.approve });
}
