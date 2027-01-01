import "server-only";
import { z } from "zod";
import { runStructured } from "./llm.ts";
import type { VivaSeeds } from "./github.ts";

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

export function firstVivaQuestion(seeds: VivaSeeds): string {
  const recent = seeds.recentWork[0] ? ` Your recent work mentions "${seeds.recentWork[0]}".` : "";
  return `Tell us about your project ${seeds.project} (${seeds.language}).${recent} What does it do, and who is it for? Answer in your own words, 2-3 lines.`;
}

function templateQuestion(stage: number, seeds: VivaSeeds, previousAnswer: string): string {
  const project = seeds.project;
  switch (stage) {
    case 1: return `Why did you build ${project} this way? Name one choice you made and why.`;
    case 2: return `What broke while you were working on ${project}, and how did you fix it?`;
    case 3: return `What is one limitation of ${project} today — something it does not do well yet?`;
    case 4: return `If a user asked for one small new feature in ${project} tomorrow, how would you add it without breaking what works?`;
    default: return `Explain one part of ${project} you are proud of, in simple words. ${previousAnswer ? "" : ""}`.trim();
  }
}

const NextQuestionSchema = z.object({ question: z.string().min(10).max(300) });

export async function nextVivaQuestion(
  stage: number,
  seeds: VivaSeeds,
  turns: readonly VivaTurn[],
): Promise<{ question: string; source: "ai" | "rules"; model?: string }> {
  const fallback = templateQuestion(stage, seeds, turns.at(-1)?.answer ?? "");
  const result = await runStructured(NextQuestionSchema,
    `You are Agent 3 running a short viva about the student's own project "${seeds.project}" (${seeds.language}). ` +
    `Recent work: ${JSON.stringify(seeds.recentWork)}. Previous turns: ${JSON.stringify(turns)}. ` +
    `Ask ONE short follow-up question (max 2 lines) about ${STAGES[stage] ?? STAGES[4]}, building on their last answer. ` +
    `Plain English, no jargon dump, answerable in 2-3 lines by the person who really built it.`);
  if (result.status === "unavailable") return { question: fallback, source: "rules" };
  return { question: result.value.question, source: "ai", model: result.model };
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
): Promise<{ score: number; rationale: string; source: "ai" | "rules"; model?: string }> {
  const deterministic = deterministicVivaScore(turns, seeds);
  const result = await runStructured(VivaAssessmentSchema,
    `You are Agent 3 (Assessment). The student answered 5 viva questions about their own project "${seeds.project}" (${seeds.language}). ` +
    `Recent work: ${JSON.stringify(seeds.recentWork)}. Turns: ${JSON.stringify(turns)}. ` +
    `Score 0..1 how well the answers prove this person really built and understands the project. ` +
    `Specific, concrete answers score high; vague or generic answers score low. AI use is not fraud — judge understanding only.`);
  if (result.status === "unavailable") {
    return { score: deterministic, rationale: "Built-in rules scored answer substance and project detail; no AI model was available.", source: "rules" };
  }
  // Blend so neither side alone decides: the deterministic rubric keeps
  // empty answers from passing, the model judges real understanding.
  const score = deterministic * 0.4 + result.value.explanationScore * 0.6;
  return { score, rationale: result.value.rationale, source: "ai", model: result.model };
}
