// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// consolidation-inventory.mjs — CN-INV remaining tree passes
// (docs/consolidation/INVENTORY.md §4), executed as code.
//
// The connector-based inventory enumerated the artefact classes it
// could see through search; five passes required an executed tree.
// This script is those five passes, plus the M0-quarantine residue
// check from INVENTORY.md §3, in reproducible form:
//
//   1. dependency manifest vs import graph (Unused dependencies);
//   2. route-by-route endpoint re-count, with method and access
//      (permission) for every route, from the built router;
//   3. migration ledger re-count, both dialects;
//   4. navigation-reachability sweep over the console pages;
//   5. background-process sweep;
//   6. M0 quarantine: the quarantined terms occur only in the named
//      registry / generator files, never in the console surface
//      (web/src), and never as code identifiers — they are recorded
//      as concepts, not computed, displayed as values, or exported.
//      Nothing is deleted or retired by this pass; retirement is a
//      per-item decision for the project owner.
//
// Usage:
//   npm run build
//   node scripts/consolidation-inventory.mjs           human summary
//   node scripts/consolidation-inventory.mjs --json    machine record
//
// Exit code 0 when every pass completes with no unaccounted finding;
// 1 otherwise. Requires a built dist/ for pass 2.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const jsonOnly = process.argv.includes("--json");
const failures = [];
const fail = (pass, message) => failures.push({ pass, message });

function walk(dir, extensions) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === "dist") continue;
      out.push(...walk(full, extensions));
    } else if (extensions.some((e) => entry.endsWith(e))) out.push(full);
  }
  return out;
}
const read = (p) => readFileSync(p, "utf8");
const rel = (p) => relative(root, p).replaceAll("\\", "/");

