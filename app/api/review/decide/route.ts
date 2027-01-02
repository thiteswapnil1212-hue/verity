import { DecisionSchema, apiState, auth, errorResponse, json, readJson, readReviewCaseToken } from "../../../../lib/api.ts";
import { resumeVerification } from "../../../../lib/graph.ts";
import { encodeCredentialToken, issueCredential, signStatelessToken } from "../../../../lib/credential.ts";
import { recordAudit, recordCredential, recordReviewDecision } from "../../../../lib/db.ts";
export async function POST(request: Request): Promise<Response> {
  if (!auth(request, "reviewer")) return errorResponse(403, "forbidden", "Reviewer authorization required.");
  const parsed = await readJson(request, DecisionSchema); if ("response" in parsed) return parsed.response;
  const row = apiState.verifications.get(parsed.value.verificationId);
  const reviewCase = parsed.value.caseToken ? await readReviewCaseToken(parsed.value.caseToken) : undefined;
  if (parsed.value.caseToken && (!reviewCase || reviewCase.verificationId !== parsed.value.verificationId)) {
    return errorResponse(400, "invalid_case", "Review case token is invalid.");
  }
  if (!row && !reviewCase) return errorResponse(404, "not_found", "Verification not found.");
  if (parsed.value.decision === "issue_with_limitations" && apiState.decidedCases.has(parsed.value.verificationId)) {
    return errorResponse(409, "already_decided", "This case was already decided.");
  }
  if (parsed.value.decision === "issue_with_limitations") apiState.decidedCases.add(parsed.value.verificationId);

  let outcome: string;
  if (row) {
    try {
      const resumed = await resumeVerification(row.id, parsed.value.decision);
      outcome = resumed.outcome ?? "human_review";
      row.outcome = outcome;
      row.trace = resumed.trace;
    } catch {
      // Thread lived in another instance; the signed case token is the
      // authority for this synthetic review decision.
      outcome = parsed.value.decision === "issue_with_limitations" ? "issue_with_limitations" : "human_review";
      row.outcome = outcome;
    }
  } else {
    outcome = parsed.value.decision === "issue_with_limitations" ? "issue_with_limitations" : "human_review";
  }

  let credential: { id: string; credentialId: string; signature: string; identityToken: string } | undefined;
  if (outcome === "issue_with_limitations") {
    const displayName = row?.displayName ?? reviewCase?.displayName ?? "Synthetic persona";
    // The card belongs to the student whose case this is — never a
    // shared demo owner. Unknown owner means do not issue.
    const owner = row?.subject ?? reviewCase?.subject;
    if (!owner) return errorResponse(409, "owner_unknown", "This case has no student owner recorded, so no card can be issued.");
    const issued = await issueCredential({ issuer: "Verity", pseudonymousSubject: owner, skill: "Python programming", evidencePeriod: { start: new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10), end: new Date().toISOString().slice(0, 10) }, confidence: { score: 0.5, band: "moderate", factors: ["human_review", "issued_with_limitations"] }, integrityStatus: "moderate", expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() });
    apiState.credentials.set(issued.id, issued);
    apiState.credentialOwners.set(issued.id, owner);
    apiState.identities.set(issued.pseudonymousSubject, { pseudonymousSubject: issued.pseudonymousSubject, displayName });
    const identityToken = await signStatelessToken({ kind: "identity_claim", expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(), pseudonymousSubject: issued.pseudonymousSubject, displayName, owner, credentialId: issued.id });
    await recordCredential(issued, owner, displayName);
    credential = { id: await encodeCredentialToken(issued), credentialId: issued.id, signature: issued.signature, identityToken };
  }
  await recordReviewDecision(parsed.value.verificationId, parsed.value.decision);
  await recordAudit("reviewer-demo", "review_decided", parsed.value.verificationId, { decision: parsed.value.decision, outcome });
  return json({ verificationId: parsed.value.verificationId, outcome, synthetic: true, ...(credential ? { credential } : {}) });
}
