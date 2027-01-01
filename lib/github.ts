import "server-only";
import type { ActivityRecord } from "./data.ts";

/** Public GitHub activity -> daily evidence records.
 *  Only public events, only with the student's consent (enforced by the
 *  caller). The username never leaves the server: records carry dates and
 *  counts, no handle, no repo names. Coding work only — a real limitation.
 *  Hours are unknown on GitHub, so hours stay 0 rather than inventing them. */
export type GitHubEvidence = { skill: string; records: ActivityRecord[]; activeDays: number; totalTasks: number };

/** Optional server-only token: raises GitHub's rate limit. It does not
 *  unlock a student's private activity — only public events are read.
 *  Without it, the same public requests run unauthenticated. */
export function gitHubHeaders(token: string | undefined = process.env.GITHUB_TOKEN): Record<string, string> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "verity-verification",
    "x-github-api-version": "2022-11-28",
  };
  const trimmed = token?.trim();
  if (trimmed) headers.authorization = `Bearer ${trimmed}`;
  return headers;
}

export function isGitHubTokenConfigured(): boolean {
  return Boolean(process.env.GITHUB_TOKEN?.trim());
}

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
    // Real counts, no cap: capping a push at 20 and a day at 30 made every
    // heavy genuine day read exactly the same, and integrity flagged the
    // identical signatures as a scripted pattern. Metrics already saturate
    // per day, so a huge count buys no extra score.
    if (e.type === "PushEvent") {
      const size = e.payload?.size;
      add = typeof size === "number" && Number.isFinite(size) && size > 0 ? Math.floor(size) : 1;
    }
    else if (e.type === "PullRequestEvent" && (e.payload?.action === "opened" || e.payload?.pull_request?.merged)) { add = 2; day.prs += 1; }
    else if (e.type === "IssuesEvent" && e.payload?.action === "opened") add = 1;
    else if (e.type === "PullRequestReviewEvent") add = 1;
    else if (e.type === "CreateEvent") add = 1;
    if (add > 0) { day.tasks += add; if (e.repo?.name) day.repos.add(e.repo.name); }
  }
  const records: ActivityRecord[] = days.map((d) => ({
    date: d.date, hours: 0, tasks: d.tasks,
    difficulty: d.tasks === 0 ? 1 : Math.min(5, 2 + (d.repos.size > 1 ? 1 : 0) + (d.prs > 0 ? 1 : 0)),
    errors: 0, fixTimeMinutes: 0,
    witnessRecord: { status: "confirmed", reference: "github-public" },
  }));
  return { skill, records, activeDays: records.filter((r) => r.tasks > 0).length, totalTasks: records.reduce((n, r) => n + r.tasks, 0) };
}

async function fetchGitHub(url: string, headers: Record<string, string>): Promise<Response> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  // A bad or expired optional token must not break the public path.
  if (response.status === 401 && headers.authorization) {
    return fetch(url, { headers: gitHubHeaders(""), signal: AbortSignal.timeout(8000) });
  }
  return response;
}

export async function fetchGitHubEvidence(username: string): Promise<GitHubEvidence> {
  const headers = gitHubHeaders();
  const [eventsRes, reposRes] = await Promise.all([
    fetchGitHub(`https://api.github.com/users/${encodeURIComponent(username)}/events/public?per_page=100&page=1`, headers),
    fetchGitHub(`https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=30&sort=updated`, headers),
  ]);
  if (eventsRes.status === 404) throw new Error("We could not find that GitHub username. Check the spelling, or use a sample case below.");
  if (eventsRes.status === 403 || eventsRes.status === 429) throw new Error("GitHub is busy right now. Try again in a few minutes, or use a sample case below.");
  if (!eventsRes.ok) throw new Error("GitHub did not answer. Try again, or use a sample case below.");
  const events = await eventsRes.json() as Event[];
  // GitHub public events cover up to 90 days / 300 events; fetch the rest.
  for (let page = 2; page <= 3 && events.length >= (page - 1) * 100; page++) {
    const more = await fetchGitHub(`https://api.github.com/users/${encodeURIComponent(username)}/events/public?per_page=100&page=${page}`, headers).catch(() => null);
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
