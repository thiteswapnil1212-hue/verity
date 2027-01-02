import "server-only";
import { z } from "zod";
import { fetchGitHubEvidence, type GitHubFullEvidence } from "./github.ts";
import { calculateWorkParameters } from "./parameters.ts";
import { decodeCredentialToken, verifyCredential } from "./credential.ts";

/** Verity MCP tools — the same evidence the product uses, exposed to an
 *  MCP client (an agent host) over stdio. Two rules carry over unchanged:
 *  GitHub evidence needs the student's consent, and card verification is
 *  blind — name, college, GitHub username, repo names and the
 *  pseudonymous subject never leave through these tools. Deterministic
 *  code only: no LLM decides anything here, and nothing is signed. */

export const GitHubEvidenceInput = z.object({
  username: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/, "Not a GitHub username."),
  consent: z.literal(true, { message: "The student's consent is required before reading their public GitHub work." }),
});

export type GitHubEvidenceResult = {
  skill: string;
  windowDays: 90;
  activeDays: number;
  totalTasks: number;
  detail: GitHubFullEvidence["detail"];
  parameters: ReturnType<typeof calculateWorkParameters>;
  limits: string[];
};

export async function githubEvidenceTool(
  input: unknown,
  fetchEvidence: (username: string) => Promise<GitHubFullEvidence> = fetchGitHubEvidence,
): Promise<GitHubEvidenceResult> {
  const { username } = GitHubEvidenceInput.parse(input);
  const evidence = await fetchEvidence(username);
  // seeds and documents carry repo names and code text for the student's
  // own viva; they are deliberately not returned to an MCP caller.
  return {
    skill: evidence.skill,
    windowDays: 90,
    activeDays: evidence.activeDays,
    totalTasks: evidence.totalTasks,
    detail: evidence.detail,
    parameters: calculateWorkParameters(evidence.records, evidence.detail),
    limits: [
      "Public GitHub coding work only; private work is not visible.",
      "Ownership of the username is not separately proven by this tool.",
      "Thin evidence is not fraud; uncertain cases belong in human review, never auto-reject.",
    ],
  };
}

export const VerifyCardInput = z.object({
  card: z.union([z.string().min(1), z.record(z.string(), z.unknown())]),
});

export type VerifyCardResult = {
  valid: boolean;
  reason: "valid" | "invalid_shape" | "signature_mismatch" | "expired" | "not_yet_valid" | "revoked" | "not_found";
  blind?: {
    skill: string;
    workScore: number | null;
    evidencePeriod: { start: string; end: string };
    recordCompleteness: { score: number; band: string };
    integrityStatus: string;
    issuedAt: string;
    expiresAt: string | null;
    parameters: { label: string; score: number; evidence: string; reason: string }[];
    scoreReasons: string[];
  };
  proves: string;
};

export async function verifyCardTool(input: unknown, now = new Date()): Promise<VerifyCardResult> {
  const { card } = VerifyCardInput.parse(input);
  const credential = typeof card === "string" ? await decodeCredentialToken(card) : card;
  if (credential === undefined) {
    return { valid: false, reason: "not_found", proves: "Nothing — this is not a readable Verity card." };
  }
  const result = await verifyCredential(credential, now);
  if (!result.valid) {
    return {
      valid: false,
      reason: result.reason,
      proves: result.reason === "signature_mismatch"
        ? "The seal is broken: this card was changed after it was issued. Do not trust it."
        : "This card does not verify.",
    };
  }
  const c = credential as Record<string, unknown> & {
    skill: string; workScore?: number | null;
    evidencePeriod: { start: string; end: string };
    confidence: { score: number; band: string };
    integrityStatus: string; issuedAt: string; expiresAt: string | null;
    parameters?: VerifyCardResult["blind"] extends { parameters: infer P } ? P : never;
    scoreReasons?: string[];
  };
  return {
    valid: true,
    reason: "valid",
    blind: {
      skill: c.skill,
      workScore: c.workScore ?? null,
      evidencePeriod: c.evidencePeriod,
      recordCompleteness: { score: c.confidence.score, band: c.confidence.band },
      integrityStatus: c.integrityStatus,
      issuedAt: c.issuedAt,
      expiresAt: c.expiresAt,
      parameters: c.parameters ?? [],
      scoreReasons: c.scoreReasons ?? [],
    },
    proves: "The card is genuine and unchanged since Verity issued it. The seal proves the card, not the skill — the work evidence and viva behind it speak for the skill. The student's name stays hidden until they choose to reveal it. Revocation is checked on the live Verity site; this seal check alone does not see revocations.",
  };
}
