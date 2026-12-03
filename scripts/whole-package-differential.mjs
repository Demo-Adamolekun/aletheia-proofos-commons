#!/usr/bin/env node
// Whole-package Node/Python differential run: BOTH independent verifiers over
// complete evidence packages — the flagship package and the CMS-timestamp v2
// package — under exactly five option sets, applying named mutations plus
// systematic single-value flips of every leaf. Any disagreement in verdict or
// in the sorted error/warning check-id sets is a failure.
//
// This ports the reference implementation's scripts/differential-check.mjs to
// this repository's package shape. It complements — does not replace —
// scripts/differential-check.mjs, which differentially checks the gate /
// canonicalization / scan PRIMITIVES only and disclaims whole-package
// checking in its header.
//
// The five option sets, and their mapping onto this repository's verifier
// options (core/verify-core.js verifyPackage options == the CLI flags of
// verifier/aletheia-verify.mjs and verifier/python/aletheia_verify.py):
//
//   { trustedKeys, failClosed: true }   --trusted-keys <file> --fail-closed
//   { trustedKeys }                     --trusted-keys <file>
//   { allowEmbeddedKeys: true }         --allow-embedded-keys
//   { trustedKeys, replay: false }      --trusted-keys <file> --no-replay
//   {}                                  (no trust anchor supplied)
//
// `trustedKeys` is the parsed trusted-keys document for the fixture in
// question (flagship: tests/fixtures/flagship/flagship-trusted-keys.json;
// CMS package: tests/fixtures/tsa/v2-package-cms-trusted-keys.json). The
// Python side receives the same option names through
// verifier/python/batch_verify.py, which maps them onto the Python
// verifier's keyword arguments.
//
// Result normalisation (the two verifiers' report shapes are the same in
// this repository, but the comparison is defined on the normalised form so
// it cannot silently drift): verdict is `valid`; the code sets are the
// sorted, de-duplicated check ids split by severity (error / warning).
//
// Leaf enumeration is generic over each package and excludes embeddedKeyset
// (the package's embedded trust material — the analogue of the reference
// tree's keys[] exclusion): trust material is resolved against the supplied
// anchor, it is not package content under test.
//
// Usage: node scripts/whole-package-differential.mjs [--max-flips-per-doc N]
// The full default run is intentionally exhaustive and slow (the Python
// verifier is pure-stdlib; its Ed25519 verification dominates). It is NOT
// part of `npm run validate`; run it via `npm run check:whole-package`.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifyPackage } from "../core/verify-core.js";
import { flipLeaf, leafPaths, namedMutations } from "../tests/fixtures/flagship/mutations.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const load = (p) => JSON.parse(readFileSync(`${ROOT}${p}`, "utf8"));

export const FIXTURES = [
  {
    name: "flagship-package.json",
    doc: () => load("tests/fixtures/flagship/flagship-package.json"),
    trustedKeys: () => load("tests/fixtures/flagship/flagship-trusted-keys.json"),
  },
  {
    name: "v2-package-cms.json",
    doc: () => load("tests/fixtures/tsa/v2-package-cms.json"),
    trustedKeys: () => load("tests/fixtures/tsa/v2-package-cms-trusted-keys.json"),
  },
];

export function optionSets(trustedKeys) {
  return [
    { trustedKeys, failClosed: true },
    { trustedKeys },
    { allowEmbeddedKeys: true },
    { trustedKeys, replay: false },
    {},
  ];
}

export function buildJobs({ maxFlipsPerDoc = Infinity } = {}) {
  const jobs = [];
  for (const fixture of FIXTURES) {
    const doc = fixture.doc();
    const trustedKeys = fixture.trustedKeys();
    const docs = [doc, ...namedMutations(doc).map(([, m]) => m)];
    const paths = leafPaths(doc).filter((p) => p[0] !== "embeddedKeyset");
    const step = Math.max(1, Math.ceil(paths.length / maxFlipsPerDoc));
    for (let i = 0; i < paths.length; i += step) {
      docs.push(flipLeaf(doc, paths[i], false));
      docs.push(flipLeaf(doc, paths[i], true));
    }
    for (const d of docs) {
      for (const opts of optionSets(trustedKeys)) jobs.push({ doc: d, opts });
    }
  }
  return jobs;
}

export function normalise(report) {
  const ids = (severity) => [...new Set(report.checks.filter((c) => c.severity === severity).map((c) => c.id))].sort();
  return { valid: report.valid, errors: ids("error"), warnings: ids("warning") };
}

export async function runNode(job) {
  return normalise(await verifyPackage(job.doc, job.opts));
}

function runPythonShard(jobs) {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", ["-I", `${ROOT}verifier/python/batch_verify.py`], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`python batch verifier exited ${code}: ${err.slice(-2000)}`));
      else resolve(out.trim() ? out.trim().split("\n").map((l) => JSON.parse(l)) : []);
    });
    child.stdin.write(jobs.map((j) => JSON.stringify(j)).join("\n") + "\n");
    child.stdin.end();
  });
}

/** Run the Python batch verifier over all jobs, sharded across processes. */
export async function runPython(jobs, shards = 4) {
  const chunks = Array.from({ length: shards }, () => []);
  jobs.forEach((j, i) => chunks[i % shards].push(j));
  const parts = await Promise.all(chunks.map((c) => runPythonShard(c)));
  const out = new Array(jobs.length);
  chunks.forEach((c, s) => c.forEach((_, k) => (out[k * shards + s] = parts[s][k])));
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = process.argv.indexOf("--max-flips-per-doc");
  const maxFlipsPerDoc = arg >= 0 ? Number(process.argv[arg + 1]) : Infinity;
  const jobs = buildJobs({ maxFlipsPerDoc });
  console.log(`whole-package differential: ${jobs.length} verification runs (Node + Python each)…`);
  const py = await runPython(jobs);
  let bad = 0;
  for (let i = 0; i < jobs.length; i += 1) {
    const n = await runNode(jobs[i]);
    if (JSON.stringify(n) !== JSON.stringify(py[i])) {
      bad += 1;
      if (bad <= 10) console.error("DISAGREE", JSON.stringify(jobs[i].opts, (k, v) => (k === "trustedKeys" ? "<trusted-keys>" : v)).slice(0, 120), "node:", JSON.stringify(n), "python:", JSON.stringify(py[i]));
    }
  }
  console.log(`whole-package differential: ${jobs.length} verification runs, ${bad} disagreements`);
  process.exit(bad ? 1 : 0);
}
