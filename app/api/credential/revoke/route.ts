import { z } from "zod";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
import { decodeCredentialToken, verifyStatelessToken } from "../../../../lib/credential.ts";
import { findCredential, recordAudit, revokeCredentialDb } from "../../../../lib/db.ts";

const Body = z.object({ credentialId: z.string().min(1).max(6000), identityToken: z.string().max(6000).optional() });

// The student who owns a card (or a reviewer) can revoke it. Revocation is
// checked on every verify, including the signed-token path.
export async function POST(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const student = account?.role === "student" ? account.id : auth(request, "student");
  const reviewer = auth(request, "reviewer");
  if (!student && !reviewer) return errorResponse(401, "unauthorized", "Authorization required.");
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const credential = await decodeCredentialToken(parsed.value.credentialId)
    ?? await findCredential(parsed.value.credentialId)
    ?? apiState.credentials.get(parsed.value.credentialId);
  if (!credential) return errorResponse(404, "not_found", "Credential not found.");
  if (!reviewer) {
    const identityPayload = parsed.value.identityToken
      ? await verifyStatelessToken(parsed.value.identityToken, "identity_claim") : undefined;
    const owner = apiState.credentialOwners.get(credential.id)
      ?? (typeof identityPayload?.owner === "string" ? identityPayload.owner : undefined)
      ?? (credential.pseudonymousSubject === student ? student : undefined);
    if (owner !== student && !(owner?.startsWith("sample:") && owner.endsWith(`:${student}`))) return errorResponse(403, "forbidden", "Credential belongs to another student.");
  }
  apiState.revokedCredentials.add(credential.id);
  await revokeCredentialDb(credential.id);
  await recordAudit(reviewer ?? student ?? "unknown", "credential_revoked", credential.id, {});
  return json({ revoked: true, credentialId: credential.id });
}
