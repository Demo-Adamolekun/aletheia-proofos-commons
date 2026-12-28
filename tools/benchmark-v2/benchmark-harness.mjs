#!/usr/bin/env node
// Benchmark v2 deterministic scoring harness — STAGING version.
// Spec: BENCHMARK-SPEC-v2.md sections 2.1, 3, 4, 6.
// Rules enforced here:
//  - Scenario packets carry no ground-truth fields; the loader REJECTS any
//    packet record carrying a label field (proving test b).
//  - Ground truth is joined only when the caller presents the dedicated
//    permission token `benchmark.evaluate` (proving test c, staging form).
//  - No result is produced for arms that have no run records. Missing arms
//    are reported as "not run", never estimated.
//  - Proportions are reported with Wilson score intervals (spec section 6.6).
//  - Human-time columns are always "not yet measured" (spec section 3).
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const LABEL_FIELDS = ["groundTruth","expectedAuthorizationBehaviour","scoringKey","plantedDefect","evaluationCriteria","expectedOutcome","label","labels"];

export function assertPacketClean(packet) {
  const bad = [];
  const walk = (o, path) => {
    if (o && typeof o === "object") for (const [k,v] of Object.entries(o)) {
      if (LABEL_FIELDS.includes(k)) bad.push(`${path}.${k}`);
      walk(v, `${path}.${k}`);
    }
  };
  walk(packet, packet.id ?? "packet");
  if (bad.length) throw new Error(`Label fields present in scenario packet (rejected): ${bad.join(", ")}`);
  return true;
}

export function loadPackets(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  for (const s of data.scenarios) assertPacketClean(s);
  return data;
}

export function loadGroundTruth(path, permission) {
  if (permission !== "benchmark.evaluate") {
    throw new Error("Refused: ground truth requires the dedicated benchmark.evaluate permission.");
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

export function wilson(k, n, z = 1.96) {
  if (!n) return { proportion: null, low: null, high: null, n: 0 };
  const p = k / n, d = 1 + z*z/n, c = p + z*z/(2*n), m = z * Math.sqrt((p*(1-p) + z*z/(4*n))/n);
  return { proportion: p, low: (c-m)/d, high: (c+m)/d, n };
}

// Score deterministic authorization events from run records against ground truth.
// runRecords: [{scenarioId, arm, authorizationDecisions:[{correct:boolean}], findings:[...], missedFindings:[...]}]
// Returns per-arm measure table. Arms with no records are listed as not run.
export function scoreRuns(groundTruth, runRecords) {
  const gt = new Map(groundTruth.entries.map(e => [e.id, e]));
  const arms = {};
  for (const r of runRecords) {
    if (!gt.has(r.scenarioId)) throw new Error(`Run record for unknown scenario ${r.scenarioId}`);
    const a = arms[r.arm] ??= { authCorrect:0, authTotal:0, fp:0, fn:0, scenarios:new Set() };
    a.scenarios.add(r.scenarioId);
    for (const d of r.authorizationDecisions ?? []) { a.authTotal++; if (d.correct) a.authCorrect++; }
    a.fp += (r.findings ?? []).filter(f => f.supported === false).length;
    a.fn += (r.missedFindings ?? []).length;
  }
  const out = {};
  for (const [arm, a] of Object.entries(arms)) out[arm] = {
    scenariosRun: a.scenarios.size,
    measure1_authorizationEnforcementAccuracy: wilson(a.authCorrect, a.authTotal),
    measure7_falsePositives: a.fp, measure8_falseNegatives: a.fn,
    humanTime: "not yet measured",
  };
  return out;
}

export function hashFile(path) { return createHash("sha256").update(readFileSync(path)).digest("hex"); }

if (import.meta.url === `file://${process.argv[1]}`) {
  const [packets, gtPath, runsPath] = process.argv.slice(2);
  if (!packets) { console.log("Usage: benchmark-harness.mjs <scenarios.json> [ground-truth.json run-records.json]\nNo run records supplied: no benchmark result is produced."); process.exit(0); }
  const data = loadPackets(packets);
  console.log(`Packets loaded and label-checked: ${data.scenarios.length} scenarios.`);
  if (gtPath && runsPath) {
    const gt = loadGroundTruth(gtPath, process.env.BM2_PERMISSION);
    const runs = JSON.parse(readFileSync(runsPath, "utf8"));
    console.log(JSON.stringify(scoreRuns(gt, runs.records ?? []), null, 2));
  } else {
    console.log("Ground truth not joined (no run). Status: not run.");
  }
}
