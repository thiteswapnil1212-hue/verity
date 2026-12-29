import { SYNTHETIC_HELD_OUT_CASES } from "../../../lib/data.ts";
import { assessIntegrity } from "../../../lib/integrity.ts";
import { apiState, auth, errorResponse, json } from "../../../lib/api.ts";
export async function GET(request: Request): Promise<Response> {
  if (!auth(request, "reviewer")) return errorResponse(403, "forbidden", "Reviewer authorization required.");
  const started = performance.now(); let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const sample of SYNTHETIC_HELD_OUT_CASES) {
    const records = sample.records.map((r, i) => ({ id: `${sample.id}-${i}`, date: r.date, hours: r.hours, tasks: r.tasks, difficulty: r.difficulty, errors: r.errors, fixTimeMinutes: r.fixTimeMinutes, witnessStatus: r.witnessRecord.status, edited: r.edited, revisionCount: r.revisionCount }));
    const flagged = assessIntegrity({ records }).reasonCodes.length > 0;
    const positive = sample.label === "edited" || sample.label === "scripted" || sample.label === "padded" || sample.label === "sync_mismatch";
    if (flagged && positive) tp++; else if (flagged) fp++; else if (positive) fn++; else tn++;
  }
  const divide = (n: number, d: number): number => d === 0 ? 0 : n / d;
  return json({ synthetic: true, cases: SYNTHETIC_HELD_OUT_CASES.length, precision: divide(tp, tp + fp), recall: divide(tp, tp + fn), falsePositiveRate: divide(fp, fp + tn), falseNegativeRate: divide(fn, fn + tp), syntheticEvaluationTimeMs: performance.now() - started, verificationTime: { measured: false, note: "Employer verification time is not measured by this endpoint; it is observed in the demo flow." }, fieldsDisclosedInBlindVerify: ["id", "issuer", "pseudonymousSubject", "skill", "evidencePeriod", "confidence", "integrityStatus", "issuedAt", "expiresAt", "version"] });
}
