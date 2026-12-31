// Advisor Science Service client.
//
// The advisor does not do its own mathematics. The computations behind
// its measurement and optimization tools live in the Advisor Science
// Service (services/advisor-science — Python, NumPy/SciPy/Statsmodels/
// CVXPY), and this client is the typed boundary to it: requests are
// validated before they are sent, responses are validated field by
// field before they are believed, and every failure mode is a typed
// result the advisor must surface rather than a number it invented.
// The service computes and recommends only; nothing reachable through
// this client can execute, approve, or write anything.

import { context, propagation } from "@opentelemetry/api";
import { SPAN_SCIENCE_CALL, withSpan } from "../telemetry.js";
import { AppError } from "../util.js";

export interface ScienceObservation {
  group: "intervention" | "comparison";
  outcome: number;
  covariates: Record<string, number>;
}

export interface AdjustedEffect {
  coefficient: number;
  stdError: number;
  tValue: number;
  pValue: number;
  ci95: [number, number];
  covariates: string[];
  rSquared: number;
}

/**
 * Self-describing computation receipt (Section 09 fields), attached by
 * the science service to every computation response: which algorithm
 * and version produced the number, when, over exactly which inputs,
 * and with which library versions. Optional in this client's contract
 * so a deployment whose service predates receipts still validates; when
 * a receipt is present it is validated field by field like everything
 * else.
 */
export interface ScienceReceipt {
  algorithmId: string;
  algorithmVersion: string;
  serviceVersion: string;
  computationId: string;
  computedAt: string;
  inputHash: string;
  outputHash: string;
  libraries: Record<string, string>;
}

export interface InterventionEffectResult {
  interventionCount: number;
  comparisonCount: number;
  interventionMean: number;
  comparisonMean: number;
  interventionStd: number;
  comparisonStd: number;
  meanDifference: number;
  welchT: number;
  welchPValue: number;
  hedgesG: number;
  bootstrapCi95: [number, number];
  bootstrapResamples: number;
  seed: number;
  adjustedEffect: AdjustedEffect;
  receipt?: ScienceReceipt;
}

export interface ResolutionCandidate {
  id: string;
  benefit: number;
  cost: number;
  risk: number;
  uncertainty: number;
  excluded?: boolean;
}

export interface ResolutionCandidateOutcome {
  id: string;
  adjustedBenefit: number;
  selected: boolean;
  excluded: boolean;
}

export interface ResolutionOptimizeResult {
  status: string;
  selectedIds: string[];
  objectiveValue: number | null;
  totalBenefit: number;
  totalAdjustedBenefit: number;
  totalCost: number;
  totalRisk: number;
  budget: number;
  riskCap: number;
  uncertaintyPenalty: number;
  candidates: ResolutionCandidateOutcome[];
  receipt?: ScienceReceipt;
}

export type ScienceFailureReason = "not_configured" | "unreachable" | "rejected" | "invalid_response";
export type ScienceResult<T> = { ok: true; value: T } | { ok: false; reason: ScienceFailureReason; detail: string };

type FetchImpl = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface AdvisorScienceClientOptions {
  /** Base URL of the science service, or null when the deployment does not run one. */
  baseUrl: string | null;
  /**
   * Bearer token the service requires when ADVISOR_SCIENCE_TOKEN is set
   * in its environment (the single-deployment sibling-process posture:
   * one generated secret shared by exactly the app and the service).
   * Null/absent when the service runs unauthenticated (local dev, CI,
   * the compose demo overlay).
   */
  authToken?: string | null;
  fetchImpl?: FetchImpl;
  timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`science response field ${field} is invalid`);
  return value;
}

function numPair(value: unknown, field: string): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) throw new Error(`science response field ${field} is invalid`);
  return [num(value[0], field), num(value[1], field)];
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

function checkReceipt(value: unknown): ScienceReceipt {
  if (!isRecord(value)) throw new Error("science response field receipt is invalid");
  for (const f of ["algorithmId", "algorithmVersion", "serviceVersion", "computationId", "computedAt"] as const) {
    if (typeof value[f] !== "string" || (value[f] as string).length === 0) throw new Error(`science response field receipt.${f} is invalid`);
  }
  for (const f of ["inputHash", "outputHash"] as const) {
    if (typeof value[f] !== "string" || !SHA256_HEX.test(value[f] as string)) throw new Error(`science response field receipt.${f} is invalid`);
  }
  const libraries = value["libraries"];
  if (!isRecord(libraries) || Object.values(libraries).some((v) => typeof v !== "string")) {
    throw new Error("science response field receipt.libraries is invalid");
  }
  return {
    algorithmId: value["algorithmId"] as string,
    algorithmVersion: value["algorithmVersion"] as string,
    serviceVersion: value["serviceVersion"] as string,
    computationId: value["computationId"] as string,
    computedAt: value["computedAt"] as string,
    inputHash: value["inputHash"] as string,
    outputHash: value["outputHash"] as string,
    libraries: libraries as Record<string, string>,
  };
}

