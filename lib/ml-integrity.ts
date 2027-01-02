import type { IntegrityRecord } from "./integrity.ts";

/**
 * Phase 5 ML: a small logistic-regression model over work-pattern
 * features. It outputs a suspicion score for triage only — a person
 * reviews flagged cases, nobody is rejected by the model, and the
 * deterministic rules in integrity.ts stay authoritative (the model
 * can add a review, never clear a rule flag).
 *
 * Training data is synthetic and labelled as such: archetype recipes
 * generated here with their own seed namespace, separate from the
 * held-out evaluation set in data.ts. The score is therefore NOT a
 * calibrated probability about a real student; it is a ranking signal
 * learned from synthetic patterns until real reviewed outcomes exist
 * to train on. Identity, college, language and other protected or
 * proxy attributes are never features.
 */

export type MlFeatureName =
  | "activeShare"
  | "repeatedSignatureShare"
  | "taskShapeRepeatShare"
  | "paddingShare"
  | "hoursPerTask"
  | "hoursVariation"
  | "tasksVariation"
  | "zeroErrorShare"
  | "fixTimeVariation"
  | "difficultySpread"
  | "mismatchShare"
  | "unavailableShare"
  | "editedShare"
  | "burstShare";

export const ML_FEATURE_LABELS: Record<MlFeatureName, string> = {
  activeShare: "share of days with work",
  repeatedSignatureShare: "days repeating the exact same activity values",
  taskShapeRepeatShare: "days repeating the same task shape",
  paddingShare: "long hours with almost no finished work",
  hoursPerTask: "hours logged per finished task",
  hoursVariation: "how much daily hours vary",
  tasksVariation: "how much daily finished work varies",
  zeroErrorShare: "active days with no mistakes recorded",
  fixTimeVariation: "how much mistake-fixing time varies",
  difficultySpread: "spread of task difficulty",
  mismatchShare: "records conflicting with the witness source",
  unavailableShare: "records with no witness confirmation",
  editedShare: "records edited after the fact",
  burstShare: "work concentrated in a single day",
};

const FEATURES = Object.keys(ML_FEATURE_LABELS) as MlFeatureName[];

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

function std(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const m = mean(values);
  return Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
}

function coefficientOfVariation(values: readonly number[]): number {
  const m = mean(values);
  return m === 0 ? 0 : std(values) / m;
}

function largestShare(signatures: readonly string[]): number {
  if (signatures.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const s of signatures) counts.set(s, (counts.get(s) ?? 0) + 1);
  return Math.max(...counts.values()) / signatures.length;
}

/** Pure feature extraction from the same records the rules inspect. */
export function extractMlFeatures(records: readonly IntegrityRecord[]): Record<MlFeatureName, number> {
  const active = records.filter((r) => r.tasks > 0);
  const totalTasks = records.reduce((sum, r) => sum + r.tasks, 0);
  return {
    activeShare: records.length === 0 ? 0 : active.length / records.length,
    repeatedSignatureShare: largestShare(active.map((r) =>
      [r.hours, r.tasks, r.difficulty, r.errors, r.fixTimeMinutes].join(":"))),
    // Copied work often varies the hours to look natural while the task
    // shape underneath repeats — this feature ignores hours on purpose.
    taskShapeRepeatShare: largestShare(active.map((r) =>
      [r.tasks, r.difficulty, r.errors, r.fixTimeMinutes].join(":"))),
    paddingShare: active.length === 0 ? 0
      : records.filter((r) => r.hours >= 6 && r.tasks <= 1).length / Math.max(records.length, 1),
    hoursPerTask: Math.min(10, mean(records.map((r) => r.hours)) / Math.max(mean(records.map((r) => r.tasks)), 0.1)),
    hoursVariation: coefficientOfVariation(active.map((r) => r.hours)),
    tasksVariation: coefficientOfVariation(active.map((r) => r.tasks)),
    zeroErrorShare: active.length === 0 ? 0 : active.filter((r) => r.errors === 0).length / active.length,
    fixTimeVariation: coefficientOfVariation(active.filter((r) => r.fixTimeMinutes > 0).map((r) => r.fixTimeMinutes)),
    difficultySpread: std(active.map((r) => r.difficulty)),
    mismatchShare: records.length === 0 ? 0
      : records.filter((r) => r.witnessStatus === "mismatch").length / records.length,
    unavailableShare: records.length === 0 ? 0
      : records.filter((r) => r.witnessStatus === "unavailable").length / records.length,
    editedShare: records.length === 0 ? 0
      : records.filter((r) => r.edited === true || (r.revisionCount ?? 0) > 1).length / records.length,
    burstShare: totalTasks === 0 ? 0 : Math.max(...records.map((r) => r.tasks)) / totalTasks,
  };
}

