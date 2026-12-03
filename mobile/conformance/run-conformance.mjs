// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// run-conformance.mjs — Phase One mobile conformance harness, v1.
//
// Executes the pinned corpus (mobile/conformance/corpus/, 18 items,
// SHA-256-pinned in corpus-manifest.json) against the shared
// verification core (core/) TWICE:
//
//   1. with the platform WebCrypto provider (Node's globalThis.crypto),
//      the same implementation the CLI and browser verifiers use; and
//   2. with the production mobile provider (mobile/src/crypto/
//      subtle-provider.mjs) injected through the shared seam
//      (core/subtle.js).
//
// For every case the two runs must agree claim-for-claim (valid,
// errorCount, verified / unverified / warning claim sets), and must
// equal the corpus manifest's expected record — which itself records
// the JS + Python claim-level agreement from the M0.2 corpus pinning.
// Explorer cases are additionally compared against the precomputed
// JS outputs pinned in the corpus. The flagship package is also run
// through the fail-closed matrix: pinned TSA root verifies; unpinned
// fails closed on the timestamp claim alone; tampered packages fail
// closed in both modes.
//
// This harness is the mobile port's column of the §50 differential
// matrix. A disagreement is a defect: the harness exits 1 and no
// equivalence is claimed. It runs under Node 22 (CI) — it makes no
// Hermes, JSC, emulator, or device claim of any kind; on-device
// behaviour remains unproven until the M1 device half can run.
//
// Usage: node mobile/conformance/run-conformance.mjs [--json]
// Requires the mobile tree's dependencies to be installed
// (npm ci in mobile/) for the production provider's libraries.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const corpusDir = join(here, "corpus");
const manifest = JSON.parse(readFileSync(join(corpusDir, "corpus-manifest.json"), "utf8"));

const { setSubtleProvider } = await import(join(repoRoot, "core", "subtle.js"));
const { parseEvidenceJson, decodeEvidenceBytes, verifyPackage } = await import(join(repoRoot, "core", "verify-core.js"));
const { canonicalize } = await import(join(repoRoot, "core", "canonical.js"));
const { decide } = await import(join(repoRoot, "core", "gate-decision.js"));
const { createMobileSubtle } = await import(join(here, "..", "src", "crypto", "subtle-provider.mjs"));

const jsonOut = process.argv.includes("--json");
const results = [];
let failures = 0;
function record(id, mode, ok, note = "") {
  results.push({ id, mode, ok, note });
  if (!ok) failures++;
  if (!jsonOut) console.log(`${ok ? "PASS" : "FAIL"}  ${id}  [${mode}]${note ? " " + note : ""}`);
}
const setEq = (a, b) => {
  const A = [...a].sort();
  const B = [...b].sort();
  return A.length === B.length && A.every((x, i) => x === B[i]);
};
const claimsOf = (r) => ({ valid: r.valid, errorCount: r.errorCount, verified: r.verifiedClaims, unverified: r.unverifiedClaims, warning: r.warningClaims });
const sameOutcome = (a, b) =>
  a.valid === b.valid && a.errorCount === b.errorCount && setEq(a.verified, b.verified) && setEq(a.unverified, b.unverified) && setEq(a.warning, b.warning);
const readCorpus = (rel) => readFileSync(join(corpusDir, rel));
const readPkg = (rel) => parseEvidenceJson(decodeEvidenceBytes(readCorpus(rel)));
const sha256hex = (buf) => createHash("sha256").update(buf).digest("hex");

