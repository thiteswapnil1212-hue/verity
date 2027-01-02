import { z } from "zod";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
import { decodeCredentialToken, verifyStatelessToken } from "../../../../lib/credential.ts";
import { findCredential, isDatabaseConfigured, recordAudit, revokeGrantsDb } from "../../../../lib/db.ts";
const Body = z.object({ credentialId: z.string().min(1).max(6000), identityToken: z.string().max(6000).optional() });
// Stop sharing: every name reveal ends now. The card itself stays valid
// with the name hidden; revoking the whole card is a separate action.
export async function POST(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const student = account?.role === "student" ? account.id : auth(request, "student"); if (!student) return errorResponse(401, "unauthorized", "Student authorization required.");
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const credential = await decodeCredentialToken(parsed.value.credentialId) ?? await findCredential(parsed.value.credentialId) ?? apiState.credentials.get(parsed.value.credentialId);
  if (!credential) return errorResponse(404, "not_found", "Credential not found.");
  const identityPayload = parsed.value.identityToken ? await verifyStatelessToken(parsed.value.identityToken, "identity_claim") : undefined;
  const owner = apiState.credentialOwners.get(credential.id) ?? (typeof identityPayload?.owner === "string" ? identityPayload.owner : undefined) ?? (credential.pseudonymousSubject === student ? student : undefined);
  if (owner !== student && !(owner?.startsWith("sample:") && owner.endsWith(`:${student}`))) return errorResponse(403, "forbidden", "Credential belongs to another student.");
  for (const key of [...apiState.grants.keys()]) if (key.startsWith(`${credential.pseudonymousSubject}:`)) apiState.grants.delete(key);
  // Tombstone first: even if the DB write fails, this instance will not
  // honour an old signed disclosure token again.
  apiState.revokedDisclosures.add(credential.pseudonymousSubject);
  const persisted = await revokeGrantsDb(credential.pseudonymousSubject);
  if (!persisted && isDatabaseConfigured()) {
    // Do not claim sharing stopped everywhere when the shared store did
    // not record it; the student can retry. Identity stays hidden here.
    return errorResponse(503, "revoke_unavailable", "Name sharing could not be stopped everywhere yet. Please try again.");
  }
  await recordAudit(student, "disclosure_stopped", credential.id, {});
  return json({ stopped: true, credentialId: credential.id });
}
