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
  /** Demo presentation only: a clearly-labelled sample identity and story. */
  displayName: string;
  headline: string;
  story: string;
  skill: string;
  records: readonly ActivityRecord[];
};

/** Named sample profiles for the demo. Every name is fictional and the UI
 *  labels them as sample data; they make each verification story readable
 *  on camera without pretending to be real students. */
export const PERSONA_PROFILES: Record<PersonaLabel, { displayName: string; headline: string; story: string; skill: string }> = {
  genuine: { displayName: "Sample student (example)", headline: "Steady worker", story: "Practised Python most days for a month, made mistakes, fixed them, and gradually took on harder tasks.", skill: "Python programming" },
  edited: { displayName: "Sample student (example)", headline: "Edited record", story: "A normal-looking month, but a few days were quietly changed later to show more hours than were worked.", skill: "Python programming" },
  scripted: { displayName: "Sample student (example)", headline: "Automated activity", story: "Exactly the same hours, tasks and difficulty every single day — a pattern a person rarely produces.", skill: "Python programming" },
  padded: { displayName: "Sample student (example)", headline: "Inflated hours", story: "Long hours logged every day, but almost no finished work to show for them.", skill: "Python programming" },
  irregular_genuine: { displayName: "Sample student (example)", headline: "Irregular schedule", story: "Real work fitted around a part-time job: quiet days, then focused catch-up sessions.", skill: "Python programming" },
  sync_mismatch: { displayName: "Sample student (example)", headline: "Conflicting sources", story: "The work record and its witness source disagree on several days, so a person should look closer.", skill: "Python programming" },
};

export const HELD_OUT_LABELS = [
  "genuine",
  "irregular_genuine",
  "shared_device",
  "strong_low_consistency",
  "weak_high_consistency",
  "scripted",
  "padded",
  "edited",
  "sync_mismatch",
  "copied_work",
] as const;
export type HeldOutLabel = (typeof HELD_OUT_LABELS)[number];

export type HeldOutCase = {
  id: string;
  label: HeldOutLabel;
  /** Generator ground truth for evaluation only; never sent to the browser. */
  manipulated: boolean;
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
        reference: `synthetic-witness-${seed}-${index + 1}`,
      },
      ...(edited ? { edited, revisionCount } : {}),
    };
  });
}

// Each persona has a reproducible, synthetic 30-day sample window ending
// today, so recency never decays as the demo ages. Public IDs are neutral
// (sample-a … sample-f) and never name the archetype.
const personaWindowStart = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
export const SYNTHETIC_PERSONAS: readonly SyntheticPersona[] = PERSONA_LABELS.map((label, index) => ({
  id: `sample-${"abcdef"[index]}`,
  label,
  synthetic: true,
  ...PERSONA_PROFILES[label],
  records: buildRecords(label, 202700 + index, personaWindowStart),
}));

/**
 * Held-out evaluation set: 300 cases, 30 per archetype (150 genuine-side,
 * 150 manipulated-side). This generator is deliberately independent from the
 * persona recipes above and from the integrity detector: it uses a different
 * PRNG (mulberry32), its own seed/ID namespace, an earlier date window, and
 * per-case intensity parameters drawn before any record is produced. The
 * detector's thresholds were not consulted while choosing these ranges, so
 * subtle manipulation can be missed and unusual genuine work can be flagged;
 * the resulting metrics are reported as measured, not tuned to 100%.
 */
function heldOutRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

const MANIPULATED_LABELS: ReadonlySet<HeldOutLabel> = new Set([
  "scripted",
  "padded",
  "edited",
  "sync_mismatch",
  "copied_work",
]);

