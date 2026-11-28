// v21 testing slice — server/shared coverage with BOTH tools.
//
// Runs the full compiled test suite under Node's built-in coverage and
// under c8, restricted to shipped code (dist/core/** + dist/src/**), and
// writes both logs plus a comparison summary to evidence/v21/.
//
// Usage (from the repo root, in the isolated copy):
//   ALETHEIA_TEST_POSTGRES_URL=postgresql://... node scripts/coverage-server.mjs
//
// Targets (v21 prompt §6): server/shared >= 90% line AND >= 80% branch
// under BOTH tools. Exits 1 when either tool is below target — the lower
// number is reported, never hidden.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "evidence", "v21");
mkdirSync(outDir, { recursive: true });

const TEST_GLOB = "dist/tests/**/*.test.js";
const COMMON = ["--disable-warning=ExperimentalWarning", "--test", "--test-concurrency=1", "--test-timeout=180000"];

function run(label, cmd, args, logFile) {
  console.log(`[coverage] ${label}: ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
  const text = `$ ${cmd} ${args.join(" ")}\nexit=${res.status}\n\n${res.stdout ?? ""}\n${res.stderr ?? ""}`;
  writeFileSync(join(outDir, logFile), text);
  console.log(`[coverage] ${label} exit=${res.status} -> evidence/v21/${logFile}`);
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

// 1. Node built-in coverage (dist-only includes).
const node = run(
  "node-coverage",
  process.execPath,
  [...COMMON, "--experimental-test-coverage", "--test-coverage-include=dist/core/**", "--test-coverage-include=dist/src/**", TEST_GLOB],
  "coverage-node.log",
);

// 2. c8 (same includes; --all=false so unloaded files are not counted).
const c8Bin = join("/tmp", "v21-c8", "node_modules", ".bin", "c8");
const c8 = run(
  "c8",
  c8Bin,
  ["--include", "dist/core/**", "--include", "dist/src/**", "--all=false", "--reporter=text", "--reporter=json", "--reports-dir", "evidence/v21/c8-final",
   process.execPath, ...COMMON, TEST_GLOB],
  "coverage-c8.log",
);

function parseNodeSummary(text) {
  // Node prints a table ending with an "all files" row:
  // # all files | line% | branch% | funcs% |
  const m = text.match(/all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|/);
  return m ? { line: Number(m[1]), branch: Number(m[2]), funcs: Number(m[3]) } : null;
}

function parseC8Summary(text) {
  // c8 text reporter: "All files | line% | branch% | funcs% | ..."
  const m = text.match(/All files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|/);
  return m ? { line: Number(m[1]), branch: Number(m[2]), funcs: Number(m[3]) } : null;
}

const nodeSummary = parseNodeSummary(node.stdout + node.stderr);
const c8Summary = parseC8Summary(c8.stdout + c8.stderr);

const lines = [
  "# v21 server/shared coverage — both tools",
  "",
  `Node exit=${node.status}  c8 exit=${c8.status}`,
  "",
  "| tool | line % | branch % | funcs % |",
  "|------|--------|----------|---------|",
  `| node | ${nodeSummary?.line ?? "?"} | ${nodeSummary?.branch ?? "?"} | ${nodeSummary?.funcs ?? "?"} |`,
  `| c8   | ${c8Summary?.line ?? "?"} | ${c8Summary?.branch ?? "?"} | ${c8Summary?.funcs ?? "?"} |`,
  "",
  "Targets: line >= 90, branch >= 80 under BOTH tools.",
  "",
];
const ok =
  nodeSummary && c8Summary &&
  nodeSummary.line >= 90 && nodeSummary.branch >= 80 &&
  c8Summary.line >= 90 && c8Summary.branch >= 80;
lines.push(ok ? "RESULT: PASS — both tools meet both targets." : "RESULT: FAIL — at least one tool is below target (see table above).");
writeFileSync(join(outDir, "coverage-summary.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
process.exit(ok ? 0 : 1);
