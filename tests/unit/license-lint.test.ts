// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// WP1/N09: the license lint (scripts/license-lint.mjs, run in CI as
// `npm run lint:license`) must FAIL on a tree whose tagged file has a
// stripped license header, and PASS on the intact tree. The script takes
// a repo-root argument, so this test runs it against temp fixture trees.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) { try { readFileSync(join(dir, "package.json"), "utf8"); return dir; } catch { dir = dirname(dir); } }
  throw new Error("repo root not found");
}
const ROOT = findRoot();
const SCRIPT = join(ROOT, "scripts", "license-lint.mjs");
// core/canonical.js is a TAGGED_FILES entry in scripts/license-lint.mjs.
const TAGGED = join("core", "canonical.js");

// Every TAGGED_FILES entry from scripts/license-lint.mjs: the lint fails
// on a tagged file that is missing, so the fixture must carry them all.
const TAGGED_FILES = [
  "core/canonical.js", "core/cms.js", "core/gate-decision.js", "core/merkle-log.js",
  "core/policy.js", "core/redaction-scan.js", "core/rule-templates.js", "core/shadow-review.js", "core/subtle.js", "core/verify-core.js",
  "scripts/license-lint.mjs", "scripts/pkcs11-sign-helper.py", "src/server/domain/constitution.ts", "src/server/domain/shadow-review.ts",
  "verifier/python/aletheia_verify.py",
  "verifier/python/merkle_log.py", "verifier/python/test_merkle_log.py",
];

function fixtureTree(stripHeader: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-license-lint-"));
  for (const rel of TAGGED_FILES) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    const source = readFileSync(join(ROOT, rel), "utf8");
    const body = stripHeader && rel === TAGGED
      ? source.split("\n").filter((l) => !l.includes("SPDX-License-Identifier") && !l.includes("This Source Code Form is subject")).join("\n")
      : source;
    writeFileSync(join(dir, rel), body);
  }
  return dir;
}

test("WP1 N09: license lint passes the intact tree and fails a stripped header", () => {
  const intact = fixtureTree(false);
  const stripped = fixtureTree(true);
  try {
    const okRun = spawnSync(process.execPath, [SCRIPT, intact], { encoding: "utf8" });
    assert.equal(okRun.status, 0, `intact tree must pass: ${okRun.stdout}\n${okRun.stderr}`);
    const badRun = spawnSync(process.execPath, [SCRIPT, stripped], { encoding: "utf8" });
    assert.equal(badRun.status, 1, `stripped header must fail the lint: ${badRun.stdout}\n${badRun.stderr}`);
    assert.match(badRun.stdout + badRun.stderr, /canonical\.js/);
  } finally {
    rmSync(intact, { recursive: true, force: true });
    rmSync(stripped, { recursive: true, force: true });
  }
});
