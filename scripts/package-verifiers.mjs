#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// package-verifiers.mjs — F9 (v23 Phase 4) verifier release packaging.
// Produces single-file verifier releases in dist-verifier/:
//   aletheia-verify.mjs        (bundled JS verifier, esbuild)
//   aletheia_verify.py         (Python verifier, already single-file)
//   SHA256SUMS                 (sha256 of each file)
//   SHA256SUMS.sig.json        (root signature over SHA256SUMS)
// The signature MUST be by the institution root key. NO REAL ROOT KEY
// EXISTS (OWNER hardware-token ceremony pending), so:
//   --test-root   generates a TEST-ONLY root at run time, signs with it,
//                 and labels every artefact TEST-ONLY. This exercises
//                 the mechanism only; it is NOT a root-signed release.
//   (no flag)     refuses: real-root signing is BLOCKED on the ceremony.
// Run `npm run build` first (the JS bundle is produced by the build).
import { createHash, generateKeyPairSync, sign as edSign, verify as edVerify } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const testMode = process.argv.includes("--test-root");
if (!testMode) {
  console.error("BLOCKED: no real root key exists (OWNER hardware-token ceremony pending). Re-run with --test-root to exercise the mechanism with a TEST-ONLY root; never present that signature as the institution root's.");
  process.exit(2);
}
const jsBundle = join(root, "dist/web/downloads/aletheia-verify.mjs");
const pyFile = join(root, "verifier/python/aletheia_verify.py");
if (!existsSync(jsBundle)) { console.error("missing dist/web/downloads/aletheia-verify.mjs — run npm run build first"); process.exit(2); }
const outDir = join(root, "dist-verifier");
mkdirSync(outDir, { recursive: true });
copyFileSync(jsBundle, join(outDir, "aletheia-verify.mjs"));
copyFileSync(pyFile, join(outDir, "aletheia_verify.py"));
// Smoke: both single files run standalone from the release directory.
try { execFileSync(process.execPath, [join(outDir, "aletheia-verify.mjs"), "--help"], { stdio: "pipe" }); } catch (e) { if (e.status !== 2) throw e; /* JS --help exits 2 (usage) by design; reaching usage proves the bundle runs */ }
execFileSync("python3", ["-I", join(outDir, "aletheia_verify.py"), "--self-test"], { stdio: "pipe" });
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const sums = `TEST-ONLY RELEASE — signed with a test root, NOT the institution root.\n${sha(join(outDir, "aletheia-verify.mjs"))}  aletheia-verify.mjs\n${sha(join(outDir, "aletheia_verify.py"))}  aletheia_verify.py\n`;
writeFileSync(join(outDir, "SHA256SUMS"), sums);
const pair = generateKeyPairSync("ed25519");
const rawPub = Buffer.from(pair.publicKey.export({ format: "jwk" }).x, "base64url");
const rootFingerprint = createHash("sha256").update(rawPub).digest("hex");
const signature = edSign(null, Buffer.from(sums, "utf8"), pair.privateKey);
const sigDoc = {
  format: "aletheia.verifier-release-checksums/v1",
  testOnly: true,
  note: "TEST-ONLY root generated at packaging time; private key not retained. Real-root-signed checksums are BLOCKED on the OWNER hardware-token ceremony.",
  rootFingerprint,
  rootPublicKey: rawPub.toString("base64url"),
  sha256sumsSha256: createHash("sha256").update(sums).digest("hex"),
  signatureB64u: Buffer.from(signature).toString("base64url"),
};
if (!edVerify(null, Buffer.from(sums, "utf8"), pair.publicKey, signature)) throw new Error("self-verify of checksum signature failed");
writeFileSync(join(outDir, "SHA256SUMS.sig.json"), JSON.stringify(sigDoc, null, 2) + "\n");
console.log(`TEST-ONLY verifier release packaged in dist-verifier/ (test root ${rootFingerprint.slice(0, 16)}…). Real-root signing BLOCKED on the OWNER ceremony.`);
