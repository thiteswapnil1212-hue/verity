/**
 * SYNTHETIC DATA ONLY. These deterministic generators create illustrative
 * activity patterns, not agent decisions, real measurements, or validated
 * fraud signals. Archetype labels are known generator inputs and must not be
 * treated as deployable classifier ground truth.
 *
 * Held-out cases use an independent generator, seed, and case ID namespace.
 * This reduces direct record reuse/leakage but does not make this toy dataset
 * representative, statistically independent in a scientific sense, or safe
 * for model claims. Keep evaluation data server-side in any future app.
 */
import "server-only";

export const PERSONA_LABELS = [
  "genuine",
  "edited",
  "scripted",
  "padded",
  "irregular_genuine",
  "sync_mismatch",
] as const;
export type PersonaLabel = (typeof PERSONA_LABELS)[number];

export type WitnessRecord = {
  status: "confirmed" | "unavailable" | "mismatch";
  reference: string;
};

export type ActivityRecord = {
  date: string;
  hours: number;
  tasks: number;
  difficulty: number;
  errors: number;
  fixTimeMinutes: number;
  witnessRecord: WitnessRecord;
  /** Synthetic provenance metadata: set only for edited archetype records. */
  edited?: boolean;
  revisionCount?: number;
};

export type SyntheticPersona = {
  id: string;
  label: PersonaLabel;
  synthetic: true;
  records: readonly ActivityRecord[];
};

export type HeldOutCase = {
  id: string;
  label: PersonaLabel;
  synthetic: true;
  records: readonly ActivityRecord[];
};

type Random = () => number;

function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function buildRecords(label: PersonaLabel, seed: number, startDate: string): ActivityRecord[] {
  const random = seededRandom(seed);
  const start = new Date(`${startDate}T00:00:00.000Z`);

  return Array.from({ length: 30 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const jitter = (): number => Math.floor(random() * 3) - 1;
    let hours = 2 + Math.floor(random() * 4);
    let tasks = 2 + Math.floor(random() * 5);
    let difficulty = 1 + Math.floor(random() * 5);
    let errors = Math.floor(random() * 3);
    let fixTimeMinutes = 10 + Math.floor(random() * 51);
    let witnessStatus: WitnessRecord["status"] = random() > 0.2 ? "confirmed" : "unavailable";
    let edited = false;
    let revisionCount = 0;

    // These are transparent recipe variations for synthetic examples only.
    switch (label) {
      case "genuine":
        hours = Math.max(1, hours + jitter());
        tasks = Math.max(1, tasks + jitter());
        break;
      case "edited":
        if (index % 7 === 0) {
          hours = Math.min(10, hours + 2);
          edited = true;
          revisionCount = 3;
        }
        break;
      case "scripted":
        hours = 4;
        tasks = 3;
        difficulty = 3;
        errors = index % 4 === 0 ? 1 : 0;
        fixTimeMinutes = 20;
        break;
      case "padded":
        hours = 7 + Math.floor(random() * 3);
        tasks = random() > 0.65 ? 1 : 0;
        break;
      case "irregular_genuine":
        hours = random() > 0.55 ? 0 : 1 + Math.floor(random() * 7);
        tasks = hours === 0 ? 0 : 1 + Math.floor(random() * 6);
        break;
      case "sync_mismatch":
        if (index % 5 === 0) witnessStatus = "mismatch";
        break;
    }

    return {
      date: date.toISOString().slice(0, 10),
      hours,
      tasks,
      difficulty,
      errors,
      fixTimeMinutes,
      witnessRecord: {
        status: witnessStatus,
        reference: `synthetic-${label}-${seed}-${index + 1}`,
      },
      ...(edited ? { edited, revisionCount } : {}),
    };
  });
}

// Each persona has a reproducible, synthetic 30-day sample window.
export const SYNTHETIC_PERSONAS: readonly SyntheticPersona[] = PERSONA_LABELS.map((label, index) => ({
  id: `persona-${label}`,
  label,
  synthetic: true,
  records: buildRecords(label, 202700 + index, "2026-11-30"),
}));

// Separate from persona records: distinct seeds, IDs, and date window.
// Six labels receive ten independently generated cases each (60 total).
export const SYNTHETIC_HELD_OUT_CASES: readonly HeldOutCase[] = PERSONA_LABELS.flatMap((label, labelIndex) =>
  Array.from({ length: 10 }, (_, caseIndex) => {
    const seed = 900_000 + labelIndex * 100 + caseIndex;
    return {
      id: `heldout-${labelIndex + 1}-${caseIndex + 1}`,
      label,
      synthetic: true as const,
      records: buildRecords(label, seed, "2026-12-01"),
    };
  }),
);
