// Anthropic Messages API advisor (optional; enabled with ALETHEIA_ADVISOR=anthropic and ANTHROPIC_API_KEY).
//
// Enabling this sends matter facts, including the client's name and the matter description, to a
// third-party service. An institution must decide whether that is permitted before turning it on.
//
// Verification status: exercised in tests against a local HTTP stub that returns the documented
// Messages API response shape. It has NOT been exercised against the live API in this build
// environment (no network access). See docs/CLAIMS_AND_EVIDENCE.md.
//
// API details (checked against Anthropic's public API documentation, Dec 2026):
//   POST {base}/v1/messages, headers: anthropic-version: 2023-06-01 (the long-published version
//   value), content-type: application/json, and the API key (see defaultAuthScheme for which
//   header carries it). No sampling parameters (temperature/top_p/top_k) are sent.

import { AppError } from "../util.js";
import { jsonLogger, type Logger } from "../context.js";
import { checkAdvisorOutput, type Advisor, type AdvisorAvailability, type AdvisorMatter, type AdvisorOutput, type AdvisorSource } from "./types.js";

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
  '  "risks": array of short strings (at most 10).',
  "Do not include Social Security numbers, account numbers, or dates of birth in draftContent.",
].join("\n");

export interface AnthropicAdvisorOptions {
  apiKey: string;
  model: string;
  baseUrl: string;
  apiVersion?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** How the key is presented to the upstream: "x-api-key" (the documented API-key header for
   *  api.anthropic.com) or "bearer" (the scheme the Replit model-farm proxy path was exercised
   *  with). Defaults from the base URL — see defaultAuthScheme. */
  authScheme?: "x-api-key" | "bearer";
  /** Receives upstream failure detail (HTTP status plus Anthropic's error type/message; never
   *  the API key or any request header). Defaults to the structured stderr logger. */
  logger?: Logger;
  /** How long an availability probe result is reused before re-probing (default 60s). The probe
   *  exists for the health surface, which is polled; without the cache every poll would be an
   *  upstream call. Tests set this small; deployments leave the default. */
  availabilityCacheMs?: number;
}

/** The documented Messages API authenticates API keys with the "x-api-key" header, so a base URL
 *  on api.anthropic.com uses it. Any other base URL fronts a proxy — the Replit model-farm proxy
 *  used in workspace testing is the known case — and that path was exercised with
 *  "Authorization: Bearer", so non-Anthropic hosts keep Bearer. The choice is derived from the
 *  configured base URL, is visible in the request the tests pin, and can be overridden explicitly
 *  with the authScheme option. */
function defaultAuthScheme(baseUrl: string): "x-api-key" | "bearer" {
  try {
    return new URL(baseUrl).hostname === "api.anthropic.com" ? "x-api-key" : "bearer";
  } catch {
    return "bearer";
  }
}

export class AnthropicAdvisor implements Advisor {
  readonly id = "anthropic" as const;
  readonly isAiModel = true;
  readonly label: string;
  private readonly options: Required<Omit<AnthropicAdvisorOptions, "fetchImpl">> & { fetchImpl: typeof fetch };

  constructor(options: AnthropicAdvisorOptions) {
    this.options = {
      apiVersion: "2023-06-01",
      timeoutMs: 60_000,
      fetchImpl: globalThis.fetch,
      authScheme: defaultAuthScheme(options.baseUrl),
      logger: jsonLogger(process.stderr),
      availabilityCacheMs: 60_000,
      ...options,
    };
    this.label = `Claude (${options.model}) via Anthropic API — advisory only`;
  }

  #availabilityCache: { at: number; value: AdvisorAvailability } | null = null;

