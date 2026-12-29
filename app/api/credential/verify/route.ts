import { CredentialQuerySchema, apiState, auth, errorResponse, json } from "../../../../lib/api.ts";
import { seedDemoCredential } from "../../../../lib/api.ts";
import { credentialSummary, verifyCredential, discloseIdentity } from "../../../../lib/credential.ts";
export async function GET(request: Request): Promise<Response> {
  const verifier = auth(request, "verifier"); if (!verifier) return errorResponse(401, "unauthorized", "Verifier authorization required.");
  const query = CredentialQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams)); if (!query.success) return errorResponse(400, "invalid_input", "Credential query is invalid.");
  await seedDemoCredential(); const credential = apiState.credentials.get(query.data.credentialId); if (!credential) return errorResponse(404, "not_found", "Credential not found.");
  const checked = await verifyCredential(credential, new Date());
  const credentialFields = ["id", "issuer", "pseudonymousSubject", "skill", "evidencePeriod", "confidence", "integrityStatus", "issuedAt", "expiresAt", "version"];
  const response: Record<string, unknown> = {
    synthetic: true,
    valid: checked.valid,
    reason: checked.reason,
    credential: { id: credential.id, issuer: credential.issuer, pseudonymousSubject: credential.pseudonymousSubject, skill: credential.skill, evidencePeriod: credential.evidencePeriod, confidence: credential.confidence, integrityStatus: credential.integrityStatus, issuedAt: credential.issuedAt, expiresAt: credential.expiresAt, version: credential.version },
    summaries: { en: credentialSummary(credential, "en"), hi: credentialSummary(credential, "hi") },
    fieldsDisclosed: [...credentialFields],
  };
  if (query.data.discloseIdentity === "true" && query.data.verifierId) {
    const identity = await discloseIdentity(apiState.identities.get(credential.pseudonymousSubject), credential, query.data.verifierId, (subject, viewer) => apiState.grants.get(`${subject}:${viewer}`), new Date());
    if (identity) {
      response.identity = identity;
      (response.fieldsDisclosed as string[]).push("identity.displayName");
    }
  }
  return json(response);
}
