import "server-only";
import type { ActivityRecord } from "./data.ts";
import type { RagDocument } from "./rag.ts";

/** Public GitHub activity -> daily evidence records.
 *  Only public events, only with the student's consent (enforced by the
 *  caller). The username never leaves the server: records carry dates and
 *  counts, no handle, no repo names. Coding work only — a real limitation.
 *  Hours are unknown on GitHub, so hours stay 0 rather than inventing them. */
export type GitHubEvidence = { skill: string; records: ActivityRecord[]; activeDays: number; totalTasks: number };

/** Richer public detail behind the 12 work parameters. Counts and ratios
 *  only — no repo names, no commit text. Safe to show a recruiter. */
export type GitHubDetail = {
  commitCount: number;
  genericMessageRatio: number;
  avgMessageWords: number;
  fixCommitRatio: number;
  prOpened: number;
  prMerged: number;
  reviews: number;
  issuesOpened: number;
  externalPrs: number; // -1 = could not check
  repoCount: number;
  ownRepoCount: number;
  forkRatio: number;
  languageCount: number;
  readmeRepos: number;
  testRepos: number;
  checkedRepos: number;
  distinctHours: number;
  burstRatio: number;
  longestGapDays: number;
  activeWeeks: number;
};

/** Student-only viva seeds: their own project names and recent commit
 *  subjects, so the 5 questions are about their real work. Never sent to
 *  a recruiter, never put on the card. */
export type VivaSeeds = {
  project: string; language: string; recentWork: string[];
  repos: { name: string; language: string }[];
  pullRequests: string[];
};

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

const GENERIC_MESSAGE = /^(update|updates|fix|fixes|fixed|change|changes|changed|commit|initial commit|wip|test|asdf|\.+|add files via upload|merge .*)$/i;
const FIX_MESSAGE = /\b(fix|bug|error|crash|broken|repair|resolve|hotfix|regression)\b/i;

export type RepoFacts = { name: string; language: string | null; fork: boolean; pushedAt: string; hasReadme: boolean; hasTests: boolean; checked: boolean };
export type CommitFacts = { message: string; date: string };

/** Pure detail mapping, unit-tested. Input facts are already fetched;
 *  output carries counts only. */
export function mapGitHubDetail(input: {
  events: readonly Event[];
  records: readonly ActivityRecord[];
  repos: readonly RepoFacts[];
  commits: readonly CommitFacts[];
  externalPrs: number;
}): GitHubDetail {
  const subjects = input.commits.map((c) => c.message.split("\n")[0].trim()).filter(Boolean);
  const generic = subjects.filter((s) => GENERIC_MESSAGE.test(s) || s.length < 8).length;
  const fixes = subjects.filter((s) => FIX_MESSAGE.test(s)).length;
  const active = input.records.filter((r) => r.tasks > 0);
  const totalTasks = input.records.reduce((n, r) => n + r.tasks, 0);
  const maxDay = Math.max(0, ...input.records.map((r) => r.tasks));
  let longestGap = 0; let gap = 0; let seenActive = false;
  for (const r of input.records) {
    if (r.tasks > 0) { if (seenActive) longestGap = Math.max(longestGap, gap); seenActive = true; gap = 0; }
    else if (seenActive) gap += 1;
  }
  const weeks = new Set(active.map((r) => Math.floor(Date.parse(r.date) / (7 * 86_400_000))));
  const hours = new Set(input.events.map((e) => (e.created_at ?? "").slice(11, 13)).filter(Boolean));
  const own = input.repos.filter((r) => !r.fork);
  const checked = own.filter((r) => r.checked);
  return {
    commitCount: subjects.length,
    genericMessageRatio: subjects.length ? generic / subjects.length : 0,
    avgMessageWords: subjects.length ? subjects.reduce((n, s) => n + s.split(/\s+/).length, 0) / subjects.length : 0,
    fixCommitRatio: subjects.length ? fixes / subjects.length : 0,
    prOpened: input.events.filter((e) => e.type === "PullRequestEvent" && e.payload?.action === "opened").length,
    prMerged: input.events.filter((e) => e.type === "PullRequestEvent" && e.payload?.pull_request?.merged).length,
    reviews: input.events.filter((e) => e.type === "PullRequestReviewEvent").length,
    issuesOpened: input.events.filter((e) => e.type === "IssuesEvent" && e.payload?.action === "opened").length,
    externalPrs: input.externalPrs,
    repoCount: input.repos.length,
    ownRepoCount: own.length,
    forkRatio: input.repos.length ? (input.repos.length - own.length) / input.repos.length : 0,
    languageCount: new Set(input.repos.map((r) => r.language).filter(Boolean)).size,
    readmeRepos: checked.filter((r) => r.hasReadme).length,
    testRepos: checked.filter((r) => r.hasTests).length,
    checkedRepos: checked.length,
    distinctHours: hours.size,
    burstRatio: totalTasks ? maxDay / totalTasks : 0,
    longestGapDays: longestGap,
    activeWeeks: weeks.size,
  };
}

