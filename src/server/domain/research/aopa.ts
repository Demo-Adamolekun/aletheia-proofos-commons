// AOPA — Aletheia Organizational Portfolio Algorithm, research-layer
// computation (directive §14; Stage 4 research programme reinstated
// 2026-12-24 under guardrails). Pure layer: dataset validation, the
// walk-forward engine, the three model definitions, the transaction
// cost model, per-model metrics, and the verdict rule.
//
// The guardrails are enforced in this module, not in commentary:
//  - research only: this module exposes one pure computation over
//    recorded inputs. It has no execution, order, account, or
//    custody surface of any kind;
//  - no live client capital: the dataset must declare itself
//    synthetic, any unknown field (including any capital or
//    account field) is refused, and liveCapital is the constant
//    false in every result, never a caller-supplied flag;
//  - no superiority claims: the only evaluative output is a
//    verdict from a fixed enumeration, computed by the rule stated
//    in docs/research/aopa/AOPA_PROGRAMME.md §3. The result shape
//    contains no claim field and no free-text slot;
//  - the M0-quarantined constructs are absent: nothing here
//    computes, names, or exports one.
//
// Model C's organizational inputs are OII research values
// (oii-research/1), themselves unvalidated; results inherit that
// status, recorded in every result as validationStatus.

import { validateResearchClaimText } from "./oii.js";

export const AOPA_METHOD_VERSION = "aopa-research/1";

/** Transaction cost, basis points of turnover, identical per model. */
export const AOPA_COST_BPS_PER_TURNOVER = 10;

/** Minimum out-of-sample periods for a demonstrated/not verdict. */
export const AOPA_MIN_OOS_PERIODS = 4;

export interface AopaInstrumentInput {
  /** Synthetic instrument label; identifies no real security or issuer. */
  instrumentId: string;
  /** Per-period returns, integer basis points. */
  financialReturnsBps: number[];
  /** Existing governance information per period, integer 0–100. */
  governanceValues: number[];
  /** OII research values per period, integer 0–100. */
  oiiValues: number[];
}

export interface AopaDatasetInput {
  datasetKind: string;
  datasetId: string;
  /** Generation seed of the synthetic dataset, recorded in the result. */
  seed: number;
  instruments: AopaInstrumentInput[];
}

export interface AopaModelResult {
  model: "A" | "B" | "C";
  /** Out-of-sample per-period portfolio returns, basis points (rounded). */
  oosReturnsBps: number[];
  totalReturnBps: number;
  volatilityBps: number;
  maxDrawdownBps: number;
  /** Mean return per unit volatility, scaled ×1000. 0 when volatility is 0. */
  riskAdjustedScaled: number;
  totalCostBps: number;
}

export type AopaVerdict =
  | "incremental_value_demonstrated"
  | "not_demonstrated"
  | "inconclusive";

export interface AopaResult {
  methodVersion: string;
  datasetId: string;
  seed: number;
  researchOnly: true;
  liveCapital: false;
  validationStatus: "unvalidated";
  claimScope: "research_only";
  trainPeriods: number;
  oosPeriods: number;
  models: AopaModelResult[];
  /** Mean paired per-period difference, Model C minus Model B, bps (rounded). */
  meanPairedDifferenceBps: number;
  verdict: AopaVerdict;
}

export class AopaError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "AopaError";
  }
}

const DATASET_FIELDS = new Set(["datasetKind", "datasetId", "seed", "instruments"]);
const INSTRUMENT_FIELDS = new Set([
  "instrumentId",
  "financialReturnsBps",
  "governanceValues",
  "oiiValues",
]);

function isInt(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n);
}

export function validateAopaDataset(input: AopaDatasetInput): void {
  if (typeof input !== "object" || input === null) {
    throw new AopaError("AOPA_INPUT_INVALID", "AOPA dataset input must be an object.");
  }
  for (const key of Object.keys(input)) {
    if (!DATASET_FIELDS.has(key)) {
      throw new AopaError(
        "AOPA_FIELD_UNKNOWN",
        `Unknown AOPA dataset field: ${key}. AOPA is a research environment: it has no capital, account, or execution fields.`,
      );
    }
  }
  if (input.datasetKind !== "synthetic") {
    throw new AopaError(
      "AOPA_DATASET_NOT_SYNTHETIC",
      "AOPA runs on synthetic datasets only (datasetKind must be \"synthetic\"). No live client capital is ever an input.",
    );
  }
  if (typeof input.datasetId !== "string" || input.datasetId.length === 0) {
    throw new AopaError("AOPA_DATASET_ID_INVALID", "datasetId must be a non-empty string.");
  }
  if (!isInt(input.seed)) {
    throw new AopaError("AOPA_SEED_INVALID", "seed must be an integer.");
  }
  if (!Array.isArray(input.instruments) || input.instruments.length < 2) {
    throw new AopaError("AOPA_INSTRUMENTS_INVALID", "At least two instruments are required.");
  }
  let periods = -1;
  for (const inst of input.instruments) {
    for (const key of Object.keys(inst)) {
      if (!INSTRUMENT_FIELDS.has(key)) {
        throw new AopaError("AOPA_FIELD_UNKNOWN", `Unknown AOPA instrument field: ${key}`);
      }
    }
    const n = inst.financialReturnsBps?.length ?? 0;
    if (periods === -1) periods = n;
    if (
      n < 6 ||
      inst.governanceValues.length !== n ||
      inst.oiiValues.length !== n
    ) {
      throw new AopaError(
        "AOPA_SERIES_INVALID",
        `Instrument ${inst.instrumentId}: all series must share one length of at least 6 periods.`,
      );
    }
    if (n !== periods) {
      throw new AopaError(
        "AOPA_SERIES_INVALID",
        `Instrument ${inst.instrumentId}: series length ${n} does not match the dataset length ${periods}.`,
      );
    }
    for (const v of inst.financialReturnsBps) {
      if (!isInt(v)) throw new AopaError("AOPA_SERIES_INVALID", "Returns must be integer basis points.");
    }
    for (const v of [...inst.governanceValues, ...inst.oiiValues]) {
      if (!isInt(v) || v < 0 || v > 100) {
        throw new AopaError("AOPA_SERIES_INVALID", "Governance and OII values must be integers 0–100.");
      }
    }
  }
}

