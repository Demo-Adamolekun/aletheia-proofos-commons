#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// reexport-flagship-sample.mjs — Plan-to-10 task 17a (v23).
//
// Re-exports the flagship sample evidence package with a BOUND revocation
// list. The flagship is the package the reviewer documents present as the
// sample to verify (docs/REVIEWER_FAST_PATH.md §3, docs/VERIFICATION_DEMO.md):
// tests/fixtures/tsa/v2-package-cms.json. It is a v21-era export whose
// embedded revocation list is UNBOUND — its manifest carries no
// revocationListHash, so both verifiers warn that a swapped list cannot be
// detected for it (docs/VERIFICATION_DEMO.md, V21_TO_V22_ENGINEERING_AUDIT.md
// §D1). This script runs the package back through the current export path
// (src/server/proofspine/export-v2.ts upgradeToV2 with a revocation list),
// which commits the list's digest into the signed manifest. The original
// fixture is NOT modified: v1/v2 fixtures verify unchanged, and the CMS
// test vectors keep their package. The re-export is written to
// tests/fixtures/flagship/.
//
// What changes in the re-export, and what does not:
//   * records, contents, system chain, salted commitments and the embedded
//     revocation list are carried over byte-for-byte — same matter, same
//     signed history, same (empty) current list for the synthetic issuer;
//   * the manifest is re-signed by a FRESH synthetic release key (created
//     in a temporary keystore by this script; its private half never
//     leaves the temp dir and is never committed), with the payload
//     identical except for the added revocationListHash and, since
//     RFC-063, the sourceManifestHash citation of the producing tree. Signing times
//     reuse the original export's generatedAt so the package's internal
//     timeline is unchanged;
//   * the transparency log is a fresh one-leaf log whose tree head is
//     signed by the release key (the old log's leaf was the OLD manifest
//     envelope hash, so it cannot carry over);
//   * the timestamp is a NEW CMS token over the new manifest envelope
//     hash, minted by the same test-oracle as the original fixture
//     (`openssl ts -reply` with the synthetic test TSA PKI — see
//     tests/fixtures/tsa/README.md). The old token cannot carry over: it
//     attests the old envelope hash. The test PKI private keys live
//     outside this repo; set ALETHEIA_TEST_TSA_DIR to their directory
//     (default ~/workspace/tools/tsa-test). TEST ONLY: this PKI must
//     never timestamp real evidence or be pinned as a production anchor.
//   * the trusted-keys file for the re-export is the flagship's own,
//     plus the release key's public metadata.
//
// The script self-checks before writing: the manifest's
// revocationListHash must equal the digest of the embedded list; the
// re-export must verify in core/verify-core.js (with the TSA root pinned:
// the only warning left is the synthetic-data notice); it must also pass
// in --fail-closed terms under the pin; and a copy whose embedded list is
// altered must be rejected with the revocation.binding error.
//
// Usage: npm run build && node scripts/reexport-flagship-sample.mjs
// Output is not deterministic (fresh release key, fresh TSA serial and
// nonce per run) — the same is true of the original fixture generation.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCmsSignedData, parseDer, parseTstInfoDer } from "../core/cms.js";
import { verifyPackage } from "../core/verify-core.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FX = join(root, "tests", "fixtures", "tsa");
const OUT_DIR = join(root, "tests", "fixtures", "flagship");
const TSA_DIR = process.env["ALETHEIA_TEST_TSA_DIR"] ?? join(homedir(), "workspace", "tools", "tsa-test");
const POLICY = "1.3.6.1.4.1.99999.1";

const { KeyStore } = await import("../dist/src/server/crypto/keystore.js");
const { FileKeyStoreAsyncSigner } = await import("../dist/src/server/crypto/signer.js");
const { envelopeHash } = await import("../dist/src/server/crypto/signing.js");
const { verifyCmsTimestampToken } = await import("../dist/src/server/crypto/tsa.js");
const { revocationListDigest } = await import("../dist/src/server/crypto/revocation.js");
const { TransparencyLog } = await import("../dist/src/server/proofspine/transparency-log.js");
const { upgradeToV2 } = await import("../dist/src/server/proofspine/export-v2.js");
const { currentSourceManifestHash } = await import("../dist/src/server/source-manifest.js");