  /**
   * Probe the upstream's model list with the configured credential —
   * the cheapest authenticated call the API offers, and no generation
   * is requested or billed. This is what makes an expired or rotated
   * key observable before it fails a user's recommendation: credential
   * replacement is a secret change plus a restart (the key is read
   * from the environment at startup; nothing in the source names a
   * key), and after that restart this probe is how the operator
   * confirms the new key works.
   *
   * Never throws, never logs the key or any header. Failures are
   * classified coarsely (see AdvisorAvailability) and logged with the
   * upstream error detail logUpstreamError already records. Results
   * are cached for availabilityCacheMs so health polling does not
   * become an upstream call per poll.
   */
  async checkAvailability(): Promise<AdvisorAvailability> {
    const cached = this.#availabilityCache;
    if (cached && Date.now() - cached.at < this.options.availabilityCacheMs) return cached.value;
    let value: AdvisorAvailability;
    try {
      const response = await this.options.fetchImpl(`${this.options.baseUrl.replace(/\/$/, "")}/v1/models`, {
        method: "GET",
        headers: {
          ...(this.options.authScheme === "x-api-key" ? { "x-api-key": this.options.apiKey } : { authorization: `Bearer ${this.options.apiKey}` }),
          "anthropic-version": this.options.apiVersion,
        },
        signal: AbortSignal.timeout(Math.min(this.options.timeoutMs, 10_000)),
      });
      if (response.ok) {
        value = "ok";
      } else {
        await this.logUpstreamError(response);
        value = response.status === 401 || response.status === 403 ? "auth_failed" : "error";
      }
    } catch (error) {
      this.options.logger.error("anthropic advisor availability probe unreachable", { error: error instanceof Error ? error.message : String(error) });
      value = "unreachable";
    }
    this.#availabilityCache = { at: Date.now(), value };
    return value;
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
          ...(this.options.authScheme === "x-api-key" ? { "x-api-key": this.options.apiKey } : { authorization: `Bearer ${this.options.apiKey}` }),
          "anthropic-version": this.options.apiVersion,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: this.options.model,
          max_tokens: 2000,
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: userMessage }],
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch (error) {
      this.options.logger.error("anthropic advisor unreachable", { error: error instanceof Error ? error.message : String(error) });
      throw new AppError(502, "ADVISOR_UNAVAILABLE", "The AI advisor could not be reached. No recommendation was recorded.");
    }
    if (!response.ok) {
      await this.logUpstreamError(response);
      throw new AppError(502, "ADVISOR_ERROR", `The AI advisor returned HTTP ${response.status}. No recommendation was recorded.`);
    }
    let body: { id?: unknown; content?: unknown; stop_reason?: unknown; usage?: unknown };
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
    // Per-call cost accounting (CN-AI): the provider's own token
    // usage for this call, recorded on the source provenance that
    // the recommendation record carries. A response whose usage
    // block is missing or malformed records null — the accounting
    // is absent, never estimated.
    const usageRaw = body.usage as { input_tokens?: unknown; output_tokens?: unknown } | null | undefined;
    const usage =
      usageRaw && typeof usageRaw === "object" && Number.isInteger(usageRaw.input_tokens) && Number.isInteger(usageRaw.output_tokens) && (usageRaw.input_tokens as number) >= 0 && (usageRaw.output_tokens as number) >= 0
        ? { inputTokens: usageRaw.input_tokens as number, outputTokens: usageRaw.output_tokens as number }
        : null;
    return {
      output,
      source: {
        kind: "anthropic",
        name: "anthropic-messages-api",
        version: this.options.apiVersion,
        isAiModel: true,
        model: this.options.model,
        providerRequestId: typeof body.id === "string" ? body.id.slice(0, 200) : null,
        usage,
      },
    };
  }

  /** Record why the upstream call failed — the HTTP status plus Anthropic's error type and
   *  message — so a production failure is diagnosable from the server log (docs/DEPLOYMENT.md §6
   *  tells operators to check the log for ADVISOR_ERROR). The API key and the request headers are
   *  never logged, and the client still sees only the generic AppError message. */
  private async logUpstreamError(response: Response): Promise<void> {
    let errorType: string | null = null;
    let errorMessage: string | null = null;
    try {
      const parsed = JSON.parse(await response.text()) as { error?: { type?: unknown; message?: unknown } } | null;
      if (typeof parsed?.error?.type === "string") errorType = parsed.error.type.slice(0, 200);
      if (typeof parsed?.error?.message === "string") errorMessage = parsed.error.message.slice(0, 500);
    } catch {
      // Non-JSON error body: the status alone is logged.
    }
    this.options.logger.error("anthropic advisor upstream error", { status: response.status, errorType, errorMessage });
  }
}
