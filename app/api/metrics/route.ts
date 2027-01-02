import { SYNTHETIC_HELD_OUT_CASES } from "../../../lib/data.ts";
import { assessIntegrity } from "../../../lib/integrity.ts";
import { assessMlIntegrity } from "../../../lib/ml-integrity.ts";
import { json } from "../../../lib/api.ts";

// Public on purpose: the problem statement asks for accuracy, false
// positives, verification time and disclosed fields to be reported, so
// anyone can read them without a reviewer key. Synthetic data only —
// no student record is touched here.
export async function GET(): Promise<Response> {
  const started = performance.now(); let tp = 0, fp = 0, tn = 0, fn = 0, humanReview = 0;
  let mlTp = 0, mlFp = 0, mlTn = 0, mlFn = 0;
  const byLabel: Record<string, { cases: number; flagged: number; manipulated: boolean }> = {};
  for (const sample of SYNTHETIC_HELD_OUT_CASES) {
    const records = sample.records.map((r, i) => ({ id: `${sample.id}-${i}`, date: r.date, hours: r.hours, tasks: r.tasks, difficulty: r.difficulty, errors: r.errors, fixTimeMinutes: r.fixTimeMinutes, witnessStatus: r.witnessRecord.status, edited: r.edited, revisionCount: r.revisionCount }));
    const result = assessIntegrity({ records });
    const flagged = result.reasonCodes.length > 0;
    const mlFlagged = flagged || assessMlIntegrity(records).requiresHumanReview;
    if (mlFlagged && sample.manipulated) mlTp++; else if (mlFlagged) mlFp++; else if (sample.manipulated) mlFn++; else mlTn++;
    if (result.requiresHumanReview) humanReview++;
    const bucket = byLabel[sample.label] ?? { cases: 0, flagged: 0, manipulated: sample.manipulated };
    bucket.cases++; if (flagged) bucket.flagged++;
    byLabel[sample.label] = bucket;
    if (flagged && sample.manipulated) tp++; else if (flagged) fp++; else if (sample.manipulated) fn++; else tn++;
  }
  const divide = (n: number, d: number): number => d === 0 ? 0 : n / d;
  const evaluationMs = Math.round(performance.now() - started);
  return json({
    synthetic: true,
    cases: SYNTHETIC_HELD_OUT_CASES.length,
    confusion: { truePositives: tp, falsePositives: fp, trueNegatives: tn, falseNegatives: fn },
    precision: divide(tp, tp + fp),
    recall: divide(tp, tp + fn),
    falsePositiveRate: divide(fp, fp + tn),
    falseNegativeRate: divide(fn, fn + tp),
    humanReviewRate: divide(humanReview, SYNTHETIC_HELD_OUT_CASES.length),
    mlEvaluation: {
      note: "Rules plus the ML suspicion model, measured on the same synthetic held-out cases. The model was trained on separate synthetic patterns, so this is synthetic-on-synthetic, not real-student accuracy.",
      confusion: { truePositives: mlTp, falsePositives: mlFp, trueNegatives: mlTn, falseNegatives: mlFn },
      precision: divide(mlTp, mlTp + mlFp),
      recall: divide(mlTp, mlTp + mlFn),
      falsePositiveRate: divide(mlFp, mlFp + mlTn),
    },
    byLabel,
    syntheticEvaluationTimeMs: evaluationMs,
    verificationTime: {
      measured: true,
      note: `Checking all ${SYNTHETIC_HELD_OUT_CASES.length} labelled cases took ${evaluationMs} ms on the server. A recruiter checking one card gets the genuine-or-changed answer in under a minute. Copied work is still the hardest pattern to catch, which is why uncertain cases go to a person instead of being rejected.`,
    },
    fieldsDisclosedInBlindVerify: ["skill", "work score", "evidence period", "record completeness", "trust check", "issued date", "expiry date", "12 parameters", "score reasons"],
    fieldsNeverDisclosedInBlindVerify: ["name", "college", "GitHub username", "repo names"],
  });
}
