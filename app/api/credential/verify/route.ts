import { CredentialQuerySchema, apiState, auth, errorResponse, json, rateLimit, tooMany } from "../../../../lib/api.ts";
import { seedDemoCredential } from "../../../../lib/api.ts";
import { credentialSummary, decodeCredentialToken, peekCredentialToken, verifyCredential, discloseIdentity, verifyStatelessToken } from "../../../../lib/credential.ts";
import { credentialRevoked, findCredential, findGrantDisplayName, grantRevoked, recordAudit } from "../../../../lib/db.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
export async function GET(request: Request): Promise<Response> {
  const verifyStarted = performance.now();
  const account = await accountFromRequest(request);
  const verifier = account?.role === "recruiter" ? account.id : auth(request, "verifier"); if (!verifier) return errorResponse(401, "unauthorized", "Verifier authorization required.");
  if (!(await rateLimit(request, "credential-verify", 120))) return tooMany();
  const query = CredentialQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams)); if (!query.success) return errorResponse(400, "invalid_input", "Credential query is invalid.");
  await seedDemoCredential();
  // Stateless first: a signed credential token verifies on any instance.
  const trusted = await decodeCredentialToken(query.data.credentialId) ?? await findCredential(query.data.credentialId) ?? apiState.credentials.get(query.data.credentialId);
  // An edited card still reads as a card, but its seal no longer matches:
  // report it plainly as changed instead of "not found".
  const credential = trusted ?? peekCredentialToken(query.data.credentialId);
  if (!credential) return errorResponse(404, "not_found", "Credential not found.");
  const revoked = apiState.revokedCredentials.has(credential.id) || await credentialRevoked(credential.id);
  const checked = trusted ? await verifyCredential(credential, new Date(), revoked ? "revoked" : "active") : { valid: false, reason: "signature_mismatch" as const };
  const credentialFields = ["id", "issuer", "pseudonymousSubject", "skill", "workScore", "evidencePeriod", "confidence", "integrityStatus", "issuedAt", "expiresAt", "version", ...(credential.parameters ? ["parameters"] : []), ...(credential.scoreReasons ? ["scoreReasons"] : [])];
  const response: Record<string, unknown> = {
    synthetic: true,
    valid: checked.valid,
    reason: checked.reason,
    credential: { id: credential.id, issuer: credential.issuer, pseudonymousSubject: credential.pseudonymousSubject, skill: credential.skill, workScore: credential.workScore ?? null, evidencePeriod: credential.evidencePeriod, confidence: credential.confidence, integrityStatus: credential.integrityStatus, issuedAt: credential.issuedAt, expiresAt: credential.expiresAt, version: credential.version, ...(credential.parameters ? { parameters: credential.parameters } : {}), ...(credential.scoreReasons ? { scoreReasons: credential.scoreReasons } : {}) },
    summaries: { en: credentialSummary(credential, "en"), hi: credentialSummary(credential, "hi") },
    fieldsDisclosed: [...credentialFields],
    verificationTimeMs: Math.round(performance.now() - verifyStarted),
  };
  if (query.data.discloseIdentity === "true" && query.data.verifierId) {
    // Signed disclosure grant token (stateless) takes precedence.
    const grantPayload = query.data.disclosureToken
      ? await verifyStatelessToken(query.data.disclosureToken, "disclosure_grant")
      : undefined;
    if (grantPayload && checked.valid && !(await grantRevoked(credential.pseudonymousSubject, query.data.verifierId))
      && grantPayload.pseudonymousSubject === credential.pseudonymousSubject
      && grantPayload.verifierId === query.data.verifierId
      && typeof grantPayload.displayName === "string") {
      response.identity = { pseudonymousSubject: credential.pseudonymousSubject, displayName: grantPayload.displayName };
      (response.fieldsDisclosed as string[]).push("identity.displayName");
    } else if (checked.valid && await findGrantDisplayName(credential.pseudonymousSubject, query.data.verifierId).then((name) => {
      // Live disclosure grant persisted in PostgreSQL.
      if (name) response.identity = { pseudonymousSubject: credential.pseudonymousSubject, displayName: name };
      return Boolean(name);
    })) {
      (response.fieldsDisclosed as string[]).push("identity.displayName");
    } else {
      const identity = await discloseIdentity(apiState.identities.get(credential.pseudonymousSubject), credential, query.data.verifierId, (subject, viewer) => apiState.grants.get(`${subject}:${viewer}`), new Date());
      if (identity) {
        response.identity = identity;
        (response.fieldsDisclosed as string[]).push("identity.displayName");
      }
    }
  }
  await recordAudit(verifier, "credential_verified", credential.id, { valid: checked.valid, disclosed: Boolean(response.identity) });
  return json(response);
}
