// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Phase 1 (dynamic web platform): the public verification laboratory.
//
// The laboratory page (web/src/pages/Verify.tsx, route #/lab) serves the
// flagship sample package, its trusted-keys file and the test TSA root pin
// (build outputs copied from these fixtures by scripts/build.mjs) and runs
// core/verify-core.js in the visitor's browser: verify the untouched
// sample, then apply one of four tampers to a copy and re-verify. This
// test pins the laboratory's exact claims against the same fixtures, in
// both independent verifiers:
//
//   baseline  the untouched flagship verifies in fail-closed mode under
//             the pin; the only warning is the synthetic-data notice;
//   tamper 1  one changed character in the released letter -> "contents";
//   tamper 2  the manifest signature swapped for another record's genuine
//             signature -> "manifest.signature";
//   tamper 3  the last hash-chain event removed -> "chain.head";
//   tamper 4  an entry added to the embedded revocation list ->
//             "revocation.binding" (the same operation, and the same
//             fabricated entry, as the laboratory performs).
//
// The tamper functions below mirror the page's, operation for operation;
// if a tamper ever stops producing its named failure, this test — not the
// laboratory's copy — is what turns red.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";

const ROOT = packageRoot();
const PY = join(ROOT, "verifier", "python", "aletheia_verify.py");
const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

const flagship = readJson("tests/fixtures/flagship/flagship-package.json");
const flagshipKeys = readJson("tests/fixtures/flagship/flagship-trusted-keys.json");
const PIN = readJson("tests/fixtures/tsa/manifest.json").fingerprints.rootCa as string;

const scratch = mkdtempSync(join(tmpdir(), "aletheia-verify-lab-test-"));
let counter = 0;

function pyVerify(pkg: unknown, extra: string[] = []): { valid: boolean; errorIds: string[] } {
  counter += 1;
  const pkgPath = join(scratch, `pkg-${counter}.json`);
  const keysPath = join(scratch, `keys-${counter}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(flagshipKeys));
  const res = spawnSync("python3", ["-I", PY, pkgPath, "--json", "--trusted-keys", keysPath, "--tsa-root-fingerprint", PIN, ...extra], { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string }[] };
  assert.equal(res.status, report.valid ? 0 : 1, "python exit status reflects validity");
  return { valid: report.valid, errorIds: report.checks.filter((c) => c.severity === "error").map((c) => c.id) };
}

interface LabMutable {
  contents: Record<string, string>;
  manifest: { signature: { value: string } };
  records: {
    events: unknown[];
    evaluations: { signature: { value: string } }[];
  };
  revocationList: { entries: unknown[] };
}

const tamperedCopy = (apply: (pkg: LabMutable) => void): LabMutable => {
  const copy = structuredClone(flagship) as LabMutable;
  apply(copy);
  return copy;
};

const TAMPERS: { name: string; expectedCheck: string; apply: (pkg: LabMutable) => void }[] = [
  {
    name: "one changed character in the released letter",
    expectedCheck: "contents",
    apply: (pkg) => {
      const hash = Object.keys(pkg.contents)[0] as string;
      const body = pkg.contents[hash] as string;
      pkg.contents[hash] = `${body.startsWith("X") ? "Y" : "X"}${body.slice(1)}`;
    },
  },
  {
    name: "manifest signature swapped for another record's genuine signature",
    expectedCheck: "manifest.signature",
    apply: (pkg) => {
      pkg.manifest.signature.value = (pkg.records.evaluations[0] as { signature: { value: string } }).signature.value;
    },
  },
  {
    name: "last hash-chain event removed",
    expectedCheck: "chain.head",
    apply: (pkg) => {
      pkg.records.events.splice(pkg.records.events.length - 1, 1);
    },
  },
  {
    name: "entry added to the embedded revocation list",
    expectedCheck: "revocation.binding",
    apply: (pkg) => {
      pkg.revocationList.entries = [{ keyId: "ed25519:00000000000000000000000000000000", revokedAt: "2026-11-21T12:00:00.000Z", reason: "Added in the verification laboratory" }];
    },
  },
];

test("lab baseline: the untouched flagship verifies in fail-closed mode under the pin (both verifiers)", async () => {
  const js = await verifyPackage(structuredClone(flagship), { trustedKeys: structuredClone(flagshipKeys), tsaRootFingerprint: PIN, failClosed: true });
  assert.equal(js.valid, true, js.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));
  assert.deepEqual(js.warningClaims, ["synthetic"], "only the synthetic-data notice remains");
  assert.ok(js.verifiedClaims.includes("revocation"), "the bound revocation list is a verified claim");
  assert.ok(js.verifiedClaims.includes("timestamp"), "the pinned timestamp is a verified claim");

  const py = pyVerify(flagship, ["--fail-closed"]);
  assert.equal(py.valid, true, `python verifier must agree the untouched flagship verifies (errors: ${py.errorIds.join(", ")})`);
});

for (const tamper of TAMPERS) {
  test(`lab tamper: ${tamper.name} -> ${tamper.expectedCheck} (both verifiers)`, async () => {
    const copy = tamperedCopy(tamper.apply);

    const js = await verifyPackage(structuredClone(copy), { trustedKeys: structuredClone(flagshipKeys), tsaRootFingerprint: PIN, failClosed: true });
    assert.equal(js.valid, false, "JS verifier must reject the tampered copy");
    assert.ok(
      js.checks.some((c) => c.severity === "error" && c.id === tamper.expectedCheck),
      `JS verifier must report ${tamper.expectedCheck} (got: ${js.checks.filter((c) => c.severity === "error").map((c) => c.id).join(", ")})`,
    );

    const py = pyVerify(copy);
    assert.equal(py.valid, false, "Python verifier must reject the tampered copy");
    assert.ok(py.errorIds.includes(tamper.expectedCheck), `Python verifier must report ${tamper.expectedCheck} (got: ${py.errorIds.join(", ")})`);
  });
}

// Repeated tamper-verify cycles: the laboratory's whole interaction model
// is "verify, tamper, re-verify, tamper again" in one page session. Live
// QC (2026-12-04) saw tamper re-verification hang with no result on
// successive clicks. The engine side of that path is pinned here: every
// cycle runs on a fresh clone of the untouched sample (exactly what the
// page does), the tampered copy is rejected with its named check every
// time, and the untouched sample still verifies after the cycles — no
// state from one run may leak into the next.
test("lab repeated cycles: tamper-verify three times per tamper, baseline still verifies", async () => {
  for (const tamper of TAMPERS) {
    for (let cycle = 1; cycle <= 3; cycle += 1) {
      const copy = tamperedCopy(tamper.apply);
      const js = await verifyPackage(structuredClone(copy), { trustedKeys: structuredClone(flagshipKeys), tsaRootFingerprint: PIN, failClosed: true });
      assert.equal(js.valid, false, `cycle ${cycle}: JS verifier must reject the copy tampered by ${tamper.name}`);
      assert.ok(
        js.checks.some((c) => c.severity === "error" && c.id === tamper.expectedCheck),
        `cycle ${cycle}: JS verifier must report ${tamper.expectedCheck} for ${tamper.name}`,
      );
      const base = await verifyPackage(structuredClone(flagship), { trustedKeys: structuredClone(flagshipKeys), tsaRootFingerprint: PIN, failClosed: true });
      assert.equal(base.valid, true, `cycle ${cycle}: the untouched flagship must still verify after tamper cycle for ${tamper.name}`);
    }
  }
});
