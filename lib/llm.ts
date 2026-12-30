import "server-only";

import { ChatOpenAI } from "@langchain/openai";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { z } from "zod";
import { LlmUnavailableSchema, type LlmUnavailable } from "./contracts.ts";

export type LlmResult<T> = { status: "available"; provider: "groq" | "gemini"; value: T } | LlmUnavailable;
export type StructuredInvoker = (prompt: string) => Promise<unknown>;
export type ProviderAdapter = { provider: "groq" | "gemini"; invoke: StructuredInvoker };
type ValidatedResult<T> = { status: "available"; value: T } | LlmUnavailable;

const runtime = globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } };

// Bounded so two agents in one request (evidence + integrity) plus the
// fallback provider stay well inside the serverless function limit.
// Worst case per agent: 8s Groq timeout + 8s Gemini timeout.
export const LLM_TIMEOUT_MS = 8_000;

async function invokeWithTimeout(invoke: StructuredInvoker, correction: string, timeoutMs: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      invoke(correction),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("llm_timeout")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function invokeValidated<T>(
  schema: z.ZodType<T>,
  invoke: StructuredInvoker,
  timeoutMs: number = LLM_TIMEOUT_MS,
): Promise<ValidatedResult<T>> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const raw = await invokeWithTimeout(invoke, attempt === 0
        ? "Return only the requested structured output."
        : "Your previous output failed schema validation. Return corrected JSON matching the requested schema; do not invent facts.", timeoutMs);
      const parsed = schema.safeParse(raw);
      if (parsed.success) return { status: "available", value: parsed.data };
    } catch (error) {
      // Timeout is terminal for this provider: retrying a hung call only
      // doubles demo latency. Fallback provider still gets its chance.
      if (error instanceof Error && error.message === "llm_timeout") {
        return LlmUnavailableSchema.parse({ status: "unavailable", reason: "timeout", retryCount: attempt, providersAttempted: [] });
      }
      if (attempt === 1) {
        return LlmUnavailableSchema.parse({ status: "unavailable", reason: "provider_error", retryCount: 1, providersAttempted: [] });
      }
    }
  }
  return LlmUnavailableSchema.parse({ status: "unavailable", reason: "invalid_output", retryCount: 1, providersAttempted: [] });
}

export async function runStructured<T>(schema: z.ZodType<T>, prompt: string): Promise<LlmResult<T>> {
  const env = runtime.process?.env;
  const providers: ProviderAdapter[] = [];
  // Construction happens inside invoke so a provider setup error is
  // caught as provider_error and falls back instead of throwing
  // through the graph and failing the whole verification.
  // llama-3.3-70b-versatile (Groq, retired Aug 2026) and
  // gemini-2.0-flash (Google, retired Jun 2026) are mapped to the
  // providers' recommended replacements so stale env config cannot
  // silently break every agent.
  if (env?.GROQ_API_KEY) {
    const apiKey = env.GROQ_API_KEY;
    providers.push({ provider: "groq", invoke: (correction) => new ChatOpenAI({
      apiKey,
      model: env.LLM_MODEL && env.LLM_MODEL !== "llama-3.3-70b-versatile" ? env.LLM_MODEL : "openai/gpt-oss-120b",
      temperature: 0,
      timeout: LLM_TIMEOUT_MS,
      maxRetries: 0,
      configuration: { baseURL: env.LLM_BASE_URL ?? "https://api.groq.com/openai/v1" },
    // Groq models such as llama-3.3-70b-versatile do not support strict
    // json_schema response format; function calling is the supported
    // structured-output path and the result is still Zod-validated.
    }).withStructuredOutput(schema, { method: "functionCalling" }).invoke(`${prompt}\n${correction}`) });
  }
  if (env?.GEMINI_API_KEY) {
    const apiKey = env.GEMINI_API_KEY;
    providers.push({ provider: "gemini", invoke: (correction) => new ChatGoogleGenerativeAI({ apiKey, model: env.GEMINI_MODEL && env.GEMINI_MODEL !== "gemini-2.0-flash" ? env.GEMINI_MODEL : "gemini-3.6-flash", temperature: 0, maxRetries: 0 })
      .withStructuredOutput(schema).invoke(`${prompt}\n${correction}`) });
  }
  return runWithFallback(schema, providers);
}

export async function runWithFallback<T>(schema: z.ZodType<T>, providers: readonly ProviderAdapter[]): Promise<LlmResult<T>> {
  const attempted: Array<"groq" | "gemini"> = [];
  let lastReason: "invalid_output" | "provider_error" | "timeout" = "provider_error";
  let retryCount = 0;
  for (const provider of providers.slice(0, 2)) {
    attempted.push(provider.provider);
    const result = await invokeValidated(schema, provider.invoke);
    retryCount = result.status === "unavailable" ? Math.max(retryCount, result.retryCount) : retryCount;
    if (result.status === "available") return { ...result, provider: provider.provider };
    lastReason = result.reason === "missing_api_key" ? lastReason : result.reason;
  }
  return LlmUnavailableSchema.parse({
    status: "unavailable",
    reason: attempted.length === 0 ? "missing_api_key" : lastReason,
    retryCount,
    providersAttempted: attempted,
  });
}
