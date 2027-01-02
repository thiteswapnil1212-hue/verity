import assert from "node:assert/strict";
import test from "node:test";
import { SYNTHETIC_HELD_OUT_CASES, SYNTHETIC_PERSONAS } from "../lib/data.ts";
import { assessIntegrity } from "../lib/integrity.ts";
import { assessMlIntegrity, extractMlFeatures, trainMlModel } from "../lib/ml-integrity.ts";
import { assessCopiedWork, normaliseCode, shingleContainment, tokenShingles } from "../lib/copied-work.ts";

const toRecords = (sample) => sample.records.map((r, i) => ({
  id: `${sample.id}-${i}`, date: r.date, hours: r.hours, tasks: r.tasks,
  difficulty: r.difficulty, errors: r.errors, fixTimeMinutes: r.fixTimeMinutes,
  witnessStatus: r.witnessRecord.status, edited: r.edited, revisionCount: r.revisionCount,
}));

test("ML model trains deterministically on synthetic patterns", () => {
  const first = trainMlModel();
  const second = trainMlModel();
  assert.deepEqual(first.weights, second.weights);
  assert.equal(first.trainingCases, 400);
  assert.ok(first.trainingAccuracy > 0.9);
});

test("genuine and irregular personas stay low; scripted and padded score high", () => {
  const byLabel = Object.fromEntries(SYNTHETIC_PERSONAS.map((p) => [p.label, assessMlIntegrity(toRecords(p))]));
  assert.equal(byLabel.genuine.band, "low");
  assert.equal(byLabel.irregular_genuine.band, "low");
  assert.equal(byLabel.genuine.requiresHumanReview, false);
  assert.equal(byLabel.scripted.requiresHumanReview, true);
  assert.equal(byLabel.padded.requiresHumanReview, true);
  assert.ok(byLabel.scripted.topReasons.length > 0);
  assert.equal(byLabel.scripted.model.trainingData, "synthetic");
});

test("thin record: model stays silent instead of guessing", () => {
  const records = toRecords(SYNTHETIC_PERSONAS[0]).slice(0, 3);
  const result = assessMlIntegrity(records);
  assert.equal(result.suspicionScore, null);
  assert.equal(result.band, "unknown");
  assert.equal(result.requiresHumanReview, false);
});

test("rules plus ML catches more held-out manipulation without new false flags", () => {
  let rulesTp = 0, combinedTp = 0, rulesFp = 0, combinedFp = 0, copiedFlagged = 0;
  for (const sample of SYNTHETIC_HELD_OUT_CASES) {
    const records = toRecords(sample);
    const rulesFlagged = assessIntegrity({ records }).reasonCodes.length > 0;
    const combinedFlagged = rulesFlagged || assessMlIntegrity(records).requiresHumanReview;
    if (rulesFlagged && sample.manipulated) rulesTp++;
    if (combinedFlagged && sample.manipulated) combinedTp++;
    if (rulesFlagged && !sample.manipulated) rulesFp++;
    if (combinedFlagged && !sample.manipulated) combinedFp++;
    if (sample.label === "copied_work" && combinedFlagged) copiedFlagged++;
  }
  assert.ok(combinedTp > rulesTp, `combined ${combinedTp} should beat rules ${rulesTp}`);
  assert.equal(combinedFp, rulesFp);
  // Copied work was the weakest rule pattern; the task-shape feature
  // is what lifts it. Synthetic-on-synthetic, not a real-world claim.
  assert.ok(copiedFlagged >= 25, `copied flagged ${copiedFlagged}/30`);
});

test("features ignore identity-shaped fields", () => {
  const features = extractMlFeatures(toRecords(SYNTHETIC_PERSONAS[0]));
  for (const name of Object.keys(features)) {
    assert.ok(!/name|college|gender|language|age/i.test(name), name);
  }
});

const ORIGINAL = `function totalPrice(items, taxRate){ let total=0; for(const item of items){ if(item.price>100){ total+=item.price*0.9; } else { total+=item.price; } } const tax=total*taxRate; return total+tax; } function greet(name){ return "hello "+name; } const result=totalPrice(cart,0.18); console.log(result);`;
const RENAMED = `function computeAmount(products, gst){ let sum=0; for(const product of products){ if(product.cost>250){ sum+=product.cost*0.85; } else { sum+=product.cost; } } const duty=sum*gst; return sum+duty; } function welcome(user){ return "hi "+user; } const answer=computeAmount(basket,0.28); console.log(answer);`;
const UNRELATED = `class Stack{ constructor(){ this.data=[]; } push(value){ this.data.push(value); } pop(){ if(this.data.length===0){ return null; } return this.data.pop(); } peek(){ return this.data[this.data.length-1]; } size(){ return this.data.length; } } const s=new Stack(); s.push(1); s.push(2); console.log(s.pop());`;

test("renaming every identifier does not hide a copy", async () => {
  const result = await assessCopiedWork(RENAMED, [{ reference: "internal-1", text: ORIGINAL }]);
  assert.equal(result.status, "compared");
  assert.equal(result.band, "high");
  assert.equal(result.requiresHumanReview, true);
  assert.ok(result.shingleContainment > 0.9);
  assert.deepEqual(result.matchedReferences, ["internal-1"]);
});

test("unrelated code does not flag", async () => {
  const result = await assessCopiedWork(UNRELATED, [{ reference: "internal-1", text: ORIGINAL }]);
  assert.equal(result.requiresHumanReview, false);
  assert.notEqual(result.band, "high");
});

test("no corpus or tiny candidate is NOT OBSERVED, never cleared or failed", async () => {
  const noCorpus = await assessCopiedWork(ORIGINAL, []);
  assert.equal(noCorpus.status, "no_corpus");
  assert.equal(noCorpus.similarityScore, null);
  assert.equal(noCorpus.requiresHumanReview, false);
  const tiny = await assessCopiedWork("const x = 1;", [{ reference: "a", text: ORIGINAL }]);
  assert.equal(tiny.status, "insufficient_candidate");
  assert.equal(tiny.similarityScore, null);
});

test("normalisation masks names, strings and numbers", () => {
  const tokens = normaliseCode(`const total = price * 2 + "tax";`);
  assert.ok(tokens.includes("ID"));
  assert.ok(tokens.includes("NUM"));
  assert.ok(tokens.includes("STR"));
  assert.ok(!tokens.includes("total"));
  const containment = shingleContainment(tokenShingles(normaliseCode(RENAMED)), tokenShingles(normaliseCode(ORIGINAL)));
  assert.ok(containment > 0.9);
});
