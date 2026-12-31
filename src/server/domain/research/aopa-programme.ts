// AOPA programme run — Milestone 15 run machinery (specification:
// docs/research/aopa/AOPA_PROGRAMME_RUN_SPEC.md,
// aopa-programme-run-spec/1). Pure layer: dataset and parameter
// validation, the multi-fold walk-forward engine over timestamped
// point-in-time features, the three model definitions, the cost
// model, per-model / per-fold / per-regime metrics, the paired
// differences, the verdict rule, and a naive reference
// recomputation of the headline totals for cross-checking.
//
// The guardrails are enforced here exactly as in aopa-research/1:
// synthetic datasets only, unknown fields (any capital or account
// field included) refused, liveCapital the constant false,
// researchOnly the constant true, validationStatus the constant
// "unvalidated", and the verdict the only evaluative output — a
// fixed enumeration computed by the rule stated in advance in the
// specification §8. A not-demonstrated verdict is a first-class
// result. Nothing in this module executes, orders, holds, or
// custodies anything; it computes over recorded inputs and
// returns a research record.

import { recordHash } from "../../crypto/hash.js";
import { AopaError, AOPA_COST_BPS_PER_TURNOVER } from "./aopa.js";

export const AOPA_PROGRAMME_METHOD_VERSION = "aopa-programme/1";
export const AOPA_PROGRAMME_SPEC_VERSION = "aopa-programme-run-spec/1";

/** Minimum out-of-sample periods for a demonstrated/not verdict. */
export const AOPA_PROGRAMME_MIN_OOS_PERIODS = 4;

/** Win share (permille) Model C must reach against Model B. */
export const AOPA_PROGRAMME_MIN_WIN_SHARE_PERMILLE = 600;

/** Tolerance for the reference-calculation comparison, basis points. */
export const AOPA_REFERENCE_TOLERANCE_BPS = 1;

export const AOPA_REGIMES = ["expansion", "contraction", "stress", "recovery"] as const;
export type AopaRegime = (typeof AOPA_REGIMES)[number];

export interface AopaRunFeatureObservation {
  kind: "governance" | "oii";
  /** The period the value describes. */
  describesPeriod: number;
  /** First decision period at which the value may be used; must exceed describesPeriod. */
  availableAtPeriod: number;
  /** Integer 0–100. */
  value: number;
}

export interface AopaRunInstrument {
  instrumentId: string;
  /** First non-trading period, or null if the instrument trades throughout. */
  delistedAtPeriod: number | null;
  /** Integer basis points per period; exactly 0 at and after delisting. */
  returnsBps: number[];
  features: AopaRunFeatureObservation[];
}

export interface AopaRunDataset {
  datasetKind: string;
  datasetId: string;
  seed: number;
  generatorVersion: string;
  periods: number;
  regimes: string[];
  instruments: AopaRunInstrument[];
}

export interface AopaProgrammeParameters {
  initialTrainPeriods: number;
  foldStepPeriods: number;
  costBpsPerTurnover: number;
}

export const AOPA_PROGRAMME_DEFAULT_PARAMETERS: AopaProgrammeParameters = {
  initialTrainPeriods: 48,
  foldStepPeriods: 12,
  costBpsPerTurnover: AOPA_COST_BPS_PER_TURNOVER,
};

export interface AopaFold {
  trainEnd: number;
  testStart: number;
  testEnd: number;
}

export interface AopaRegimeResult {
  regime: AopaRegime;
  periods: number;
  totalReturnBps: number;
  meanReturnBps: number;
  volatilityBps: number;
  maxDrawdownBps: number;
}

export interface AopaProgrammeModelResult {
  model: "A" | "B" | "C";
  perPeriodReturnsBps: number[];
  totalReturnBps: number;
  volatilityBps: number;
  maxDrawdownBps: number;
  riskAdjustedScaled: number;
  totalCostBps: number;
  foldTotalReturnsBps: number[];
  regimes: AopaRegimeResult[];
}

export interface AopaPairedDifference {
  pair: "C-B" | "C-A";
  meanBps: number;
  winSharePermille: number;
  standardErrorBps: number;
}

