// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// eval-gate.mjs — CB-03 Evaluation-as-CI Gate runner.
//
// Reads the versioned gate configuration (default eval-gates/gates.json,
// schema eval-gates/1.0), runs every suite it declares, and compares each
// suite's exit code against the threshold declared for it in that file
// (FR-1). The suites execute the same artefacts that run in production
// verification — the standalone verifiers, the conformance runner, the
// differential check, the model checks, the Python verifier tests — this
// runner invokes them and reimplements nothing (FR-2). Thresholds live
// only in the config file; changing one requires its own PR stating the
// reason, never an edit inside a feature PR (FR-3).
//
// Results are written as a JSON artefact (default eval-gate-results.json)
// with a sha256 manifest block covering the config file and every suite's
// captured output log (default eval-gate-output/<suite-id>.log), for
// upload as a PR artefact (FR-4). The manifest block is the interim
// format; alignment to CB-01's evidence-pack/1.0 manifest is the CB-03
// follow-on PR once that schema lands.
//
// Exit codes: 0 every suite met its threshold; 1 at least one suite
// crossed its threshold (merge is blocked); 2 config or usage error
// (fails closed). Stdlib-only: no npm ci or build is required.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");

function argValue(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const configPath = join(root, argValue("--config", "eval-gates/gates.json"));
const outPath = join(root, argValue("--out", "eval-gate-results.json"));
const outputDir = join(root, argValue("--output-dir", "eval-gate-output"));

function failConfig(message) {
  console.error(`eval-gate: config error: ${message}`);
  process.exit(2);
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

let configRaw;
try {
  configRaw = readFileSync(configPath);
} catch (e) {
  failConfig(`cannot read ${relative(root, configPath)}: ${e.message}`);
}
let config;
try {
  config = JSON.parse(configRaw.toString("utf8"));
} catch (e) {
  failConfig(`cannot parse ${relative(root, configPath)}: ${e.message}`);
}
if (config.schema !== "eval-gates/1.0") failConfig(`schema must be "eval-gates/1.0", got ${JSON.stringify(config.schema)}`);
if (!Array.isArray(config.suites) || config.suites.length === 0) failConfig("suites must be a non-empty array");
const seen = new Set();
for (const suite of config.suites) {
  if (typeof suite.id !== "string" || suite.id.length === 0) failConfig("every suite needs a non-empty string id");
  if (seen.has(suite.id)) failConfig(`duplicate suite id ${suite.id}`);
  seen.add(suite.id);
  if (!Array.isArray(suite.command) || suite.command.length === 0 || suite.command.some((c) => typeof c !== "string"))
    failConfig(`suite ${suite.id}: command must be a non-empty array of strings`);
  if (!suite.threshold || !Number.isInteger(suite.threshold.exitCode))
    failConfig(`suite ${suite.id}: threshold.exitCode must be an integer`);
}

mkdirSync(outputDir, { recursive: true });

const suiteResults = [];
const manifestFiles = [{ path: relative(root, configPath).split("\\").join("/"), sha256: sha256(configRaw) }];
let overall = "pass";

for (const suite of config.suites) {
  const started = Date.now();
  const r = spawnSync(suite.command[0], suite.command.slice(1), {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const durationMs = Date.now() - started;
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const logPath = join(outputDir, `${suite.id}.log`);
  writeFileSync(logPath, output);
  const actualExitCode = r.error ? null : r.status;
  const outcome = actualExitCode === suite.threshold.exitCode ? "pass" : "fail";
  if (outcome !== "pass") overall = "fail";
  suiteResults.push({
    id: suite.id,
    command: suite.command,
    expectedExitCode: suite.threshold.exitCode,
    actualExitCode,
    outcome,
    durationMs,
    outputFile: relative(root, logPath).split("\\").join("/"),
    outputSha256: sha256(Buffer.from(output, "utf8")),
    ...(r.error ? { spawnError: String(r.error) } : {}),
  });
  manifestFiles.push({ path: relative(root, logPath).split("\\").join("/"), sha256: sha256(Buffer.from(output, "utf8")) });
  console.log(
    `${outcome === "pass" ? "PASS" : "FAIL"} ${suite.id}: exit ${actualExitCode} (threshold ${suite.threshold.exitCode}) in ${durationMs} ms`,
  );
}

const results = {
  schema: "eval-gate-results/1.0",
  generatedAt: new Date().toISOString(),
  config: {
    path: relative(root, configPath).split("\\").join("/"),
    schema: config.schema,
    version: config.version ?? null,
    sha256: sha256(configRaw),
  },
  suites: suiteResults,
  overall,
  manifest: { algorithm: "sha256", files: manifestFiles },
};
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`);
console.log(`eval-gate: ${overall.toUpperCase()} — results written to ${relative(root, outPath)}`);
process.exit(overall === "pass" ? 0 : 1);
