import "server-only";

import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { LlmUnavailableSchema, type LlmUnavailable } from "./contracts.ts";

export type LlmResult<T> = { status: "available"; value: T } | LlmUnavailable;
export type StructuredInvoker = (prompt: string) => Promise<unknown>;

const runtime = globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } };

export async function invokeValidated<T>(
  schema: z.ZodType<T>,
  invoke: StructuredInvoker,
): Promise<LlmResult<T>> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const raw = await invoke(attempt === 0
        ? "Return only the requested structured output."
        : "Your previous output failed schema validation. Return corrected JSON matching the requested schema; do not invent facts.");
      const parsed = schema.safeParse(raw);
      if (parsed.success) return { status: "available", value: parsed.data };
    } catch {
      if (attempt === 1) {
        return LlmUnavailableSchema.parse({ status: "unavailable", reason: "provider_error", retryCount: 1 });
      }
    }
  }
  return LlmUnavailableSchema.parse({ status: "unavailable", reason: "invalid_output", retryCount: 1 });
}

export async function runStructured<T>(schema: z.ZodType<T>, prompt: string): Promise<LlmResult<T>> {
  const apiKey = runtime.process?.env?.GROQ_API_KEY;
  if (!apiKey) return LlmUnavailableSchema.parse({ status: "unavailable", reason: "missing_api_key", retryCount: 0 });
  const baseURL = runtime.process?.env?.LLM_BASE_URL;
  const modelName = runtime.process?.env?.LLM_MODEL;
  if (!baseURL || !modelName) {
    return LlmUnavailableSchema.parse({ status: "unavailable", reason: "provider_error", retryCount: 0 });
  }
  const model = new ChatOpenAI({
    apiKey,
    model: modelName,
    temperature: 0,
    configuration: { baseURL },
  });
  const structured = model.withStructuredOutput(schema, { method: "json_schema" });
  return invokeValidated(schema, async (correction) => structured.invoke(`${prompt}\n${correction}`));
}