export type AopaProgrammeVerdict =
  | "incremental_value_demonstrated"
  | "not_demonstrated"
  | "inconclusive";

export interface AopaProgrammeResult {
  methodVersion: string;
  specVersion: string;
  datasetId: string;
  seed: number;
  researchOnly: true;
  liveCapital: false;
  validationStatus: "unvalidated";
  claimScope: "research_only";
  parameters: AopaProgrammeParameters;
  folds: AopaFold[];
  oosPeriods: number;
  models: AopaProgrammeModelResult[];
  pairedDifferences: AopaPairedDifference[];
  verdict: AopaProgrammeVerdict;
  /** Canonical hash of the integer run summary (buildAopaRunSummary). */
  summaryHash: string;
}

const DATASET_FIELDS = new Set(["datasetKind", "datasetId", "seed", "generatorVersion", "periods", "regimes", "instruments"]);
const INSTRUMENT_FIELDS = new Set(["instrumentId", "delistedAtPeriod", "returnsBps", "features"]);
const FEATURE_FIELDS = new Set(["kind", "describesPeriod", "availableAtPeriod", "value"]);
const PARAMETER_FIELDS = new Set(["initialTrainPeriods", "foldStepPeriods", "costBpsPerTurnover"]);

function isInt(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n);
}

/** Round to an integer, normalizing −0 to 0 (the canonical integer model refuses negative zero). */
function roundInt(x: number): number {
  const v = Math.round(x);
  return v === 0 ? 0 : v;
}

function refuseUnknown(obj: object, allowed: Set<string>, where: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new AopaError(
        "AOPA_FIELD_UNKNOWN",
        `Unknown ${where} field: ${key}. AOPA is a research environment: it has no capital, account, or execution fields.`,
      );
    }
  }
}

