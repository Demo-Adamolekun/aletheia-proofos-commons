// Anthropic Messages API advisor (optional; enabled with ALETHEIA_ADVISOR=anthropic and ANTHROPIC_API_KEY).
//
// Enabling this sends matter facts, including the client's name and the matter description, to a
// third-party service. An institution must decide whether that is permitted before turning it on.
//
// Verification status: exercised in tests against a local HTTP stub that returns the documented
// Messages API response shape. It has NOT been exercised against the live API in this build
// environment (no network access). See docs/CLAIMS_AND_EVIDENCE.md.
//
// API details (checked against platform.claude.com/docs/en/api/overview and /versioning, Nov 2026):
//   POST {base}/v1/messages, headers: Authorization: Bearer <key>, anthropic-version, content-type.
//   The 2026-10-21 version rejects temperature/top_p/top_k, so none are sent.

import { AppError } from "../util.js";
import { checkAdvisorOutput, type Advisor, type AdvisorMatter, type AdvisorOutput, type AdvisorSource } from "./types.js";

const SYSTEM_PROMPT = [
  "You are an advisory assistant for staff at a legal aid organization.",
  "You only recommend. A human decides; a separate authorization system controls whether anything is released.",
  "Never claim that anything is approved, authorized, consented to, or cleared.",
  "Respond with ONLY a JSON object, no prose before or after, with exactly these keys:",
  '  "summary": string (one or two sentences),',
  '  "rationale": string (why, and what a reviewer must verify),',
  '  "proposedActionType": one of "send_client_notice", "release_records_to_third_party", "submit_agency_filing", or null,',
  '  "proposedRecipientKind": one of "client", "third_party", "agency", or null,',
  '  "draftContent": string with a draft document for that action, or null,',
  '  "risks": array of short strings (at most 10),',
  '  "trace": array of the reasoning steps you present, in order. Each step is an object with exactly these keys:',
  '    "kind": one of "considered_source", "weighed_options", "identified_risk", "noted_uncertainty", "drafted", "concluded",',
  '    "statement": short string saying what the step did or found,',
  '    "sourceRefs": array of short strings naming the records the step relied on (for the matter itself, "matter:<its reference>"),',
  '    "uncertainty": string saying what is not known and what would change the step\'s conclusion, or null.',
  "  Present the steps you actually worked through. State uncertainty explicitly in at least one step: what you do not know, and what would change your conclusion. The trace is the reasoning you present; it is recorded and hash-bound to the recommendation, and reviewers judge it as presented reasoning.",
  "Do not include Social Security numbers, account numbers, or dates of birth in draftContent.",
].join("\n");

export interface AnthropicAdvisorOptions {
  apiKey: string;
  model: string;
  baseUrl: string;
  apiVersion?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class AnthropicAdvisor implements Advisor {
  readonly id = "anthropic" as const;
  readonly isAiModel = true;
  readonly label: string;
  private readonly options: Required<Omit<AnthropicAdvisorOptions, "fetchImpl">> & { fetchImpl: typeof fetch };

  constructor(options: AnthropicAdvisorOptions) {
    this.options = {
      apiVersion: "2026-10-21",
      timeoutMs: 60_000,
      fetchImpl: globalThis.fetch,
      ...options,
    };
    this.label = `Claude (${options.model}) via Anthropic API — advisory only`;
  }

  async recommend(matter: AdvisorMatter): Promise<{ output: AdvisorOutput; source: AdvisorSource }> {
    const userMessage = [
      `Matter reference: ${matter.reference}`,
      `Category: ${matter.category}`,
      `Title: ${matter.title}`,
      `Client name: ${matter.clientName}`,
      "Description provided by staff:",
      matter.description,
    ].join("\n");
    let response: Response;
    try {
      response = await this.options.fetchImpl(`${this.options.baseUrl.replace(/\/$/, "")}/v1/messages`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.options.apiKey}`,
          "anthropic-version": this.options.apiVersion,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: this.options.model,
          // 4000 (raised from 2000 with RFC-064): the response now also
          // carries the presented reasoning trace; a truncated JSON body
          // would fail the whole recommendation.
          max_tokens: 4000,
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: userMessage }],
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch {
      throw new AppError(502, "ADVISOR_UNAVAILABLE", "The AI advisor could not be reached. No recommendation was recorded.");
    }
    if (!response.ok) {
      throw new AppError(502, "ADVISOR_ERROR", `The AI advisor returned HTTP ${response.status}. No recommendation was recorded.`);
    }
    let body: { id?: unknown; content?: unknown; stop_reason?: unknown };
    try {
      body = (await response.json()) as typeof body;
    } catch {
      throw new AppError(502, "ADVISOR_OUTPUT_INVALID", "The AI advisor returned a response that was not JSON.");
    }
    const blocks = Array.isArray(body.content) ? (body.content as { type?: unknown; text?: unknown }[]) : [];
    const text = blocks
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text as string)
      .join("");
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    let output: AdvisorOutput;
    try {
      if (start < 0 || end <= start) throw new Error("no JSON object in response");
      output = checkAdvisorOutput(JSON.parse(text.slice(start, end + 1)));
    } catch (error) {
      throw new AppError(502, "ADVISOR_OUTPUT_INVALID", "The AI advisor's response did not match the required format. No recommendation was recorded.", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
    return {
      output,
      source: {
        kind: "anthropic",
        name: "anthropic-messages-api",
        version: this.options.apiVersion,
        isAiModel: true,
        model: this.options.model,
        providerRequestId: typeof body.id === "string" ? body.id.slice(0, 200) : null,
      },
    };
  }
}
