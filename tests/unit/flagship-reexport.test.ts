// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Plan-to-10 task 17a (v23): the flagship sample, re-exported with a bound
// revocation list.
//
// The flagship sample is the package the reviewer documents present as the
// one to verify (docs/REVIEWER_FAST_PATH.md §3, docs/VERIFICATION_DEMO.md):
// tests/fixtures/tsa/v2-package-cms.json. It is a v21-era export whose
// embedded revocation list is unbound (no manifest revocationListHash), so
// both verifiers warn that a swapped list cannot be detected for it.
// tests/fixtures/flagship/flagship-package.json is the same matter
// re-exported through the current export path
// (scripts/reexport-flagship-sample.mjs): same records, same embedded
// list, manifest re-signed with the list's digest committed via
// revocationListHash (audit D1 binding).
//
// This test pins the contract:
//   1. the re-export's manifest revocationListHash equals the digest of
//      its embedded list, and the records / contents / embedded list are
//      the flagship's own, carried over unchanged;
//   2. the re-export verifies in BOTH independent verifiers, and the
//      revocation claim is fully verified (no revocation warning);
//   3. an ALTERED embedded list is rejected by both verifiers with the
//      revocation.binding error;
//   4. a SWAPPED embedded list — a different list, validly signed by a
//      trusted key, so only the binding can catch it — is likewise
//      rejected by both verifiers with revocation.binding;
//   5. the ORIGINAL flagship fixture is untouched: it still verifies in
//      default mode and still carries the legacy unbound-list warning.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { revocationListDigest, signRevocationList } from "../../src/server/crypto/revocation.js";

const ROOT = packageRoot();
const PY = join(ROOT, "verifier", "python", "aletheia_verify.py");
const readJson = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

const original = readJson("tests/fixtures/tsa/v2-package-cms.json");
const originalKeys = readJson("tests/fixtures/tsa/v2-package-cms-trusted-keys.json");
const reexport = readJson("tests/fixtures/flagship/flagship-package.json");
const reexportKeys = readJson("tests/fixtures/flagship/flagship-trusted-keys.json");
const PIN = readJson("tests/fixtures/tsa/manifest.json").fingerprints.rootCa as string;

const scratch = mkdtempSync(join(tmpdir(), "aletheia-flagship-test-"));
let counter = 0;