export function validateAopaRunDataset(input: AopaRunDataset): void {
  if (typeof input !== "object" || input === null) {
    throw new AopaError("AOPA_INPUT_INVALID", "AOPA programme dataset input must be an object.");
  }
  refuseUnknown(input, DATASET_FIELDS, "AOPA programme dataset");
  if (input.datasetKind !== "synthetic") {
    throw new AopaError(
      "AOPA_DATASET_NOT_SYNTHETIC",
      "AOPA programme runs on synthetic datasets only (datasetKind must be \"synthetic\"). No live client capital is ever an input.",
    );
  }
  if (typeof input.datasetId !== "string" || input.datasetId.length === 0) {
    throw new AopaError("AOPA_DATASET_ID_INVALID", "datasetId must be a non-empty string.");
  }
  if (!isInt(input.seed)) {
    throw new AopaError("AOPA_SEED_INVALID", "seed must be an integer.");
  }
  if (typeof input.generatorVersion !== "string" || input.generatorVersion.length === 0) {
    throw new AopaError("AOPA_GENERATOR_VERSION_INVALID", "generatorVersion must be a non-empty string.");
  }
  if (!isInt(input.periods) || input.periods < 24) {
    throw new AopaError("AOPA_PERIODS_INVALID", "periods must be an integer of at least 24.");
  }
  const periods = input.periods;
  if (!Array.isArray(input.regimes) || input.regimes.length !== periods) {
    throw new AopaError("AOPA_REGIMES_INVALID", "regimes must carry exactly one label per period.");
  }
  for (const r of input.regimes) {
    if (!(AOPA_REGIMES as readonly string[]).includes(r)) {
      throw new AopaError("AOPA_REGIMES_INVALID", `Unknown regime label: ${r}.`);
    }
  }
  if (!Array.isArray(input.instruments) || input.instruments.length < 4) {
    throw new AopaError("AOPA_INSTRUMENTS_INVALID", "At least four instruments are required.");
  }
  for (const inst of input.instruments) {
    refuseUnknown(inst, INSTRUMENT_FIELDS, "AOPA programme instrument");
    if (typeof inst.instrumentId !== "string" || inst.instrumentId.length === 0) {
      throw new AopaError("AOPA_INSTRUMENT_ID_INVALID", "instrumentId must be a non-empty string.");
    }
    if (
      inst.delistedAtPeriod !== null &&
      (!isInt(inst.delistedAtPeriod) || inst.delistedAtPeriod < 8 || inst.delistedAtPeriod > periods - 1)
    ) {
      throw new AopaError(
        "AOPA_DELISTING_INVALID",
        `Instrument ${inst.instrumentId}: delistedAtPeriod must be null or an integer in [8, periods − 1].`,
      );
    }
    if (!Array.isArray(inst.returnsBps) || inst.returnsBps.length !== periods) {
      throw new AopaError(
        "AOPA_SERIES_INVALID",
        `Instrument ${inst.instrumentId}: returnsBps must carry exactly one return per period.`,
      );
    }
    for (let t = 0; t < periods; t++) {
      const v = inst.returnsBps[t]!;
      if (!isInt(v)) {
        throw new AopaError("AOPA_SERIES_INVALID", "Returns must be integer basis points.");
      }
      if (inst.delistedAtPeriod !== null && t >= inst.delistedAtPeriod && v !== 0) {
        throw new AopaError(
          "AOPA_DELISTING_INVALID",
          `Instrument ${inst.instrumentId}: returns at and after the delisting period must be exactly 0.`,
        );
      }
    }
    if (!Array.isArray(inst.features)) {
      throw new AopaError("AOPA_FEATURES_INVALID", `Instrument ${inst.instrumentId}: features must be an array.`);
    }
    const seen = new Set<string>();
    for (const f of inst.features) {
      refuseUnknown(f, FEATURE_FIELDS, "AOPA feature observation");
      if (f.kind !== "governance" && f.kind !== "oii") {
        throw new AopaError("AOPA_FEATURE_INVALID", `Instrument ${inst.instrumentId}: feature kind must be "governance" or "oii".`);
      }
      if (!isInt(f.describesPeriod) || f.describesPeriod < 0 || f.describesPeriod > periods - 1) {
        throw new AopaError("AOPA_FEATURE_INVALID", `Instrument ${inst.instrumentId}: describesPeriod out of domain.`);
      }
      if (!isInt(f.availableAtPeriod) || f.availableAtPeriod > periods) {
        throw new AopaError("AOPA_FEATURE_INVALID", `Instrument ${inst.instrumentId}: availableAtPeriod out of domain.`);
      }
      if (f.availableAtPeriod <= f.describesPeriod) {
        throw new AopaError(
          "AOPA_FEATURE_TIMING_INVALID",
          `Instrument ${inst.instrumentId}: a ${f.kind} value describing period ${f.describesPeriod} is available at period ${f.availableAtPeriod}. A value usable in or before the period it describes is a leakage-shaped input and is refused.`,
        );
      }
      if (!isInt(f.value) || f.value < 0 || f.value > 100) {
        throw new AopaError("AOPA_FEATURE_INVALID", `Instrument ${inst.instrumentId}: feature values must be integers 0–100.`);
      }
      const key = `${f.kind}:${f.describesPeriod}`;
      if (seen.has(key)) {
        throw new AopaError(
          "AOPA_FEATURE_INVALID",
          `Instrument ${inst.instrumentId}: duplicate ${f.kind} observation for period ${f.describesPeriod}; the point-in-time record must be unambiguous.`,
        );
      }
      seen.add(key);
    }
  }
}

export function validateAopaProgrammeParameters(
  params: AopaProgrammeParameters,
  periods: number,
): void {
  if (typeof params !== "object" || params === null) {
    throw new AopaError("AOPA_PARAMETERS_INVALID", "Programme parameters must be an object.");
  }
  refuseUnknown(params, PARAMETER_FIELDS, "AOPA programme parameter");
  if (!isInt(params.initialTrainPeriods) || params.initialTrainPeriods < 8 || params.initialTrainPeriods >= periods) {
    throw new AopaError("AOPA_PARAMETERS_INVALID", "initialTrainPeriods must be an integer in [8, periods).");
  }
  if (!isInt(params.foldStepPeriods) || params.foldStepPeriods < 1) {
    throw new AopaError("AOPA_PARAMETERS_INVALID", "foldStepPeriods must be a positive integer.");
  }
  if (!isInt(params.costBpsPerTurnover) || params.costBpsPerTurnover < 0) {
    throw new AopaError("AOPA_PARAMETERS_INVALID", "costBpsPerTurnover must be a non-negative integer.");
  }
}

