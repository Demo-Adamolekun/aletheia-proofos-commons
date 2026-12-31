// AOPA programme run (Milestone 15; specification
// docs/research/aopa/AOPA_PROGRAMME_RUN_SPEC.md) — the run
// machinery: timestamped point-in-time features, multi-fold
// walk-forward, delisting-aware survivorship, costs, regime
// segmentation, determinism, and the reference cross-check.
//
// The governing rules under test: synthetic data only and unknown
// fields refused; a feature usable in the period it describes is
// refused as leakage-shaped; nothing at or after a decision
// period may influence that period's outputs; delisted
// instruments remain in the universe; folds are disjoint,
// expanding, and cover the out-of-sample span exactly once; the
// same seed reproduces the identical dataset and run; and the
// committed run artefact matches a fresh computation. No test
// asserts a favourable verdict.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AopaError } from "../../src/server/domain/research/aopa.js";
import {
  AOPA_PROGRAMME_DEFAULT_PARAMETERS,
  AOPA_REFERENCE_TOLERANCE_BPS,
  computeAopaFolds,
  referenceAopaProgrammeTotals,
  runAopaProgramme,
  type AopaProgrammeParameters,
  type AopaRunDataset,
} from "../../src/server/domain/research/aopa-programme.js";
import {
  generateAopaRunDataset,
  hashAopaRunDataset,
} from "../../src/server/domain/research/aopa-dataset.js";

const SEED = 20261230;
const PARAMS: AopaProgrammeParameters = { ...AOPA_PROGRAMME_DEFAULT_PARAMETERS };