/** Validate the receipt when the service attached one; absent is tolerated (older service). */
function optionalReceipt(value: Record<string, unknown>): ScienceReceipt | undefined {
  return value["receipt"] === undefined ? undefined : checkReceipt(value["receipt"]);
}

function checkInterventionEffect(value: unknown): InterventionEffectResult {
  if (!isRecord(value)) throw new Error("science response must be an object");
  const adj = value["adjustedEffect"];
  if (!isRecord(adj)) throw new Error("science response field adjustedEffect is invalid");
  const covariates = adj["covariates"];
  if (!Array.isArray(covariates) || covariates.some((c) => typeof c !== "string")) throw new Error("science response field adjustedEffect.covariates is invalid");
  const int = (v: unknown, f: string): number => {
    const n = num(v, f);
    if (!Number.isInteger(n)) throw new Error(`science response field ${f} is invalid`);
    return n;
  };
  return {
    interventionCount: int(value["interventionCount"], "interventionCount"),
    comparisonCount: int(value["comparisonCount"], "comparisonCount"),
    interventionMean: num(value["interventionMean"], "interventionMean"),
    comparisonMean: num(value["comparisonMean"], "comparisonMean"),
    interventionStd: num(value["interventionStd"], "interventionStd"),
    comparisonStd: num(value["comparisonStd"], "comparisonStd"),
    meanDifference: num(value["meanDifference"], "meanDifference"),
    welchT: num(value["welchT"], "welchT"),
    welchPValue: num(value["welchPValue"], "welchPValue"),
    hedgesG: num(value["hedgesG"], "hedgesG"),
    bootstrapCi95: numPair(value["bootstrapCi95"], "bootstrapCi95"),
    bootstrapResamples: int(value["bootstrapResamples"], "bootstrapResamples"),
    seed: int(value["seed"], "seed"),
    adjustedEffect: {
      coefficient: num(adj["coefficient"], "adjustedEffect.coefficient"),
      stdError: num(adj["stdError"], "adjustedEffect.stdError"),
      tValue: num(adj["tValue"], "adjustedEffect.tValue"),
      pValue: num(adj["pValue"], "adjustedEffect.pValue"),
      ci95: numPair(adj["ci95"], "adjustedEffect.ci95"),
      covariates: covariates as string[],
      rSquared: num(adj["rSquared"], "adjustedEffect.rSquared"),
    },
    receipt: optionalReceipt(value),
  };
}

function checkResolutionOptimize(value: unknown): ResolutionOptimizeResult {
  if (!isRecord(value)) throw new Error("science response must be an object");
  if (typeof value["status"] !== "string" || value["status"].length === 0) throw new Error("science response field status is invalid");
  const selectedIds = value["selectedIds"];
  if (!Array.isArray(selectedIds) || selectedIds.some((s) => typeof s !== "string")) throw new Error("science response field selectedIds is invalid");
  const objective = value["objectiveValue"];
  if (objective !== null && (typeof objective !== "number" || !Number.isFinite(objective))) throw new Error("science response field objectiveValue is invalid");
  const rawCandidates = value["candidates"];
  if (!Array.isArray(rawCandidates)) throw new Error("science response field candidates is invalid");
  const candidates: ResolutionCandidateOutcome[] = rawCandidates.map((c) => {
    if (!isRecord(c) || typeof c["id"] !== "string" || typeof c["selected"] !== "boolean" || typeof c["excluded"] !== "boolean") {
      throw new Error("science response candidate entry is invalid");
    }
    return { id: c["id"], adjustedBenefit: num(c["adjustedBenefit"], "candidates.adjustedBenefit"), selected: c["selected"], excluded: c["excluded"] };
  });
  return {
    status: value["status"],
    selectedIds: selectedIds as string[],
    objectiveValue: objective as number | null,
    totalBenefit: num(value["totalBenefit"], "totalBenefit"),
    totalAdjustedBenefit: num(value["totalAdjustedBenefit"], "totalAdjustedBenefit"),
    totalCost: num(value["totalCost"], "totalCost"),
    totalRisk: num(value["totalRisk"], "totalRisk"),
    budget: num(value["budget"], "budget"),
    riskCap: num(value["riskCap"], "riskCap"),
    uncertaintyPenalty: num(value["uncertaintyPenalty"], "uncertaintyPenalty"),
    candidates,
    receipt: optionalReceipt(value),
  };
}