export function computeAopaFolds(periods: number, params: AopaProgrammeParameters): AopaFold[] {
  const folds: AopaFold[] = [];
  for (let trainEnd = params.initialTrainPeriods; trainEnd < periods; trainEnd += params.foldStepPeriods) {
    folds.push({
      trainEnd,
      testStart: trainEnd,
      testEnd: Math.min(trainEnd + params.foldStepPeriods, periods),
    });
  }
  return folds;
}

function varianceOf(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length;
}

function latestFeatureValue(inst: AopaRunInstrument, kind: "governance" | "oii", t: number): number | null {
  let best: AopaRunFeatureObservation | null = null;
  for (const f of inst.features) {
    if (f.kind !== kind) continue;
    if (f.availableAtPeriod > t) continue;
    if (best === null || f.availableAtPeriod > best.availableAtPeriod) best = f;
  }
  return best === null ? null : best.value;
}

function isTradable(inst: AopaRunInstrument, t: number): boolean {
  return inst.delistedAtPeriod === null || t < inst.delistedAtPeriod;
}

function weightsFor(
  model: "A" | "B" | "C",
  instruments: AopaRunInstrument[],
  t: number,
): number[] {
  const raw = instruments.map((inst) => {
    if (!isTradable(inst, t)) return 0;
    if (model === "A") return 1;
    const window = inst.returnsBps.slice(0, t);
    const invVar = 1 / (varianceOf(window) + 1);
    const gov = latestFeatureValue(inst, "governance", t);
    let score = invVar * (gov === null ? 1 : 0.5 + gov / 100);
    if (model === "C") {
      const oii = latestFeatureValue(inst, "oii", t);
      score *= oii === null ? 1 : 0.5 + oii / 100;
    }
    return score;
  });
  const sum = raw.reduce((a, b) => a + b, 0);
  if (sum <= 0) {
    throw new AopaError(
      "AOPA_RUN_NO_TRADABLE",
      `No tradable instrument at period ${t}; the run cannot be computed.`,
    );
  }
  return raw.map((w) => w / sum);
}

interface ModelSeries {
  net: number[];
  totalCost: number;
}

function runModelSeries(
  model: "A" | "B" | "C",
  dataset: AopaRunDataset,
  params: AopaProgrammeParameters,
): ModelSeries {
  const periods = dataset.periods;
  const net: number[] = [];
  let prev: number[] = dataset.instruments.map(() => 0);
  let totalCost = 0;
  for (let t = params.initialTrainPeriods; t < periods; t++) {
    const w = weightsFor(model, dataset.instruments, t);
    const turnover = 0.5 * w.reduce((acc, wi, i) => acc + Math.abs(wi - prev[i]!), 0);
    const cost = turnover * params.costBpsPerTurnover;
    totalCost += cost;
    const gross = w.reduce((acc, wi, i) => acc + wi * dataset.instruments[i]!.returnsBps[t]!, 0);
    net.push(gross - cost);
    prev = w;
  }
  return { net, totalCost };
}

function maxDrawdownOf(chronological: number[]): number {
  let cumulative = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const r of chronological) {
    cumulative += r;
    if (cumulative > peak) peak = cumulative;
    if (peak - cumulative > maxDrawdown) maxDrawdown = peak - cumulative;
  }
  return maxDrawdown;
}

