import "server-only";

import { ChatOpenAI } from "@langchain/openai";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { z } from "zod";
import { LlmUnavailableSchema, type LlmUnavailable } from "./contracts.ts";

export type LlmProvider = "groq" | "gemini";
export type LlmResult<T> = { status: "available"; provider: LlmProvider; model?: string; value: T } | LlmUnavailable;
export type StructuredInvoker = (prompt: string) => Promise<unknown>;
export type ProviderAdapter = { provider: LlmProvider; model?: string; invoke: StructuredInvoker };
type ValidatedResult<T> = { status: "available"; value: T } | LlmUnavailable;

const runtime = globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } };

// One attempt per model, each with its own free-tier daily quota, so a
// single exhausted model can never fail a verification. The chain
// alternates providers: if one company's quota or service is down, the
// other still answers. When every model fails, callers fall back to
// deterministic built-in rules and say so honestly in the trace.
export const MODEL_CHAIN: ReadonlyArray<{ provider: LlmProvider; model: string }> = [
  { provider: "groq", model: "openai/gpt-oss-20b" },
  { provider: "gemini", model: "gemini-3.5-flash-lite" },
  { provider: "groq", model: "openai/gpt-oss-120b" },
  { provider: "gemini", model: "gemini-3.8-flash" },
  { provider: "groq", model: "qwen/qwen3.8-27b" },
  { provider: "gemini", model: "gemini-3.1-flash-lite" },
];

// Models retired for free/developer tiers. Stale env config pointing at
// one of these is ignored so it cannot silently break every agent.
const RETIRED_MODELS = new Set([
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
]);

// Bounded so two agents in one request (evidence + integrity) plus the
// whole fallback chain stay inside the 60s serverless function limit.
export const LLM_TIMEOUT_MS = 8_000;
export const LLM_CHAIN_BUDGET_MS = 15_000; // 3 agents x 15s stays inside the 60s function limit

async function invokeWithTimeout(invoke: StructuredInvoker, timeoutMs: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      invoke("Return only the requested structured output."),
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
  // Exactly one attempt per model. Provider errors (rate limit, quota,
  // auth) and invalid output do not heal on an immediate retry, and
  // retrying only burns free-tier quota twice as fast. The next model
  // in the chain gets its chance instead.
  try {
    const raw = await invokeWithTimeout(invoke, timeoutMs);
    const parsed = schema.safeParse(raw);
    if (parsed.success) return { status: "available", value: parsed.data };
    return LlmUnavailableSchema.parse({ status: "unavailable", reason: "invalid_output", retryCount: 0, providersAttempted: [] });
  } catch (error) {
    if (error instanceof Error && error.message === "llm_timeout") {
      return LlmUnavailableSchema.parse({ status: "unavailable", reason: "timeout", retryCount: 0, providersAttempted: [] });
    }
    console.error("llm provider error", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return LlmUnavailableSchema.parse({ status: "unavailable", reason: "provider_error", retryCount: 0, providersAttempted: [] });
  }
}

function groqAdapter(apiKey: string, model: string, baseURL: string, schema: z.ZodType<unknown>): ProviderAdapter {
  return {
    provider: "groq",
    model,
    // Construction happens inside invoke so a provider setup error is
    // caught as provider_error and falls back instead of throwing
    // through the graph and failing the whole verification.
    // Groq models do not support strict json_schema response format;
    // function calling is the supported structured-output path and
    // the result is still Zod-validated.
    invoke: (correction) => new ChatOpenAI({
      apiKey,
      model,
      temperature: 0,
      timeout: LLM_TIMEOUT_MS,
      maxRetries: 0,
      configuration: { baseURL },
    }).withStructuredOutput(schema, { method: "functionCalling" }).invoke(correction),
  };
}

function geminiAdapter(apiKey: string, model: string, schema: z.ZodType<unknown>): ProviderAdapter {
  return {
    provider: "gemini",
    model,
    invoke: (correction) => new ChatGoogleGenerativeAI({ apiKey, model, temperature: 0, maxRetries: 0 })
      .withStructuredOutput(schema).invoke(correction),
  };
}

export async function runStructured<T>(schema: z.ZodType<T>, prompt: string): Promise<LlmResult<T>> {
  const env = runtime.process?.env;
  const keys: Record<LlmProvider, string | undefined> = {
    groq: env?.GROQ_API_KEY,
    gemini: env?.GEMINI_API_KEY,
  };
  // An explicitly configured model leads its provider's slots in the
  // chain; retired names are dropped in favour of the defaults.
  const configured: Record<LlmProvider, string | undefined> = {
    groq: env?.LLM_MODEL && !RETIRED_MODELS.has(env.LLM_MODEL) ? env.LLM_MODEL : undefined,
    gemini: env?.GEMINI_MODEL && !RETIRED_MODELS.has(env.GEMINI_MODEL) ? env.GEMINI_MODEL : undefined,
  };
  const seen = new Set<string>();
  const providers: ProviderAdapter[] = [];
  for (const slot of MODEL_CHAIN) {
    const apiKey = keys[slot.provider];
    if (!apiKey) continue;
    const model = configured[slot.provider] ?? slot.model;
    configured[slot.provider] = undefined;
    const identity = `${slot.provider}:${model}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    const adapter = slot.provider === "groq"
      ? groqAdapter(apiKey, model, env?.LLM_BASE_URL ?? "https://api.groq.com/openai/v1", schema)
      : geminiAdapter(apiKey, model, schema);
    const invoke = adapter.invoke;
    providers.push({ ...adapter, invoke: (correction) => invoke(`${prompt}\n${correction}`) });
  }
  return runWithFallback(schema, providers);
}

export async function runWithFallback<T>(
  schema: z.ZodType<T>,
  providers: readonly ProviderAdapter[],
  budgetMs: number = LLM_CHAIN_BUDGET_MS,
): Promise<LlmResult<T>> {
  const attempted: LlmProvider[] = [];
  const modelsAttempted: string[] = [];
  const seen = new Set<string>();
  let lastReason: "invalid_output" | "provider_error" | "timeout" = "provider_error";
  const deadline = Date.now() + budgetMs;
  for (const provider of providers) {
    const model = provider.model ?? provider.provider;
    const identity = `${provider.provider}:${model}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    const remaining = deadline - Date.now();
    if (attempted.length > 0 && remaining < 2_000) break;
    attempted.push(provider.provider);
    modelsAttempted.push(model);
    const result = await invokeValidated(schema, provider.invoke, Math.min(LLM_TIMEOUT_MS, Math.max(remaining, 1_000)));
    if (result.status === "available") return { ...result, provider: provider.provider, model };
    lastReason = result.reason === "missing_api_key" ? lastReason : result.reason;
  }
  return LlmUnavailableSchema.parse({
    status: "unavailable",
    reason: attempted.length === 0 ? "missing_api_key" : lastReason,
    retryCount: 0,
    providersAttempted: attempted,
    modelsAttempted,
  });
}