async function fetchGitHub(url: string, headers: Record<string, string>): Promise<Response> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  // A bad or expired optional token must not break the public path.
  if (response.status === 401 && headers.authorization) {
    return fetch(url, { headers: gitHubHeaders(""), signal: AbortSignal.timeout(8000) });
  }
  return response;
}

async function fetchJson<T>(url: string, headers: Record<string, string>): Promise<T | undefined> {
  try {
    const res = await fetchGitHub(url, headers);
    if (!res.ok) return undefined;
    return await res.json() as T;
  } catch { return undefined; }
}

export type GitHubFullEvidence = GitHubEvidence & { detail: GitHubDetail; seeds: VivaSeeds; documents: RagDocument[] };

const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|py|java|kt|c|h|cpp|cs|go|rs|rb|php|swift|sql|css|html)$/i;
const SKIP_PATH = /(^|\/)(node_modules|dist|build|\.next|vendor|coverage)(\/|$)|package-lock|yarn\.lock|pnpm-lock|\.min\./i;

/** Rank source files for RAG ingestion: real logic first (lib/src/app),
 *  tests next, config last. Bounded so one repo cannot flood the index. */
export function rankCodePaths(paths: readonly { path: string; size: number }[], limit = 8): string[] {
  const score = (path: string) =>
    (/^(lib|src|app|server|api)\//.test(path) ? 0 : /(^|\/)tests?\//.test(path) || /\.(test|spec)\./.test(path) ? 1 : path.includes("/") ? 2 : 3)
    + (/(config|setup|index|main)\./.test(path) ? 0.5 : 0);
  return paths
    .filter((f) => CODE_FILE.test(f.path) && !SKIP_PATH.test(f.path) && f.size > 80 && f.size < 60_000)
    .sort((a, b) => score(a.path) - score(b.path) || a.size - b.size)
    .slice(0, limit)
    .map((f) => f.path);
}

async function fetchRawText(url: string, headers: Record<string, string>): Promise<string | undefined> {
  try {
    const res = await fetchGitHub(url, { ...headers, accept: "application/vnd.github.raw+json" });
    if (!res.ok) return undefined;
    const text = await res.text();
    return text.slice(0, 24_000);
  } catch { return undefined; }
}

export async function fetchGitHubEvidence(username: string): Promise<GitHubFullEvidence> {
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
  type Repo = { name?: string; full_name?: string; language?: string | null; fork?: boolean; pushed_at?: string; description?: string | null; default_branch?: string };
  const repoList: Repo[] = reposRes.ok ? await reposRes.json() as Repo[] : [];
  let skill = "Software development";
  const counts = new Map<string, number>();
  for (const r of repoList) if (r.language) counts.set(r.language, (counts.get(r.language) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top) skill = `${top[0]} programming`;
  const base = mapGitHubEvents(Array.isArray(events) ? events : [], skill);

  // Richer detail, best-effort: commit messages, README/tests presence and
  // pull requests to other people's projects. Any failure leaves that
  // parameter honestly weaker, never blocks the check.
  const ownRepos = repoList.filter((r) => !r.fork && r.full_name)
    .sort((a, b) => (b.pushed_at ?? "").localeCompare(a.pushed_at ?? ""));
  const checkedRepos = ownRepos.slice(0, 3);
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const commits: CommitFacts[] = [];
  const repoFacts: RepoFacts[] = repoList.map((r) => ({
    name: r.name ?? "", language: r.language ?? null, fork: Boolean(r.fork),
    pushedAt: r.pushed_at ?? "", hasReadme: false, hasTests: false, checked: false,
  }));
  const documents: RagDocument[] = [];
  await Promise.all(checkedRepos.map(async (repo) => {
    const [commitList, contents] = await Promise.all([
      fetchJson<{ commit?: { message?: string; author?: { date?: string } } }[]>(
        `https://api.github.com/repos/${repo.full_name}/commits?author=${encodeURIComponent(username)}&since=${since}&per_page=30`, headers),
      fetchJson<{ name?: string; type?: string }[]>(
        `https://api.github.com/repos/${repo.full_name}/contents`, headers),
    ]);
    for (const c of commitList ?? []) {
      if (c.commit?.message) commits.push({ message: c.commit.message, date: c.commit.author?.date ?? "" });
    }
    // RAG ingestion (student/server-only): README, ranked source files
    // and commit messages become evidence documents. Best-effort — a
    // repo that cannot be read is NOT OBSERVED, never invented.
    const repoName = repo.name ?? "project";
    documents.push({ id: `repo:${repoName}`, kind: "repo", repo: repoName,
      title: `${repoName} (${repo.language ?? "unknown language"})`,
      text: `${repoName} is a ${repo.language ?? "software"} project. ${repo.description ?? ""} Last pushed ${repo.pushed_at ?? "unknown"}.` });
    const branch = repo.default_branch ?? "main";
    const [readme, tree] = await Promise.all([
      fetchRawText(`https://api.github.com/repos/${repo.full_name}/readme`, headers),
      fetchJson<{ tree?: { path?: string; type?: string; size?: number }[] }>(
        `https://api.github.com/repos/${repo.full_name}/git/trees/${encodeURIComponent(branch)}?recursive=1`, headers),
    ]);
    if (readme && readme.trim().length > 40) {
      documents.push({ id: `readme:${repoName}`, kind: "readme", repo: repoName, path: "README", title: `${repoName} README`, text: readme });
    }
    const codePaths = rankCodePaths((tree?.tree ?? [])
      .filter((t) => t.type === "blob" && t.path)
      .map((t) => ({ path: t.path as string, size: t.size ?? 0 })));
    const codeTexts = await Promise.all(codePaths.map((path) =>
      fetchRawText(`https://api.github.com/repos/${repo.full_name}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, headers)));
    codePaths.forEach((path, i) => {
      const text = codeTexts[i];
      if (text && text.trim().length > 40) {
        documents.push({ id: `code:${repoName}:${path}`, kind: "code", repo: repoName, path, title: path, text });
      }
    });
    const repoCommits = (commitList ?? []).map((c) => c.commit?.message).filter(Boolean) as string[];
    if (repoCommits.length) {
      documents.push({ id: `commits:${repoName}`, kind: "commit", repo: repoName,
        title: `Recent commits in ${repoName}`, text: repoCommits.slice(0, 30).join("\n---\n") });
    }
    const fact = repoFacts.find((f) => f.name === repo.name);
    if (fact && contents) {
      fact.checked = true;
      const names = contents.map((c) => (c.name ?? "").toLowerCase());
      fact.hasReadme = names.some((n) => n.startsWith("readme"));
      fact.hasTests = names.some((n) => /^(tests?|__tests__|spec)$/.test(n) || /\.(test|spec)\.[a-z]+$/.test(n));
    }
  }));
  const prSearch = await fetchJson<{ items?: { repository_url?: string; title?: string; body?: string | null; state?: string }[] }>(
    `https://api.github.com/search/issues?q=${encodeURIComponent(`author:${username} type:pr created:>=${since.slice(0, 10)}`)}&per_page=30`, headers);
  const externalPrs = prSearch?.items
    ? prSearch.items.filter((i) => !(i.repository_url ?? "").toLowerCase().includes(`/repos/${username.toLowerCase()}/`)).length
    : -1;
  const detail = mapGitHubDetail({ events: Array.isArray(events) ? events : [], records: base.records, repos: repoFacts, commits, externalPrs });
  const mainRepo = checkedRepos[0];
  const seeds: VivaSeeds = {
    project: mainRepo?.name ?? "your main project",
    language: mainRepo?.language ?? top?.[0] ?? "your language",
    recentWork: commits.slice(0, 5).map((c) => c.message.split("\n")[0].slice(0, 80)),
    repos: checkedRepos.map((r) => ({ name: r.name ?? "", language: r.language ?? "unknown" })).filter((r) => r.name),
    pullRequests: (prSearch?.items ?? []).map((i) => (i.title ?? "").slice(0, 80)).filter(Boolean).slice(0, 5),
  };
  for (const pr of (prSearch?.items ?? []).slice(0, 10)) {
    if (!pr.title) continue;
    const repoName = (pr.repository_url ?? "").split("/repos/")[1] ?? "project";
    documents.push({ id: `pr:${repoName}:${pr.title.slice(0, 60)}`, kind: "pull_request",
      repo: repoName, title: pr.title.slice(0, 140),
      text: `Pull request: ${pr.title}. State: ${pr.state ?? "unknown"}. ${(pr.body ?? "").slice(0, 3000)}` });
  }
  return { ...base, detail, seeds, documents };
}
