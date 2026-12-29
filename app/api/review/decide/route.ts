import { DecisionSchema, apiState, auth, errorResponse, json, readJson } from "../../../../lib/api.ts";
import { TraceEventSchema } from "../../../../lib/contracts.ts";
import { resumeVerification } from "../../../../lib/graph.ts";
export async function POST(request: Request): Promise<Response> {
  if (!auth(request, "reviewer")) return errorResponse(403, "forbidden", "Reviewer authorization required.");
  const parsed = await readJson(request, DecisionSchema); if ("response" in parsed) return parsed.response;
  const row = apiState.verifications.get(parsed.value.verificationId); if (!row) return errorResponse(404, "not_found", "Verification not found.");
  try {
    const resumed = await resumeVerification(row.id, parsed.value.decision);
    row.outcome = resumed.outcome ?? "human_review";
    row.trace = resumed.trace;
  } catch { return errorResponse(409, "review_unavailable", "Review session cannot be resumed in this process."); }
  return json({ verificationId: row.id, outcome: row.outcome });
}
