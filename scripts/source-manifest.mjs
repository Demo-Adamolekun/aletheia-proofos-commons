// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// source-manifest.mjs — RFC-063. Generates (or, with --check, verifies)
// the committed Source Manifest at source-manifest.json: every file in
// the declared scope with its SHA-256, sorted by path, plus the manifest
// hash over the canonical core (core/source-manifest.js).
//
//   node scripts/source-manifest.mjs           rewrite source-manifest.json
//   node scripts/source-manifest.mjs --check   fail if the committed
//                                              manifest differs from the
//                                              tree (the CI drift gate,
//                                              exercised by the unit tests)
//
// The scope is declared here and recorded inside the manifest itself, so
// narrowing the scope is a visible change to a signed-over artefact, not
// a quiet edit to a script. Excluded on purpose: documentation and the
// landing site (docs/, site/ — prose, not release source), evidence
// artefacts (evidence/, BUILD_VALIDATION.json), examples/, and the
// dependency lockfile (package-lock.json — dependency provenance stays
// with the SBOM tooling; RFC-063 non-goal).

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { computeSourceManifestHash, sourceManifestIdFor, sourceManifestProblems } from "../core/source-manifest.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = join(root, "source-manifest.json");

export const SOURCE_SCOPE = {
  include: [
    "src/",
    "core/",
    "web/src/",
    "verifier/",
    "migrations/",
    "scripts/",
    "tests/",
    "web/index.html",
    "package.json",
    "tsconfig.json",
    "tsconfig.web.json",
    "knip.json",
    "Dockerfile",
    "Dockerfile.cell",
    "docker-compose.yml",
  ],
  exclude: ["docs/", "site/", "evidence/", "examples/", "package-lock.json", "BUILD_VALIDATION.json", "source-manifest.json", "dist/", "node_modules/"],
};

// Generated directories are never source: node_modules and dist are build output, coverage is test output, and __pycache__ is the Python bytecode cache the verifier runs create inside verifier/ — including it would make the manifest depend on whether the Python tests happened to run first.
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", "coverage", "coverage-client", "__pycache__"]);

function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
}

export function enumerateSourceFiles(base = root) {
  const files = [];
  for (const item of SOURCE_SCOPE.include) {
    const full = join(base, item);
    if (item.endsWith("/")) {
      if (existsSync(full)) walk(full, files);
    } else if (existsSync(full) && statSync(full).isFile()) {
      files.push(full);
    }
  }
  return files.map((f) => relative(base, f).split("\\").join("/")).sort();
}

export async function buildSourceManifest(base = root) {
  const version = JSON.parse(readFileSync(join(base, "package.json"), "utf8")).version;
  const files = enumerateSourceFiles(base).map((path) => ({
    path,
    sha256: createHash("sha256").update(readFileSync(join(base, path))).digest("hex"),
  }));
  const draft = { type: "source_manifest", version, scope: SOURCE_SCOPE, files };
  const manifestHash = await computeSourceManifestHash(draft);
  return { draft, manifestHash };
}

async function main() {
  const check = process.argv.includes("--check");
  const { draft, manifestHash } = await buildSourceManifest();
  const existing = existsSync(OUTPUT) ? JSON.parse(readFileSync(OUTPUT, "utf8")) : null;
  if (check) {
    if (!existing) {
      console.error("[source-manifest] FAILED: source-manifest.json is not committed");
      process.exit(1);
    }
    const problems = sourceManifestProblems(existing);
    const drift = [];
    if (existing.manifestHash !== manifestHash) drift.push(`manifestHash differs (committed ${existing.manifestHash}, regenerated ${manifestHash})`);
    if (existing.version !== draft.version) drift.push("version differs");
    if (JSON.stringify(existing.scope) !== JSON.stringify(draft.scope)) drift.push("declared scope differs");
    const committed = new Map((existing.files ?? []).map((f) => [f.path, f.sha256]));
    const regenerated = new Map(draft.files.map((f) => [f.path, f.sha256]));
    for (const [p, h] of regenerated) if (!committed.has(p)) drift.push(`in tree but not in manifest: ${p}`);
    else if (committed.get(p) !== h) drift.push(`hash differs: ${p}`);
    for (const p of committed.keys()) if (!regenerated.has(p)) drift.push(`in manifest but not in tree: ${p}`);
    if (problems.length > 0 || drift.length > 0) {
      console.error(`[source-manifest] FAILED: ${problems.concat(drift).slice(0, 20).join("; ")}`);
      process.exit(1);
    }
    console.log(`[source-manifest] OK: committed manifest matches the tree (${draft.files.length} files, ${manifestHash})`);
    return;
  }
  if (existing && existing.manifestHash === manifestHash) {
    console.log(`[source-manifest] unchanged (${manifestHash})`);
    return;
  }
  const doc = {
    type: "source_manifest",
    manifestId: sourceManifestIdFor(manifestHash),
    version: draft.version,
    scope: draft.scope,
    files: draft.files,
    fileCount: draft.files.length,
    manifestHash,
    supersedesRef: existing ? existing.manifestHash : null,
    createdAt: new Date().toISOString(),
  };
  writeFileSync(OUTPUT, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`[source-manifest] wrote source-manifest.json (${doc.fileCount} files, ${manifestHash})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