/** Validate an intervention-effect request before it leaves the process. */
export function checkObservations(value: unknown): ScienceObservation[] {
  if (!Array.isArray(value) || value.length === 0) throw new AppError(400, "INVALID_TOOL_INPUT", "observations must be a non-empty array");
  return value.map((o) => {
    if (!isRecord(o)) throw new AppError(400, "INVALID_TOOL_INPUT", "each observation must be an object");
    if (o["group"] !== "intervention" && o["group"] !== "comparison") throw new AppError(400, "INVALID_TOOL_INPUT", "observation group must be intervention or comparison");
    if (typeof o["outcome"] !== "number" || !Number.isFinite(o["outcome"])) throw new AppError(400, "INVALID_TOOL_INPUT", "observation outcome must be a finite number");
    const covariates: Record<string, number> = {};
    const rawCov = o["covariates"] ?? {};
    if (!isRecord(rawCov)) throw new AppError(400, "INVALID_TOOL_INPUT", "observation covariates must be an object");
    for (const [k, v] of Object.entries(rawCov)) {
      if (typeof v !== "number" || !Number.isFinite(v)) throw new AppError(400, "INVALID_TOOL_INPUT", `covariate ${k} must be a finite number`);
      covariates[k] = v;
    }
    return { group: o["group"], outcome: o["outcome"], covariates };
  });
}

/** Validate a resolution-optimization request before it leaves the process. */
export function checkCandidates(value: unknown): ResolutionCandidate[] {
  if (!Array.isArray(value) || value.length === 0) throw new AppError(400, "INVALID_TOOL_INPUT", "candidates must be a non-empty array");
  const seen = new Set<string>();
  return value.map((c) => {
    if (!isRecord(c)) throw new AppError(400, "INVALID_TOOL_INPUT", "each candidate must be an object");
    if (typeof c["id"] !== "string" || c["id"].length === 0 || c["id"].length > 200) throw new AppError(400, "INVALID_TOOL_INPUT", "candidate id is invalid");
    if (seen.has(c["id"])) throw new AppError(400, "INVALID_TOOL_INPUT", `duplicate candidate id ${c["id"]}`);
    seen.add(c["id"]);
    for (const f of ["benefit", "cost", "risk", "uncertainty"] as const) {
      if (typeof c[f] !== "number" || !Number.isFinite(c[f] as number)) throw new AppError(400, "INVALID_TOOL_INPUT", `candidate ${f} must be a finite number`);
    }
    if ((c["cost"] as number) < 0 || (c["risk"] as number) < 0 || (c["uncertainty"] as number) < 0) {
      throw new AppError(400, "INVALID_TOOL_INPUT", "candidate cost, risk and uncertainty must be non-negative");
    }
    if (c["excluded"] !== undefined && typeof c["excluded"] !== "boolean") throw new AppError(400, "INVALID_TOOL_INPUT", "candidate excluded must be a boolean");
    return {
      id: c["id"],
      benefit: c["benefit"] as number,
      cost: c["cost"] as number,
      risk: c["risk"] as number,
      uncertainty: c["uncertainty"] as number,
      excluded: (c["excluded"] as boolean | undefined) ?? false,
    };
  });
}

export class AdvisorScienceClient {
  readonly #baseUrl: string | null;
  readonly #authToken: string | null;
  readonly #fetchImpl: FetchImpl;
  readonly #timeoutMs: number;

  constructor(options: AdvisorScienceClientOptions) {
    this.#baseUrl = options.baseUrl === null ? null : options.baseUrl.replace(/\/+$/, "");
    this.#authToken = typeof options.authToken === "string" && options.authToken.length > 0 ? options.authToken : null;
    this.#fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.#timeoutMs = options.timeoutMs ?? 15000;
  }

