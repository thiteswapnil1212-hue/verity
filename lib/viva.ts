import "server-only";
import { z } from "zod";
import { runStructured } from "./llm.ts";
import type { VivaSeeds } from "./github.ts";
import { validateCitations } from "./rag.ts";

/** Own-work viva: 5 short sequential questions about the student's own
 *  project. Each next question follows from the previous answer. An LLM
 *  writes follow-ups when available; deterministic templates are the
 *  honest fallback and are labelled as built-in rules. Agent 3 assesses
 *  the answers; the score gate itself stays deterministic in the graph. */
export const VIVA_QUESTIONS = 5;

export type VivaTurn = { question: string; answer: string };

const STAGES = [
  "what the project does and who it is for",
  "why they chose this approach or tool",
  "what broke during the work and how they fixed it",
  "a limitation or trade-off in their project",
  "how they would make one small change the examiner names",
] as const;

function evidencePack(seeds: VivaSeeds): string {
  return JSON.stringify({
    project: seeds.project, language: seeds.language,
    repos: seeds.repos, recentCommits: seeds.recentWork, pullRequests: seeds.pullRequests,
  });
}

export function firstVivaQuestion(seeds: VivaSeeds): string {
  const recent = seeds.recentWork[0] ? ` Your recent commit says "${seeds.recentWork[0]}".` : "";
  const pr = seeds.pullRequests[0] ? ` You also opened a pull request: "${seeds.pullRequests[0]}".` : "";
  return `Tell us about your project ${seeds.project} (${seeds.language}).${recent}${pr} What does it do, and who is it for? Answer in your own words, 2-3 lines.`;
}

function templateQuestion(stage: number, seeds: VivaSeeds, previousAnswer: string): string {
  const project = seeds.project;
  const commit = seeds.recentWork[stage] ?? seeds.recentWork[0];
  const otherRepo = seeds.repos.find((r) => r.name !== project);
  switch (stage) {
    case 1: return commit
      ? `Your commit "${commit}" — why did you make that change in ${project}, and what choice did you make there?`
      : `Why did you build ${project} this way? Name one choice you made and why.`;
    case 2: return `What broke while you were working on ${project}, and how did you fix it? Name the actual error or problem.`;
    case 3: return otherRepo
      ? `How is ${otherRepo.name} (${otherRepo.language}) different from ${project}, and what is one limitation of ${project} today?`
      : `What is one limitation of ${project} today — something it does not do well yet?`;
    case 4: return seeds.pullRequests[0]
      ? `Your pull request "${seeds.pullRequests[0]}" — if a reviewer asked for one change there, how would you make it without breaking what works?`
      : `If a user asked for one small new feature in ${project} tomorrow, how would you add it without breaking what works?`;
    default: return `Explain one part of ${project} you are proud of, in simple words.`;
  }
}

const NextQuestionSchema = z.object({ question: z.string().min(10).max(300) });

export async function nextVivaQuestion(
  stage: number,
  seeds: VivaSeeds,
  turns: readonly VivaTurn[],
  ragEvidence?: string,
): Promise<{ question: string; source: "ai" | "rules"; model?: string }> {
  const fallback = templateQuestion(stage, seeds, turns.at(-1)?.answer ?? "");
  const result = await runStructured(NextQuestionSchema,
    `You are Agent 3 running a short viva about the student's own work. Evidence pack (actual repos, commits, pull requests): ${evidencePack(seeds)}. ` +
    `${ragEvidence ?? "Retrieved work evidence: NOT OBSERVED."} ` +
    `Ground the question in one retrieved excerpt when available — name the real file, function or decision from it. ` +
    `Previous turns: ${JSON.stringify(turns)}. ` +
    `Ask ONE short follow-up question (max 2 lines) about ${STAGES[stage] ?? STAGES[4]}, building on their last answer and citing one real item from the evidence pack by name. ` +
    `Evidence-grounded only: never invent a repo, commit or PR. If the evidence pack has nothing for this stage, ask about the project generally and do not pretend otherwise. ` +
    `Using AI tools is not a weakness and must not be treated as one. Plain English, answerable in 2-3 lines by the person who really built it.`);
  if (result.status === "unavailable") return { question: fallback, source: "rules" };
  return { question: validateCitations(result.value.question, ragEvidence) || fallback, source: "ai", model: result.model };
}

const VivaAssessmentSchema = z.object({
  explanationScore: z.number().min(0).max(1),
  rationale: z.string().min(1).max(600),
});

/** Deterministic rubric: substance, specificity and project terms.
 *  Used when no model answers, and as a floor check either way. */
export function deterministicVivaScore(turns: readonly VivaTurn[], seeds: VivaSeeds): number {
  if (turns.length === 0) return 0;
  const terms = [seeds.project.toLowerCase(), seeds.language.toLowerCase(),
    ...seeds.recentWork.join(" ").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 4)];
  let total = 0;
  for (const turn of turns) {
    const answer = turn.answer.trim();
    const words = answer.split(/\s+/).filter(Boolean).length;
    let score = Math.min(words / 40, 1) * 0.55;
    const lower = answer.toLowerCase();
    if (terms.some((t) => t && lower.includes(t))) score += 0.2;
    if (/\b(because|so that|when|if|error|fix|problem|user|data|test)\b/.test(lower)) score += 0.25;
    total += Math.min(score, 1);
  }
  return total / turns.length;
}

export async function assessViva(
  turns: readonly VivaTurn[],
  seeds: VivaSeeds,
  ragEvidence?: string,
): Promise<{ score: number; rationale: string; source: "ai" | "rules"; model?: string }> {
  const deterministic = deterministicVivaScore(turns, seeds);
  const result = await runStructured(VivaAssessmentSchema,
    `You are Agent 3 (Assessment). The student answered exactly 5 viva questions about their own work. ` +
    `Evidence pack (actual repos, commits, pull requests): ${evidencePack(seeds)}. ` +
    `${ragEvidence ?? "Retrieved work evidence: NOT OBSERVED."} Turns: ${JSON.stringify(turns)}. ` +
    `Check each answer against the retrieved excerpts and cite [E1] etc. in the rationale. ` +
    `Score 0..1 how well the answers prove this person really built and understands the project, grounded in the evidence pack. ` +
    `Specific answers that match real commits/PRs score high; vague or generic answers score low. ` +
    `Anything not in the evidence pack or answers is NOT OBSERVED — say so in the rationale instead of guessing. ` +
    `Using AI tools is not a weakness, not fraud, and must not lower the score — judge understanding only. Never label the student.`);
  if (result.status === "unavailable") {
    return { score: deterministic, rationale: "Built-in rules scored answer substance and project detail; no AI model was available.", source: "rules" };
  }
  // Blend so neither side alone decides: the deterministic rubric keeps
  // empty answers from passing, the model judges real understanding.
  const score = deterministic * 0.4 + result.value.explanationScore * 0.6;
  return { score, rationale: validateCitations(result.value.rationale, ragEvidence) || "Answers assessed against the retrieved work evidence.", source: "ai", model: result.model };
}