// ---------- Pass 1: dependency manifest vs import graph ----------
const pkg = JSON.parse(read(join(root, "package.json")));
const declared = {
  ...(pkg.dependencies ?? {}),
  ...(pkg.devDependencies ?? {}),
  ...(pkg.optionalDependencies ?? {}),
};
const sourceFiles = [
  ...walk(join(root, "src"), [".ts"]),
  ...walk(join(root, "core"), [".js"]),
  ...walk(join(root, "web", "src"), [".ts", ".tsx"]),
  ...walk(join(root, "verifier"), [".mjs", ".js"]),
  ...walk(join(root, "scripts"), [".mjs"]),
  ...walk(join(root, "tests"), [".ts", ".mjs"]),
  ...walk(join(root, "mobile", "src"), [".ts", ".tsx", ".mjs", ".js"]),
];
// The mobile app carries its own manifest; imports from files under
// mobile/ are governed by it, not by the root manifest.
const mobilePkg = JSON.parse(read(join(root, "mobile", "package.json")));
const mobileDeclared = {
  ...(mobilePkg.dependencies ?? {}),
  ...(mobilePkg.devDependencies ?? {}),
  ...(mobilePkg.optionalDependencies ?? {}),
};
const imported = new Map(); // package -> Set of files
const importedMobileOnly = new Set(); // packages imported only under mobile/'s own manifest
const importRe = /(?:from\s+|import\s*\(|require\(|import\s+)["']([^"'.][^"']*)["']/g;
const PKG_NAME_RE = /^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$|^[a-z0-9][a-z0-9._-]*$/;
for (const file of sourceFiles) {
  const text = read(file);
  for (const m of text.matchAll(importRe)) {
    const name = m[1];
    if (name.startsWith("node:")) continue;
    const pkgName = name.startsWith("@") ? name.split("/").slice(0, 2).join("/") : name.split("/")[0];
    if (!PKG_NAME_RE.test(pkgName)) continue; // regex literals and template text, not imports
    if (rel(file).startsWith("mobile/") && !(pkgName in declared) && pkgName in mobileDeclared) {
      importedMobileOnly.add(pkgName);
      continue;
    }
    if (!imported.has(pkgName)) imported.set(pkgName, new Set());
    imported.get(pkgName).add(rel(file));
  }
}
// Tool/config references: package.json scripts, CI workflows, tool configs.
const toolCorpus = [
  JSON.stringify(pkg.scripts ?? {}),
  ...walk(join(root, ".github", "workflows"), [".yml", ".yaml"]).map(read),
  ...["knip.json", ".dependency-cruiser.cjs", "tsconfig.json", "tsconfig.web.json"].filter((f) => existsSync(join(root, f))).map((f) => read(join(root, f))),
].join("\n");
const dependencyPass = [];
for (const name of Object.keys(declared).sort()) {
  const files = imported.get(name);
  if (files && files.size > 0) {
    dependencyPass.push({ name, accounted: "direct-import", files: files.size });
    continue;
  }
  // @types/* packages are consumed by the TypeScript compiler for the
  // runtime package of the same name (or for node itself).
  if (name.startsWith("@types/")) {
    const base = name.slice("@types/".length);
    if (base === "node" || imported.has(base)) {
      dependencyPass.push({ name, accounted: "type-package", files: 0 });
      continue;
    }
  }
  // Binaries and libraries invoked by tooling rather than imported:
  // the package name (or its bin name) appears in scripts/workflows/config.
  const KNOWN_BINS = { typescript: "tsc", "dependency-cruiser": "depcruise" };
  const binNames = [name, name.replace(/^@[^/]+\//, ""), KNOWN_BINS[name]].filter(Boolean);
  if (binNames.some((b) => toolCorpus.includes(b))) {
    dependencyPass.push({ name, accounted: "tool-or-config", files: 0 });
    continue;
  }
  dependencyPass.push({ name, accounted: "UNACCOUNTED", files: 0 });
  fail("dependencies", `declared dependency ${name} is neither imported nor referenced by tooling`);
}
const undeclaredImports = [...imported.keys()].filter((n) => !(n in declared));
for (const n of undeclaredImports) fail("dependencies", `import of undeclared package ${n}`);

// ---------- Pass 2: route-by-route endpoint re-count ----------
let routePass = null;
const distRoutes = join(root, "dist", "src", "server", "routes.js");
if (!existsSync(distRoutes)) {
  fail("routes", "dist/src/server/routes.js not found — run npm run build first");
} else {
  const { buildRouter } = await import(distRoutes);
  const { ROLE_PERMISSIONS } = await import(join(root, "dist", "src", "server", "auth", "permissions.js"));
  const permissions = new Set(Object.values(ROLE_PERMISSIONS).flat());
  const routes = buildRouter().list();
  const byAccess = {};
  const byMethod = {};
  for (const r of routes) {
    byAccess[r.access] = (byAccess[r.access] ?? 0) + 1;
    byMethod[r.method] = (byMethod[r.method] ?? 0) + 1;
    if (r.access !== "public" && r.access !== "session" && !permissions.has(r.access)) {
      fail("routes", `route ${r.method} ${r.path} has unknown access value ${r.access}`);
    }
  }
  routePass = { total: routes.length, byMethod, byAccess, routes };
}

// ---------- Pass 3: migration ledger re-count ----------
function ledger(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => {
      const m = /^(\d+)_(.+)\.sql$/.exec(f);
      return m ? { number: Number(m[1]), slug: m[2], file: f } : { number: null, slug: f.replace(/\.sql$/, ""), file: f };
    })
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
}
const sqliteLedger = ledger(join(root, "migrations"));
const pgLedger = ledger(join(root, "migrations", "pg"));
function gaps(entries) {
  const nums = entries.filter((e) => e.number !== null).map((e) => e.number);
  if (nums.length === 0) return [];
  const max = Math.max(...nums);
  return Array.from({ length: max }, (_, i) => i + 1).filter((n) => !nums.includes(n));
}
const migrationPass = {
  sqlite: { files: sqliteLedger.length, numbers: sqliteLedger.map((e) => e.number), gaps: gaps(sqliteLedger) },
  postgres: { files: pgLedger.length, numbers: pgLedger.map((e) => e.number), gaps: gaps(pgLedger) },
  // The two ledgers are independent numberings of two dialects of the
  // same evolving schema; correspondence is by slug, not by number.
  sharedSlugs: sqliteLedger.map((e) => e.slug).filter((s) => pgLedger.some((p) => p.slug === s)).length,
  sqliteOnlySlugs: sqliteLedger.map((e) => e.slug).filter((s) => !pgLedger.some((p) => p.slug === s)),
  postgresOnlySlugs: pgLedger.map((e) => e.slug).filter((s) => !sqliteLedger.some((p) => p.slug === s)),
};

// ---------- Pass 4: navigation-reachability sweep ----------
const appTsx = read(join(root, "web", "src", "App.tsx"));
const dispatched = new Set();
for (const m of appTsx.matchAll(/parts\[0\] === "([a-z-]+)"/g)) dispatched.add(m[1]);
for (const m of appTsx.matchAll(/path === "\/([a-z-]+)"/g)) dispatched.add(m[1]);
dispatched.add("matters"); // default route (empty hash, and the fallback page)
const webText = walk(join(root, "web", "src"), [".ts", ".tsx"]).map(read).join("\n");
const inbound = new Set();
for (const m of webText.matchAll(/#\/([a-z-]+)/g)) inbound.add(m[1]);
for (const m of webText.matchAll(/navigate\(`?\"?\/([a-z-]+)/g)) inbound.add(m[1]);
for (const m of appTsx.matchAll(/\["(\/[a-z-]+)",\s*t\("nav\./g)) inbound.add(m[1].slice(1));
// CN-UX moved the top-bar links into the navigation model
// (web/src/navigation.ts), where each link is an `href: "/route"`
// entry rendered by App.tsx. Those entries are inbound navigation
// links for this sweep's purposes — the model is where the tree
// now keeps them.
for (const m of webText.matchAll(/href: "\/([a-z-]+)"/g)) inbound.add(m[1]);
const unreachable = [...dispatched].filter((s) => !inbound.has(s));
for (const s of unreachable) fail("navigation", `dispatched route /${s} has no inbound navigation link anywhere in web/src`);
const pageFiles = readdirSync(join(root, "web", "src", "pages")).filter((f) => f.endsWith(".tsx"));
// A page file counts as reachable when some web/src module imports it:
// App.tsx dispatches the top-level pages, and a page may also be a
// component inside another page (Readiness.tsx renders inside Matter).
const unimportedPages = pageFiles.filter((f) => !webText.includes(`pages/${f.replace(/\.tsx$/, "")}`) && !webText.includes(`./${f.replace(/\.tsx$/, "")}`));
for (const f of unimportedPages) fail("navigation", `page file web/src/pages/${f} is not imported anywhere in web/src`);
const navigationPass = {
  pages: pageFiles.length,
  dispatchedRoutes: [...dispatched].sort(),
  unreachable,
  unimportedPages,
};

// ---------- Pass 5: background-process sweep ----------
// Named machinery, each asserted present in the tree; plus a scan for
// timer / worker constructs so a new background mechanism cannot
// appear without this inventory noticing the file it lives in.
const knownBackground = [
  { name: "dispatcher + scheduled-job loop (in-process worker)", marker: "class Dispatcher", file: "src/server/proofspine/dispatcher.ts" },
  { name: "standalone worker entry point", marker: "Aletheia worker started", file: "src/server/cli.ts" },
  { name: "scheduled execution jobs", marker: "runDueJobsAsync", file: "src/server/proofspine/jobs.ts" },
  { name: "outbox delivery leases", marker: "claimDeliveryLeasesPg", file: "src/server/proofspine/jobs.ts" },
  { name: "key service signer", marker: "class KeyServiceSigner", file: "src/server/crypto/key-service.ts" },
  { name: "transparency log", marker: "transparency", file: "src/server/proofspine/transparency-log.ts" },
];
for (const k of knownBackground) {
  const p = join(root, k.file);
  if (!existsSync(p) || !read(p).toLowerCase().includes(k.marker.toLowerCase())) {
    fail("background", `known background machinery not found: ${k.name} (${k.file})`);
  }
}
const timerFiles = new Set();
for (const file of walk(join(root, "src", "server"), [".ts"])) {
  const text = read(file);
  if (/setInterval\(|setTimeout\(\s*loop|new Worker\(/.test(text)) timerFiles.add(rel(file));
}
const backgroundPass = { known: knownBackground.map((k) => k.name), timerOrWorkerFiles: [...timerFiles].sort() };

// ---------- Pass 6: M0 quarantine residue ----------
const QUARANTINED = ["Pattern Integrity Score", "Compliance Load Index", "fractal indexing"];
const QUARANTINE_ALLOWED_FILES = new Set([
  "src/server/rfc-registry.ts",
  "src/server/design-lineage.ts",
  "scripts/generate-rfc-registry.mjs",
  "scripts/generate-design-lineage.mjs",
  "scripts/consolidation-inventory.mjs",
]);
const m0Occurrences = [];
for (const file of [...walk(join(root, "src"), [".ts"]), ...walk(join(root, "web", "src"), [".ts", ".tsx"]), ...walk(join(root, "scripts"), [".mjs"]), ...walk(join(root, "core"), [".js"]), ...walk(join(root, "verifier"), [".mjs", ".js"])]) {
  const text = read(file);
  for (const term of QUARANTINED) {
    let idx = text.indexOf(term);
    while (idx !== -1) {
      m0Occurrences.push({ term, file: rel(file) });
      idx = text.indexOf(term, idx + term.length);
    }
  }
}
for (const occ of m0Occurrences) {
  if (!QUARANTINE_ALLOWED_FILES.has(occ.file)) {
    fail("m0-quarantine", `quarantined term "${occ.term}" occurs outside the registry/generator record: ${occ.file}`);
  }
}
const identifierHits = [];
for (const file of walk(join(root, "src"), [".ts"])) {
  const text = read(file);
  for (const ident of ["PatternIntegrityScore", "ComplianceLoadIndex", "FractalIndexing"]) {
    if (text.includes(ident)) identifierHits.push({ ident, file: rel(file) });
  }
}
for (const hit of identifierHits) fail("m0-quarantine", `quarantined construct present as a code identifier: ${hit.ident} in ${hit.file}`);
const m0Pass = { occurrences: m0Occurrences.length, files: [...new Set(m0Occurrences.map((o) => o.file))].sort(), identifierHits };

// ---------- Report ----------
const report = {
  base: "consolidation-inventory tree passes (CN-INV, INVENTORY.md §4)",
  dependencies: dependencyPass,
  routes: routePass,
  migrations: migrationPass,
  navigation: navigationPass,
  background: backgroundPass,
  m0Quarantine: m0Pass,
  failures,
};
if (jsonOnly) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("CN-INV tree passes");
  console.log(`  dependencies: ${dependencyPass.length} declared, ${dependencyPass.filter((d) => d.accounted === "direct-import").length} direct-import, ${dependencyPass.filter((d) => d.accounted !== "direct-import" && d.accounted !== "UNACCOUNTED").length} tool/type-accounted, ${dependencyPass.filter((d) => d.accounted === "UNACCOUNTED").length} unaccounted`);
  console.log(`  routes: ${routePass ? routePass.total : "NOT RUN"} total, by method ${JSON.stringify(routePass?.byMethod ?? {})}`);
  console.log(`  migrations: sqlite ${migrationPass.sqlite.files} files (gaps ${migrationPass.sqlite.gaps.join(", ") || "none"}); postgres ${migrationPass.postgres.files} files (gaps ${migrationPass.postgres.gaps.join(", ") || "none"}); shared slugs ${migrationPass.sharedSlugs}`);
  console.log(`  navigation: ${navigationPass.pages} page files, ${navigationPass.dispatchedRoutes.length} dispatched routes, ${navigationPass.unreachable.length} unreachable`);
  console.log(`  background: ${backgroundPass.known.length} named mechanisms present; timer/worker files: ${backgroundPass.timerOrWorkerFiles.join(", ")}`);
  console.log(`  m0 quarantine: ${m0Pass.occurrences} occurrences in ${m0Pass.files.length} registry/generator files; ${m0Pass.identifierHits.length} code identifiers`);
  if (failures.length > 0) {
    console.log(`  FAILURES (${failures.length}):`);
    for (const f of failures) console.log(`    [${f.pass}] ${f.message}`);
  } else {
    console.log("  all passes complete, no unaccounted findings");
  }
}
process.exitCode = failures.length > 0 ? 1 : 0;
