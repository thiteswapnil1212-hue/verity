import { apiState, auth, errorResponse, json } from "../../../../lib/api.ts";
export async function GET(request: Request): Promise<Response> {
  if (!auth(request, "reviewer")) return errorResponse(403, "forbidden", "Reviewer authorization required.");
  return json({ cases: [...apiState.verifications.values()].filter((row) => row.outcome === "human_review").map(({ id, reasons, evidenceReferences }) => ({ verificationId: id, reasons, evidenceReferences })) });
}