// --- Synthetic training set (own seeds/recipes, not the held-out set) ---

type TrainingLabel =
  | "genuine" | "irregular" | "shared" | "strong_sporadic" | "weak_steady"
  | "scripted" | "padded" | "edited" | "mismatch" | "copied";

const MANIPULATED: ReadonlySet<TrainingLabel> = new Set(["scripted", "padded", "edited", "mismatch", "copied"]);
const TRAINING_LABELS = [...MANIPULATED, "genuine", "irregular", "shared", "strong_sporadic", "weak_steady"] as TrainingLabel[];

function trainingRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function buildTrainingRecords(label: TrainingLabel, seed: number): IntegrityRecord[] {
  const random = trainingRandom(seed);
  const between = (low: number, high: number): number => low + random() * (high - low);
  const intBetween = (low: number, high: number): number => Math.floor(between(low, high + 1));
  const activeShare = between(0.4, 0.95);
  const baseHours = between(1.5, 4);
  const baseTasks = between(1.5, 5);
  const templateShare = between(0.5, 1);
  const paddingShare = between(0.4, 1);
  const editedCount = intBetween(0, 6);
  const mismatchCount = intBetween(0, 6);
  const template = {
    hours: intBetween(3, 5), tasks: intBetween(2, 4), difficulty: intBetween(2, 4),
    errors: intBetween(0, 1), fixTimeMinutes: intBetween(12, 32),
  };
  return Array.from({ length: 30 }, (_, index) => {
    const active = random() < activeShare;
    let hours = active ? Math.max(1, Math.round(baseHours + between(-1.5, 1.5))) : 0;
    let tasks = active ? Math.max(0, Math.round(baseTasks + between(-1.5, 1.5))) : 0;
    let difficulty = intBetween(1, 5);
    let errors = active ? intBetween(0, 3) : 0;
    let fixTimeMinutes = active ? intBetween(8, 70) : 0;
    let witnessStatus: IntegrityRecord["witnessStatus"] = random() > 0.25 ? "confirmed" : "unavailable";
    let edited = false;
    let revisionCount = 0;
    switch (label) {
      case "genuine":
        if (hours === 0) { hours = intBetween(1, 3); tasks = Math.max(1, tasks); }
        break;
      case "irregular":
        if (random() < 0.5) { hours = 0; tasks = 0; errors = 0; fixTimeMinutes = 0; }
        else { hours = intBetween(2, 8); tasks = intBetween(1, 7); }
        break;
      case "shared":
        if (index % 2 === 0) { hours = intBetween(1, 3); tasks = intBetween(1, 3); difficulty = intBetween(1, 3); }
        else { hours = intBetween(3, 6); tasks = intBetween(3, 6); difficulty = intBetween(3, 5); }
        witnessStatus = random() > 0.45 ? "confirmed" : "unavailable";
        break;
      case "strong_sporadic":
        difficulty = intBetween(4, 5); errors = intBetween(0, 1);
        fixTimeMinutes = hours > 0 ? intBetween(5, 25) : 0;
        if (random() < 0.45) { hours = 0; tasks = 0; errors = 0; fixTimeMinutes = 0; }
        else tasks = intBetween(2, 6);
        break;
      case "weak_steady":
        hours = intBetween(2, 4); tasks = intBetween(1, 3); difficulty = intBetween(1, 2);
        errors = intBetween(2, 5); fixTimeMinutes = intBetween(40, 90);
        break;
      case "scripted":
        if (random() < templateShare) ({ hours, tasks, difficulty, errors, fixTimeMinutes } = template);
        break;
      case "padded":
        if (random() < paddingShare) { hours = intBetween(6, 10); tasks = intBetween(0, 1); }
        break;
      case "edited":
        if (index < editedCount) {
          hours = Math.min(10, hours + intBetween(2, 4));
          edited = true; revisionCount = intBetween(2, 4);
        }
        break;
      case "mismatch":
        if (index < mismatchCount) witnessStatus = "mismatch";
        break;
      case "copied":
        if (random() < templateShare) {
          tasks = template.tasks; difficulty = template.difficulty;
          errors = template.errors; fixTimeMinutes = template.fixTimeMinutes;
          hours = random() < 0.7 ? template.hours : Math.max(1, template.hours + intBetween(-1, 1));
        }
        break;
    }
    return {
      id: `ml-train-${seed}-${index}`, date: `2025-01-${String((index % 28) + 1).padStart(2, "0")}`,
      hours, tasks, difficulty, errors, fixTimeMinutes, witnessStatus,
      ...(edited ? { edited, revisionCount } : {}),
    };
  });
}

// --- Logistic regression, trained deterministically in-process ---

