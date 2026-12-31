// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// aopa-programme-run.mjs — the recorded AOPA programme run
// (Milestone 15; specification docs/research/aopa/
// AOPA_PROGRAMME_RUN_SPEC.md, aopa-programme-run-spec/1).
//
// Generates the synthetic point-in-time dataset from the recorded
// seed (aopa-dataset-generator/1), runs the three-model
// walk-forward comparison (aopa-programme/1), cross-checks each
// model's total out-of-sample return against the naive reference
// recomputation within the recorded tolerance, and writes the run
// artefact under evidence/aopa-programme/. The artefact is a
// research record: synthetic data only, no live capital, no order
// path, validationStatus "unvalidated", and the verdict is
// whatever the pre-stated rule computes — favourable or not.
//
// Run after a build:
//   npm run build && node scripts/aopa-programme-run.mjs [--seed 20261230] [--out evidence/aopa-programme]
//
// Re-running with the recorded seed must reproduce the identical
// summaryHash; tests/unit/aopa-programme.test.ts enforces that
// against the committed artefact.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const seedArg = args.indexOf("--seed");
const seed = seedArg >= 0 ? Number(args[seedArg + 1]) : 20261230;
const outArg = args.indexOf("--out");
const outDir = outArg >= 0 ? args[outArg + 1] : join(root, "evidence", "aopa-programme");

const { generateAopaRunDataset, hashAopaRunDataset, AOPA_DATASET_PARAMETERS } = await import(
  join(root, "dist/src/server/domain/research/aopa-dataset.js")
);
const {
  runAopaProgramme,
  referenceAopaProgrammeTotals,
  AOPA_PROGRAMME_DEFAULT_PARAMETERS,
  AOPA_REFERENCE_TOLERANCE_BPS,
} = await import(join(root, "dist/src/server/domain/research/aopa-programme.js"));

const dataset = generateAopaRunDataset(seed);
const datasetHash = hashAopaRunDataset(dataset);
const parameters = { ...AOPA_PROGRAMME_DEFAULT_PARAMETERS };
const result = runAopaProgramme(dataset, parameters);
const referenceTotals = referenceAopaProgrammeTotals(dataset, parameters);

const referenceCheck = {
  toleranceBps: AOPA_REFERENCE_TOLERANCE_BPS,
  perModel: result.models.map((m) => {
    const referenceTotalBps = referenceTotals[m.model];
    const differenceBps = Math.abs(m.totalReturnBps - referenceTotalBps);
    return {
      model: m.model,
      engineTotalBps: m.totalReturnBps,
      referenceTotalBps,
      differenceBps,
      withinTolerance: differenceBps <= AOPA_REFERENCE_TOLERANCE_BPS,
    };
  }),
};
referenceCheck.withinTolerance = referenceCheck.perModel.every((row) => row.withinTolerance);

const artefact = {
  artefact: "aopa-programme-run/1",
  generatedBy: "scripts/aopa-programme-run.mjs",
  inputsManifest: {
    datasetId: dataset.datasetId,
    datasetHash,
    seed,
    generatorVersion: dataset.generatorVersion,
    generatorParameters: AOPA_DATASET_PARAMETERS,
    generatorParametersStatus: "illustrative_research_parameters",
    methodVersion: result.methodVersion,
    specVersion: result.specVersion,
    parameters,
    provenance:
      "Synthetic dataset generated in-repository by aopa-dataset-generator/1 from the recorded seed; no external data, no real security, issuer, or institution is identified.",
    validationStatus: "unvalidated",
  },
  result,
  referenceCheck,
};

mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, `run-seed-${seed}.json`);
writeFileSync(outPath, `${JSON.stringify(artefact, null, 2)}\n`);

console.log(`AOPA programme run (seed ${seed})`);
console.log(`  dataset: ${dataset.datasetId}  hash ${datasetHash}`);
console.log(`  out-of-sample periods: ${result.oosPeriods} across ${result.folds.length} walk-forward folds`);
for (const m of result.models) {
  console.log(
    `  model ${m.model}: total ${m.totalReturnBps} bps, volatility ${m.volatilityBps} bps, ` +
      `max drawdown ${m.maxDrawdownBps} bps, risk-adjusted ${m.riskAdjustedScaled}, costs ${m.totalCostBps} bps`,
  );
}
for (const d of result.pairedDifferences) {
  console.log(
    `  paired ${d.pair}: mean ${d.meanBps} bps, win share ${d.winSharePermille} permille, standard error ${d.standardErrorBps} bps`,
  );
}
console.log(`  verdict: ${result.verdict}`);
console.log(
  `  reference check: ${referenceCheck.withinTolerance ? "within" : "OUTSIDE"} tolerance ` +
    `(${AOPA_REFERENCE_TOLERANCE_BPS} bps); max difference ${Math.max(...referenceCheck.perModel.map((r) => r.differenceBps))} bps`,
);
console.log(`  summaryHash: ${result.summaryHash}`);
console.log(`  artefact written: ${outPath}`);
if (!referenceCheck.withinTolerance) {
  console.error("reference check failed: engine and reference totals diverge beyond tolerance");
  process.exit(1);
}
