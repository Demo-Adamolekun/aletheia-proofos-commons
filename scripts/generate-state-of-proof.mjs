// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// generate-state-of-proof.mjs — regenerates the claims-register counts
// block of site/state-of-proof.html from evidence/claims_register.json,
// the register of record. The counts on the page are a view of the
// register: this script is what makes that true, in the same pattern as
// scripts/generate-claims-register.mjs.
//
//   node scripts/generate-state-of-proof.mjs           rewrite the page
//   node scripts/generate-state-of-proof.mjs --check   fail if the
//                                     committed page differs from the JSON
//
// The generated regions of the page are delimited by HTML comments:
//   <!-- claims-counts:start --> ... <!-- claims-counts:end -->
//     the rows of the counts table: every state in the register's
//     taxonomy order, including zero-count states, then the total.
//   <!-- register-range:start --> ... <!-- register-range:end -->
//     the entry range of the register, CR-<first>–CR-<last>, written
//     with the &ndash; entity the page uses.
// Everything outside those regions is the page's own prose and is not
// touched.
//
// Fail-closed rules (the same discipline as generate-claims-register):
//   * counts_by_status in the JSON must agree with the counts computed
//     from the claims array, and the total must equal the number of
//     claims — otherwise the script exits 1 without writing.
//   * A claim whose status is outside the taxonomy exits 1.
//   * A missing or duplicated generated region exits 1.
//
// The output is deterministic (no timestamps, no absolute paths) so
// that --check is a pure function of the committed files. Stdlib only.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const registerPath = join(root, "evidence", "claims_register.json");
const pagePath = join(root, "site", "state-of-proof.html");
const checkOnly = process.argv.includes("--check");

function fail(message) {
  console.error(`generate-state-of-proof: ${message}`);
  process.exit(1);
}

const register = JSON.parse(readFileSync(registerPath, "utf8"));
const states = register?.taxonomy?.states;
const claims = register?.claims;
if (!Array.isArray(states) || states.length === 0) {
  fail("evidence/claims_register.json: taxonomy.states is missing or empty");
}
if (!Array.isArray(claims) || claims.length === 0) {
  fail("evidence/claims_register.json: claims is missing or empty");
}

const counts = new Map(states.map((s) => [s, 0]));
for (const claim of claims) {
  if (!counts.has(claim.status)) {
    fail(`claim ${claim.id ?? "?"} has status "${claim.status}", outside the taxonomy`);
  }
  counts.set(claim.status, counts.get(claim.status) + 1);
}
const declared = register.counts_by_status ?? {};
for (const state of states) {
  const declaredCount = declared[state] ?? 0;
  if (declaredCount !== counts.get(state)) {
    fail(
      `counts_by_status["${state}"] is ${declaredCount} but the claims array computes ${counts.get(state)}`
    );
  }
}
for (const key of Object.keys(declared)) {
  if (!counts.has(key)) {
    fail(`counts_by_status names a status outside the taxonomy: ${key}`);
  }
}
const total = claims.length;

const rows = states
  .map((state) => `        <tr><td>${state}</td><td>${counts.get(state)}</td></tr>`)
  .concat(`        <tr><td><strong>Total</strong></td><td><strong>${total}</strong></td></tr>`)
  .join("\n");
const countsBlock = `\n${rows}\n      `;
const rangeBlock = `${claims[0].id}&ndash;${claims[claims.length - 1].id}`;

function replaceRegion(html, name, replacement) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const firstStart = html.indexOf(start);
  const firstEnd = html.indexOf(end);
  if (firstStart === -1 || firstEnd === -1 || firstEnd < firstStart) {
    fail(`site/state-of-proof.html: generated region "${name}" is missing or malformed`);
  }
  if (html.indexOf(start, firstStart + 1) !== -1 || html.indexOf(end, firstEnd + 1) !== -1) {
    fail(`site/state-of-proof.html: generated region "${name}" appears more than once`);
  }
  return html.slice(0, firstStart + start.length) + replacement + html.slice(firstEnd);
}

const page = readFileSync(pagePath, "utf8");
const regenerated = replaceRegion(replaceRegion(page, "claims-counts", countsBlock), "register-range", rangeBlock);

if (regenerated === page) {
  console.log(`generate-state-of-proof: state-of-proof.html already matches the register (${total} claims).`);
} else if (checkOnly) {
  console.error(
    "generate-state-of-proof: site/state-of-proof.html differs from evidence/claims_register.json. " +
      "Run: node scripts/generate-state-of-proof.mjs"
  );
  process.exit(1);
} else {
  writeFileSync(pagePath, regenerated);
  console.log(`generate-state-of-proof: rewrote the counts block of state-of-proof.html (${total} claims).`);
}