export type MlModel = {
  weights: Record<MlFeatureName, number>;
  bias: number;
  means: Record<MlFeatureName, number>;
  scales: Record<MlFeatureName, number>;
  trainingCases: number;
  trainingAccuracy: number;
};

let cachedModel: MlModel | undefined;

export function trainMlModel(casesPerLabel = 40): MlModel {
  const samples: { features: Record<MlFeatureName, number>; label: number }[] = [];
  TRAINING_LABELS.forEach((label, labelIndex) => {
    for (let i = 0; i < casesPerLabel; i++) {
      const records = buildTrainingRecords(label, 9_100_000 + labelIndex * 100_000 + i * 53);
      samples.push({ features: extractMlFeatures(records), label: MANIPULATED.has(label) ? 1 : 0 });
    }
  });
  const means = {} as Record<MlFeatureName, number>;
  const scales = {} as Record<MlFeatureName, number>;
  for (const f of FEATURES) {
    means[f] = mean(samples.map((s) => s.features[f]));
    scales[f] = std(samples.map((s) => s.features[f])) || 1;
  }
  const weights = Object.fromEntries(FEATURES.map((f) => [f, 0])) as Record<MlFeatureName, number>;
  let bias = 0;
  const learningRate = 0.15;
  const l2 = 0.01;
  for (let epoch = 0; epoch < 300; epoch++) {
    const gradient = Object.fromEntries(FEATURES.map((f) => [f, 0])) as Record<MlFeatureName, number>;
    let biasGradient = 0;
    for (const sample of samples) {
      let z = bias;
      for (const f of FEATURES) z += weights[f] * ((sample.features[f] - means[f]) / scales[f]);
      const error = 1 / (1 + Math.exp(-z)) - sample.label;
      biasGradient += error;
      for (const f of FEATURES) gradient[f] += error * ((sample.features[f] - means[f]) / scales[f]);
    }
    bias -= learningRate * (biasGradient / samples.length);
    for (const f of FEATURES) {
      weights[f] -= learningRate * (gradient[f] / samples.length + l2 * weights[f]);
    }
  }
  const model: MlModel = { weights, bias, means, scales, trainingCases: samples.length, trainingAccuracy: 0 };
  const correct = samples.filter((s) => (mlSuspicionScore(s.features, model) >= 0.5) === (s.label === 1)).length;
  model.trainingAccuracy = correct / samples.length;
  return model;
}

function getModel(): MlModel {
  cachedModel ??= trainMlModel();
  return cachedModel;
}

export function mlSuspicionScore(features: Record<MlFeatureName, number>, model: MlModel = getModel()): number {
  let z = model.bias;
  for (const f of FEATURES) z += model.weights[f] * ((features[f] - model.means[f]) / model.scales[f]);
  return 1 / (1 + Math.exp(-z));
}

/** Review threshold: deliberately conservative. The model may only add
 *  a human review; it never rejects and never clears a rule flag. */
export const ML_REVIEW_THRESHOLD = 0.7;

export type MlIntegrityResult = {
  /** 0..1 suspicion ranking from synthetic training; not a probability
   *  about a real student. Null when there is too little record to read. */
  suspicionScore: number | null;
  band: "low" | "raised" | "high" | "unknown";
  requiresHumanReview: boolean;
  /** Plain-language features pushing the score up, strongest first. */
  topReasons: string[];
  model: { kind: "logistic_regression"; trainingCases: number; trainingData: "synthetic" };
};

export function assessMlIntegrity(records: readonly IntegrityRecord[]): MlIntegrityResult {
  const model = getModel();
  const modelInfo = { kind: "logistic_regression" as const, trainingCases: model.trainingCases, trainingData: "synthetic" as const };
  const active = records.filter((r) => r.tasks > 0);
  if (active.length < 5) {
    // Thin evidence is not a pattern; the rules already route empty
    // records to a person. The model stays silent instead of guessing.
    return { suspicionScore: null, band: "unknown", requiresHumanReview: false, topReasons: [], model: modelInfo };
  }
  const features = extractMlFeatures(records);
  const score = mlSuspicionScore(features, model);
  const contributions = FEATURES
    .map((f) => ({ feature: f, value: model.weights[f] * ((features[f] - model.means[f]) / model.scales[f]) }))
    .filter((c) => c.value > 0.15)
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);
  return {
    suspicionScore: score,
    band: score >= ML_REVIEW_THRESHOLD ? "high" : score >= 0.45 ? "raised" : "low",
    requiresHumanReview: score >= ML_REVIEW_THRESHOLD,
    topReasons: contributions.map((c) => ML_FEATURE_LABELS[c.feature]),
    model: modelInfo,
  };
}
