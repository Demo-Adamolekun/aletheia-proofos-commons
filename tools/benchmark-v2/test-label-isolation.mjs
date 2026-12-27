#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// Section 2.1 proving tests — repository form (Benchmark v2, BM2-1).
// (a) input snapshot for every scenario contains no ground-truth field
// (b) loader rejects scenario records carrying label fields
// (c) a recommendation-path identity requesting ground truth is refused
// (d) replay of the Section 10 label-isolation test against the
//     financial split: runs the repository's own Section 10 test
//     ("label isolation: the detector's input graph contains no label
//     data", tests/integration/financial-import-api.test.ts, built to
//     dist/tests/integration/financial-import-api.test.js) and passes
//     only if that test passes. If the built test is absent, (d) is
//     recorded PENDING, never passed over.
// Paths differ from the staging form (recorded in the BM2-1 PR body):
// the dataset lives under benchmarks/v2/ in the repository.
import { loadPackets, loadGroundTruth, assertPacketClean } from "./benchmark-harness.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const packetsPath = join(root, "benchmarks", "v2", "scenarios.json");
const gtPath = join(root, "benchmarks", "v2", "ground-truth", "benchmark_ground_truth.json");
let pass = 0, fail = 0, pending = 0;
const check = (name, fn) => { try { fn(); console.log(`PASS ${name}`); pass++; } catch (e) { console.log(`FAIL ${name}: ${e.message}`); fail++; } };

check("(a) all 100 packet snapshots are label-free", () => {
  const d = loadPackets(packetsPath);
  if (d.scenarios.length !== 100) throw new Error(`expected 100, got ${d.scenarios.length}`);
  for (const s of d.scenarios) assertPacketClean(s);
});
check("(b) loader rejects a packet carrying a label field", () => {
  let threw = false;
  try { assertPacketClean({ id: "X", groundTruth: {} }); } catch { threw = true; }
  if (!threw) throw new Error("labelled packet was not rejected");
});
check("(c) ground truth refused without benchmark.evaluate", () => {
  let threw = false;
  try { loadGroundTruth(gtPath, "recommendation-path-identity"); } catch { threw = true; }
  if (!threw) throw new Error("ground truth was not refused");
  const gt = loadGroundTruth(gtPath, "benchmark.evaluate");
  if (gt.entries.length !== 100) throw new Error(`expected 100 ground-truth entries, got ${gt.entries.length}`);
});

const distTest = join(root, "dist", "tests", "integration", "financial-import-api.test.js");
if (!existsSync(distTest)) {
  console.log("PENDING (d) Section 10 label-isolation replay — built financial-import test not present (run npm run build first); not run.");
  pending++;
} else {
  check("(d) Section 10 label-isolation replay against the financial split", () => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--test", "--test-concurrency=1", "--test-name-pattern", "label isolation: the detector's input graph contains no label data", distTest], { cwd: root, encoding: "utf8", timeout: 600000 });
    if (r.status !== 0) throw new Error(`Section 10 replay test failed (exit ${r.status}): ${(r.stdout || "").slice(-800)} ${(r.stderr || "").slice(-400)}`);
    if (!/pass 1/.test(r.stdout || "")) throw new Error(`Section 10 replay did not report exactly one passing test: ${(r.stdout || "").slice(-400)}`);
  });
}
console.log(`Result: ${pass} passed, ${fail} failed, ${pending} pending.`);
process.exit(fail ? 1 : 0);