function pyVerify(pkg: unknown, trusted: unknown, extra: string[] = []): { valid: boolean; errors: { id: string }[]; warningClaims: string[] } {
  counter += 1;
  const pkgPath = join(scratch, `pkg-${counter}.json`);
  const keysPath = join(scratch, `keys-${counter}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(trusted));
  const res = spawnSync("python3", ["-I", PY, pkgPath, "--json", "--trusted-keys", keysPath, ...extra], { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string }[]; warningClaims: string[] };
  assert.equal(res.status, report.valid ? 0 : 1, "python exit status reflects validity");
  return { valid: report.valid, errors: report.checks.filter((c) => c.severity === "error"), warningClaims: report.warningClaims };
}

test("flagship re-export: manifest binds the embedded revocation list (D1 digest)", () => {
  assert.equal(reexport.format, "aletheia.evidence-package/v2");
  assert.equal(reexport.manifest.payload.schema, "aletheia.verification-manifest/v2");
  assert.equal(reexport.manifest.payload.matterId, original.manifest.payload.matterId, "same matter as the flagship");
  assert.equal(reexport.manifest.payload.matterReference, original.manifest.payload.matterReference);
  assert.equal(
    reexport.manifest.payload.revocationListHash,
    revocationListDigest(reexport.revocationList),
    "manifest revocationListHash must equal the digest of the embedded signed revocation list",
  );
  // Carried over unchanged: the signed history and the current list itself.
  assert.deepEqual(reexport.records, original.records, "records are the flagship's own, byte-for-byte");
  assert.deepEqual(reexport.contents, original.contents, "contents are the flagship's own, byte-for-byte");
  assert.deepEqual(reexport.revocationList, original.revocationList, "the embedded list is the flagship's current list, unchanged");
  assert.deepEqual(reexport.systemChain, original.systemChain, "system chain carried over unchanged");
});

test("flagship re-export: verifies in both verifiers, revocation claim fully verified", async () => {
  const js = await verifyPackage(structuredClone(reexport), { trustedKeys: structuredClone(reexportKeys), tsaRootFingerprint: PIN });
  assert.equal(js.valid, true, js.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));
  assert.ok(js.verifiedClaims.includes("revocation"), "revocation is a verified claim, not a warning");
  assert.deepEqual(js.warningClaims, ["synthetic"], "only the synthetic-data notice remains under the pin");

  const py = pyVerify(reexport, reexportKeys, ["--tsa-root-fingerprint", PIN]);
  assert.equal(py.valid, true, py.errors.map((c) => c.id).join(", "));
  assert.deepEqual(py.warningClaims, ["synthetic"], "python verifier agrees: only the synthetic warning remains");
});

test("flagship re-export: an altered embedded list is rejected by both verifiers (revocation.binding)", async () => {
  const altered = structuredClone(reexport);
  altered.revocationList = {
    ...altered.revocationList,
    entries: [{ keyId: "ed25519:00000000000000000000000000000000", revokedAt: "2026-11-21T12:00:00.000Z", reason: "altered after export" }],
  };
  assert.notEqual(revocationListDigest(altered.revocationList), reexport.manifest.payload.revocationListHash);

  const js = await verifyPackage(structuredClone(altered), { trustedKeys: structuredClone(reexportKeys), tsaRootFingerprint: PIN });
  assert.equal(js.valid, false, "JS verifier must reject an altered revocation list");
  assert.ok(js.checks.some((c) => c.severity === "error" && c.id === "revocation.binding"), "JS verifier reports revocation.binding");

  const py = pyVerify(altered, reexportKeys, ["--tsa-root-fingerprint", PIN]);
  assert.equal(py.valid, false, "Python verifier must reject an altered revocation list");
  assert.ok(py.errors.some((c) => c.id === "revocation.binding"), "Python verifier reports revocation.binding");
});

test("flagship re-export: a swapped, validly-signed list is rejected by both verifiers (revocation.binding)", async () => {
  // Sign a DIFFERENT list with a fresh key and trust that key, so the
  // swapped list's own signature verifies — only the manifest binding can
  // catch the swap (the same construction as the P1-2 export test).
  const dir = mkdtempSync(join(tmpdir(), "aletheia-flagship-swap-"));
  try {
    const { store } = KeyStore.initialize(join(dir, "keys"), null, "2026-11-21T12:00:00.000Z");
    const swappedList = signRevocationList(store, {
      issuer: reexport.revocationList.issuer,
      issuedAt: "2026-11-21T12:00:00.000Z",
      entries: [{ keyId: "ed25519:11111111111111111111111111111111", revokedAt: "2026-11-21T12:00:00.000Z", reason: "swapped-in list" }],
    });
    const trusted = structuredClone(reexportKeys);
    trusted.keys.push(store.list()[0]);

    const swapped = structuredClone(reexport);
    swapped.revocationList = swappedList;

    const js = await verifyPackage(structuredClone(swapped), { trustedKeys: structuredClone(trusted), tsaRootFingerprint: PIN });
    assert.equal(js.valid, false, "JS verifier must reject a swapped revocation list");
    assert.ok(js.checks.some((c) => c.severity === "error" && c.id === "revocation.binding"), "JS verifier reports revocation.binding");

    const py = pyVerify(swapped, trusted, ["--tsa-root-fingerprint", PIN]);
    assert.equal(py.valid, false, "Python verifier must reject a swapped revocation list");
    assert.ok(py.errors.some((c) => c.id === "revocation.binding"), "Python verifier reports revocation.binding");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("flagship original fixture: untouched — still verifies, still warns the list is unbound", async () => {
  const js = await verifyPackage(structuredClone(original), { trustedKeys: structuredClone(originalKeys) });
  assert.equal(js.valid, true, "the v21-era flagship fixture still verifies in default mode");
  assert.ok(js.warningClaims.includes("revocation"), "legacy behaviour intact: the unbound list still warns");
  assert.equal(original.manifest.payload.revocationListHash, undefined, "the original fixture itself was not modified");
});
