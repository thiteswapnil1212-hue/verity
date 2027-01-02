import { errorResponse, json, rateLimit, tooMany } from "../../../../lib/api.ts";
import { accountFromRequest } from "../../../../lib/auth.ts";
import { searchBlindProfiles } from "../../../../lib/db.ts";
import { searchRealProfilesElastic } from "../../../../lib/elasticsearch-search.ts";
import { isEvidenceLevel, sampleStudentProfiles, searchProfiles, suggestedSkills } from "../../../../lib/find-students.ts";
// Blind search: skill, evidence level and verified work only. No name,
// college or GitHub. Real verified students come first; clearly-labelled
// sample profiles (demo, not real students) follow so the section can be
// understood before many students have cards. Samples cannot be
// shortlisted or asked for a name — the UI disables those actions.
export async function GET(request: Request) {
  const account = await accountFromRequest(request);
  if (!account || account.role !== "recruiter") return errorResponse(401, "unauthorized", "Recruiter sign-in required.");
  if (!(await rateLimit(request, "recruiter-search", 120))) return tooMany();
  const params = new URL(request.url).searchParams;
  const skill = (params.get("skill") ?? "").slice(0, 60);
  const levelParam = params.get("level") ?? "";
  const level = isEvidenceLevel(levelParam) ? levelParam : "";
  // Relevance search (synonyms, prefix, small typos) over real
  // profiles and labelled samples alike; real students stay first.
  // Real profiles go through Elasticsearch when it is configured
  // and answers (Phase 4); otherwise the in-process search runs,
  // and `searchEngine` says honestly which one answered. Samples
  // are never indexed — they are demo data, searched in-process.
  const allReal = await searchBlindProfiles(account.id, "", "");
  const elastic = allReal === undefined ? undefined : await searchRealProfilesElastic(allReal, skill, level);
  const real = allReal === undefined ? undefined : elastic ?? searchProfiles(allReal, skill, level);
  const samples = searchProfiles(sampleStudentProfiles(), skill, level);
  const profiles = [...(real ?? []), ...samples];
  return json({
    profiles,
    realCount: real?.length ?? 0,
    sampleCount: samples.length,
    realSearchAvailable: real !== undefined,
    searchEngine: elastic !== undefined ? "elasticsearch" : "in-process",
    suggestions: suggestedSkills(real ?? [], sampleStudentProfiles()),
  });
}