function summarizeModel(
  model: "A" | "B" | "C",
  series: ModelSeries,
  dataset: AopaRunDataset,
  params: AopaProgrammeParameters,
  folds: AopaFold[],
): AopaProgrammeModelResult {
  const { net } = series;
  const mean = net.reduce((a, b) => a + b, 0) / net.length;
  const vol = Math.sqrt(varianceOf(net));
  const foldTotalReturnsBps = folds.map((fold) => {
    let sum = 0;
    for (let t = fold.testStart; t < fold.testEnd; t++) {
      sum += net[t - params.initialTrainPeriods]!;
    }
    return roundInt(sum);
  });
  const regimes: AopaRegimeResult[] = [];
  for (const regime of AOPA_REGIMES) {
    const values: number[] = [];
    for (let t = params.initialTrainPeriods; t < dataset.periods; t++) {
      if (dataset.regimes[t] === regime) values.push(net[t - params.initialTrainPeriods]!);
    }
    if (values.length === 0) continue;
    const rMean = values.reduce((a, b) => a + b, 0) / values.length;
    regimes.push({
      regime,
      periods: values.length,
      totalReturnBps: roundInt(values.reduce((a, b) => a + b, 0)),
      meanReturnBps: roundInt(rMean),
      volatilityBps: roundInt(Math.sqrt(varianceOf(values))),
      maxDrawdownBps: roundInt(maxDrawdownOf(values)),
    });
  }
  return {
    model,
    perPeriodReturnsBps: net.map((r) => roundInt(r)),
    totalReturnBps: roundInt(net.reduce((a, b) => a + b, 0)),
    volatilityBps: roundInt(vol),
    maxDrawdownBps: roundInt(maxDrawdownOf(net)),
    riskAdjustedScaled: vol === 0 ? 0 : roundInt((1000 * mean) / vol),
    totalCostBps: roundInt(series.totalCost),
    foldTotalReturnsBps,
    regimes,
  };
}

function pairedDifference(
  pair: "C-B" | "C-A",
  minuend: number[],
  subtrahend: number[],
): AopaPairedDifference {
  const diffs = minuend.map((v, i) => v - subtrahend[i]!);
  const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  const wins = diffs.filter((d) => d > 0).length;
  const se = Math.sqrt(varianceOf(diffs) / diffs.length);
  return {
    pair,
    meanBps: roundInt(mean),
    winSharePermille: roundInt((1000 * wins) / diffs.length),
    standardErrorBps: roundInt(se),
  };
}

/** The integer-only summary of a result; the hashed form of a run. */
export function buildAopaRunSummary(result: Omit<AopaProgrammeResult, "summaryHash">): unknown {
  return {
    methodVersion: result.methodVersion,
    specVersion: result.specVersion,
    datasetId: result.datasetId,
    seed: result.seed,
    researchOnly: result.researchOnly,
    liveCapital: result.liveCapital,
    validationStatus: result.validationStatus,
    claimScope: result.claimScope,
    parameters: result.parameters,
    folds: result.folds,
    oosPeriods: result.oosPeriods,
    models: result.models,
    pairedDifferences: result.pairedDifferences,
    verdict: result.verdict,
  };
}

export function runAopaProgramme(
  dataset: AopaRunDataset,
  params: AopaProgrammeParameters = AOPA_PROGRAMME_DEFAULT_PARAMETERS,
): AopaProgrammeResult {
  validateAopaRunDataset(dataset);
  validateAopaProgrammeParameters(params, dataset.periods);
  const folds = computeAopaFolds(dataset.periods, params);
  const seriesByModel = (["A", "B", "C"] as const).map((m) => runModelSeries(m, dataset, params));
  const models = (["A", "B", "C"] as const).map((m, i) =>
    summarizeModel(m, seriesByModel[i]!, dataset, params, folds),
  );
  const cNet = seriesByModel[2]!.net;
  const bNet = seriesByModel[1]!.net;
  const aNet = seriesByModel[0]!.net;
  const pairedDifferences = [
    pairedDifference("C-B", cNet, bNet),
    pairedDifference("C-A", cNet, aNet),
  ];
  const oosPeriods = dataset.periods - params.initialTrainPeriods;
  const b = models[1]!;
  const c = models[2]!;
  const cbMeanRaw =
    cNet.reduce((acc, v, i) => acc + (v - bNet[i]!), 0) / cNet.length;
  const cbWinShareRaw = cNet.filter((v, i) => v - bNet[i]! > 0).length / cNet.length;
  let verdict: AopaProgrammeVerdict;
  if (oosPeriods < AOPA_PROGRAMME_MIN_OOS_PERIODS) {
    verdict = "inconclusive";
  } else if (
    cbMeanRaw > 0 &&
    cbWinShareRaw * 1000 >= AOPA_PROGRAMME_MIN_WIN_SHARE_PERMILLE &&
    c.riskAdjustedScaled > b.riskAdjustedScaled
  ) {
    verdict = "incremental_value_demonstrated";
  } else {
    verdict = "not_demonstrated";
  }
  const partial: Omit<AopaProgrammeResult, "summaryHash"> = {
    methodVersion: AOPA_PROGRAMME_METHOD_VERSION,
    specVersion: AOPA_PROGRAMME_SPEC_VERSION,
    datasetId: dataset.datasetId,
    seed: dataset.seed,
    researchOnly: true,
    liveCapital: false,
    validationStatus: "unvalidated",
    claimScope: "research_only",
    parameters: { ...params },
    folds,
    oosPeriods,
    models,
    pairedDifferences,
    verdict,
  };
  return { ...partial, summaryHash: recordHash(buildAopaRunSummary(partial)) };
}

