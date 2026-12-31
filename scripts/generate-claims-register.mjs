// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// generate-claims-register.mjs — regenerates docs/CLAIMS_REGISTER.md from
// evidence/claims_register.json, the register of record. The committed MD
// is a view: its header says "Generated from evidence/claims_register.json
// — do not edit by hand", and this script is what makes that true.
//
//   node scripts/generate-claims-register.mjs           rewrite the MD
//   node scripts/generate-claims-register.mjs --check   fail if the
//                                     committed MD differs from the JSON
//
// Rendering rules (these reproduce the register's historical format):
//   * Counts table lists every state in the JSON's taxonomy order,
//     including zero-count states, then the total.
//   * Verified live renders true as "yes", false as "no", null as "—".
//   * A claim longer than 220 characters is cut to its first 217
//     characters plus "…" (a 220-character claim renders in full).
//   * The prose paragraph after the counts table is part of the format;
//     it states the position while the four external states are empty.
//   * The header names the source register and points at the Phase Zero
//     baseline documentation (docs/excellence/BASELINE.md). The register
//     JSON's baseline_commit / version / inspection_date fields describe
//     that frozen baseline and are not printed over the live counts.
//
// Fail-closed rules:
//   * counts_by_status in the JSON must agree with the counts computed
//     from the claims array, and the total must equal the number of
//     claims — otherwise the script exits 1 without writing.
//   * A claim whose status is outside the taxonomy exits 1.
//
// The output is deterministic (no timestamps, no absolute paths) so that
// --check is stable across machines.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const INPUT = join(root, "evidence", "claims_register.json");
const OUTPUT = join(root, "docs", "CLAIMS_REGISTER.md");

const EXTERNAL_STATES_PARAGRAPH =
  "No claim is classified Externally reproduced, Independently evaluated, Institutionally adopted, or Commercially validated: under the assurance register's authentication rule, external states require an authenticated external record in `docs/INDEPENDENT_ASSURANCE.md`, which carries no completed entries at baseline.";

function claimCell(text) {
  return text.length > 220 ? text.slice(0, 217) + "…" : text;
}

function verifiedLiveCell(value) {
  if (value === true) return "yes";
  if (value === false) return "no";
  return "—";
}

export function renderClaimsRegister(register) {
  const states = register.taxonomy.states;
  const claims = register.claims;

  const computed = new Map(states.map((s) => [s, 0]));
  for (const claim of claims) {
    if (!computed.has(claim.status)) {
      throw new Error(`claim ${claim.id} has status outside the taxonomy: ${claim.status}`);
    }
    computed.set(claim.status, computed.get(claim.status) + 1);
  }
  for (const [status, count] of computed) {
    const declared = register.counts_by_status[status] ?? 0;
    if (declared !== count) {
      throw new Error(
        `counts_by_status disagrees with the claims array for "${status}": declared ${declared}, computed ${count}`
      );
    }
  }
  for (const status of Object.keys(register.counts_by_status)) {
    if (!computed.has(status)) {
      throw new Error(`counts_by_status names a status outside the taxonomy: ${status}`);
    }
  }
  const total = claims.length;

  const lines = [];
  lines.push("# Claims Register — Aletheia ProofOS Commons");
  lines.push("");
  lines.push(
    "**Generated from `evidence/claims_register.json` — do not edit by hand.** Regenerate from the JSON; the JSON is the register of record (CR-1, extended to the Master Execution Directive §4 eleven-state taxonomy per reconciliation E-5)."
  );
  lines.push("");
  lines.push(
    "This view states the register's current counts, generated from `evidence/claims_register.json`. The Phase Zero baseline the register was established at is documented in `docs/excellence/BASELINE.md`; its frozen view is `docs/excellence/CLAIM_REGISTER.json`."
  );
  lines.push("");
  lines.push("## Counts by status");
  lines.push("");
  lines.push("| Status | Count |");
  lines.push("|---|---|");
  for (const status of states) {
    lines.push(`| ${status} | ${computed.get(status)} |`);
  }
  lines.push(`| **Total** | **${total}** |`);
  lines.push("");
  lines.push(EXTERNAL_STATES_PARAGRAPH);
  lines.push("");
  lines.push("## Register");
  lines.push("");
  lines.push("| ID | Claim | Surface | Status | Legacy status | Verified live |");
  lines.push("|---|---|---|---|---|---|");
  for (const claim of claims) {
    lines.push(
      `| ${claim.id} | ${claimCell(claim.claim)} | ${claim.surface} | ${claim.status} | ${claim.legacy_status} | ${verifiedLiveCell(claim.verified_live)} |`
    );
  }
  lines.push("");
  lines.push(
    "Full claim text, evidence locations, and known limitations for every entry are in `evidence/claims_register.json`. The Phase Zero view of this register is `docs/excellence/CLAIM_REGISTER.json` (generated)."
  );
  return lines.join("\n") + "\n";
}

function main() {
  const check = process.argv.includes("--check");
  const register = JSON.parse(readFileSync(INPUT, "utf8"));
  let rendered;
  try {
    rendered = renderClaimsRegister(register);
  } catch (err) {
    console.error(`generate-claims-register: ${err.message}`);
    process.exit(1);
  }
  if (check) {
    const committed = readFileSync(OUTPUT, "utf8");
    if (committed !== rendered) {
      console.error(
        "generate-claims-register: docs/CLAIMS_REGISTER.md differs from evidence/claims_register.json — regenerate with: node scripts/generate-claims-register.mjs"
      );
      process.exit(1);
    }
    console.log("generate-claims-register: docs/CLAIMS_REGISTER.md is in sync with the JSON register.");
    return;
  }
  writeFileSync(OUTPUT, rendered);
  console.log(`generate-claims-register: wrote docs/CLAIMS_REGISTER.md (${register.claims.length} claims).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
