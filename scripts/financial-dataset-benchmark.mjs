// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// financial-dataset-benchmark.mjs — the Section 12 performance hook
// for the Section 10 workflow (spec §7.1): generate the evaluation
// dataset (10,000 records), import it, run full AOCA detection,
// scan the full transaction table, and run the evaluation harness,
// reporting wall-clock per phase and total, with the reference
// hardware recorded. The pass bar is the detection + scan total
// under 30 seconds on the recorded hardware; the measured number is
// reported either way — the criterion is never weakened to fit.
//
// Run after a build:  npm run build && node scripts/financial-dataset-benchmark.mjs [--seed 1] [--out evidence/financial-benchmark]
//
// The store is the test-only SQLite store (the same store the suite
// runs on); the phases exercise the production domain code paths.

import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const seedArg = args.indexOf("--seed");
const seed = seedArg >= 0 ? Number(args[seedArg + 1]) : 1;
const outArg = args.indexOf("--out");
const outDir = outArg >= 0 ? join(root, args[outArg + 1]) : join(root, "evidence", "financial-benchmark");

const { Database, migrate } = await import(join(root, "dist", "src", "server", "db", "database.js"));
const { SqliteStore } = await import(join(root, "dist", "src", "server", "db", "store.js"));
const { generateFinancialDataset } = await import(join(root, "dist", "src", "server", "domain", "financial-dataset.js"));
const { importFinancialDataset } = await import(join(root, "dist", "src", "server", "domain", "financial-import.js"));
const { runAocaDetection } = await import(join(root, "dist", "src", "server", "domain", "aoca.js"));
const { evaluateFinancialDataset } = await import(join(root, "dist", "src", "server", "domain", "financial-evaluation.js"));

const nowIso = "2026-07-02T00:00:00.000Z";
const db = new Database(":memory:");
migrate(db, join(root, "migrations"), nowIso);

const store = new SqliteStore(db);
const tenantId = "benchmark";

const phases = {};
const phase = async (name, fn) => {
  const start = performance.now();
  const result = await fn();
  phases[name] = Math.round(performance.now() - start);
  return result;
};

const dataset = await phase("generate", async () => generateFinancialDataset({ split: "evaluation", seed }));
const imported = await phase("import", async () =>
  importFinancialDataset(store, { tenantId, createdBy: "benchmark", nowIso, dataset, matterId: null }),
);
const run = await phase("detection", async () => runAocaDetection(store, { tenantId, createdBy: "benchmark", nowIso }));
const scanned = await phase("tableScan", async () => {
  const rows = await store.all("SELECT id FROM financial_transactions WHERE tenant_id = ? AND dataset_id = ?", tenantId, imported.dataset.id);
  return rows.length;
});
const evaluation = await phase("evaluation", async () =>
  evaluateFinancialDataset(store, { tenantId, datasetId: imported.dataset.id, nowIso }),
);

const detectionPlusScanMs = phases.detection + phases.tableScan;
const results = {
  benchmark: "aletheia.financial-dataset-benchmark/v1",
  seed,
  split: "evaluation",
  recordCount: dataset.transactions.length,
  datasetHash: dataset.manifest.datasetHash,
  governedTransactions: dataset.manifest.governedCount,
  phasesMs: phases,
  detectionPlusScanMs,
  criterion: { name: "detection + table scan of 10,000 records < 30s", limitMs: 30000, passed: detectionPlusScanMs < 30000 },
  detections: run.detections.length,
  classifications: run.classifications.length,
  scannedRows: scanned,
  evaluation: {
    precision: evaluation.overall.precision,
    recall: evaluation.overall.recall,
    falsePositiveRate: evaluation.overall.falsePositiveRate,
    completenessRecall: evaluation.completeness.recall,
    recurrence: evaluation.recurrence,
    perClass: evaluation.perClass,
  },
  hardware: {
    cpu: cpus()[0]?.model ?? "unknown",
    cpuCount: cpus().length,
    totalMemoryGiB: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
    platform: `${platform()} ${release()}`,
    node: process.version,
  },
  recordedAt: new Date().toISOString(),
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results, null, 2));
await store.close();
