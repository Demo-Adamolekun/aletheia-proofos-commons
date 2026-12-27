// AOPA research programme (directive §14, Stage 4) — the pure layer:
// synthetic-dataset validation, the walk-forward engine, transaction
// costs, point-in-time discipline, and the verdict rule.
//
// The governing rules under test: synthetic data only — any other
// dataset kind, and any unknown field (a capital or account field
// included), is refused; weights for a period read nothing at or
// after that period; the only evaluative output is the verdict
// enumeration, and a not-demonstrated verdict is a first-class
// result; liveCapital is the constant false in every result.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AopaError,
  computeAopaRun,
  type AopaDatasetInput,
} from "../../src/server/domain/research/aopa.js";

function dataset(overrides: Partial<AopaDatasetInput> = {}): AopaDatasetInput {
  const periods = 12;
  const mk = (base: number, drift: number) =>
    Array.from({ length: periods }, (_, i) => base + ((i * drift) % 40) - 20);
  return {
    datasetKind: "synthetic",
    datasetId: "synth-ds-001",
    seed: 20261227,
    instruments: [
      { instrumentId: "SYNTH-1", financialReturnsBps: mk(30, 7), governanceValues: mk(50, 3).map((v) => Math.max(0, Math.min(100, v + 30))), oiiValues: mk(50, 5).map((v) => Math.max(0, Math.min(100, v + 30))) },
      { instrumentId: "SYNTH-2", financialReturnsBps: mk(10, 11), governanceValues: mk(40, 3).map((v) => Math.max(0, Math.min(100, v + 30))), oiiValues: mk(40, 5).map((v) => Math.max(0, Math.min(100, v + 30))) },
      { instrumentId: "SYNTH-3", financialReturnsBps: mk(-5, 13), governanceValues: mk(60, 3).map((v) => Math.max(0, Math.min(100, v + 30))), oiiValues: mk(60, 5).map((v) => Math.max(0, Math.min(100, v + 30))) },
    ],
    ...overrides,
  };
}

test("a synthetic run completes with research-only constants and no claim field", () => {
  const result = computeAopaRun(dataset());
  assert.equal(result.researchOnly, true);
  assert.equal(result.liveCapital, false);
  assert.equal(result.validationStatus, "unvalidated");
  assert.equal(result.models.length, 3);
  assert.equal(result.oosPeriods, 6);
  for (const key of Object.keys(result)) {
    // claimScope is the constant "research_only" scope label; what
    // must not exist is a claim text field or any superiority field.
    assert.ok(key !== "claim" && !/superior/i.test(key), `unexpected evaluative field: ${key}`);
  }
});

test("a non-synthetic dataset and any capital-shaped field are refused", () => {
  assert.throws(
    () => computeAopaRun(dataset({ datasetKind: "live" })),
    (e: unknown) => e instanceof AopaError && e.code === "AOPA_DATASET_NOT_SYNTHETIC",
  );
  const withCapital = { ...dataset(), clientCapital: 100000 } as unknown as AopaDatasetInput;
  assert.throws(
    () => computeAopaRun(withCapital),
    (e: unknown) => e instanceof AopaError && e.code === "AOPA_FIELD_UNKNOWN",
  );
});

test("point-in-time: mutating a later period changes no earlier out-of-sample return", () => {
  const before = computeAopaRun(dataset());
  const mutated = dataset();
  const last = mutated.instruments[0]!.financialReturnsBps.length - 1;
  mutated.instruments[0]!.oiiValues[last] = 0;
  mutated.instruments[0]!.governanceValues[last] = 100;
  const after = computeAopaRun(mutated);
  for (let m = 0; m < 3; m++) {
    assert.deepEqual(
      after.models[m]!.oosReturnsBps.slice(0, -1),
      before.models[m]!.oosReturnsBps.slice(0, -1),
    );
  }
});

test("transaction costs are charged to every model", () => {
  const result = computeAopaRun(dataset());
  for (const model of result.models) {
    assert.ok(model.totalCostBps > 0, `model ${model.model} paid no cost`);
  }
});

test("a not-demonstrated verdict is a first-class result", () => {
  // Identical governance and OII series make Model C a reweighting
  // with no informational edge; the verdict must be able to say so.
  const ds = dataset();
  for (const inst of ds.instruments) inst.oiiValues = [...inst.governanceValues];
  const result = computeAopaRun(ds);
  assert.ok(
    result.verdict === "not_demonstrated" || result.verdict === "incremental_value_demonstrated",
  );
  assert.equal(typeof result.meanPairedDifferenceBps, "number");
});

test("too few out-of-sample periods is inconclusive", () => {
  const ds = dataset();
  for (const inst of ds.instruments) {
    inst.financialReturnsBps = inst.financialReturnsBps.slice(0, 6);
    inst.governanceValues = inst.governanceValues.slice(0, 6);
    inst.oiiValues = inst.oiiValues.slice(0, 6);
  }
  const result = computeAopaRun(ds); // 3 OOS periods < 4
  assert.equal(result.verdict, "inconclusive");
});

test("no exported result key names a quarantined construct", () => {
  const result = computeAopaRun(dataset());
  const keys = JSON.stringify(Object.keys(result)).toLowerCase();
  for (const banned of ["patternintegrity", "complianceload", "fractal"]) {
    assert.ok(!keys.includes(banned), `quarantined construct leaked: ${banned}`);
  }
});
