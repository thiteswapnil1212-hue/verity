import { json } from "../../../../lib/api.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { latestCardForOwner, listAuditForCredential, listRevealRequestsForStudent, searchBlindProfiles } from "../../../../lib/db.ts";
export async function GET(request: Request) {
  const account = await accountFromRequest(request);
  if (!account) return json({ account: null });
  if (account.role === "recruiter") {
    const profiles = await searchBlindProfiles(account.id, "") ?? [];
    return json({ account, shortlist: profiles.filter((p) => p.shortlisted) });
  }
  const card = await latestCardForOwner(account.id, account.displayName);
  const audit = card ? await listAuditForCredential(card.credentialId) ?? [] : [];
  return json({ account,
    card: card ? { credentialId: card.credentialId, shareToken: card.credentialToken, skill: card.payload.skill,
      workScore: card.payload.workScore ?? null, confidence: card.payload.confidence?.score ?? null,
      integrityStatus: card.payload.integrityStatus, evidencePeriod: card.payload.evidencePeriod,
      issuedAt: card.payload.issuedAt, expiresAt: card.payload.expiresAt, revoked: Boolean(card.revokedAt) } : null,
    audit: audit.map((r) => ({ event: r.event, at: r.createdAt, nameSeen: r.event === "credential_verified" && r.detail?.disclosed === true })),
    revealRequests: await listRevealRequestsForStudent(account.id) ?? [] });
}
