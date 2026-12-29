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

export async function invokeValidated<T>(
  schema: z.ZodType<T>,
  invoke: StructuredInvoker,
): Promise<ValidatedResult<T>> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const raw = await invoke(attempt === 0
        ? "Return only the requested structured output."
        : "Your previous output failed schema validation. Return corrected JSON matching the requested schema; do not invent facts.");
      const parsed = schema.safeParse(raw);
      if (parsed.success) return { status: "available", value: parsed.data };
    } catch {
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
  if (env?.GROQ_API_KEY) {
    const model = new ChatOpenAI({
      apiKey: env.GROQ_API_KEY,
      model: env.LLM_MODEL ?? "llama-3.3-70b-versatile",
      temperature: 0,
      configuration: { baseURL: env.LLM_BASE_URL ?? "https://api.groq.com/openai/v1" },
    }).withStructuredOutput(schema, { method: "json_schema" });
    providers.push({ provider: "groq", invoke: (correction) => model.invoke(`${prompt}\n${correction}`) });
  }
  if (env?.GEMINI_API_KEY) {
    const model = new ChatGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL ?? "gemini-2.0-flash", temperature: 0 })
      .withStructuredOutput(schema);
    providers.push({ provider: "gemini", invoke: (correction) => model.invoke(`${prompt}\n${correction}`) });
  }
  return runWithFallback(schema, providers);
}

export async function runWithFallback<T>(schema: z.ZodType<T>, providers: readonly ProviderAdapter[]): Promise<LlmResult<T>> {
  const attempted: Array<"groq" | "gemini"> = [];
  let lastReason: "invalid_output" | "provider_error" = "provider_error";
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
