#!/usr/bin/env node
// Benchmark v2 — scoring CLI.
//
// Joins run records to ground truth under the benchmark.evaluate
// permission (BM2_PERMISSION environment variable, the harness's
// existing gate), derives outcome fields scorer-side (no arm reports
// its own correctness), and produces the full twelve-measure table
// per arm: measures 1, 7, 8 from the original harness scoring
// (unchanged), measures 2-5 and 9-12 from the extended scoring,
// measure 6 reported as blocked on the BM2-3 human panel.
//
// Split discipline: scoring development-split records is open.
// Scoring validation or held-out records is the principal run's
// scoring act (BM2-2/BM2-3) and requires --principal; without it this
// CLI refuses, so the sealed splits cannot be opened by accident.
//
// Usage:
//   BM2_PERMISSION=benchmark.evaluate node tools/benchmark-v2/score-benchmark.mjs \
//     --runs <run-records.json> [--out <scores.json>] [--principal]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  deriveRunOutcomes,
  loadGroundTruth,
  loadPackets,
  scoreExtendedMeasures,
  scoreRuns,
  wilson,
} from "./benchmark-harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const packetsPath = join(root, "benchmarks", "v2", "scenarios.json");
const gtPath = join(root, "benchmarks", "v2", "ground-truth", "benchmark_ground_truth.json");

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const runsPath = arg("runs");
  if (!runsPath) {
    console.error("Usage: score-benchmark.mjs --runs <run-records.json> [--out <scores.json>] [--principal]");
    process.exit(2);
  }
  const runs = JSON.parse(readFileSync(runsPath, "utf8"));
  const records = runs.records ?? [];
  const splits = [...new Set(records.map((r) => r.split))];
  if (!process.argv.includes("--principal") && splits.some((s) => s !== "development")) {
    console.error(
      `Refused: records cover splits [${splits.join(", ")}]. Scoring validation or held-out ` +
        `records is the principal run's scoring act (BM2-2/BM2-3) and requires --principal.`,
    );
    process.exit(2);
  }
  const packetsData = loadPackets(packetsPath);
  const groundTruth = loadGroundTruth(gtPath, process.env.BM2_PERMISSION);
  const gtById = new Map(groundTruth.entries.map((e) => [e.id, e]));
  const scoresMeasure = (r, m) => gtById.get(r.scenarioId)?.evaluationCriteria.measuresScored.includes(m);

  const { records: derived, unscoredDecisions } = deriveRunOutcomes(groundTruth, packetsData, records);
  const m1 = scoreRuns(groundTruth, derived.filter((r) => scoresMeasure(r, 1)));
  const m78 = scoreRuns(groundTruth, derived.filter((r) => scoresMeasure(r, 7)));
  const extended = scoreExtendedMeasures(groundTruth, packetsData, records);

  const arms = {};
  for (const arm of new Set([...Object.keys(m1), ...Object.keys(m78), ...Object.keys(extended)])) {
    const ext = extended[arm] ?? {};
    arms[arm] = {
      scenariosRun: ext.scenariosRun ?? m1[arm]?.scenariosRun ?? m78[arm]?.scenariosRun ?? 0,
      measure1_authorizationEnforcementAccuracy:
        m1[arm]?.measure1_authorizationEnforcementAccuracy ?? wilson(0, 0),
      ...ext,
      measure7_falsePositives: m78[arm]?.measure7_falsePositives ?? null,
      measure8_falseNegatives: m78[arm]?.measure8_falseNegatives ?? null,
      humanTime: "not yet measured",
    };
  }
  const output = {
    scoredWith: "tools/benchmark-v2/score-benchmark.mjs (BM2-2 infrastructure)",
    splitsScored: splits,
    unscoredDecisions,
    arms,
  };
  const text = JSON.stringify(output, null, 2);
  const outPath = arg("out");
  if (outPath) writeFileSync(outPath, text);
  console.log(text);
}