function fail(message) {
  process.stderr.write(`reexport-flagship-sample: ${message}\n`);
  process.exit(1);
}

for (const f of ["tsa-key.pem", "tsa-cert.pem", "ca-cert.pem"]) {
  if (!existsSync(join(TSA_DIR, f))) {
    fail(`test TSA PKI file ${f} not found in ${TSA_DIR} — set ALETHEIA_TEST_TSA_DIR to the test PKI directory (see tests/fixtures/tsa/README.md). The PKI is synthetic test material and is never committed.`);
  }
}

const flagship = JSON.parse(readFileSync(join(FX, "v2-package-cms.json"), "utf8"));
const flagshipKeys = JSON.parse(readFileSync(join(FX, "v2-package-cms-trusted-keys.json"), "utf8"));
const tsaManifest = JSON.parse(readFileSync(join(FX, "manifest.json"), "utf8"));
const PIN = tsaManifest.fingerprints.rootCa;
const nowIso = flagship.manifest.payload.generatedAt;

const scratch = mkdtempSync(join(tmpdir(), "aletheia-flagship-reexport-"));
try {
  // Fresh synthetic release key (temporary keystore; never committed).
  const { store } = KeyStore.initialize(join(scratch, "keys"), null, nowIso);
  const releaseSigner = new FileKeyStoreAsyncSigner(store);
  const releaseKey = releaseSigner.activeKeyMetadata();

  // The v1-package input for the exporter's upgrade step: the flagship's
  // own records and manifest payload, exactly as a fresh v1 build of the
  // same matter would present them.
  const v1 = {
    format: "aletheia.evidence-package/v1",
    notice: flagship.notice,
    manifest: flagship.manifest,
    records: flagship.records,
    contents: flagship.contents,
    embeddedKeyset: flagship.embeddedKeyset,
  };

  const log = new TransparencyLog(join(scratch, "transparency-log.json"), releaseSigner);
  const pkg = await upgradeToV2(v1, {
    releaseSigner,
    transparencyLog: log,
    tsaClient: null,
    revocationList: flagship.revocationList,
    // RFC-063: the v1 input predates the Source Manifest, so its manifest
    // carries no citation; the re-export is produced by THIS tree, so it
    // cites this tree's committed manifest (regenerate the manifest after
    // re-exporting — the fixture files are themselves in manifest scope).
    sourceManifestHash: currentSourceManifestHash(),
    systemEvents: flagship.systemChain?.events ?? null,
    systemAttestations: flagship.systemChain?.attestations ?? null,
    migrationCheckpoint: flagship.migrationCheckpoint ?? null,
    saltedCommitments: flagship.saltedCommitments ?? [],
    nowIso,
  });

  // The embedded keyset is a convenience copy for verifiers (never a trust
  // anchor); include the release key so it covers every signature in the
  // package, mirroring buildEvidencePackageV2's event-key append.
  const embedded = pkg.embeddedKeyset;
  if (!embedded.keys.some((k) => k.keyId === releaseKey.keyId)) embedded.keys.push(releaseKey);

  // New CMS timestamp over the NEW manifest envelope hash (test-oracle).
  const manifestHash = envelopeHash(pkg.manifest);
  const reqPath = join(scratch, "reexport.tsq");
  const respPath = join(scratch, "reexport.tsr");
  execFileSync("openssl", ["ts", "-query", "-digest", manifestHash, "-sha256", "-cert", "-out", reqPath], { stdio: "pipe" });
  execFileSync(
    "openssl",
    ["ts", "-reply", "-queryfile", reqPath, "-out", respPath, "-signer", "tsa-cert.pem", "-inkey", "tsa-key.pem", "-chain", "ca-cert.pem", "-tspolicy", POLICY],
    { cwd: TSA_DIR, stdio: "pipe" },
  );
  const respDer = readFileSync(respPath);
  const respRoot = parseDer(new Uint8Array(respDer), 0).node;
  if (respRoot.tag !== 0x30 || respRoot.children.length < 2) fail("openssl ts -reply did not return a TimeStampResp");
  const tokenDer = Buffer.from(respRoot.children[1].raw);
  const cmsCheck = await verifyCmsTimestampToken(tokenDer, manifestHash, {
    pinnedCertPath: join(FX, "ca-cert.pem"),
    pinnedCertFingerprint: PIN,
  });
  if (!cmsCheck.verified) fail(`minted CMS token does not verify against the pinned test root: ${cmsCheck.reason}`);
  const cms = parseCmsSignedData(new Uint8Array(tokenDer));
  const tst = parseTstInfoDer(new Uint8Array(cms.eContent));
  pkg.timestamp = {
    format: "aletheia.rfc3161-timestamp/v1",
    tstInfo: tst,
    tokenFormat: "aletheia-cms-token/v1",
    cmsVerification: "verified-native",
    tsaCertFingerprint: PIN,
    tokenDerB64u: tokenDer.toString("base64url"),
  };
  pkg.timestampUnavailableReason = null;

  const trustedKeys = {
    format: flagshipKeys.format,
    issuer: flagshipKeys.issuer,
    generatedAt: new Date().toISOString(),
    keys: [...flagshipKeys.keys, releaseKey],
  };

  // ---- self-checks (the committed tests re-assert these independently) ----
  if (pkg.manifest.payload.revocationListHash !== revocationListDigest(pkg.revocationList)) {
    fail("manifest revocationListHash does not equal the digest of the embedded revocation list");
  }
  const pinned = await verifyPackage(structuredClone(pkg), { trustedKeys, tsaRootFingerprint: PIN });
  if (!pinned.valid) fail(`re-export does not verify (pinned): ${pinned.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("; ")}`);
  if (JSON.stringify(pinned.warningClaims) !== JSON.stringify(["synthetic"])) {
    fail(`expected only the synthetic warning under the pin, got warningClaims=${JSON.stringify(pinned.warningClaims)}`);
  }
  const failClosed = await verifyPackage(structuredClone(pkg), { trustedKeys, tsaRootFingerprint: PIN, failClosed: true });
  if (!failClosed.valid) fail("re-export does not pass fail-closed mode under the pin");
  const tampered = structuredClone(pkg);
  tampered.revocationList = { ...tampered.revocationList, entries: [{ keyId: "ed25519:00000000000000000000000000000000", revokedAt: nowIso, reason: "tamper check" }] };
  const tamperedReport = await verifyPackage(tampered, { trustedKeys, tsaRootFingerprint: PIN });
  if (tamperedReport.valid || !tamperedReport.checks.some((c) => c.severity === "error" && c.id === "revocation.binding")) {
    fail("altered revocation list was not rejected with the revocation.binding error");
  }

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, "flagship-package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  writeFileSync(join(OUT_DIR, "flagship-trusted-keys.json"), `${JSON.stringify(trustedKeys, null, 2)}\n`);
  process.stdout.write(
    [
      "flagship re-export written:",
      `  package:     tests/fixtures/flagship/flagship-package.json`,
      `  trustedKeys: tests/fixtures/flagship/flagship-trusted-keys.json`,
      `  matter:      ${pkg.manifest.payload.matterReference} (${pkg.manifest.payload.matterId})`,
      `  release key: ${releaseKey.keyId} (fresh synthetic key; private half discarded with the temp keystore)`,
      `  bound list:  revocationListHash ${pkg.manifest.payload.revocationListHash.slice(0, 16)}… == digest of the embedded list`,
      `  timestamp:   CMS token over the new manifest envelope hash, genTime ${tst.genTime}, test TSA (TEST ONLY)`,
      `  self-check:  verifies under the pin (only the synthetic warning remains); passes fail-closed under the pin; altered list rejected with revocation.binding`,
      "",
    ].join("\n"),
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
