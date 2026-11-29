// Branch-aware client coverage converter (v21 client-coverage follow-up).
//
// Same method as scripts/convert-client-coverage.mjs (V8 JS coverage from
// Chromium e2e runs -> v8-to-istanbul 9.3.0 -> per-file istanbul), but counts
// BRANCHES as well as statements, because the client target is >=80% branch
// on web/src. Line figures must match convert-client-coverage.mjs exactly
// (same merge, same inputs) — branch figures are the new measurement.
//
// Usage (from the repo root):
//   node scripts/convert-client-coverage-branch.mjs \
//     evidence/v21/client-js-coverage.json \
//     evidence/v21/client-js-coverage-extra.json \
//     [evidence/v21/client-js-coverage-matter.json ...] \
//     --out evidence/v21/client-coverage-branch-summary.json
//
// v8-to-istanbul is a devDependency (resolved from this repo's
// node_modules). The bundle must be the NON-minified coverage
// build with its sourcemap at dist/web/assets/app.js(+.map) at run time.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const V8ToIstanbul = require("v8-to-istanbul");

const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const OUT = outIdx >= 0 ? join(root, args[outIdx + 1]) : join(root, "evidence", "v21", "client-coverage-branch-summary.json");
const INPUTS = args.filter((a, i) => a !== "--out" && i !== outIdx + 1).map((a) => join(root, a));
if (INPUTS.length === 0) throw new Error("usage: convert-client-coverage-branch.mjs <coverage.json...> --out <summary.json>");

const BUNDLE = join(root, "dist", "web", "assets", "app.js");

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

const mapJson = JSON.parse(readFileSync(`${BUNDLE}.map`, "utf8"));
const converter = V8ToIstanbul(BUNDLE, 0, { sourceMap: { sourcemap: mapJson } });
await converter.load();
converter.applyCoverage(merged.functions);
const istanbul = converter.toIstanbul();

let totalLines = 0, coveredLines = 0, webTotal = 0, webCovered = 0;
let totalBranches = 0, coveredBranches = 0, webBranchTotal = 0, webBranchCovered = 0;
let totalFuncs = 0, coveredFuncs = 0, webFuncTotal = 0, webFuncCovered = 0;
const files = [];
for (const [file, data] of Object.entries(istanbul)) {
  const statements = data.s ?? {};
  const sTotal = Object.keys(statements).length;
  const sCovered = Object.values(statements).filter((c) => c > 0).length;
  const branchMap = data.branchMap ?? {};
  const b = data.b ?? {};
  // v8-to-istanbul emits one branchMap entry per V8 function instance, so
  // the same source branch appears many times (App.tsx: 233 entries, 90
  // unique locations). Dedupe by (type, path locations): a path counts as
  // covered if ANY instance ran it. Without this the denominator is
  // inflated ~1.5x and the branch % is meaningless.
  const groups = new Map();
  for (const [id, locs] of Object.entries(branchMap)) {
    const key = `${locs.type}@${locs.locations.map((l) => `${l.start.line}:${l.start.column}`).join(",")}`;
    const counts = b[id] ?? [];
    if (!groups.has(key)) groups.set(key, { n: locs.locations.length, counts: [...counts] });
    else {
      const g = groups.get(key);
      for (let i = 0; i < counts.length; i += 1) g.counts[i] = Math.max(g.counts[i] ?? 0, counts[i] ?? 0);
    }
  }
  let bTotal = 0, bCovered = 0;
  for (const g of groups.values()) {
    bTotal += g.n;
    bCovered += g.counts.filter((c) => c > 0).length;
  }
  const fns = data.f ?? {};
  const fTotal = Object.keys(fns).length;
  const fCovered = Object.values(fns).filter((c) => c > 0).length;
  totalLines += sTotal; coveredLines += sCovered;
  totalBranches += bTotal; coveredBranches += bCovered;
  totalFuncs += fTotal; coveredFuncs += fCovered;
  const rel = file.replace(`${root}/`, "");
  // A web/src file is one whose path starts with web/src/ (relative, as
  // v8-to-istanbul reports it here) or contains /web/src/ (absolute
  // sourcemap paths). The old check tested only the absolute form, so on
  // relative paths NO file counted as web/src: the summary's webSrc*
  // fields were always 0/0 and the >=80% gate could never pass, even
  // though the per-file rows summed to 87.0% branch (1,193/1,372).
  const isWeb = rel.startsWith("web/src/") || rel.includes("/web/src/");
  if (isWeb) {
    webTotal += sTotal; webCovered += sCovered;
    webBranchTotal += bTotal; webBranchCovered += bCovered;
    webFuncTotal += fTotal; webFuncCovered += fCovered;
  }
  files.push({
    file: rel,
    statements: sTotal, covered: sCovered,
    pct: sTotal ? Math.round((sCovered / sTotal) * 1000) / 10 : 100,
    branches: bTotal, branchesCovered: bCovered,
    branchPct: bTotal ? Math.round((bCovered / bTotal) * 1000) / 10 : 100,
    funcs: fTotal, funcsCovered: fCovered,
  });
}
files.sort((a, b) => a.branchPct - b.branchPct);
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
const summary = {
  generatedAt: new Date().toISOString(),
  bundle: "dist/web/assets/app.js (non-minified coverage build)",
  inputs: INPUTS.filter((i) => existsSync(i)).map((i) => i.replace(`${root}/`, "")),
  totalStatements: totalLines, coveredStatements: coveredLines, linePct: pct(coveredLines, totalLines),
  totalBranches, coveredBranches, branchPct: pct(coveredBranches, totalBranches),
  totalFuncs, coveredFuncs, funcPct: pct(coveredFuncs, totalFuncs),
  webSrcStatements: webTotal, webSrcCovered: webCovered, webSrcLinePct: pct(webCovered, webTotal),
  webSrcBranches: webBranchTotal, webSrcBranchesCovered: webBranchCovered, webSrcBranchPct: pct(webBranchCovered, webBranchTotal),
  webSrcFuncs: webFuncTotal, webSrcFuncsCovered: webFuncCovered, webSrcFuncPct: pct(webFuncCovered, webFuncTotal),
  files,
};
writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`client line:   ${coveredLines}/${totalLines} = ${summary.linePct}% (overall)`);
console.log(`client line:   ${webCovered}/${webTotal} = ${summary.webSrcLinePct}% (web/src only)`);
console.log(`client branch: ${coveredBranches}/${totalBranches} = ${summary.branchPct}% (overall)`);
console.log(`client branch: ${webBranchCovered}/${webBranchTotal} = ${summary.webSrcBranchPct}% (web/src only)`);
console.log(`client funcs:  ${webFuncCovered}/${webFuncTotal} = ${summary.webSrcFuncPct}% (web/src only)`);
for (const f of files.filter((x) => x.file.startsWith("web/src/") || x.file.includes("/web/src/"))) {
  console.log(`  line ${f.pct}% branch ${f.branchPct}% ${f.file} (lines ${f.covered}/${f.statements}, branches ${f.branchesCovered}/${f.branches})`);
}
process.exit(summary.webSrcBranchPct >= 80 ? 0 : 1);
