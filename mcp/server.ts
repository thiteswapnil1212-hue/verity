import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { githubEvidenceTool, verifyCardTool } from "../lib/mcp-tools.ts";

/** Verity MCP server (stdio). Run: npm run mcp
 *  Needs VERITY_SIGNING_SECRET in the environment for card verification
 *  (same server secret as the app — never commit it, never send it to a
 *  client). GITHUB_TOKEN is optional and only raises GitHub's rate limit.
 *  This server signs nothing and reveals no identity. */

const server = new McpServer({ name: "verity", version: "0.1.0" });

const asText = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
});

server.registerTool(
  "github_evidence",
  {
    title: "GitHub work evidence",
    description:
      "Read 90 days of a student's public GitHub work (with their consent) and return counts, detail and the 12 work parameters with evidence and reasons. No username, repo names or code text are returned. Thin evidence is not fraud.",
    inputSchema: {
      username: z.string().describe("The student's own GitHub username"),
      consent: z.literal(true).describe("Must be true: the student consented to this check"),
    },
  },
  async (args) => asText(await githubEvidenceTool(args)),
);

server.registerTool(
  "verify_card",
  {
    title: "Verify a Verity proof card",
    description:
      "Verify a Verity proof card (share token string or card object) against its seal and return the blind view: skill, scores, evidence period and parameters. The student's name is never returned. An edited card fails with signature_mismatch.",
    inputSchema: {
      card: z.union([z.string(), z.record(z.string(), z.unknown())]).describe("Share token or card object"),
    },
  },
  async (args) => asText(await verifyCardTool(args)),
);

await server.connect(new StdioServerTransport());
