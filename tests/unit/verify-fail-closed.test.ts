// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Plan-to-10 task 17b (v23): fail-closed verifier mode (--fail-closed).
//
// Default mode tolerates a set of trust gaps as WARNINGS so legacy
// packages stay verifiable: an unbound or missing revocation list, an
// unpinned or self-asserted timestamp authority, a missing transparency
// log entry or system chain, trust taken from the package itself
// (embedded keys / bare fingerprints). Fail-closed mode re-issues every
// such warning as an error: the verdict is INVALID and the claim is
// unverified. The verification run itself is identical — no check is
// added, removed or loosened — and default-mode behaviour is pinned by
// the first test below. The single exception is the synthetic-data
// notice: it classifies the package's contents, not a verification gap,
// and stays a warning in both modes.
//
// Both implementations must agree exactly (verified / unverified /
// warning claim lists), and both command-line interfaces must reflect
// the mode in their exit status.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";

const ROOT = packageRoot();
const PY = join(ROOT, "verifier", "python", "aletheia_verify.py");
const JS_CLI = join(ROOT, "verifier", "aletheia-verify.mjs");
const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

const original = readJson("tests/fixtures/tsa/v2-package-cms.json");
const originalKeys = readJson("tests/fixtures/tsa/v2-package-cms-trusted-keys.json");
const reexport = readJson("tests/fixtures/flagship/flagship-package.json");
const reexportKeys = readJson("tests/fixtures/flagship/flagship-trusted-keys.json");
const PIN = readJson("tests/fixtures/tsa/manifest.json").fingerprints.rootCa as string;

const scratch = mkdtempSync(join(tmpdir(), "aletheia-fail-closed-test-"));
let counter = 0;