  /**
   * Build a client from the environment: ADVISOR_SCIENCE_URL unset
   * means the deployment runs no science service. ADVISOR_SCIENCE_TOKEN
   * is the bearer token the deployment's launcher generated for the
   * sibling science process; ADVISOR_SCIENCE_TIMEOUT_MS optionally
   * overrides the per-attempt timeout (default 15000).
   */
  static fromEnv(env: NodeJS.ProcessEnv): AdvisorScienceClient {
    const url = env["ADVISOR_SCIENCE_URL"];
    const token = env["ADVISOR_SCIENCE_TOKEN"];
    const timeoutRaw = env["ADVISOR_SCIENCE_TIMEOUT_MS"];
    const timeoutMs = typeof timeoutRaw === "string" && /^\d+$/.test(timeoutRaw) ? Number(timeoutRaw) : undefined;
    return new AdvisorScienceClient({
      baseUrl: typeof url === "string" && url.length > 0 ? url : null,
      authToken: typeof token === "string" && token.length > 0 ? token : null,
      timeoutMs: timeoutMs !== undefined && timeoutMs > 0 ? timeoutMs : undefined,
    });
  }

  get configured(): boolean {
    return this.#baseUrl !== null;
  }

  async #post<T>(path: string, body: unknown, check: (value: unknown) => T): Promise<ScienceResult<T>> {
    // Manual span: the science-call domain boundary (TS -> HTTP -> Python).
    // Inside the span we inject the W3C TraceContext (`traceparent`) into
    // the outgoing headers explicitly, because this client accepts a
    // caller-supplied fetch implementation that auto-instrumentation
    // cannot patch. With no SDK registered the injection is a no-op and
    // the headers are exactly as before.
    return withSpan(SPAN_SCIENCE_CALL, { "aletheia.science_path": path }, async () => this.#postInner(path, body, check)) as Promise<
      ScienceResult<T>
    >;
  }

  async #postInner<T>(path: string, body: unknown, check: (value: unknown) => T): Promise<ScienceResult<T>> {
    if (this.#baseUrl === null) {
      return { ok: false, reason: "not_configured", detail: "ADVISOR_SCIENCE_URL is not set on this deployment" };
    }
    // Computations are pure and side-effect-free, so exactly one retry
    // on a transport failure is safe: it covers the sibling process's
    // cold-start window in the deployment without ever masking a real
    // answer. Rejections and invalid responses are never retried — the
    // service answered, and its answer stands.
    let result = await this.#attempt(path, body, check);
    if (!result.ok && result.reason === "unreachable") {
      result = await this.#attempt(path, body, check);
    }
    return result;
  }

  async #attempt<T>(path: string, body: unknown, check: (value: unknown) => T): Promise<ScienceResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    let text: string;
    let status: number;
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (this.#authToken !== null) headers["authorization"] = `Bearer ${this.#authToken}`;
      propagation.inject(context.active(), headers);
      const res = await this.#fetchImpl(`${this.#baseUrl}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      status = res.status;
      text = await res.text();
    } catch (err) {
      return { ok: false, reason: "unreachable", detail: err instanceof Error ? err.message : String(err) };
    } finally {
      clearTimeout(timer);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, reason: "invalid_response", detail: "science service returned a non-JSON response" };
    }
    if (status < 200 || status >= 300) {
      const detail = isRecord(parsed) && typeof parsed["detail"] === "string" ? parsed["detail"] : `science service returned HTTP ${status}`;
      return { ok: false, reason: "rejected", detail };
    }
    try {
      return { ok: true, value: check(parsed) };
    } catch (err) {
      return { ok: false, reason: "invalid_response", detail: err instanceof Error ? err.message : String(err) };
    }
  }

  interventionEffect(input: { observations: ScienceObservation[]; seed?: number; bootstrapResamples?: number }): Promise<ScienceResult<InterventionEffectResult>> {
    const observations = checkObservations(input.observations);
    return this.#post("/v1/measurement/intervention-effect", {
      observations,
      seed: input.seed ?? 20261226,
      bootstrap_resamples: input.bootstrapResamples ?? 2000,
    }, checkInterventionEffect);
  }

  resolutionOptimize(input: { candidates: ResolutionCandidate[]; budget: number; riskCap: number; uncertaintyPenalty?: number }): Promise<ScienceResult<ResolutionOptimizeResult>> {
    const candidates = checkCandidates(input.candidates);
    if (typeof input.budget !== "number" || !Number.isFinite(input.budget) || input.budget < 0) throw new AppError(400, "INVALID_TOOL_INPUT", "budget must be a non-negative finite number");
    if (typeof input.riskCap !== "number" || !Number.isFinite(input.riskCap) || input.riskCap < 0) throw new AppError(400, "INVALID_TOOL_INPUT", "riskCap must be a non-negative finite number");
    return this.#post("/v1/resolution/optimize", {
      candidates,
      budget: input.budget,
      riskCap: input.riskCap,
      uncertaintyPenalty: input.uncertaintyPenalty ?? 1.0,
    }, checkResolutionOptimize);
  }
}