function buildHeldOutRecords(label: HeldOutLabel, seed: number, caseIndex: number): ActivityRecord[] {
  const random = heldOutRandom(seed);
  const between = (low: number, high: number): number => low + random() * (high - low);
  const intBetween = (low: number, high: number): number => Math.floor(between(low, high + 1));

  // Per-case intensity, drawn first so cases of one archetype differ in
  // strength instead of all sitting on one side of a detector threshold.
  const activeShare = between(0.35, 0.95);
  const baseHours = between(1.5, 4.5);
  const baseTasks = between(1.5, 5);
  const baseDifficulty = between(1.5, 4.5);
  // A scripted or copied profile is mostly template by definition, and a
  // padded one inflates a large share of days; the low end of each range is
  // the subtle version a detector can plausibly miss.
  const templateShare = between(0.55, 1);
  const paddingShare = between(0.45, 1);
  const editCount = intBetween(0, 6); // edited records carrying provenance
  const mismatchCount = intBetween(0, 6); // sync records that conflict
  const template = {
    hours: intBetween(3, 5),
    tasks: intBetween(2, 4),
    difficulty: intBetween(2, 4),
    errors: intBetween(0, 1),
    fixTimeMinutes: intBetween(15, 30),
  };

  // Earlier, staggered window than the personas so no held-out
  // record shares a persona date either.
  const start = new Date(Date.UTC(2025, 8, 1 + (caseIndex % 28)));

  return Array.from({ length: 30 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const active = random() < activeShare;
    let hours = active ? Math.max(1, Math.round(baseHours + between(-1.5, 1.5))) : 0;
    let tasks = active ? Math.max(0, Math.round(baseTasks + between(-1.5, 1.5))) : 0;
    let difficulty = Math.min(5, Math.max(1, Math.round(baseDifficulty + between(-1, 1))));
    let errors = active ? intBetween(0, 3) : 0;
    let fixTimeMinutes = active ? intBetween(8, 70) : 0;
    let witnessStatus: WitnessRecord["status"] = random() > 0.25 ? "confirmed" : "unavailable";
    let edited = false;
    let revisionCount = 0;

    switch (label) {
      case "genuine":
        if (hours === 0) { hours = intBetween(1, 3); tasks = Math.max(1, tasks); }
        break;
      case "irregular_genuine":
        // Job, illness, exams, shared internet: long gaps, then catch-up days.
        if (random() < 0.5) { hours = 0; tasks = 0; errors = 0; fixTimeMinutes = 0; }
        else { hours = intBetween(2, 8); tasks = intBetween(1, 7); }
        break;
      case "shared_device":
        // Two people alternating on one machine: two interleaved patterns,
        // witness often unavailable, an occasional conflicting witness.
        if (index % 2 === 0) { hours = intBetween(1, 3); tasks = intBetween(1, 3); difficulty = intBetween(1, 3); }
        else { hours = intBetween(3, 6); tasks = intBetween(3, 6); difficulty = intBetween(3, 5); }
        witnessStatus = random() > 0.45 ? "confirmed" : "unavailable";
        // Rarely, the other person's session leaves one conflicting witness.
        if (caseIndex % 5 === 0 && index === 11) witnessStatus = "mismatch";
        break;
      case "strong_low_consistency":
        // Skilled but sporadic: hard tasks, few errors, fast fixes, many gaps.
        difficulty = intBetween(4, 5);
        errors = intBetween(0, 1);
        fixTimeMinutes = hours > 0 ? intBetween(5, 25) : 0;
        if (random() < 0.45) { hours = 0; tasks = 0; errors = 0; fixTimeMinutes = 0; }
        else tasks = intBetween(2, 6);
        break;
      case "weak_high_consistency":
        // Beginner who shows up daily: easy tasks, many errors, slow fixes.
        // Weak skill is not manipulation and must not be flagged as such.
        hours = intBetween(2, 4);
        tasks = intBetween(1, 3);
        difficulty = intBetween(1, 2);
        errors = intBetween(2, 5);
        fixTimeMinutes = intBetween(40, 90);
        break;
      case "scripted":
        if (random() < templateShare) {
          ({ hours, tasks, difficulty, errors, fixTimeMinutes } = template);
        }
        break;
      case "padded":
        if (random() < paddingShare) {
          hours = intBetween(6, 10);
          tasks = intBetween(0, 1);
        }
        break;
      case "edited":
        // Only some edited cases carry visible provenance; a single quiet
        // revision leaves no metadata for the detector to see.
        if (index < editCount) {
          hours = Math.min(10, hours + intBetween(2, 4));
          edited = true;
          revisionCount = intBetween(2, 4);
        } else if (index === editCount) {
          hours = Math.min(10, hours + 2);
          revisionCount = 1;
        }
        break;
      case "sync_mismatch":
        if (index < mismatchCount) witnessStatus = "mismatch";
        else if (random() < 0.4) witnessStatus = "unavailable";
        break;
      case "copied_work":
        // Same task shape repeated from someone else's work, hours varied
        // to look natural, so full-record repetition is only partial.
        if (random() < templateShare) {
          tasks = template.tasks;
          difficulty = template.difficulty;
          errors = template.errors;
          fixTimeMinutes = template.fixTimeMinutes;
          hours = random() < 0.7 ? template.hours : Math.max(1, template.hours + intBetween(-1, 1));
        }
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
        reference: `heldout-witness-${seed}-${index + 1}`,
      },
      ...(edited || revisionCount > 0 ? { edited, revisionCount } : {}),
    };
  });
}

export const SYNTHETIC_HELD_OUT_CASES: readonly HeldOutCase[] = HELD_OUT_LABELS.flatMap((label, labelIndex) =>
  Array.from({ length: 30 }, (_, caseIndex) => {
    const seed = 7_400_000 + labelIndex * 10_000 + caseIndex * 37;
    return {
      id: `heldout-v2-${labelIndex + 1}-${caseIndex + 1}`,
      label,
      manipulated: MANIPULATED_LABELS.has(label),
      synthetic: true as const,
      records: buildHeldOutRecords(label, seed, caseIndex),
    };
  }),
);
