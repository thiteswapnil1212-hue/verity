import { QueueSchema, apiState, auth, errorResponse, json, makeReviewCaseToken, readJson, readReviewCaseToken, seededReviewCases, type ReviewCase } from "../../../../lib/api.ts";

async function collect(caseTokens: string[]): Promise<Array<ReviewCase & { caseToken: string }>> {
  const byId = new Map<string, ReviewCase & { caseToken: string }>();
  // Seeded synthetic cases: queue is demonstrable on any instance.
  for (const seeded of await seededReviewCases()) byId.set(seeded.verificationId, seeded);
  // Cases created in this instance.
  for (const row of apiState.verifications.values()) {
    if (row.outcome !== "human_review") continue;
    const reviewCase: ReviewCase = { verificationId: row.id, personaId: row.persona, displayName: row.displayName, reasons: row.reasons, evidenceReferences: row.evidenceReferences, synthetic: true };
    byId.set(row.id, { ...reviewCase, caseToken: await makeReviewCaseToken(reviewCase) });
  }
  // Signed case tokens the client carried from the student run.
  for (const token of caseTokens) {
    const reviewCase = await readReviewCaseToken(token);
    if (reviewCase) byId.set(reviewCase.verificationId, { ...reviewCase, caseToken: token });
  }
  return [...byId.values()];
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
