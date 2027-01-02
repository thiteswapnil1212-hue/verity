import test from "node:test";
import assert from "node:assert/strict";
process.env.VERITY_SIGNING_SECRET ||= "test-signing-secret-at-least-32-chars-long";
const { githubEvidenceTool, verifyCardTool } = await import("../lib/mcp-tools.ts");
const { issueCredential, encodeCredentialToken } = await import("../lib/credential.ts");
const { mapGitHubEvents, mapGitHubDetail } = await import("../lib/github.ts");

async function sampleCard() {
  return issueCredential({
    issuer: "Verity",
    pseudonymousSubject: "student-secret-subject",
    skill: "TypeScript programming",
    workScore: 0.79,
    evidencePeriod: { start: "2026-10-04", end: "2027-01-02" },
    confidence: { score: 0.85, band: "high", factors: ["90-day record"] },
    integrityStatus: "low",
    expiresAt: "2028-01-02T00:00:00.000Z",
  });
}

test("github evidence requires consent and leaks no repo or username", async () => {
  await assert.rejects(() => githubEvidenceTool({ username: "someone", consent: false }));
  await assert.rejects(() => githubEvidenceTool({ username: "bad name!", consent: true }));
  const asOf = new Date("2027-01-02T12:00:00Z");
  const base = mapGitHubEvents(
    [{ type: "PushEvent", created_at: "2027-01-01T10:00:00Z", repo: { name: "someone/secret-repo" }, payload: { size: 4 } }],
    "TypeScript programming", asOf,
  );
  const detail = mapGitHubDetail({ events: [], records: base.records, commits: [], repos: [], externalPrs: -1 });
  const result = await githubEvidenceTool(
    { username: "someone", consent: true },
    async () => ({ ...base, detail, seeds: { project: "secret-repo" }, documents: [{ text: "secret code" }] }),
  );
  assert.equal(result.activeDays, 1);
  assert.equal(result.parameters.length, 12);
  const text = JSON.stringify(result);
  assert.ok(!text.includes("secret-repo") && !text.includes("secret code") && !text.includes("someone"));
});

test("verify card is blind, edited card breaks the seal", async () => {
  const card = await sampleCard();
  const ok = await verifyCardTool({ card: await encodeCredentialToken(card) });
  assert.equal(ok.valid, true);
  assert.equal(ok.blind.skill, "TypeScript programming");
  assert.ok(!JSON.stringify(ok).includes("student-secret-subject"));
  const edited = await verifyCardTool({ card: { ...card, workScore: 0.99 } });
  assert.equal(edited.valid, false);
  assert.equal(edited.reason, "signature_mismatch");
  const missing = await verifyCardTool({ card: "not-a-card" });
  assert.equal(missing.valid, false);
});

test("MCP server answers tools/list and verify_card over stdio", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--conditions=react-server", "--experimental-strip-types", "mcp/server.ts"],
    env: { ...process.env },
    stderr: "pipe",
  });
  const client = new Client({ name: "verity-test", version: "0.1.0" });
  await client.connect(transport);
  try {
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((t) => t.name).sort(), ["github_evidence", "verify_card"]);
    const card = await sampleCard();
    const reply = await client.callTool({ name: "verify_card", arguments: { card: await encodeCredentialToken(card) } });
    const parsed = JSON.parse(reply.content[0].text);
    assert.equal(parsed.valid, true);
    assert.ok(!reply.content[0].text.includes("student-secret-subject"));
  } finally {
    await client.close();
  }
});
