import type { IntegrityResult } from "./contracts.ts";

export type IntegrityRecord = {
  id: string;
  date: string;
  hours: number;
  tasks: number;
  difficulty: number;
  errors: number;
  fixTimeMinutes: number;
  witnessStatus: "confirmed" | "unavailable" | "mismatch";
  /** Set only when source provenance explicitly reports an edit or revision. */
  edited?: boolean;
  revisionCount?: number;
};

export type IntegrityInput = {
  records: readonly IntegrityRecord[];
};

/** Deterministic risk signal review. A signal is not a finding of fraud or a rejection. */
export function assessIntegrity(input: IntegrityInput): IntegrityResult {
  if (input.records.length === 0) {
    return {
      risk: "unknown",
      indicators: ["No records were supplied for integrity assessment."],
      reasonCodes: [],
      evidenceReferences: [],
      requiresHumanReview: true,
    };
  }

  const reasonCodes: IntegrityResult["reasonCodes"] = [];
  const indicators: string[] = [];
  const references = new Set<string>();
  const recordRefs = (records: readonly IntegrityRecord[]): void => {
    for (const record of records) references.add(`activity:${record.id}`);
  };

  // Only days with actual work can form a pattern. Empty days all look
  // identical by definition — a sparse real history (e.g. 3 active GitHub
  // days in 30) is thin evidence, not a machine pattern.
  const activeRecords = input.records.filter((record) => record.tasks > 0);
  const signatures = new Map<string, IntegrityRecord[]>();
  for (const record of activeRecords) {
    const signature = [record.hours, record.tasks, record.difficulty, record.errors, record.fixTimeMinutes].join(":");
    const bucket = signatures.get(signature) ?? [];
    bucket.push(record);
    signatures.set(signature, bucket);
  }
  const repeatedCount = [...signatures.values()].reduce((max, records) => Math.max(max, records.length), 0);
  if (activeRecords.length >= 5 && repeatedCount / activeRecords.length >= 0.7) {
    reasonCodes.push("activity_pattern_compression");
    indicators.push("A large share of records repeat the same activity values.");
    const repeated = [...signatures.values()].find((records) => records.length === repeatedCount) ?? [];
    recordRefs(repeated);
  }

  const paddingRecords = activeRecords.filter((record) => record.hours >= 6 && record.tasks <= 1);
  if (activeRecords.length >= 5 && paddingRecords.length / activeRecords.length >= 0.6) {
    reasonCodes.push("hours_without_corresponding_work");
    indicators.push("Reported hours are frequently high relative to recorded task counts.");
    recordRefs(paddingRecords);
  }

  const mismatchRecords = input.records.filter((record) => record.witnessStatus === "mismatch");
  if (mismatchRecords.length > 0) {
    reasonCodes.push("cross_source_mismatch");
    indicators.push("Some witness records conflict with the associated activity records.");
    recordRefs(mismatchRecords);
  }

  const editedRecords = input.records.filter((record) => record.edited === true || (record.revisionCount ?? 0) > 1);
  if (editedRecords.length > 0) {
    reasonCodes.push("record_edit_metadata");
    indicators.push("Source provenance reports edited or multiply revised records.");
    recordRefs(editedRecords);
  }

  const strongSignals = reasonCodes.filter((code) => code !== "record_edit_metadata").length;
  const risk: IntegrityResult["risk"] = reasonCodes.length === 0
    ? "low"
    : strongSignals >= 2 || (strongSignals === 1 && editedRecords.length > 0)
      ? "high"
      : "moderate";

  return {
    risk,
    indicators,
    reasonCodes,
    evidenceReferences: [...references].sort(),
    requiresHumanReview: reasonCodes.length > 0,
  };
}
