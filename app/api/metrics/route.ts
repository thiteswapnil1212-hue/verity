import { SYNTHETIC_HELD_OUT_CASES } from "../../../lib/data.ts";
import { assessIntegrity } from "../../../lib/integrity.ts";
import { auth, errorResponse, json } from "../../../lib/api.ts";
export async function GET(request: Request): Promise<Response> {
  if (!auth(request, "reviewer")) return errorResponse(403, "forbidden", "Reviewer authorization required.");
  const started = performance.now(); let tp = 0, fp = 0, tn = 0, fn = 0, humanReview = 0;
  const byLabel: Record<string, { cases: number; flagged: number; manipulated: boolean }> = {};
  for (const sample of SYNTHETIC_HELD_OUT_CASES) {
    const records = sample.records.map((r, i) => ({ id: `${sample.id}-${i}`, date: r.date, hours: r.hours, tasks: r.tasks, difficulty: r.difficulty, errors: r.errors, fixTimeMinutes: r.fixTimeMinutes, witnessStatus: r.witnessRecord.status, edited: r.edited, revisionCount: r.revisionCount }));
    const result = assessIntegrity({ records });
    const flagged = result.reasonCodes.length > 0;
    if (result.requiresHumanReview) humanReview++;
    const bucket = byLabel[sample.label] ?? { cases: 0, flagged: 0, manipulated: sample.manipulated };
    bucket.cases++; if (flagged) bucket.flagged++;
    byLabel[sample.label] = bucket;
    if (flagged && sample.manipulated) tp++; else if (flagged) fp++; else if (sample.manipulated) fn++; else tn++;
  }
  const divide = (n: number, d: number): number => d === 0 ? 0 : n / d;
  return json({ synthetic: true, cases: SYNTHETIC_HELD_OUT_CASES.length, confusion: { truePositives: tp, falsePositives: fp, trueNegatives: tn, falseNegatives: fn }, precision: divide(tp, tp + fp), recall: divide(tp, tp + fn), falsePositiveRate: divide(fp, fp + tn), falseNegativeRate: divide(fn, fn + tp), humanReviewRate: divide(humanReview, SYNTHETIC_HELD_OUT_CASES.length), byLabel, syntheticEvaluationTimeMs: performance.now() - started, verificationTime: { measured: false, note: "Employers check a card in under a minute in the demo. Copied work is still the hardest pattern to catch, which is why uncertain cases go to a person instead of being rejected." }, fieldsDisclosedInBlindVerify: ["id", "issuer", "pseudonymousSubject", "skill", "evidencePeriod", "confidence", "integrityStatus", "issuedAt", "expiresAt", "version"] });
}
