// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// eval-gate-verifiers.mjs — CB-03 verifier-discrimination suite.
//
// Runs the two production standalone verifiers — verifier/aletheia-verify.mjs
// (JS) and verifier/python/aletheia_verify.py (Python) — over the three
// published explorer records described in docs/CHALLENGE.md, and asserts the
// documented discrimination behaviour:
//
//   valid package    -> exit 0, valid=true
//   tampered package -> exit 1, valid=false
//   revoked key      -> exit 1, valid=false
//
// and that the JS and Python verifiers AGREE on each case (same valid flag,
// same error count). This script verifies nothing itself: it only invokes
// the production verifier artefacts and compares their verdicts (CB-03 FR-2,
// single source — no CI-only reimplementation of verification).
//
// Exit 0 only if every expectation holds; exit 1 on any mismatch; exit 2 on
// usage or I/O error. Stdlib-only: no npm ci or build is required.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const records = join(root, "site", "explorer-records");

const CASES = [
  {
    id: "valid",
    file: join(records, "valid-package.json"),
    keys: join(records, "valid-trusted-keys.json"),
    expectExit: 0,
    expectValid: true,
  },
  {
    id: "tampered",
    file: join(records, "tampered-package.json"),
    keys: join(records, "valid-trusted-keys.json"),
    expectExit: 1,
    expectValid: false,
  },
  {
    id: "revoked",
    file: join(records, "valid-package.json"),
    keys: join(records, "revoked-trusted-keys.json"),
    expectExit: 1,
    expectValid: false,
  },
];

function runVerifier(kind, testCase) {
  const argv =
    kind === "js"
      ? [process.execPath, [join(root, "verifier", "aletheia-verify.mjs"), testCase.file, "--trusted-keys", testCase.keys, "--json"]]
      : ["python3", ["-I", join(root, "verifier", "python", "aletheia_verify.py"), testCase.file, "--trusted-keys", testCase.keys, "--json"]];
  const r = spawnSync(argv[0], argv[1], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  let report = null;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    report = null;
  }
  return { exit: r.status, report, stderr: r.stderr ?? "" };
}

let failures = 0;
for (const testCase of CASES) {
  const js = runVerifier("js", testCase);
  const py = runVerifier("py", testCase);
  for (const [kind, r] of [["js", js], ["py", py]]) {
    const problems = [];
    if (r.exit !== testCase.expectExit) problems.push(`exit ${r.exit} != expected ${testCase.expectExit}`);
    if (!r.report) problems.push("no JSON report on stdout");
    else if (r.report.valid !== testCase.expectValid) problems.push(`valid=${r.report.valid} != expected ${testCase.expectValid}`);
    if (problems.length > 0) {
      failures += 1;
      console.log(`FAIL ${testCase.id} [${kind}] ${problems.join("; ")}`);
    } else {
      console.log(`OK   ${testCase.id} [${kind}] exit=${r.exit} valid=${r.report.valid} errors=${r.report.errorCount}`);
    }
  }
  if (js.report && py.report) {
    if (js.report.valid !== py.report.valid || js.report.errorCount !== py.report.errorCount) {
      failures += 1;
      console.log(
        `FAIL ${testCase.id} [agreement] js valid=${js.report.valid} errors=${js.report.errorCount} != py valid=${py.report.valid} errors=${py.report.errorCount}`,
      );
    } else {
      console.log(`OK   ${testCase.id} [agreement] js and python verifiers agree (valid=${js.report.valid}, errors=${js.report.errorCount})`);
    }
  }
}

if (failures > 0) {
  console.log(`verifier-discrimination: ${failures} expectation(s) failed`);
  process.exit(1);
}
console.log("verifier-discrimination: all expectations held (3 cases x 2 verifiers + agreement)");
process.exit(0);