function generated(): AopaRunDataset {
  return generateAopaRunDataset(SEED);
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** A small hand-built dataset for control tests: 4 instruments, 30 periods. */
function smallDataset(): AopaRunDataset {
  const periods = 30;
  const mk = (drift: number, phase: number) =>
    Array.from({ length: periods }, (_, t) => drift + ((t * 7 + phase * 13) % 50) - 25);
  const feats = (govBase: number, oiiBase: number) => [
    { kind: "governance" as const, describesPeriod: 0, availableAtPeriod: 2, value: govBase },
    { kind: "governance" as const, describesPeriod: 10, availableAtPeriod: 12, value: Math.min(100, govBase + 20) },
    { kind: "oii" as const, describesPeriod: 3, availableAtPeriod: 5, value: oiiBase },
    { kind: "oii" as const, describesPeriod: 13, availableAtPeriod: 15, value: Math.min(100, oiiBase + 20) },
  ];
  return {
    datasetKind: "synthetic",
    datasetId: "aopa-test-small",
    seed: 7,
    generatorVersion: "test-generator/0",
    periods,
    regimes: Array.from({ length: periods }, (_, t) => (t < 15 ? "expansion" : "stress")),
    instruments: [
      { instrumentId: "T-1", delistedAtPeriod: null, returnsBps: mk(20, 0), features: feats(70, 80) },
      { instrumentId: "T-2", delistedAtPeriod: null, returnsBps: mk(5, 1), features: feats(50, 50) },
      { instrumentId: "T-3", delistedAtPeriod: null, returnsBps: mk(-10, 2), features: feats(30, 25) },
      { instrumentId: "T-4", delistedAtPeriod: null, returnsBps: mk(0, 3), features: feats(60, 40) },
    ],
  };
}

const SMALL_PARAMS: AopaProgrammeParameters = {
  initialTrainPeriods: 10,
  foldStepPeriods: 5,
  costBpsPerTurnover: 10,
};

test("guardrails: synthetic only, unknown fields refused, result constants fixed", () => {
  const ds = generated();
  assert.equal(ds.datasetKind, "synthetic");
  const result = runAopaProgramme(ds, PARAMS);
  assert.equal(result.researchOnly, true);
  assert.equal(result.liveCapital, false);
  assert.equal(result.validationStatus, "unvalidated");
  assert.equal(result.claimScope, "research_only");
  assert.ok(["incremental_value_demonstrated", "not_demonstrated", "inconclusive"].includes(result.verdict));
  for (const key of Object.keys(result)) {
    assert.ok(key !== "claim" && !/superior/i.test(key), `unexpected evaluative field: ${key}`);
  }
  const live = clone(ds) as unknown as Record<string, unknown>;
  live.datasetKind = "live";
  assert.throws(
    () => runAopaProgramme(live as unknown as AopaRunDataset, PARAMS),
    (e: unknown) => e instanceof AopaError && e.code === "AOPA_DATASET_NOT_SYNTHETIC",
  );
  const withCapital = clone(ds) as unknown as Record<string, unknown>;
  withCapital.clientCapital = 1;
  assert.throws(
    () => runAopaProgramme(withCapital as unknown as AopaRunDataset, PARAMS),
    (e: unknown) => e instanceof AopaError && e.code === "AOPA_FIELD_UNKNOWN",
  );
});

test("leakage: a feature usable in the period it describes is refused", () => {
  const ds = smallDataset();
  ds.instruments[0]!.features.push({
    kind: "governance",
    describesPeriod: 20,
    availableAtPeriod: 20,
    value: 99,
  });
  assert.throws(
    () => runAopaProgramme(ds, SMALL_PARAMS),
    (e: unknown) => e instanceof AopaError && e.code === "AOPA_FEATURE_TIMING_INVALID",
  );
  const early = smallDataset();
  early.instruments[0]!.features.push({
    kind: "oii",
    describesPeriod: 20,
    availableAtPeriod: 19,
    value: 99,
  });
  assert.throws(
    () => runAopaProgramme(early, SMALL_PARAMS),
    (e: unknown) => e instanceof AopaError && e.code === "AOPA_FEATURE_TIMING_INVALID",
  );
});

test("leakage: mutating features or returns at or after period t leaves earlier outputs unchanged", () => {
  const base = runAopaProgramme(generated(), PARAMS);
  const cut = PARAMS.initialTrainPeriods + 10; // an out-of-sample decision period
  const mutated = generated();
  for (const inst of mutated.instruments) {
    for (let t = cut; t < mutated.periods; t++) {
      if (inst.delistedAtPeriod !== null && t >= inst.delistedAtPeriod) continue;
      inst.returnsBps[t] = 999;
    }
    for (const f of inst.features) {
      if (f.availableAtPeriod >= cut) f.value = f.value > 50 ? 0 : 100;
    }
  }
  const after = runAopaProgramme(mutated, PARAMS);
  const upto = cut - PARAMS.initialTrainPeriods;
  for (let m = 0; m < 3; m++) {
    assert.deepEqual(
      after.models[m]!.perPeriodReturnsBps.slice(0, upto),
      base.models[m]!.perPeriodReturnsBps.slice(0, upto),
      `model ${base.models[m]!.model} changed before the mutation point`,
    );
  }
});

test("point-in-time: a feature affects weights only from its available period", () => {
  const before = runAopaProgramme(smallDataset(), SMALL_PARAMS);
  const changed = smallDataset();
  // The governance observation available at period 12 (describing
  // period 10) is set to the minimum for instrument T-1.
  changed.instruments[0]!.features[1]!.value = 0;
  const after = runAopaProgramme(changed, SMALL_PARAMS);
  const bBefore = before.models[1]!.perPeriodReturnsBps;
  const bAfter = after.models[1]!.perPeriodReturnsBps;
  // Decisions at periods 10 and 11 (indices 0 and 1) precede
  // availability and must be identical; from period 12 (index 2)
  // Model B's tilted returns move.
  assert.equal(bAfter[0], bBefore[0]);
  assert.equal(bAfter[1], bBefore[1]);
  assert.notDeepEqual(bAfter.slice(2), bBefore.slice(2));
});

test("survivorship: delisted instruments remain in the universe with zero returns, and removing them changes the result", () => {
  const ds = generated();
  const delisted = ds.instruments.filter((i) => i.delistedAtPeriod !== null);
  assert.ok(delisted.length >= 1, "generated dataset must contain delisted instruments");
  for (const inst of delisted) {
    for (let t = inst.delistedAtPeriod!; t < ds.periods; t++) {
      assert.equal(inst.returnsBps[t], 0, `${inst.instrumentId} trades after delisting`);
    }
  }
  const full = runAopaProgramme(ds, PARAMS);
  const survivorsOnly = clone(ds);
  survivorsOnly.instruments = survivorsOnly.instruments.filter((i) => i.delistedAtPeriod === null);
  const survivors = runAopaProgramme(survivorsOnly, PARAMS);
  assert.notEqual(
    survivors.models[0]!.totalReturnBps,
    full.models[0]!.totalReturnBps,
    "a survivors-only universe must not reproduce the survivorship-controlled result",
  );
  // A nonzero return after delisting is refused outright.
  const bad = clone(ds);
  const target = bad.instruments.find((i) => i.delistedAtPeriod !== null)!;
  target.returnsBps[target.delistedAtPeriod!] = 5;
  assert.throws(
    () => runAopaProgramme(bad, PARAMS),
    (e: unknown) => e instanceof AopaError && e.code === "AOPA_DELISTING_INVALID",
  );
});

test("costs: zero cost parameter returns gross totals; the programme cost reduces them by the recorded cost", () => {
  const ds = generated();
  const free = runAopaProgramme(ds, { ...PARAMS, costBpsPerTurnover: 0 });
  const charged = runAopaProgramme(ds, PARAMS);
  for (let m = 0; m < 3; m++) {
    assert.equal(free.models[m]!.totalCostBps, 0);
    assert.ok(charged.models[m]!.totalCostBps > 0, "tilted and equal-weight models both turn over");
    assert.ok(
      charged.models[m]!.totalReturnBps < free.models[m]!.totalReturnBps,
      "costs must reduce the net total",
    );
  }
});

test("walk-forward integrity: folds are disjoint, expanding, and cover the out-of-sample span exactly once", () => {
  const ds = generated();
  const folds = computeAopaFolds(ds.periods, PARAMS);
  assert.ok(folds.length >= 2);
  const covered: number[] = [];
  let prevTrainEnd = 0;
  for (const fold of folds) {
    assert.equal(fold.testStart, fold.trainEnd);
    assert.ok(fold.trainEnd > prevTrainEnd, "training window must expand");
    prevTrainEnd = fold.trainEnd;
    for (let t = fold.testStart; t < fold.testEnd; t++) covered.push(t);
  }
  assert.deepEqual(
    covered,
    Array.from({ length: ds.periods - PARAMS.initialTrainPeriods }, (_, i) => PARAMS.initialTrainPeriods + i),
  );
  const result = runAopaProgramme(ds, PARAMS);
  assert.equal(result.oosPeriods, covered.length);
  for (const m of result.models) {
    assert.equal(m.perPeriodReturnsBps.length, covered.length);
    assert.equal(m.foldTotalReturnsBps.length, folds.length);
    const regimePeriods = m.regimes.reduce((a, r) => a + r.periods, 0);
    assert.equal(regimePeriods, covered.length, "regime segmentation must account for every out-of-sample period");
  }
});

test("determinism: same seed, identical dataset hash and identical run summary", () => {
  const a = generated();
  const b = generated();
  assert.deepEqual(b, a);
  assert.equal(hashAopaRunDataset(b), hashAopaRunDataset(a));
  const ra = runAopaProgramme(a, PARAMS);
  const rb = runAopaProgramme(b, PARAMS);
  assert.equal(rb.summaryHash, ra.summaryHash);
  assert.deepEqual(rb, ra);
});

test("reference calculation: naive totals agree with the engine within the recorded tolerance", () => {
  const ds = generated();
  const result = runAopaProgramme(ds, PARAMS);
  const reference = referenceAopaProgrammeTotals(ds, PARAMS);
  for (const m of result.models) {
    const diff = Math.abs(m.totalReturnBps - reference[m.model]);
    assert.ok(
      diff <= AOPA_REFERENCE_TOLERANCE_BPS,
      `model ${m.model}: engine ${m.totalReturnBps} vs reference ${reference[m.model]} (diff ${diff})`,
    );
  }
});

test("the committed run artefact matches a fresh computation from its recorded seed", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const artefactPath = join(here, "..", "..", "..", "evidence", "aopa-programme", `run-seed-${SEED}.json`);
  const artefact = JSON.parse(readFileSync(artefactPath, "utf8")) as {
    inputsManifest: { seed: number; datasetHash: string; parameters: AopaProgrammeParameters };
    result: { summaryHash: string };
    referenceCheck: { withinTolerance: boolean };
  };
  assert.equal(artefact.inputsManifest.seed, SEED);
  const ds = generateAopaRunDataset(artefact.inputsManifest.seed);
  assert.equal(hashAopaRunDataset(ds), artefact.inputsManifest.datasetHash);
  const fresh = runAopaProgramme(ds, artefact.inputsManifest.parameters);
  assert.equal(fresh.summaryHash, artefact.result.summaryHash);
  assert.equal(artefact.referenceCheck.withinTolerance, true);
});
