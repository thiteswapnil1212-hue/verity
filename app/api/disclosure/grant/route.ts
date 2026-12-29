import { GrantSchema, apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
import { IdentityDisclosureGrantSchema } from "../../../../lib/contracts.ts";
import { seedDemoCredential } from "../../../../lib/api.ts";
export async function POST(request: Request): Promise<Response> {
  const subject = auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  const parsed = await readJson(request, GrantSchema); if ("response" in parsed) return parsed.response;
  if (Date.parse(parsed.value.expiresAt) <= Date.now()) return errorResponse(400, "invalid_input", "Grant expiry must be in the future.");
  const credential = await seedDemoCredential(); if (!credential) return errorResponse(503, "signing_unavailable", "Demo credential is unavailable.");
  const grant = IdentityDisclosureGrantSchema.parse({ pseudonymousSubject: credential.pseudonymousSubject, verifierId: parsed.value.verifierId, expiresAt: parsed.value.expiresAt, revokedAt: null });
  apiState.grants.set(`${grant.pseudonymousSubject}:${grant.verifierId}`, grant);
  return json({ granted: true, verifierId: grant.verifierId, expiresAt: grant.expiresAt });
}