function pyCli(pkg: unknown, trusted: unknown, extra: string[]): { status: number; report: { valid: boolean; verifiedClaims: string[]; unverifiedClaims: string[]; warningClaims: string[] } } {
  counter += 1;
  const pkgPath = join(scratch, `pkg-${counter}.json`);
  const keysPath = join(scratch, `keys-${counter}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(trusted));
  const res = spawnSync("python3", ["-I", PY, pkgPath, "--json", "--trusted-keys", keysPath, ...extra], { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  return { status: res.status, report: JSON.parse(res.stdout) };
}

test("fail-closed: default mode is unchanged for the legacy flagship (warnings stay warnings)", async () => {
  const report = await verifyPackage(structuredClone(original), { trustedKeys: structuredClone(originalKeys) });
  assert.equal(report.valid, true);
  assert.equal(report.failClosed, false);
  assert.deepEqual(report.warningClaims, ["revocation", "synthetic", "source-manifest", "correlation", "timestamp"]);
  assert.deepEqual(report.unverifiedClaims, []);
});

test("fail-closed: the legacy flagship fails — unbound list and unpinned TSA become errors", async () => {
  const report = await verifyPackage(structuredClone(original), { trustedKeys: structuredClone(originalKeys), failClosed: true });
  assert.equal(report.valid, false);
  assert.equal(report.failClosed, true);
  assert.deepEqual(report.unverifiedClaims, ["revocation", "source-manifest", "correlation", "timestamp"]);
  assert.deepEqual(report.warningClaims, ["synthetic"], "the synthetic-data notice stays a warning");
  assert.equal(report.errorCount, 4);
  assert.equal(report.warningCount, 1);
});

test("fail-closed: pinning the TSA root leaves the unbound revocation list and the missing source-manifest citation", async () => {
  const report = await verifyPackage(structuredClone(original), { trustedKeys: structuredClone(originalKeys), tsaRootFingerprint: PIN, failClosed: true });
  assert.equal(report.valid, false);
  assert.deepEqual(report.unverifiedClaims, ["revocation", "source-manifest", "correlation"]);
  assert.deepEqual(report.warningClaims, ["synthetic"]);
});

test("fail-closed: the bound re-export passes under the pin, and only the missing pin blocks it otherwise", async () => {
  const pinned = await verifyPackage(structuredClone(reexport), { trustedKeys: structuredClone(reexportKeys), tsaRootFingerprint: PIN, failClosed: true });
  assert.equal(pinned.valid, true, pinned.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));
  assert.deepEqual(pinned.warningClaims, ["synthetic"]);

  const unpinned = await verifyPackage(structuredClone(reexport), { trustedKeys: structuredClone(reexportKeys), failClosed: true });
  assert.equal(unpinned.valid, false);
  assert.deepEqual(unpinned.unverifiedClaims, ["timestamp"], "an unpinned timestamp authority is a hard failure in fail-closed mode");
});

test("fail-closed: trust taken from the package itself (embedded keys) is a hard failure", async () => {
  const soft = await verifyPackage(structuredClone(original), { allowEmbeddedKeys: true });
  assert.equal(soft.valid, true, "default mode still accepts embedded keys with a warning");
  assert.ok(soft.warningClaims.includes("trust"));

  const strict = await verifyPackage(structuredClone(original), { allowEmbeddedKeys: true, failClosed: true });
  assert.equal(strict.valid, false);
  assert.ok(strict.unverifiedClaims.includes("trust"), "embedded-key trust is unverified in fail-closed mode");
});

test("fail-closed: a missing revocation list, transparency entry, system chain or timestamp each hard-fail", async () => {
  const cases: { name: string; mutate: (pkg: any) => void; claim: string }[] = [
    { name: "no revocation list", claim: "revocation", mutate: (pkg) => { pkg.revocationList = null; } },
    { name: "no transparency log entry", claim: "transparency", mutate: (pkg) => { pkg.transparencyLog = null; } },
    { name: "no system chain", claim: "system-chain", mutate: (pkg) => { pkg.systemChain = null; } },
    { name: "no timestamp", claim: "timestamp", mutate: (pkg) => { pkg.timestamp = null; pkg.timestampUnavailableReason = "NO_TSA_CONFIGURED"; } },
  ];
  for (const { name, mutate, claim } of cases) {
    const softPkg = structuredClone(reexport);
    mutate(softPkg);
    const soft = await verifyPackage(softPkg, { trustedKeys: structuredClone(reexportKeys), tsaRootFingerprint: PIN });
    assert.equal(soft.valid, true, `${name}: default mode stays valid`);
    assert.ok(soft.warningClaims.includes(claim), `${name}: default mode warns on ${claim}`);

    const strictPkg = structuredClone(reexport);
    mutate(strictPkg);
    const strict = await verifyPackage(strictPkg, { trustedKeys: structuredClone(reexportKeys), tsaRootFingerprint: PIN, failClosed: true });
    assert.equal(strict.valid, false, `${name}: fail-closed mode is invalid`);
    assert.ok(strict.unverifiedClaims.includes(claim), `${name}: fail-closed mode leaves ${claim} unverified`);
  }
});

test("fail-closed: the Python verifier agrees exactly, and both CLIs reflect the mode in exit status", async () => {
  const js = await verifyPackage(structuredClone(original), { trustedKeys: structuredClone(originalKeys), failClosed: true });
  const py = pyCli(original, originalKeys, ["--fail-closed"]);
  assert.equal(py.status, 1, "python CLI exits 1 for the legacy flagship in fail-closed mode");
  assert.equal(py.report.valid, false);
  assert.deepEqual(py.report.verifiedClaims, js.verifiedClaims, "verified claims agree");
  assert.deepEqual(py.report.unverifiedClaims, js.unverifiedClaims, "unverified claims agree");
  assert.deepEqual(py.report.warningClaims, js.warningClaims, "warning claims agree");

  const pyPass = pyCli(reexport, reexportKeys, ["--fail-closed", "--tsa-root-fingerprint", PIN]);
  assert.equal(pyPass.status, 0, "python CLI exits 0 for the bound re-export under the pin in fail-closed mode");
  assert.equal(pyPass.report.valid, true);

  const pkgPath = join(ROOT, "tests", "fixtures", "tsa", "v2-package-cms.json");
  const keysPath = join(ROOT, "tests", "fixtures", "tsa", "v2-package-cms-trusted-keys.json");
  const jsDefault = spawnSync(process.execPath, [JS_CLI, pkgPath, "--trusted-keys", keysPath, "--json"], { encoding: "utf8" });
  assert.equal(jsDefault.status, 0, "JS CLI default mode still exits 0");
  const jsStrict = spawnSync(process.execPath, [JS_CLI, pkgPath, "--trusted-keys", keysPath, "--json", "--fail-closed"], { encoding: "utf8" });
  assert.equal(jsStrict.status, 1, "JS CLI exits 1 in fail-closed mode");
  assert.equal(JSON.parse(jsStrict.stdout).failClosed, true, "JS CLI report records the mode");
});
