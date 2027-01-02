/** Find-students helpers: evidence level, strongest/probe parameters and
 *  clearly-labelled sample profiles.
 *
 *  Sample profiles exist so a recruiter can see how the section works
 *  before many real students have verified cards. They are NEVER real
 *  students: every sample carries `sample: true`, the UI badges it
 *  "Sample profile — demo, not a real student", and shortlist / name
 *  request / card check stay disabled for samples. Real verified
 *  students always come first in search results. */

export type EvidenceLevel = "strong" | "solid" | "developing" | "limited";
export type ParamLite = { label: string; score: number };

export const LEVEL_LABELS: Record<EvidenceLevel, string> = {
  strong: "Strong evidence — sustained work, explained live",
  solid: "Solid evidence — real work, explained live",
  developing: "Developing evidence — work seen, thinner record",
  limited: "Limited evidence — small record, probe in interview",
};

export function levelForScore(workScore: number | null | undefined): EvidenceLevel {
  if (typeof workScore !== "number") return "limited";
  if (workScore >= 0.8) return "strong";
  if (workScore >= 0.65) return "solid";
  if (workScore >= 0.5) return "developing";
  return "limited";
}

export function isEvidenceLevel(v: string): v is EvidenceLevel {
  return v === "strong" || v === "solid" || v === "developing" || v === "limited";
}

/** Strongest evidence first, weakest as interview probes — label + score
 *  only, never repo names, usernames or raw evidence text. */
export function strongestProbe(parameters: readonly ParamLite[] | undefined): { strongest: ParamLite[]; probe: ParamLite[] } {
  const sorted = [...(parameters ?? [])]
    .filter((p) => typeof p.score === "number" && typeof p.label === "string")
    .sort((a, b) => b.score - a.score);
  return {
    strongest: sorted.filter((p) => p.score >= 0.6).slice(0, 3),
    probe: sorted.filter((p) => p.score < 0.6).slice(-2).reverse(),
  };
}

export type FindProfile = {
  credentialId: string;
  skill: string;
  workScore: number | null;
  confidence: number | null;
  integrityStatus: string;
  evidencePeriod: { start: string; end: string };
  issuedAt: string;
  expiresAt: string;
  shortlisted: boolean;
  revealStatus: string | null;
  revealedName?: string;
  level: EvidenceLevel;
  strongest: ParamLite[];
  probe: ParamLite[];
  sample?: boolean;
};

const day = 86_400_000;
function sampleProfile(
  id: string, skill: string, workScore: number, confidence: number,
  params: [string, number][], issuedDaysAgo: number,
): FindProfile {
  const now = Date.now();
  const issued = new Date(now - issuedDaysAgo * day);
  const parameters = params.map(([label, score]) => ({ label, score }));
  const { strongest, probe } = strongestProbe(parameters);
  return {
    credentialId: `sample-student-${id}`,
    skill,
    workScore,
    confidence,
    integrityStatus: "low",
    evidencePeriod: {
      start: new Date(issued.getTime() - 90 * day).toISOString(),
      end: issued.toISOString(),
    },
    issuedAt: issued.toISOString(),
    expiresAt: new Date(issued.getTime() + 365 * day).toISOString(),
    shortlisted: false,
    revealStatus: null,
    level: levelForScore(workScore),
    strongest,
    probe,
    sample: true,
  };
}

/** Demo profiles across niches and levels: 14 skills x 4 evidence levels
 *  = 56 sample profiles, generated deterministically so scores are stable.
 *  Scores are illustrative sample data, labelled as such everywhere. */
const SAMPLE_SKILLS = [
  "TypeScript programming", "JavaScript programming", "React development",
  "Python programming", "Java programming", "Go programming",
  "Rust programming", "C++ programming", "Data analysis",
  "Machine learning", "Node.js development", "SQL and databases",
  "Android development", "DevOps and cloud",
] as const;
const PARAM_LABELS = [
  "Steady work", "Clear commit messages", "Mistakes fixed",
  "Working with others", "Finished projects", "Recent work",
  "Range of projects", "Work in steady pieces", "Fixes after mistakes",
  "Work in other projects", "Human time pattern", "Work growing over time",
] as const;
const LEVEL_BASE: Record<EvidenceLevel, number> = {
  strong: 0.84, solid: 0.7, developing: 0.56, limited: 0.42,
};
const clamp01 = (n: number) => Math.min(0.98, Math.max(0.12, Math.round(n * 100) / 100));

