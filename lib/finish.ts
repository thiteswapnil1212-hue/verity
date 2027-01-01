import "server-only";
import { apiState } from "./api.ts";
import { encodeCredentialToken, issueCredential, signStatelessToken } from "./credential.ts";
import { recordCredential } from "./db.ts";
import type { WorkParameter } from "./parameters.ts";

/** Issue a proof card and persist it. Shared by the generic challenge
 *  path and the own-work viva path so both seal cards the same way.
 *  Parameters and score reasons travel inside the signed card and in
 *  Neon (credential payload), so the card reopens with its evidence. */
export async function issueProofCard(input: {
  subject: string;
  displayName: string;
  skill: string;
  periodStart: string;
  periodEnd: string;
  workScore: number | null;
  confidenceScore: number;
  integrityRisk: "low" | "moderate" | "high" | "unknown";
  parameters?: WorkParameter[];
  scoreReasons?: string[];
}): Promise<Record<string, unknown>> {
  const issued = await issueCredential({
    issuer: "Verity",
    pseudonymousSubject: input.subject,
    skill: input.skill,
    evidencePeriod: { start: input.periodStart, end: input.periodEnd },
    workScore: input.workScore,
    confidence: {
      score: input.confidenceScore,
      band: input.confidenceScore >= 0.75 ? "high" : input.confidenceScore >= 0.4 ? "moderate" : "low",
      factors: ["server_computed"],
    },
    integrityStatus: input.integrityRisk,
    expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(),
    ...(input.parameters ? { parameters: input.parameters.map(({ label, score, evidence, reason }) => ({ label, score, evidence, reason })) } : {}),
    ...(input.scoreReasons ? { scoreReasons: input.scoreReasons } : {}),
  });
  apiState.credentials.set(issued.id, issued);
  apiState.credentialOwners.set(issued.id, input.subject);
  apiState.identities.set(issued.pseudonymousSubject, { pseudonymousSubject: issued.pseudonymousSubject, displayName: input.displayName });
  const identityToken = await signStatelessToken({
    kind: "identity_claim",
    expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(),
    pseudonymousSubject: issued.pseudonymousSubject,
    displayName: input.displayName,
    owner: input.subject,
    credentialId: issued.id,
  });
  const shareToken = await encodeCredentialToken(issued);
  await recordCredential(issued, input.subject, input.displayName, shareToken);
  return {
    id: shareToken, credentialId: issued.id, signature: issued.signature, identityToken,
    skill: issued.skill, workScore: issued.workScore ?? null, evidencePeriod: issued.evidencePeriod,
    confidence: issued.confidence, integrityStatus: issued.integrityStatus,
    issuedAt: issued.issuedAt, expiresAt: issued.expiresAt, issuer: issued.issuer,
    ...(issued.parameters ? { parameters: issued.parameters } : {}),
    ...(issued.scoreReasons ? { scoreReasons: issued.scoreReasons } : {}),
  };
}
