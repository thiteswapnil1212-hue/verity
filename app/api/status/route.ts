import { json } from "../../../lib/api.ts";
import { databaseStatus } from "../../../lib/db.ts";
import { isElasticsearchConfigured } from "../../../lib/elasticsearch-search.ts";
import { isGitHubTokenConfigured } from "../../../lib/github.ts";
import { isRedisConfigured } from "../../../lib/redis-usage.ts";
const runtime = globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } };
export async function GET(): Promise<Response> {
  const env = runtime.process?.env;
  const groqConfigured = Boolean(env?.GROQ_API_KEY);
  const geminiConfigured = Boolean(env?.GEMINI_API_KEY);
  return json({ service: "verity", status: "ok", database: await databaseStatus(), redis: { configured: isRedisConfigured(), availability: "not_probed" }, elasticsearch: { configured: isElasticsearchConfigured(), availability: "not_probed" }, github: { tokenConfigured: isGitHubTokenConfigured() }, llm: { configured: groqConfigured || geminiConfigured, availability: "not_probed", configuredProviders: [groqConfigured ? "groq" : undefined, geminiConfigured ? "gemini" : undefined].filter((provider) => provider !== undefined) } });
}