export function sampleStudentProfiles(): FindProfile[] {
  const levels: EvidenceLevel[] = ["strong", "solid", "developing", "limited"];
  const out: FindProfile[] = [];
  SAMPLE_SKILLS.forEach((skill, si) => {
    levels.forEach((level, li) => {
      const seed = si * 7 + li * 13;
      const work = clamp01(LEVEL_BASE[level] + ((seed % 5) - 2) * 0.02);
      const params: [string, number][] = PARAM_LABELS.map((label, pi) => {
        const offset = (((seed + pi * 3) % 9) - 4) * 0.045;
        // Two parameters always sit low so "Probe in interview" is real.
        const score = pi === (seed % 12) || pi === ((seed + 5) % 12)
          ? clamp01(work - 0.32) : clamp01(work + offset);
        return [label, score];
      });
      const slug = skill.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      out.push(sampleProfile(`${slug}-${level}`, skill, work, clamp01(work + 0.05), params, 1 + ((seed) % 14)));
    });
  });
  return out;
}

/** Relevance search without an external service: an in-process
 *  inverted index over skill, level and parameter labels, with synonym
 *  expansion (ts -> typescript, ml -> machine learning), prefix matching
 *  and small-typo tolerance, scored by inverse document frequency and
 *  field boosts. This stays the fallback when Elasticsearch (Phase 4,
 *  `lib/elasticsearch-search.ts`) is not configured or does not answer,
 *  and both paths share the synonym map below so a query means the
 *  same thing either way. */
export const SEARCH_SYNONYMS: Record<string, string[]> = {
  ts: ["typescript"], js: ["javascript"], py: ["python"],
  reactjs: ["react"], nodejs: ["node"], node: ["node"],
  ml: ["machine", "learning"], cpp: ["c++"], golang: ["go"],
  nextjs: ["next"], sql: ["sql", "databases"], db: ["databases"],
  android: ["android"], devops: ["devops", "cloud"],
  frontend: ["react", "javascript", "typescript"],
  backend: ["node", "java", "go", "python"],
  data: ["data", "analysis"],
};
export function searchTokens(text: string): string[] {
  return text.toLowerCase().replace(/\.js\b/g, "").split(/[^a-z0-9+]+/).filter(Boolean);
}
function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return dp[a.length][b.length];
}
function matchQuality(query: string, token: string): number {
  if (query === token) return 1;
  if (query.length >= 3 && token.startsWith(query)) return 0.7;
  const allowed = query.length >= 6 ? 2 : query.length >= 4 ? 1 : 0;
  if (allowed && editDistance(query, token) <= allowed) return 0.5;
  return 0;
}

export function searchProfiles<T extends FindProfile>(profiles: readonly T[], query: string, level: string): T[] {
  const pool = profiles.filter((p) => !isEvidenceLevel(level) || p.level === level);
  const queryTokens = searchTokens(query);
  if (!queryTokens.length) return [...pool].sort((a, b) => (b.workScore ?? 0) - (a.workScore ?? 0));
  // Inverted index: token -> document frequency, plus per-doc weighted tokens.
  const docs = pool.map((p) => {
    const weighted = new Map<string, number>();
    const add = (text: string, boost: number) => searchTokens(text).forEach((t) => weighted.set(t, Math.max(weighted.get(t) ?? 0, boost)));
    add(p.skill, 3); add(p.level, 1);
    p.strongest.forEach((x) => add(x.label, 1));
    p.probe.forEach((x) => add(x.label, 0.5));
    return { p, weighted };
  });
  const df = new Map<string, number>();
  docs.forEach(({ weighted }) => weighted.forEach((_, t) => df.set(t, (df.get(t) ?? 0) + 1)));
  const scored: { p: T; score: number }[] = [];
  for (const { p, weighted } of docs) {
    let score = 0; let matched = 0;
    for (const qt of queryTokens) {
      const alternatives = SEARCH_SYNONYMS[qt] ?? [qt];
      let best = 0;
      for (const alt of alternatives) {
        for (const [token, boost] of weighted) {
          const q = matchQuality(alt, token);
          if (q) best = Math.max(best, q * boost * Math.log(1 + docs.length / (df.get(token) ?? 1)));
        }
      }
      if (best > 0) { matched++; score += best; }
    }
    if (matched === queryTokens.length) scored.push({ p, score });
  }
  return scored.sort((a, b) => b.score - a.score || (b.p.workScore ?? 0) - (a.p.workScore ?? 0)).map((x) => x.p);
}

export function filterProfiles<T extends FindProfile>(profiles: readonly T[], skill: string, level: string): T[] {
  return searchProfiles(profiles, skill, level);
}

/** Skills a recruiter can try when a search comes back empty — drawn from
 *  real results first, then the labelled sample set, never invented. */
export function suggestedSkills(real: readonly FindProfile[], samples: readonly FindProfile[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of [...real, ...samples]) {
    const skill = p.skill.replace(/\s+programming$/i, "").trim();
    if (skill && !seen.has(skill.toLowerCase())) { seen.add(skill.toLowerCase()); out.push(skill); }
    if (out.length >= 6) break;
  }
  return out;
}
