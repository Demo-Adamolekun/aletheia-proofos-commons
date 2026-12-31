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
import { canonicalJson, sha256Hex } from "../domain/decision-receipt.js";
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
 * Computation receipt (format aletheia.computation-receipt/v1;
 * docs/COMPUTATION_RECEIPTS.md). Every measurement and optimization
 * response carries one. The envelope is float-free by construction, so
 * its canonical form — and therefore the receipt hash — is identical
 * under the service's Python canonical JSON and this client's; the
 * client recomputes the receipt hash before believing the receipt. The
 * input and output hashes bind the float-bearing records; recomputing
 * them is the Python-side reproduction step the receipt's instructions
 * describe, not something this client claims to do. A receipt proves
 * what was computed, from what inputs, by what code — never that the
 * method was the right one.
 */
export interface ComputationReceipt {
  format: "aletheia.computation-receipt/v1";
  computationId: string;
  algorithmId: string;
  algorithmVersion: string;
  implementationVersion: string;
  executedAt: string;
  environment: { runtime: string; runtimeVersion: string };
  status: string;
  inputReferences: Record<string, unknown>;
  inputHash: string;
  outputHash: string;
  dependencies: Record<string, string>;
  model: null;
  parameters: Record<string, unknown>;
  randomSeed: number | null;
  numericalTolerance: Record<string, unknown> | null;
  uncertainty: Record<string, string> | null;
  reproductionInstructions: string;
  receiptHash: string;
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
  receipt: ComputationReceipt;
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
  receipt: ComputationReceipt;
}

export type ScienceFailureReason = "not_configured" | "unreachable" | "rejected" | "invalid_response";
export type ScienceResult<T> = { ok: true; value: T } | { ok: false; reason: ScienceFailureReason; detail: string };

type FetchImpl = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface AdvisorScienceClientOptions {
  /** Base URL of the science service, or null when the deployment does not run one. */
  baseUrl: string | null;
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

/**
 * Validate a computation receipt and verify its envelope hash. The
 * binding to the algorithm is part of the check: a receipt issued for
 * a different computation does not validate this response. Any failure
 * throws, and the caller surfaces the whole response as
 * invalid_response — a result whose receipt does not verify is not
 * believed in part.
 */
function checkComputationReceipt(value: unknown, expectedAlgorithmId: string): ComputationReceipt {
  if (!isRecord(value)) throw new Error("science response field receipt is invalid");
  if (value["format"] !== "aletheia.computation-receipt/v1") throw new Error("science response field receipt.format is invalid");
  const str = (v: unknown, f: string): string => {
    if (typeof v !== "string" || v.length === 0) throw new Error(`science response field receipt.${f} is invalid`);
    return v;
  };
  const hash = (v: unknown, f: string): string => {
    const s = str(v, f);
    if (!SHA256_HEX.test(s)) throw new Error(`science response field receipt.${f} is invalid`);
    return s;
  };
  const strRecord = (v: unknown, f: string): Record<string, string> => {
    if (!isRecord(v) || Object.values(v).some((x) => typeof x !== "string")) throw new Error(`science response field receipt.${f} is invalid`);
    return v as Record<string, string>;
  };
  if (value["algorithmId"] !== expectedAlgorithmId) throw new Error("science response field receipt.algorithmId does not match the computation");
  if (value["status"] !== "completed") throw new Error("science response field receipt.status is invalid");
  const environment = value["environment"];
  if (!isRecord(environment)) throw new Error("science response field receipt.environment is invalid");
  if (!isRecord(value["inputReferences"])) throw new Error("science response field receipt.inputReferences is invalid");
  if (!isRecord(value["parameters"])) throw new Error("science response field receipt.parameters is invalid");
  if (value["model"] !== null) throw new Error("science response field receipt.model is invalid");
  const randomSeed = value["randomSeed"];
  if (randomSeed !== null && (typeof randomSeed !== "number" || !Number.isInteger(randomSeed))) throw new Error("science response field receipt.randomSeed is invalid");
  const numericalTolerance = value["numericalTolerance"];
  if (numericalTolerance !== null && !isRecord(numericalTolerance)) throw new Error("science response field receipt.numericalTolerance is invalid");
  const uncertainty = value["uncertainty"];
  if (uncertainty !== null) strRecord(uncertainty, "uncertainty");
  const receipt: ComputationReceipt = {
    format: "aletheia.computation-receipt/v1",
    computationId: str(value["computationId"], "computationId"),
    algorithmId: expectedAlgorithmId,
    algorithmVersion: str(value["algorithmVersion"], "algorithmVersion"),
    implementationVersion: str(value["implementationVersion"], "implementationVersion"),
    executedAt: str(value["executedAt"], "executedAt"),
    environment: { runtime: str(environment["runtime"], "environment.runtime"), runtimeVersion: str(environment["runtimeVersion"], "environment.runtimeVersion") },
    status: value["status"],
    inputReferences: value["inputReferences"],
    inputHash: hash(value["inputHash"], "inputHash"),
    outputHash: hash(value["outputHash"], "outputHash"),
    dependencies: strRecord(value["dependencies"], "dependencies"),
    model: null,
    parameters: value["parameters"],
    randomSeed: randomSeed as number | null,
    numericalTolerance: numericalTolerance as Record<string, unknown> | null,
    uncertainty: uncertainty as Record<string, string> | null,
    reproductionInstructions: str(value["reproductionInstructions"], "reproductionInstructions"),
    receiptHash: hash(value["receiptHash"], "receiptHash"),
  };
  // Envelope integrity: the hash recomputes over the receipt exactly as
  // received, minus the hash itself. The envelope is float-free, so the
  // canonical form agrees byte-for-byte with the service's.
  const { receiptHash, ...envelope } = value;
  if (sha256Hex(canonicalJson(envelope)) !== receiptHash) throw new Error("science response field receipt.receiptHash does not recompute from the envelope");
  return receipt;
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
    receipt: checkComputationReceipt(value["receipt"], "aletheia.measurement.intervention-effect"),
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
    receipt: checkComputationReceipt(value["receipt"], "aletheia.resolution.optimize"),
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
  readonly #fetchImpl: FetchImpl;
  readonly #timeoutMs: number;

  constructor(options: AdvisorScienceClientOptions) {
    this.#baseUrl = options.baseUrl === null ? null : options.baseUrl.replace(/\/+$/, "");
    this.#fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.#timeoutMs = options.timeoutMs ?? 15000;
  }

  /** Build a client from the environment: ADVISOR_SCIENCE_URL unset means the deployment runs no science service. */
  static fromEnv(env: NodeJS.ProcessEnv): AdvisorScienceClient {
    const url = env["ADVISOR_SCIENCE_URL"];
    return new AdvisorScienceClient({ baseUrl: typeof url === "string" && url.length > 0 ? url : null });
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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    let text: string;
    let status: number;
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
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
