// Decode the binary CMS TSA test fixtures from committed base64 text.
//
// The 14 binary fixtures (.der / .tsr) in tests/fixtures/tsa/ cannot be
// pushed through the project's text-only GitHub push path, so they are NOT
// committed as binaries. The committed source of truth is the base64 text
// next to them (tests/fixtures/tsa/*.b64), encoded from the exact bytes
// minted by ~/workspace/tools/tsa-test/generate-fixtures.mjs (see
// tests/fixtures/tsa/README.md). This script regenerates the binaries
// before the tests run and verifies every decoded file against its
// recorded SHA-256, so a corrupt or truncated .b64 fails LOUDLY here
// instead of surfacing later as a confusing ENOENT or a wrong test
// verdict. It never invents fixture bytes: if a .b64 file is missing or
// its hash does not match, it throws and the build fails.
//
// Wiring: scripts/build.mjs calls decodeTsaFixtures() first, so every
// `npm run test:*` (each starts with `npm run build`) decodes before the
// tests run. It is also runnable standalone:
//   node scripts/decode-tsa-fixtures.mjs
//
// Idempotent: a binary that already exists with the recorded hash is
// left untouched. A binary with a WRONG hash is overwritten with the
// decoded bytes (and re-verified) — the .b64 is authoritative, so a stale
// or hand-edited binary can never silently change what the tests verify.
// The decoded binaries are git-ignored (see .gitignore); never commit
// them — the .b64 text is what gets pushed.
//
// Usage: node scripts/decode-tsa-fixtures.mjs

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// SHA-256 of the decoded bytes, recorded when the .b64 files were made
// from the minted fixtures. Update a hash ONLY together with its .b64
// file, and only from the output of generate-fixtures.mjs — never by
// hand to make a failing check pass. The .tsr hashes are mirrored in
// TSR_SHA256 in verifier/python/test_aletheia_verify.py (the Python
// tests decode hermetically when no build has run); update both.
export const TSA_FIXTURE_SHA256 = {
  "expired-token.der": "3371d0f258afa7e1cc885e47ab719d88695abe724494937963354dd4869053a7",
  "expired.tsr": "6fa101f16eef9416ce329ce0372aeeea5e87d0f5e72cf070e120de112d302949",
  "noeku-token.der": "6b96f6af5bb542cac6ba24cd48054774f90040ddfdecdd3f309d54d5682aa3c9",
  "noeku.tsr": "12ae2d207fd01ff0128c6eacecd7d591fa63d8dd2e0afcde21036cc0512cbf63",
  "tampered-content.tsr": "9643929edd2eb5581c2679e5baea678d1adb041b3b53f55a35616164dfbdca43",
  "tampered-signature.tsr": "8637e9a65bcebdf737151313836764a6bc98033f5fee28a2fcea071aa10a5a95",
  "untrusted-token.der": "e1b2f57a2e86a21381f2f24abd8679731f90ca41afcdad699d670c4f207116c5",
  "untrusted.tsr": "63cc7e6972f3e9c5fa9c502953849ab49b55f77e2dfc4fde03e5694101fd1c94",
  "valid-ecdsa-token.der": "91a9fd5590a396c73f96409549d450d0fbf9f9bfd5d18f689b2819d0d68288b7",
  "valid-ecdsa.tsr": "ff371d646e4c5410345812079778f31a058e4c444456e85af585542ce9ce6fb7",
  "valid-token.der": "d5eb7106bb87068b7634a6bbcadfcde58b87a27324ad10002065579331861bcb",
  "valid.tsr": "fe32ec49ac6d7a760bd5f99b0afa06cf937868dd2588aaedd850f9f708a03eac",
  "wrong-nonce-token.der": "9752d19cf93c2f05ecd29203d59b58677c95dfa4d943d3521950d02960eb3cfd",
  "wrong-nonce.tsr": "376536a3c6475b79455fef8e25dcd3c729e6fb89c326ca80755f286e43bde25c",
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURE_DIR = join(root, "tests", "fixtures", "tsa");

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Decode every tests/fixtures/tsa/*.b64 into its binary fixture,
 * verifying the SHA-256 of the decoded bytes. Returns the list of files
 * written (empty when everything was already present and correct).
 * Throws on a missing .b64 file, undecodable base64, or a hash mismatch.
 */
export function decodeTsaFixtures() {
  mkdirSync(FIXTURE_DIR, { recursive: true });
  const written = [];
  for (const [name, expectedHash] of Object.entries(TSA_FIXTURE_SHA256)) {
    const b64Path = join(FIXTURE_DIR, `${name}.b64`);
    const binPath = join(FIXTURE_DIR, name);
    if (!existsSync(b64Path)) {
      throw new Error(`[decode-tsa-fixtures] FAILED: missing committed fixture text: ${b64Path}`);
    }
    // Always decode + hash-verify the .b64, even when a good binary is
    // already present: the .b64 is the committed source of truth, and a
    // corrupt .b64 must fail the build rather than hide behind a stale
    // binary left in the working tree.
    const b64 = readFileSync(b64Path, "utf8").replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) {
      throw new Error(`[decode-tsa-fixtures] FAILED: ${b64Path} is not valid base64`);
    }
    const decoded = Buffer.from(b64, "base64");
    const actualHash = sha256Hex(decoded);
    if (actualHash !== expectedHash) {
      throw new Error(
        `[decode-tsa-fixtures] FAILED: ${name} decoded from ${b64Path} but SHA-256 mismatch: got ${actualHash}, expected ${expectedHash}. ` +
          "The .b64 file is corrupt or was edited without updating TSA_FIXTURE_SHA256 — re-encode from the minted fixture, never edit the hash to match.",
      );
    }
    if (existsSync(binPath)) {
      if (sha256Hex(readFileSync(binPath)) === expectedHash) continue;
      console.log(`[decode-tsa-fixtures] ${name}: existing binary has a wrong hash, regenerating from .b64`);
    }
    writeFileSync(binPath, decoded);
    written.push(name);
  }
  if (written.length > 0) {
    console.log(`[decode-tsa-fixtures] decoded ${written.length} TSA fixture(s): ${written.join(", ")}`);
  } else {
    console.log("[decode-tsa-fixtures] all 14 TSA fixtures present with matching SHA-256");
  }
  return written;
}

// Standalone: `node scripts/decode-tsa-fixtures.mjs`.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  decodeTsaFixtures();
}
