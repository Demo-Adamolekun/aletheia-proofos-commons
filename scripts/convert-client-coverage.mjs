// Convert the raw V8 JS coverage collected by the v21 e2e runs into
// per-file TypeScript line coverage for the React client.
//
// Inputs (Chromium only):
//   1. evidence/v21/client-js-coverage.json — the main workflow
//      (tests/e2e/workflow.e2e.mjs, ALETHEIA_E2E_JS_COVERAGE=1).
//   2. evidence/v21/client-js-coverage-extra.json — the pages the workflow
//      does not visit: Security and password reset
//      (tests/e2e/v21-client-coverage.e2e.mjs, same flags).
//
// Prerequisites (see evidence/v21/testing-coverage.log): build a NON-minified
// client bundle WITH a sourcemap and swap it into dist/web/assets/app.js
// (+ app.js.map) for the e2e runs only, then rebuild afterwards to restore
// the shipped bundle:
//   npx esbuild web/src/main.tsx --bundle --format=esm --target=es2022 \
//     --jsx=automatic --define:process.env.NODE_ENV='"production"' \
//     --loader:.js=jsx --sourcemap=external --outfile=/tmp/client-cov/app.js
//
//   node scripts/convert-client-coverage.mjs
//
// The script merges the /assets/app.js coverage entries from both inputs,
// converts via the sourcemap (v8-to-istanbul 9.3.0, a devDependency), and writes
// a per-file summary to evidence/v21/client-coverage-summary.json.
// Exit 0 only when the web/src line coverage is >= 80% (the client target);
// the overall figure (including node_modules) is reported alongside it
// because the v20 summary mixed the two.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
// v8-to-istanbul 9.3.0 (devDependency): the package main is a
// factory function; there is no lib/index.js.
const V8ToIstanbul = require("v8-to-istanbul");

const INPUTS = [
  join(root, "evidence", "v21", "client-js-coverage.json"),
  join(root, "evidence", "v21", "client-js-coverage-extra.json"),
];
const BUNDLE = join(root, "dist", "web", "assets", "app.js");
const OUT = join(root, "evidence", "v21", "client-coverage-summary.json");

const entries = [];
for (const input of INPUTS) {
  if (!existsSync(input)) {
    console.log(`note: ${input} not present, skipped`);
    continue;
  }
  const raw = JSON.parse(readFileSync(input, "utf8"));
  entries.push(...raw.filter((e) => typeof e.url === "string" && e.url.endsWith("/assets/app.js")));
}
if (entries.length === 0) throw new Error(`no /assets/app.js entry in ${INPUTS.join(" or ")}`);
// Merge ranges from every page's coverage of the same bundle.
const byFn = new Map();
for (const entry of entries) {
  for (const fn of entry.functions ?? []) {
    const key = `${fn.functionName}\u0000${fn.ranges.map((r) => `${r.startOffset}-${r.endOffset}`).join(",")}`;
    if (!byFn.has(key)) byFn.set(key, { ...fn, ranges: fn.ranges.map((r) => ({ ...r })) });
    else {
      const acc = byFn.get(key);
      for (let i = 0; i < fn.ranges.length; i += 1) acc.ranges[i].count += fn.ranges[i].count;
    }
  }
}
const merged = { url: entries[0].url, scriptId: "0", source: "", functions: [...byFn.values()] };

// v8-to-istanbul 9.3.0 wants the PARSED sourcemap JSON here, not a path:
// load() reads rawSourceMap.sourcemap.sources directly. (The bundle has no
// sourceMappingURL comment, so auto-discovery from the bundle would not work
// either.) The map embeds sourcesContent, so no source file is read from disk.
const mapJson = JSON.parse(readFileSync(`${BUNDLE}.map`, "utf8"));
const converter = V8ToIstanbul(BUNDLE, 0, { sourceMap: { sourcemap: mapJson } });
await converter.load();
converter.applyCoverage(merged.functions);
const istanbul = converter.toIstanbul();

let totalLines = 0;
let coveredLines = 0;
let webTotal = 0;
let webCovered = 0;
const files = [];
for (const [file, data] of Object.entries(istanbul)) {
  const statements = data.s ?? {};
  const total = Object.keys(statements).length;
  const covered = Object.values(statements).filter((c) => c > 0).length;
  // v8-to-istanbul maps statements to source lines via the sourcemap; the
  // per-file line count here is the statement count on the mapped source.
  totalLines += total;
  coveredLines += covered;
  const rel = file.replace(`${root}/`, "");
  // Sourcemap paths are absolute (dist/home/.../web/src/...), so match the
  // web/src segment rather than a relative prefix — and also match paths
  // that start with web/src/ (relative, as v8-to-istanbul reports them
  // here). The old check tested only the absolute form, so on relative
  // paths NO file counted as web/src and the summary's webSrc* fields
  // were always 0/0 even though the per-file rows summed to 87.2% line.
  if (rel.startsWith("web/src/") || rel.includes("/web/src/")) {
    webTotal += total;
    webCovered += covered;
  }
  files.push({ file: rel, statements: total, covered, pct: total ? Math.round((covered / total) * 1000) / 10 : 100 });
}
files.sort((a, b) => a.pct - b.pct);
const pct = totalLines ? Math.round((coveredLines / totalLines) * 1000) / 10 : 0;
const webPct = webTotal ? Math.round((webCovered / webTotal) * 1000) / 10 : 0;
const summary = {
  generatedAt: new Date().toISOString(),
  bundle: "dist/web/assets/app.js (non-minified coverage build)",
  inputs: INPUTS.filter((i) => existsSync(i)).map((i) => i.replace(`${root}/`, "")),
  totalStatements: totalLines,
  coveredStatements: coveredLines,
  linePct: pct,
  webSrcStatements: webTotal,
  webSrcCovered: webCovered,
  webSrcLinePct: webPct,
  files,
};
writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`client line coverage: ${coveredLines}/${totalLines} = ${pct}% (overall, incl. node_modules)`);
console.log(`client line coverage: ${webCovered}/${webTotal} = ${webPct}% (web/src only)`);
for (const f of files) console.log(`  ${f.pct}% ${f.file} (${f.covered}/${f.statements})`);
process.exit(webPct >= 80 ? 0 : 1);
