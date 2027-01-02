import { CredentialQuerySchema, apiState, auth, errorResponse, json, rateLimit, tooMany } from "../../../../lib/api.ts";
import { seedDemoCredential } from "../../../../lib/api.ts";
import { credentialSummary, decodeCredentialToken, peekCredentialToken, verifyCredential, discloseIdentity, verifyStatelessToken } from "../../../../lib/credential.ts";
import { credentialRevoked, findCredential, findGrantDisplayName, grantRevoked, isDatabaseConfigured, recordAudit } from "../../../../lib/db.ts";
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
  if (query.data.discloseIdentity === "true" && query.data.verifierId && checked.valid) {
    // Fail closed: a signed disclosure token alone never reveals the
    // name. It is honoured only with a live grant in the shared DB, or
    // (no DB configured at all) a live in-memory grant on this instance,
    // and never after a revoke tombstone. DB configured but unreachable
    // means the name stays hidden.
    const subject = credential.pseudonymousSubject;
    const verifierId = query.data.verifierId;
    const grantPayload = query.data.disclosureToken
      ? await verifyStatelessToken(query.data.disclosureToken, "disclosure_grant")
      : undefined;
    const revoked = await grantRevoked(subject, verifierId);
    const dbName = revoked === false ? await findGrantDisplayName(subject, verifierId) : undefined;
    const memoryGrant = apiState.grants.get(`${subject}:${verifierId}`);
    const memoryLive = Boolean(memoryGrant && !memoryGrant.revokedAt && Date.parse(memoryGrant.expiresAt) > Date.now());
    const tokenMatches = Boolean(grantPayload
      && grantPayload.pseudonymousSubject === subject
      && grantPayload.verifierId === verifierId
      && typeof grantPayload.displayName === "string");
    let displayName: string | undefined;
    if (!apiState.revokedDisclosures.has(subject) && revoked !== true) {
      if (dbName) displayName = dbName;
      else if (tokenMatches && memoryLive && (revoked === false || !isDatabaseConfigured())) {
        displayName = grantPayload!.displayName as string;
      } else if (memoryLive && (revoked !== undefined || !isDatabaseConfigured())) {
        const identity = await discloseIdentity(apiState.identities.get(subject), credential, verifierId, (s2, viewer) => apiState.grants.get(`${s2}:${viewer}`), new Date());
        displayName = identity?.displayName;
      }
    }
    if (displayName) {
      response.identity = { pseudonymousSubject: subject, displayName };
      (response.fieldsDisclosed as string[]).push("identity.displayName");
    }
  }
  await recordAudit(verifier, "credential_verified", credential.id, { valid: checked.valid, disclosed: Boolean(response.identity) });
  return json(response);
}
