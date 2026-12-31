// AOPA programme-run dataset generator (companion to
// docs/research/aopa/AOPA_PROGRAMME_RUN_SPEC.md). Deterministic,
// seeded generation of the synthetic point-in-time dataset the
// programme run consumes: a fixed universe in which some
// instruments delist mid-run and remain in the universe
// (survivorship control), regime labels per period, and
// governance / OII feature observations whose timestamps record
// both the period described and the first period at which the
// value may be used (point-in-time discipline).
//
// Every parameter below is an ILLUSTRATIVE research parameter
// (Specification §11): the latent-quality data-generating process
// is chosen so the signals genuinely carry information, and it is
// not an empirical estimate of any market relationship. The
// generator reads no clock, no environment, and no external
// data; the same seed reproduces the identical dataset.

import { recordHash } from "../../crypto/hash.js";
import type {
  AopaRegime,
  AopaRunDataset,
} from "./aopa-programme.js";

export const AOPA_DATASET_GENERATOR_VERSION = "aopa-dataset-generator/1";

export const AOPA_DATASET_PARAMETERS = {
  instruments: 12,
  periods: 120,
  regimeBlockMin: 10,
  regimeBlockMax: 20,
  delistingCount: 3,
  delistingWindowStart: 40,
  delistingWindowEnd: 100,
  /** Extra return (bps) applied in a delisting instrument's last trading period. */
  delistingShockBps: -1500,
  /** Drift is (quality − 0.5) × twice this figure, in bps per period. */
  qualityDriftBps: 40,
  volMinBps: 80,
  volMaxBps: 160,
  governanceEveryPeriods: 6,
  governanceLagPeriods: 2,
  governanceQualityGain: 60,
  governanceNoiseSd: 10,
  oiiEveryPeriods: 6,
  oiiOffsetPeriods: 3,
  oiiLagPeriods: 2,
  oiiQualityGain: 70,
  oiiNoiseSd: 8,
} as const;

const REGIME_ORDER: readonly AopaRegime[] = [
  "expansion",
  "contraction",
  "stress",
  "recovery",
];

/** mulberry32: small deterministic PRNG, integer state. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  // Box–Muller, cosine component only; consumes exactly two
  // uniforms per call so the stream position is a function of the
  // call count alone.
  const u1 = Math.max(rand(), 1e-12);
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function clampValue(v: number): number {
  return Math.max(0, Math.min(100, v));
}

/** Round to an integer, normalizing −0 to 0 (the canonical integer model refuses negative zero). */
function intOf(x: number): number {
  const v = Math.round(x);
  return v === 0 ? 0 : v;
}

export function generateAopaRunDataset(seed: number): AopaRunDataset {
  const p = AOPA_DATASET_PARAMETERS;
  const rand = mulberry32(seed);

  // Regime blocks: lengths in [min, max]; consecutive blocks never
  // repeat a label (advance by one on a repeat draw).
  const regimes: AopaRegime[] = [];
  let prevRegime = -1;
  while (regimes.length < p.periods) {
    const len = p.regimeBlockMin + Math.floor(rand() * (p.regimeBlockMax - p.regimeBlockMin + 1));
    let idx = Math.floor(rand() * REGIME_ORDER.length);
    if (idx === prevRegime) idx = (idx + 1) % REGIME_ORDER.length;
    prevRegime = idx;
    for (let k = 0; k < len && regimes.length < p.periods; k++) {
      regimes.push(REGIME_ORDER[idx]!);
    }
  }

  // Delisting selection: partial Fisher–Yates over instrument
  // indices; delisting periods drawn from the window and sorted.
  const indices = Array.from({ length: p.instruments }, (_, i) => i);
  for (let k = 0; k < p.delistingCount; k++) {
    const j = k + Math.floor(rand() * (p.instruments - k));
    const tmp = indices[k]!;
    indices[k] = indices[j]!;
    indices[j] = tmp;
  }
  const delistingPeriods = Array.from(
    { length: p.delistingCount },
    () => p.delistingWindowStart + Math.floor(rand() * (p.delistingWindowEnd - p.delistingWindowStart)),
  ).sort((a, b) => a - b);
  const delistedAt = new Map<number, number>();
  indices.slice(0, p.delistingCount).forEach((instIdx, k) => {
    delistedAt.set(instIdx, delistingPeriods[k]!);
  });

  const instruments: AopaRunDataset["instruments"] = [];
  for (let i = 0; i < p.instruments; i++) {
    const quality = rand();
    const drift = Math.round((quality - 0.5) * 2 * p.qualityDriftBps);
    const vol = p.volMinBps + Math.floor(rand() * (p.volMaxBps - p.volMinBps));
    const delistedAtPeriod = delistedAt.get(i) ?? null;
    const returnsBps: number[] = [];
    for (let t = 0; t < p.periods; t++) {
      if (delistedAtPeriod !== null && t >= delistedAtPeriod) {
        returnsBps.push(0);
        continue;
      }
      let r = intOf(drift + vol * gaussian(rand));
      if (delistedAtPeriod !== null && t === delistedAtPeriod - 1) {
        r += p.delistingShockBps;
      }
      returnsBps.push(r);
    }
    const features: AopaRunDataset["instruments"][number]["features"] = [];
    for (let d = 0; d < p.periods; d += p.governanceEveryPeriods) {
      features.push({
        kind: "governance",
        describesPeriod: d,
        availableAtPeriod: d + p.governanceLagPeriods,
        value: clampValue(intOf(50 + (quality - 0.5) * p.governanceQualityGain + gaussian(rand) * p.governanceNoiseSd)),
      });
    }
    for (let d = p.oiiOffsetPeriods; d < p.periods; d += p.oiiEveryPeriods) {
      features.push({
        kind: "oii",
        describesPeriod: d,
        availableAtPeriod: d + p.oiiLagPeriods,
        value: clampValue(intOf(50 + (quality - 0.5) * p.oiiQualityGain + gaussian(rand) * p.oiiNoiseSd)),
      });
    }
    instruments.push({
      instrumentId: `SYNTH-${String(i + 1).padStart(2, "0")}`,
      delistedAtPeriod,
      returnsBps,
      features,
    });
  }

  return {
    datasetKind: "synthetic",
    datasetId: `aopa-synth-${seed}`,
    seed,
    generatorVersion: AOPA_DATASET_GENERATOR_VERSION,
    periods: p.periods,
    regimes,
    instruments,
  };
}

/** Canonical hash of the dataset (integer/string content only). */
export function hashAopaRunDataset(dataset: AopaRunDataset): string {
  return recordHash(dataset);
}