async function runItem(item, mode) {
  const bytes = readCorpus(item.pathInCorpus);
  if (sha256hex(bytes) !== item.sha256 || bytes.length !== item.sizeBytes) {
    record(item.id, mode, false, "corpus copy does not match its pinned SHA-256/size");
    return;
  }
  if (item.kind.startsWith("trust material")) {
    record(item.id, mode, true, "pin verified (trust material, no invocation)");
    return;
  }
  if (item.kind.startsWith("precomputed")) {
    // Reference outputs: the pin is the check; they are consumed by the
    // explorer package cases below.
    record(item.id, mode, true, "pin verified (precomputed reference)");
    return;
  }
  if (item.kind.startsWith("derived-vector (canonicalization")) {
    const vec = JSON.parse(bytes.toString("utf8"));
    let ok = true;
    for (const c of vec.cases) {
      const canon = canonicalize(c.input);
      const digestBuf = await (async () => {
        const { getSubtle } = await import(join(repoRoot, "core", "subtle.js"));
        return new Uint8Array(await getSubtle().digest("SHA-256", new TextEncoder().encode(canon)));
      })();
      const digest = [...digestBuf].map((b) => b.toString(16).padStart(2, "0")).join("");
      if (canon !== c.canonical || digest !== c.sha256) ok = false;
    }
    record(item.id, mode, ok, `${vec.cases.length} canonicalization cases`);
    return;
  }
  if (item.kind.startsWith("derived-vector (gate decision")) {
    const vec = JSON.parse(bytes.toString("utf8"));
    const out = decide(vec.inputSnapshot, vec.policyDefinition);
    const reasons = out.reasons ?? out.reasonCodes ?? [];
    record(item.id, mode, out.decision === item.expected.decision && setEq(reasons, item.expected.reasons), `decision=${out.decision}`);
    return;
  }
  // Evidence packages.
  const options = {};
  const trustFile = item.trustInputs?.files?.[0];
  if (trustFile) options.trustedKeys = readPkg(trustFile.pathInCorpus);
  if (item.trustInputs?.tsaRootFingerprint) options.tsaRootFingerprint = item.trustInputs.tsaRootFingerprint;
  const pkg = readPkg(item.pathInCorpus);
  const res = await verifyPackage(pkg, options);
  const exp = item.expected;
  const ok =
    res.valid === exp.valid &&
    setEq(res.verifiedClaims, exp.verifiedClaims) &&
    setEq(res.unverifiedClaims, exp.unverifiedClaims) &&
    setEq(res.warningClaims, exp.warningClaims);
  record(item.id, mode, ok, `valid=${res.valid} errors=${res.errorCount}`);
  if (!ok && !jsonOut) {
    console.log(`   expected: ${JSON.stringify({ valid: exp.valid, v: exp.verifiedClaims, u: exp.unverifiedClaims, w: exp.warningClaims })}`);
    console.log(`   actual:   ${JSON.stringify({ valid: res.valid, v: res.verifiedClaims, u: res.unverifiedClaims, w: res.warningClaims })}`);
  }
  // Explorer cases: compare against the pinned precomputed JS output.
  if (item.id.startsWith("explorer-") && !item.id.includes("precomputed")) {
    const pre = JSON.parse(readCorpus(`explorer/${item.id.replace("explorer-", "")}-js-output.json`).toString("utf8"));
    const preOutcome = { valid: pre.valid, errorCount: pre.errorCount, verified: pre.verifiedClaims, unverified: pre.unverifiedClaims, warning: pre.warningClaims };
    record(item.id + " vs precomputed JS output", mode, sameOutcome(claimsOf(res), preOutcome));
  }
  // Fail-closed matrix dimensions.
  if (item.id === "flagship-package") {
    const fcPinned = await verifyPackage(pkg, { ...options, failClosed: true });
    record("flagship fail-closed + TSA pin", mode, fcPinned.valid === true && setEq(fcPinned.verifiedClaims, exp.verifiedClaims), `valid=${fcPinned.valid}`);
    const fcUnpinned = await verifyPackage(pkg, { trustedKeys: options.trustedKeys, failClosed: true });
    record(
      "flagship fail-closed, no TSA pin",
      mode,
      fcUnpinned.valid === false && setEq(fcUnpinned.unverifiedClaims, ["timestamp"]),
      `valid=${fcUnpinned.valid} unverified=${JSON.stringify(fcUnpinned.unverifiedClaims)}`,
    );
    const ordUnpinned = await verifyPackage(pkg, { trustedKeys: options.trustedKeys });
    record(
      "flagship ordinary, no TSA pin",
      mode,
      ordUnpinned.valid === true && ordUnpinned.warningClaims.includes("timestamp") && !ordUnpinned.verifiedClaims.includes("timestamp"),
      `valid=${ordUnpinned.valid}`,
    );
  }
  if (item.id.includes("tampered")) {
    const fc = await verifyPackage(pkg, { ...options, failClosed: true });
    record(item.id + " fail-closed", mode, fc.valid === false, `valid=${fc.valid}`);
  }
  return claimsOf(res);
}

const perMode = {};
for (const mode of ["platform", "mobile-provider"]) {
  setSubtleProvider(mode === "platform" ? null : { subtle: createMobileSubtle() });
  if (!jsonOut) console.log(`===== provider mode: ${mode} =====`);
  perMode[mode] = {};
  for (const item of manifest.items) {
    const outcome = await runItem(item, mode);
    if (outcome) perMode[mode][item.id] = outcome;
  }
}
// Cross-mode claim-for-claim equality for every package case.
for (const id of Object.keys(perMode.platform)) {
  const ok = sameOutcome(perMode.platform[id], perMode["mobile-provider"][id]);
  record(`cross-mode equality: ${id}`, "both", ok);
}
setSubtleProvider(null);

if (jsonOut) console.log(JSON.stringify({ failures, results }, null, 2));
else console.log(failures === 0 ? "CONFORMANCE: ALL PASS" : `CONFORMANCE: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
