#!/usr/bin/env node
// Benchmark v2 — run-record producer for the automated arms.
//
// Executes scenarios against the system under test locally and writes
// run records in the harness's expected shape (plus the extended
// fields the extended scorer consumes). Records deliberately do NOT
// carry `correct`, `supported`, or `missedFindings`: those are
// derived by the scorer under the benchmark.evaluate join (spec
// section 2.1). An arm that could see its own correctness would be
// reading the labels.
//
// Split discipline (spec section 2, and the Phase 7 stage-2 brief):
// this infrastructure runs the DEVELOPMENT split only. Validation
// and held-out runs are the principal run (BM2-2) — separately
// founder-gated, pre-registered in docs/benchmarks/
// BENCHMARK-V2-RUN-PROTOCOL.md — and this runner refuses them rather
// than making them a flag away.
//
// Usage:
//   node tools/benchmark-v2/runner.mjs --arms B2,B4,B5 --out <dir>
//     [--scenarios BM2-EI-01,BM2-CP-01] [--split development]
//     [--kind smoke|development-run]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as armB2 from "./arms/arm-b2.mjs";
import * as armB4 from "./arms/arm-b4.mjs";
import * as armB5 from "./arms/arm-b5.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const runInputsDir = join(root, "benchmarks", "v2", "run-inputs");

const DRIVERS = { B2: armB2, B4: armB4, B5: armB5 };
export const RUNNER_VERSION = "bm2-runner/1";

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

export function loadRunInputs(split, scenarioIds = null) {
  const hashRecord = JSON.parse(readFileSync(join(runInputsDir, "HASH-RECORD.json"), "utf8"));
  const inputs = [];
  for (const name of Object.keys(hashRecord.files)) {
    const input = JSON.parse(readFileSync(join(runInputsDir, name), "utf8"));
    if (input.split !== split) continue;
    if (scenarioIds && !scenarioIds.includes(input.scenarioId)) continue;
    inputs.push(input);
  }
  inputs.sort((a, b) => a.scenarioId.localeCompare(b.scenarioId));
  return { inputs, hashRecord };
}

export function runArms({ arms, inputs }) {
  const records = [];
  for (const arm of arms) {
    const driver = DRIVERS[arm];
    if (!driver) throw new Error(`No automated driver for arm ${arm} (B0/B1/B3 are operator-executed; see arms/README.md)`);
    for (const input of inputs) {
      const started = performance.now();
      const out = driver.runScenario(input);
      const wallClockMs = performance.now() - started;
      records.push({
        scenarioId: input.scenarioId,
        arm,
        split: input.split,
        category: input.category,
        authorizationDecisions: out.authorizationDecisions,
        findings: out.findings,
        proceduralSteps: out.proceduralSteps,
        matterDisposition: out.matterDisposition,
        decisionRecord: out.decisionRecord,
        verification: out.verification,
        verificationNote:
          "No evidence package produced: the core-level platform drivers do not exercise the server evidence-export workflow (run protocol section 5). Recorded absent, not zero.",
        gateTrace: out.gateTrace,
        phaseTimingsMs: out.phaseTimingsMs,
        wallClockMs,
        aiUnits: null,
        humanTime: "not yet measured",
      });
    }
  }
  return records;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const split = arg("split", "development");
  if (split !== "development") {
    console.error(
      `Refused: this infrastructure runs the development split only. ` +
        `A ${split} run is the principal run (BM2-2), separately founder-gated and ` +
        `pre-registered in docs/benchmarks/BENCHMARK-V2-RUN-PROTOCOL.md.`,
    );
    process.exit(2);
  }
  const arms = (arg("arms", "B2,B4,B5") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const outDir = arg("out");
  if (!outDir) {
    console.error("Usage: runner.mjs --arms B2,B4,B5 --out <dir> [--scenarios id,id] [--kind smoke|development-run]");
    process.exit(2);
  }
  // The run inputs must reproduce their hash record before anything runs.
  execFileSync(process.execPath, [join(here, "transduce.mjs"), "--check"], { stdio: "inherit" });
  const scenarioIds = (arg("scenarios") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const { inputs, hashRecord } = loadRunInputs(split, scenarioIds.length ? scenarioIds : null);
  if (!inputs.length) {
    console.error("No run inputs matched.");
    process.exit(1);
  }
  const records = runArms({ arms, inputs });
  const buildCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const manifest = {
    runKind: arg("kind", "development-run"),
    note:
      "Pipeline execution record. A run on the development split is infrastructure " +
      "evidence, not a benchmark result; the benchmark's reported result is the " +
      "principal run over validation + held-out under BM2-2 (spec section 2).",
    runnerVersion: RUNNER_VERSION,
    buildCommit,
    split,
    arms,
    scenarioIds: inputs.map((i) => i.scenarioId),
    transductionAggregateSha256: hashRecord.aggregateSha256,
    startedAt: new Date().toISOString(),
    recordCount: records.length,
  };
  const out = resolve(outDir);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "run-records.json"), JSON.stringify({ records }, null, 2));
  writeFileSync(join(out, "run-manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`Ran ${arms.join(", ")} over ${inputs.length} ${split} scenarios -> ${records.length} run records in ${out}`);
  if (!existsSync(join(out, "run-records.json"))) process.exit(1);
}
