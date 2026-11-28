// Aletheia ProofOS v19 — run both offline verifiers over the v2 conformance corpus.
// Usage: node scripts/run-v2-conformance.mjs [--dir evidence/v19/conformance]
// Writes evidence/v19/crypto-conformance-js.json, crypto-conformance-py.json
// and crypto-conformance.log. Exit 0 only if every vector's verdict matches
// its expected verdict in BOTH verifiers.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const dir = process.argv.includes("--dir") ? process.argv[process.argv.indexOf("--dir") + 1] : join(root, "evidence", "v19", "conformance");
// Results land next to the corpus being run (evidence/v19 for the default
// corpus, evidence/v20 for --dir evidence/v20/conformance, ...).
const outDir = process.argv.includes("--dir") ? join(dir, "..") : join(root, "evidence", "v19");
const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
const keysPath = join(dir, index.trustedKeys);

function runVerifier(kind, file) {
  if (kind === "js") {
    const r = spawnSync(process.execPath, [join(root, "verifier", "aletheia-verify.mjs"), file, "--trusted-keys", keysPath, "--json"], { encoding: "utf8" });
    try {
      return JSON.parse(r.stdout);
    } catch {
      return { valid: null, error: r.stdout + r.stderr, exit: r.status };
    }
  }
  const r = spawnSync("python3", ["-I", join(root, "verifier", "python", "aletheia_verify.py"), file, "--trusted-keys", keysPath, "--json"], { encoding: "utf8" });
  try {
    return JSON.parse(r.stdout);
  } catch {
    return { valid: null, error: r.stdout + r.stderr, exit: r.status };
  }
}

const results = { js: [], py: [] };
let mismatches = 0;
const lines = [];
for (const v of index.vectors) {
  const file = join(dir, v.file);
  for (const kind of ["js", "py"]) {
    const report = runVerifier(kind, file);
    const actual = report.valid === true ? "valid" : report.valid === false ? "invalid" : "error";
    const match = actual === v.expected;
    if (!match) mismatches += 1;
    const entry = { id: v.id, file: v.file, kind: v.kind, description: v.description, expected: v.expected, actual, match, errorCount: report.errorCount ?? null, checks: (report.checks ?? []).filter((c) => !c.ok).map((c) => `${c.id}: ${c.message}`) };
    results[kind].push(entry);
    lines.push(`${v.id} [${kind}] expected=${v.expected} actual=${actual} ${match ? "OK" : "MISMATCH"}`);
  }
}
const summary = {
  generatedAt: index.generatedAt,
  vectors: index.vectors.length,
  js: { pass: results.js.filter((r) => r.match).length, fail: results.js.filter((r) => !r.match).length },
  py: { pass: results.py.filter((r) => r.match).length, fail: results.py.filter((r) => !r.match).length },
  mismatches,
  agreement: results.js.every((r, i) => r.actual === results.py[i].actual),
};
writeFileSync(join(outDir, "crypto-conformance-js.json"), `${JSON.stringify({ summary, results: results.js }, null, 2)}\n`);
writeFileSync(join(outDir, "crypto-conformance-py.json"), `${JSON.stringify({ summary, results: results.py }, null, 2)}\n`);
writeFileSync(join(outDir, "crypto-conformance.log"), `${lines.join("\n")}\nJS ${summary.js.pass}/${index.vectors.length} match, Python ${summary.py.pass}/${index.vectors.length} match, cross-verifier agreement: ${summary.agreement}\n`);
console.log(JSON.stringify(summary, null, 2));
process.exit(mismatches === 0 && summary.agreement ? 0 : 1);
