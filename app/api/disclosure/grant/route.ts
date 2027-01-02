import { GrantSchema, apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { IdentityDisclosureGrantSchema } from "../../../../lib/contracts.ts";
import { seedDemoCredential } from "../../../../lib/api.ts";
import { decodeCredentialToken, signStatelessToken, verifyStatelessToken } from "../../../../lib/credential.ts";
import { findCredential, recordAudit, recordGrant } from "../../../../lib/db.ts";
export async function POST(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const subject = account?.role === "student" ? account.id : auth(request, "student"); if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  const parsed = await readJson(request, GrantSchema); if ("response" in parsed) return parsed.response;
  if (Date.parse(parsed.value.expiresAt) <= Date.now()) return errorResponse(400, "invalid_input", "Grant expiry must be in the future.");
  if (Date.parse(parsed.value.expiresAt) > Date.now() + 7 * 86_400_000) return errorResponse(400, "invalid_input", "Name sharing can last at most 7 days.");
  await seedDemoCredential();
  const credential = await decodeCredentialToken(parsed.value.credentialId) ?? await findCredential(parsed.value.credentialId) ?? apiState.credentials.get(parsed.value.credentialId);
  if (!credential) return errorResponse(404, "not_found", "Credential not found.");
  // Identity comes from the student's signed identity claim, or the stored
  // demo identity. Only the credential owner can disclose it.
  const identityPayload = parsed.value.identityToken
    ? await verifyStatelessToken(parsed.value.identityToken, "identity_claim")
    : undefined;
  const owner = apiState.credentialOwners.get(credential.id)
    ?? (typeof identityPayload?.owner === "string" ? identityPayload.owner : undefined)
    ?? (credential.pseudonymousSubject === subject ? subject : undefined);
  if (owner !== subject && !(owner?.startsWith("sample:") && owner.endsWith(`:${subject}`))) return errorResponse(403, "forbidden", "Credential belongs to another student.");
  const displayName = identityPayload && identityPayload.pseudonymousSubject === credential.pseudonymousSubject && typeof identityPayload.displayName === "string"
    ? identityPayload.displayName
    : apiState.identities.get(credential.pseudonymousSubject)?.displayName;
  if (!displayName) return errorResponse(409, "identity_unavailable", "No identity claim is stored for this credential.");
  const grant = IdentityDisclosureGrantSchema.parse({ pseudonymousSubject: credential.pseudonymousSubject, verifierId: parsed.value.verifierId, expiresAt: parsed.value.expiresAt, revokedAt: null });
  apiState.revokedDisclosures.delete(grant.pseudonymousSubject);
  apiState.grants.set(`${grant.pseudonymousSubject}:${grant.verifierId}`, grant);
  apiState.identities.set(credential.pseudonymousSubject, { pseudonymousSubject: credential.pseudonymousSubject, displayName });
  await recordGrant(grant.pseudonymousSubject, grant.verifierId, displayName, grant.expiresAt);
  await recordAudit(subject, "disclosure_granted", credential.id, { verifierId: grant.verifierId });
  const disclosureToken = await signStatelessToken({ kind: "disclosure_grant", pseudonymousSubject: credential.pseudonymousSubject, displayName, verifierId: grant.verifierId, credentialId: credential.id, expiresAt: grant.expiresAt });
  return json({ granted: true, credentialId: credential.id, verifierId: grant.verifierId, expiresAt: grant.expiresAt, disclosureToken });
}
