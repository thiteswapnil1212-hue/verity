import { GrantSchema, apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
import { IdentityDisclosureGrantSchema } from "../../../../lib/contracts.ts";
import { seedDemoCredential } from "../../../../lib/api.ts";
export async function POST(request: Request): Promise<Response> {
  const subject = auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  const parsed = await readJson(request, GrantSchema); if ("response" in parsed) return parsed.response;
  if (Date.parse(parsed.value.expiresAt) <= Date.now()) return errorResponse(400, "invalid_input", "Grant expiry must be in the future.");
  await seedDemoCredential();
  const credential = apiState.credentials.get(parsed.value.credentialId);
  if (!credential) return errorResponse(404, "not_found", "Credential not found.");
  // Only the authenticated student who owns this credential can disclose it.
  if (apiState.credentialOwners.get(credential.id) !== subject) return errorResponse(403, "forbidden", "Credential belongs to another student.");
  if (!apiState.identities.has(credential.pseudonymousSubject)) return errorResponse(409, "identity_unavailable", "No identity claim is stored for this credential.");
  const grant = IdentityDisclosureGrantSchema.parse({ pseudonymousSubject: credential.pseudonymousSubject, verifierId: parsed.value.verifierId, expiresAt: parsed.value.expiresAt, revokedAt: null });
  apiState.grants.set(`${grant.pseudonymousSubject}:${grant.verifierId}`, grant);
  return json({ granted: true, credentialId: credential.id, verifierId: grant.verifierId, expiresAt: grant.expiresAt });
}
