// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// scripts/generate-rfc-count.mjs
//
// Stamps the RFC count into the two hand-maintained surfaces that state it
// in prose — README.md and site/index.html — so the figure can never go
// stale again. (It did: both said "63" while the corpus held 64 documents.)
//
// The count is DERIVED, never hand-maintained: it is the number of RFC
// documents in docs/rfcs/ (files named NNN-<slug>.md), cross-checked
// against docs/rfcs/registry.json, which scripts/generate-rfc-registry.mjs
// generates from the same documents. Any disagreement between the document
// files and the registry makes this script exit 1 without writing —
// fail-closed, like the other generators.
//
// The stamped number sits between marker comments so the surrounding prose
// stays hand-written:
//
//   all <!-- rfc-count -->64<!-- /rfc-count --> Requests for Comments (RFCs)
//
//   node scripts/generate-rfc-count.mjs           stamp both surfaces
//   node scripts/generate-rfc-count.mjs --check   exit 1 if either surface
//                                                 differs (drift gate)
//
// The console's Specifications page does not use this stamp: it renders
// the count live from the same generated registry it serves
// (GET /api/rfcs), so all three surfaces derive from the one source set.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RFC_DIR = join(ROOT, "docs", "rfcs");
const REGISTRY = join(RFC_DIR, "registry.json");
const TARGETS = [join(ROOT, "README.md"), join(ROOT, "site", "index.html")];
const MARKER = /<!-- rfc-count -->(\d+)<!-- \/rfc-count -->/g;

function documentCount() {
  const docs = readdirSync(RFC_DIR).filter((f) => /^\d{3}-[a-z0-9][a-z0-9-]*\.md$/.test(f));
  const registry = JSON.parse(readFileSync(REGISTRY, "utf8"));
  if (!Array.isArray(registry.rfcs)) throw new Error("docs/rfcs/registry.json has no rfcs array");
  if (registry.rfcs.length !== docs.length) {
    throw new Error(
      `RFC source disagreement: ${docs.length} documents in docs/rfcs/ but ${registry.rfcs.length} entries in registry.json — regenerate the registry (node scripts/generate-rfc-registry.mjs) and investigate before stamping a count`,
    );
  }
  return docs.length;
}

function stamp(text, count, label) {
  let seen = 0;
  const out = text.replace(MARKER, () => {
    seen += 1;
    return `<!-- rfc-count -->${count}<!-- /rfc-count -->`;
  });
  if (seen === 0) throw new Error(`${label}: no <!-- rfc-count --> marker found — the stamp has nowhere to land`);
  return out;
}

function main() {
  const check = process.argv.includes("--check");
  const count = documentCount();
  const problems = [];
  for (const target of TARGETS) {
    const label = target.slice(ROOT.length + 1);
    if (!existsSync(target)) {
      problems.push(`${label} is missing`);
      continue;
    }
    const current = readFileSync(target, "utf8");
    const stamped = stamp(current, count, label);
    if (check) {
      if (stamped !== current) problems.push(`${label} differs from a fresh stamping (${count} RFCs)`);
    } else if (stamped !== current) {
      writeFileSync(target, stamped);
      console.log(`[rfc-count] stamped ${label} with ${count}`);
    }
  }
  if (problems.length) {
    for (const p of problems) console.error(`[rfc-count] DRIFT: ${p}`);
    process.exit(1);
  }
  console.log(`[rfc-count] OK: RFC count ${count} matches docs/rfcs/ on README.md and site/index.html`);
}

main();