/**
 * Naive reference recomputation of each model's total
 * out-of-sample net return, written independently of the engine
 * above (plain loops, no shared helpers beyond validation) so the
 * recorded run can be cross-checked against it within
 * AOPA_REFERENCE_TOLERANCE_BPS (Specification §17). Returns
 * rounded totals keyed by model.
 */
export function referenceAopaProgrammeTotals(
  dataset: AopaRunDataset,
  params: AopaProgrammeParameters = AOPA_PROGRAMME_DEFAULT_PARAMETERS,
): Record<"A" | "B" | "C", number> {
  validateAopaRunDataset(dataset);
  validateAopaProgrammeParameters(params, dataset.periods);
  const totals: Record<"A" | "B" | "C", number> = { A: 0, B: 0, C: 0 };
  for (const model of ["A", "B", "C"] as const) {
    let prevWeights: number[] = dataset.instruments.map(() => 0);
    let total = 0;
    for (let t = params.initialTrainPeriods; t < dataset.periods; t++) {
      const scores: number[] = [];
      for (const inst of dataset.instruments) {
        const tradable = inst.delistedAtPeriod === null || t < inst.delistedAtPeriod;
        if (!tradable) {
          scores.push(0);
          continue;
        }
        if (model === "A") {
          scores.push(1);
          continue;
        }
        let mean = 0;
        for (let s = 0; s < t; s++) mean += inst.returnsBps[s]!;
        mean /= t;
        let varSum = 0;
        for (let s = 0; s < t; s++) varSum += (inst.returnsBps[s]! - mean) * (inst.returnsBps[s]! - mean);
        const invVar = 1 / (varSum / t + 1);
        let govValue: number | null = null;
        let govAvailable = -1;
        let oiiValue: number | null = null;
        let oiiAvailable = -1;
        for (const f of inst.features) {
          if (f.availableAtPeriod > t) continue;
          if (f.kind === "governance" && f.availableAtPeriod > govAvailable) {
            govAvailable = f.availableAtPeriod;
            govValue = f.value;
          }
          if (f.kind === "oii" && f.availableAtPeriod > oiiAvailable) {
            oiiAvailable = f.availableAtPeriod;
            oiiValue = f.value;
          }
        }
        let score = invVar * (govValue === null ? 1 : 0.5 + govValue / 100);
        if (model === "C") score *= oiiValue === null ? 1 : 0.5 + oiiValue / 100;
        scores.push(score);
      }
      let scoreSum = 0;
      for (const s of scores) scoreSum += s;
      const weights = scores.map((s) => s / scoreSum);
      let turnover = 0;
      for (let i = 0; i < weights.length; i++) turnover += Math.abs(weights[i]! - prevWeights[i]!);
      turnover *= 0.5;
      let gross = 0;
      for (let i = 0; i < weights.length; i++) gross += weights[i]! * dataset.instruments[i]!.returnsBps[t]!;
      total += gross - turnover * params.costBpsPerTurnover;
      prevWeights = weights;
    }
    totals[model] = roundInt(total);
  }
  return totals;
}
