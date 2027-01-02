import { QueueSchema, apiState, auth, errorResponse, json, makeReviewCaseToken, readJson, readReviewCaseToken, seededReviewCases, type ReviewCase } from "../../../../lib/api.ts";
import { listOpenReviewCases } from "../../../../lib/db.ts";

async function collect(caseTokens: string[]): Promise<Array<ReviewCase & { caseToken: string }>> {
  const byId = new Map<string, ReviewCase & { caseToken: string }>();
  // Seeded synthetic cases: queue is demonstrable on any instance.
  for (const seeded of await seededReviewCases()) byId.set(seeded.verificationId, seeded);
  // Cases created in this instance.
  for (const row of apiState.verifications.values()) {
    if (row.outcome !== "human_review") continue;
    const reviewCase: ReviewCase = { verificationId: row.id, personaId: row.persona, displayName: row.displayName, subject: row.subject, reasons: row.reasons, evidenceReferences: row.evidenceReferences, synthetic: true };
    byId.set(row.id, { ...reviewCase, caseToken: await makeReviewCaseToken(reviewCase) });
  }
  // Open cases persisted in PostgreSQL (any instance).
  for (const stored of await listOpenReviewCases() ?? []) {
    const reviewCase: ReviewCase = { verificationId: stored.verificationId, personaId: stored.personaId, displayName: stored.displayName, ...(stored.subject ? { subject: stored.subject } : {}), reasons: stored.reasons, evidenceReferences: stored.evidenceReferences, synthetic: true, ...(stored.seeded ? { seeded: true } : {}) };
    byId.set(stored.verificationId, { ...reviewCase, caseToken: await makeReviewCaseToken(reviewCase) });
  }
  // Signed case tokens the client carried from the student run. These are
  // the case the reviewer just watched being created, so they always show.
  const carriedIds = new Set<string>();
  for (const token of caseTokens) {
    const reviewCase = await readReviewCaseToken(token);
    if (reviewCase) { byId.set(reviewCase.verificationId, { ...reviewCase, caseToken: token }); carriedIds.add(reviewCase.verificationId); }
  }
  // Demo-clean queue: seeded sample cases first, then the most recent real
  // case per profile. Repeated demo runs accumulate near-duplicate cases in
  // PostgreSQL; showing one per profile keeps the queue readable on camera
  // without hiding that each case is synthetic.
  // Legacy accumulated cases carry generic "Synthetic ..." names; the named
  // sample profiles replace them, so they no longer clutter the demo queue.
  const all = [...byId.values()].filter((entry) => entry.seeded || carriedIds.has(entry.verificationId) || !entry.displayName.startsWith("Synthetic "));
  const carried = all.filter((entry) => carriedIds.has(entry.verificationId) && !entry.seeded);
  const carriedProfiles = new Set(carried.map((entry) => entry.personaId));
  const seeded = all.filter((entry) => entry.seeded && !carriedProfiles.has(entry.personaId));
  const seenProfiles = new Set([...seeded, ...carried].map((entry) => entry.personaId));
  const fresh: Array<ReviewCase & { caseToken: string }> = [];
  for (const entry of all.filter((item) => !item.seeded && !carriedIds.has(item.verificationId)).reverse()) {
    if (seenProfiles.has(entry.personaId)) continue;
    seenProfiles.add(entry.personaId);
    fresh.push(entry);
  }
  return [...carried, ...seeded, ...fresh].slice(0, 6);
}

export async function GET(request: Request): Promise<Response> {
  if (!auth(request, "reviewer")) return errorResponse(403, "forbidden", "Reviewer authorization required.");
  return json({ synthetic: true, cases: await collect([]) });
}

export async function POST(request: Request): Promise<Response> {
  if (!auth(request, "reviewer")) return errorResponse(403, "forbidden", "Reviewer authorization required.");
  const parsed = await readJson(request, QueueSchema); if ("response" in parsed) return parsed.response;
  return json({ synthetic: true, cases: await collect(parsed.value.caseTokens) });
}
