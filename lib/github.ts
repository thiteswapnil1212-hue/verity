import "server-only";
import type { ActivityRecord } from "./data.ts";

/** Public GitHub activity -> daily evidence records.
 *  Only public events, only with the student's consent (enforced by the
 *  caller). The username never leaves the server: records carry dates and
 *  counts, no handle, no repo names. Coding work only — a real limitation.
 *  Hours are unknown on GitHub, so hours stay 0 rather than inventing them. */
export type GitHubEvidence = { skill: string; records: ActivityRecord[]; activeDays: number; totalTasks: number };

type Event = { type?: string; created_at?: string; repo?: { name?: string }; payload?: { size?: number; action?: string; pull_request?: { merged?: boolean } } };

export function mapGitHubEvents(events: readonly Event[], skill: string, asOf = new Date()): GitHubEvidence {
  const days = Array.from({ length: 90 }, (_, i) => {
    const d = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate() - (89 - i)));
    return { date: d.toISOString().slice(0, 10), tasks: 0, repos: new Set<string>(), prs: 0 };
  });
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const e of events) {
    const day = byDate.get((e.created_at ?? "").slice(0, 10));
    if (!day) continue;
    let add = 0;
    if (e.type === "PushEvent") add = Math.min(e.payload?.size ?? 1, 20);
    else if (e.type === "PullRequestEvent" && (e.payload?.action === "opened" || e.payload?.pull_request?.merged)) { add = 2; day.prs += 1; }
    else if (e.type === "IssuesEvent" && e.payload?.action === "opened") add = 1;
    else if (e.type === "PullRequestReviewEvent") add = 1;
    else if (e.type === "CreateEvent") add = 1;
    if (add > 0) { day.tasks = Math.min(day.tasks + add, 30); if (e.repo?.name) day.repos.add(e.repo.name); }
  }
  const records: ActivityRecord[] = days.map((d) => ({
    date: d.date, hours: 0, tasks: d.tasks,
    difficulty: d.tasks === 0 ? 1 : Math.min(5, 2 + (d.repos.size > 1 ? 1 : 0) + (d.prs > 0 ? 1 : 0)),
    errors: 0, fixTimeMinutes: 0,
    witnessRecord: { status: "confirmed", reference: "github-public" },
  }));
  return { skill, records, activeDays: records.filter((r) => r.tasks > 0).length, totalTasks: records.reduce((n, r) => n + r.tasks, 0) };
}

export async function fetchGitHubEvidence(username: string): Promise<GitHubEvidence> {
  const headers = { accept: "application/vnd.github+json", "user-agent": "verity-verification" };
  const [eventsRes, reposRes] = await Promise.all([
    fetch(`https://api.github.com/users/${encodeURIComponent(username)}/events/public?per_page=100&page=1`, { headers, signal: AbortSignal.timeout(8000) }),
    fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=30&sort=updated`, { headers, signal: AbortSignal.timeout(8000) }),
  ]);
  if (eventsRes.status === 404) throw new Error("We could not find that GitHub username. Check the spelling, or use a sample case below.");
  if (eventsRes.status === 403 || eventsRes.status === 429) throw new Error("GitHub is busy right now. Try again in a few minutes, or use a sample case below.");
  if (!eventsRes.ok) throw new Error("GitHub did not answer. Try again, or use a sample case below.");
  const events = await eventsRes.json() as Event[];
  // GitHub public events cover up to 90 days / 300 events; fetch the rest.
  for (let page = 2; page <= 3 && events.length >= (page - 1) * 100; page++) {
    const more = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}/events/public?per_page=100&page=${page}`, { headers, signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!more?.ok) break;
    const batch = await more.json() as Event[];
    if (!Array.isArray(batch) || batch.length === 0) break;
    events.push(...batch);
  }
  let skill = "Software development";
  if (reposRes.ok) {
    const repos = await reposRes.json() as { language?: string | null }[];
    const counts = new Map<string, number>();
    for (const r of repos) if (r.language) counts.set(r.language, (counts.get(r.language) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) skill = `${top[0]} programming`;
  }
  return mapGitHubEvents(Array.isArray(events) ? events : [], skill);
}

export function ownershipCodeFound(texts: readonly (string | null | undefined)[], code: string): boolean {
  return code.length >= 8 && texts.some((t) => t?.includes(code));
}
/** Ownership proof: the student puts a one-time code in their GitHub bio
 *  or profile README. Only the account owner can edit those, so finding
 *  the code proves the username is theirs. */
export async function verifyGitHubOwnership(username: string, code: string): Promise<boolean> {
  const headers = { accept: "application/vnd.github+json", "user-agent": "verity-verification" };
  const userRes = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}`, { headers, signal: AbortSignal.timeout(8000) }).catch(() => null);
  const bio = userRes?.ok ? ((await userRes.json()) as { bio?: string | null }).bio : null;
  if (ownershipCodeFound([bio], code)) return true;
  for (const branch of ["main", "master"]) {
    const readme = await fetch(`https://raw.githubusercontent.com/${encodeURIComponent(username)}/${encodeURIComponent(username)}/${branch}/README.md`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (readme?.ok && ownershipCodeFound([await readme.text()], code)) return true;
  }
  return false;
}
