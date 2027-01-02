import type { ActivityRecord } from "./data.ts";
import type { GitHubDetail } from "./github.ts";

/** The 12 work parameters. Every score is deterministic code over real
 *  public evidence, every parameter carries its evidence in plain words,
 *  and a low score always says why. No label is ever produced — evidence
 *  only. Repo names and commit text never appear here. */
export type WorkParameter = {
  id: string;
  label: string;
  score: number; // 0..1
  evidence: string;
  reason: string; // why the score is what it is, plain words
};

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function calculateWorkParameters(records: readonly ActivityRecord[], detail: GitHubDetail): WorkParameter[] {
  const active = records.filter((r) => r.tasks > 0);
  const activeDays = active.length;
  const totalTasks = records.reduce((n, r) => n + r.tasks, 0);
  const lastActive = active.at(-1)?.date;
  const ageDays = lastActive ? Math.max(0, (Date.now() - Date.parse(lastActive)) / 86_400_000) : 999;
  const firstHalf = records.slice(0, 45).filter((r) => r.tasks > 0).length;
  const secondHalf = records.slice(45).filter((r) => r.tasks > 0).length;

  const consistency = clamp((clamp(activeDays / 30) * 0.7 + clamp(detail.activeWeeks / 10) * 0.3) * (detail.longestGapDays > 45 ? 0.7 : detail.longestGapDays > 30 ? 0.85 : 1));
  const commitClarity = detail.commitCount === 0 ? 0.3
    : clamp(1 - detail.genericMessageRatio) * 0.7 + clamp(detail.avgMessageWords / 6) * 0.3;
  const correction = detail.commitCount === 0 ? 0.3
    : clamp(0.35 + detail.fixCommitRatio * 2.2);
  const collaboration = clamp(
    Math.min(detail.prOpened, 5) / 5 * 0.3
    + Math.min(detail.prMerged, 5) / 5 * 0.3
    + Math.min(detail.reviews, 5) / 5 * 0.2
    + Math.min(detail.issuesOpened, 5) / 5 * 0.2,
  );
  const maturity = detail.checkedRepos === 0 ? 0.3
    : (detail.readmeRepos / detail.checkedRepos) * 0.55 + (detail.testRepos / detail.checkedRepos) * 0.45;
  const recency = clamp(Math.exp(-ageDays / 30));
  const breadth = clamp(detail.ownRepoCount / 6) * 0.6 + clamp(detail.languageCount / 4) * 0.4;
  const changeSize = clamp(1 - detail.burstRatio) * 0.6 + clamp(activeDays / 15) * 0.4;
  const fixSpeed = correction; // same fix evidence as error_correction — never contradict it
  const outside = detail.externalPrs < 0 ? 0.3 : clamp(detail.externalPrs / 3);
  const timePattern = clamp(detail.distinctHours / 10);
  const growthRaw = secondHalf >= firstHalf ? clamp(0.55 + (secondHalf - firstHalf) / 20) : clamp(0.55 - (firstHalf - secondHalf) / 15);
  // A handful of recent days is not strong growth yet.
  const growth = secondHalf < 10 ? Math.min(growthRaw, 0.6) : growthRaw;

  const low = (score: number, why: string, good: string) => score >= 0.65 ? good : why;
  return [
    { id: "consistency", label: "Steady work", score: consistency,
      evidence: `${activeDays} active days in 90, across ${detail.activeWeeks} different weeks${detail.longestGapDays > 0 ? `, longest quiet gap between active days ${detail.longestGapDays} days` : ", with active days next to each other"}.`,
      reason: low(consistency, `Only ${activeDays} active days were visible in 90, so steady effort is hard to prove yet. More public work over coming weeks raises this.`, "Work is spread over many days and weeks, not dumped in one go.") },
    { id: "commit_clarity", label: "Clear commit messages", score: commitClarity,
      evidence: detail.commitCount ? `${detail.commitCount} recent commits checked, ${pct(detail.genericMessageRatio)} had generic messages like "update" or "fix".` : "NOT OBSERVED — no recent commit messages could be read, so this is unavailable, not failed.",
      reason: low(commitClarity, "Many commit messages do not say what changed, so the work is harder to follow.", "Commit messages mostly say what changed and why.") },
    { id: "error_correction", label: "Mistakes fixed", score: correction,
      evidence: detail.commitCount ? `${pct(detail.fixCommitRatio)} of recent commits fix a bug or error.` : "NOT OBSERVED — commit history unavailable, so fixes cannot be judged.",
      reason: low(correction, "Few visible bug-fix commits, so error correction is not proven yet — it may happen in private work we cannot see.", "The record shows real bugs being found and fixed.") },
    { id: "collaboration", label: "Working with others", score: collaboration,
      evidence: `Recent public activity shows ${detail.prOpened} pull requests opened, ${detail.prMerged} merged, ${detail.reviews} reviews, ${detail.issuesOpened} issues opened.`,
      reason: low(collaboration, "Little visible pull-request or review work, so teamwork is not proven yet.", "Pull requests and reviews show work with other people.") },
    { id: "project_maturity", label: "Finished projects", score: maturity,
      evidence: detail.checkedRepos ? `Of ${detail.checkedRepos} main projects checked, ${detail.readmeRepos} have a README and ${detail.testRepos} have tests.` : "NOT OBSERVED — main projects could not be checked for README or tests.",
      reason: low(maturity, "Main projects are missing a README or tests, so they look unfinished to a recruiter.", "Main projects explain themselves and carry tests.") },
    { id: "recency", label: "Recent work", score: recency,
      evidence: lastActive ? `Last public work was ${Math.round(ageDays)} day${Math.round(ageDays) === 1 ? "" : "s"} ago.` : "No public work found.",
      reason: low(recency, "The latest visible work is old, so current skill is less certain.", "Work is current, not only from long ago.") },
    { id: "breadth", label: "Range of projects", score: breadth,
      evidence: `${detail.ownRepoCount} own projects, ${detail.languageCount} languages in public work.`,
      reason: low(breadth, "Few own projects or languages are visible, so range is narrow on this record.", "Several own projects across more than one language.") },
    { id: "change_size", label: "Work in steady pieces", score: changeSize,
      evidence: totalTasks ? `The busiest single day holds ${pct(detail.burstRatio)} of all visible work.` : "No visible work to measure.",
      reason: low(changeSize, "Most work landed in a few big bursts, which is harder to trust than steady pieces.", "Work arrives in steady pieces, not one big dump.") },
    { id: "fix_speed", label: "Fixes after mistakes", score: fixSpeed,
      evidence: detail.commitCount ? `${pct(detail.fixCommitRatio)} of recent commits fix a bug or error — the same fix evidence as Mistakes fixed.` : "NOT OBSERVED — commit history unavailable, so fixes cannot be judged.",
      reason: low(fixSpeed, "No visible fixes after mistakes, so recovery from errors is unproven.", "Mistakes are followed by visible fixes.") },
    { id: "outside_work", label: "Work in other projects", score: outside,
      evidence: detail.externalPrs < 0 ? "NOT OBSERVED — pull requests to other projects could not be checked, unavailable not failed." : `Search found ${detail.externalPrs} pull requests in other people's projects in 90 days (first 30 results checked, so this is a floor, not a total).`,
      reason: low(outside, detail.externalPrs < 0 ? "This could not be checked, so it earns no credit either way." : "No pull requests to other people's projects yet — open-source work would raise this.", "Pull requests in other people's projects show work beyond own repos.") },
    { id: "time_pattern", label: "Human time pattern", score: timePattern,
      evidence: `Work appears at ${detail.distinctHours} different hours of the day.`,
      reason: low(timePattern, "Work always appears at the same hour, which looks scheduled rather than human.", "Work times vary like a real person's day.") },
    { id: "growth", label: "Work growing over time", score: growth,
      evidence: `${firstHalf} active days in the first half of the window, ${secondHalf} in the second half.`,
      reason: low(growth, "Recent weeks are quieter than earlier weeks, so momentum looks weaker.", "Recent work is as strong as or stronger than earlier work.") },
  ];
}

/** Plain reasons for the headline scores — why work/trust is not higher. */
export function scoreReasons(parameters: readonly WorkParameter[], activeDays: number, confidence: number): string[] {
  const reasons: string[] = [];
  if (activeDays < 10) reasons.push(`Record completeness is ${pct(confidence)} because only ${activeDays} active days were visible in 90 — the work can be genuine, the record is just thin. Private work is not counted.`);
  const weakest = [...parameters].sort((a, b) => a.score - b.score).slice(0, 2).filter((p) => p.score < 0.65);
  for (const p of weakest) reasons.push(`${p.label} is ${pct(p.score)}: ${p.reason}`);
  if (reasons.length === 0) reasons.push("No weak area stood out — the visible record is steady, recent and explained.");
  return reasons;
}

export function parameterSummary(parameters: readonly WorkParameter[]): string {
  return parameters.map((p) => `${p.label} ${pct(p.score)} (${p.evidence})`).join("; ");
}