function variance(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length;
}

function weightsFor(
  model: "A" | "B" | "C",
  instruments: AopaInstrumentInput[],
  t: number,
): number[] {
  const k = instruments.length;
  if (model === "A") return instruments.map(() => 1 / k);
  const raw = instruments.map((inst) => {
    const window = inst.financialReturnsBps.slice(0, t);
    const invVar = 1 / (variance(window) + 1);
    // Point-in-time tilt: the indicator value observed at t−1, the
    // last period before the period being weighted. Nothing at or
    // after t is read.
    const indicator = model === "B" ? inst.governanceValues[t - 1]! : inst.oiiValues[t - 1]!;
    return invVar * (0.5 + indicator / 100);
  });
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
}

function runModel(
  model: "A" | "B" | "C",
  instruments: AopaInstrumentInput[],
  trainPeriods: number,
  periods: number,
): AopaModelResult {
  const oos: number[] = [];
  let prev: number[] = instruments.map(() => 0);
  let totalCost = 0;
  for (let t = trainPeriods; t < periods; t++) {
    const w = weightsFor(model, instruments, t);
    const turnover = 0.5 * w.reduce((acc, wi, i) => acc + Math.abs(wi - prev[i]!), 0);
    const cost = turnover * AOPA_COST_BPS_PER_TURNOVER;
    totalCost += cost;
    const gross = w.reduce((acc, wi, i) => acc + wi * instruments[i]!.financialReturnsBps[t]!, 0);
    oos.push(gross - cost);
    prev = w;
  }
  const mean = oos.reduce((a, b) => a + b, 0) / oos.length;
  const vol = Math.sqrt(variance(oos));
  let cumulative = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const r of oos) {
    cumulative += r;
    if (cumulative > peak) peak = cumulative;
    if (peak - cumulative > maxDrawdown) maxDrawdown = peak - cumulative;
  }
  return {
    model,
    oosReturnsBps: oos.map((r) => Math.round(r)),
    totalReturnBps: Math.round(oos.reduce((a, b) => a + b, 0)),
    volatilityBps: Math.round(vol),
    maxDrawdownBps: Math.round(maxDrawdown),
    riskAdjustedScaled: vol === 0 ? 0 : Math.round((1000 * mean) / vol),
    totalCostBps: Math.round(totalCost),
  };
}

export function computeAopaRun(input: AopaDatasetInput): AopaResult {
  validateAopaDataset(input);
  const periods = input.instruments[0]!.financialReturnsBps.length;
  const trainPeriods = Math.floor(periods / 2);
  const models = (["A", "B", "C"] as const).map((m) =>
    runModel(m, input.instruments, trainPeriods, periods),
  );
  const b = models[1]!;
  const c = models[2]!;
  const diffs = c.oosReturnsBps.map((r, i) => r - b.oosReturnsBps[i]!);
  const meanDiff = diffs.reduce((a, d) => a + d, 0) / diffs.length;
  const winShare = diffs.filter((d) => d > 0).length / diffs.length;
  let verdict: AopaVerdict;
  if (diffs.length < AOPA_MIN_OOS_PERIODS) {
    verdict = "inconclusive";
  } else if (meanDiff > 0 && winShare >= 0.6 && c.riskAdjustedScaled > b.riskAdjustedScaled) {
    verdict = "incremental_value_demonstrated";
  } else {
    verdict = "not_demonstrated";
  }
  return {
    methodVersion: AOPA_METHOD_VERSION,
    datasetId: input.datasetId,
    seed: input.seed,
    researchOnly: true,
    liveCapital: false,
    validationStatus: "unvalidated",
    claimScope: "research_only",
    trainPeriods,
    oosPeriods: periods - trainPeriods,
    models,
    meanPairedDifferenceBps: Math.round(meanDiff),
    verdict,
  };
}

/** Re-exported so AOPA programme outputs pass the same claim guard. */
export { validateResearchClaimText };
