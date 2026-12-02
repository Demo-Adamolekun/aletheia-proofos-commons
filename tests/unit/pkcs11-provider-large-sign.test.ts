// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Large-input signing through the real PKCS#11 CLI provider + SoftHSM2.
//
// Regression test for the pkcs11-tool chunking limit: `pkcs11-tool
// --sign --mechanism EDDSA` feeds its input to the token in chunks via
// C_SignUpdate, and Ed25519 is a single-shot mechanism, so SoftHSM2
// aborts any sign whose input exceeds the tool's 1024-byte chunk
// (measured: 1024 bytes succeeds, 1025 bytes fails). Production-sized
// payloads (gate evaluations, evidence manifests) exceed that limit, so
// the provider's sign() must reach the token through a single-shot
// C_Sign instead (scripts/pkcs11-sign-helper.py). These tests provision
// a REAL SoftHSM2 token (TEST ONLY PINs, temp dir deleted after), load
// the provider through Pkcs11Signer exactly as the key service does,
// sign 4096-byte and ~8 KB messages, and verify each signature with
// Node crypto against the token's public key.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createPublicKey, randomBytes, verify as edVerify } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Pkcs11Signer } from "../../src/server/crypto/signer.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();
const LIBRARY = "/usr/lib/softhsm/libsofthsm2.so";
const PIN = "4242";
const SO_PIN = "4343";
const PROVIDER = join(ROOT, "dist", "src", "server", "crypto", "pkcs11-cli-provider.js");

let workDir = "";
let slot = 0;
let signer: Pkcs11Signer | null = null;

function softEnv(): NodeJS.ProcessEnv {
  return { ...process.env, SOFTHSM2_CONF: join(workDir, "softhsm2.conf") };
}

before(async () => {
  workDir = mkdtempSync(join(tmpdir(), "aletheia-pkcs11-large-sign-"));
  mkdirSync(join(workDir, "tokens"), { recursive: true });
  writeFileSync(
    join(workDir, "softhsm2.conf"),
    `directories.tokendir = ${join(workDir, "tokens")}\nobjectstore.backend = file\nlog.level = ERROR\nslots.phantom = false\nslots.removable = false\n`,
  );
  process.env["SOFTHSM2_CONF"] = join(workDir, "softhsm2.conf");
  const initOut = execFileSync(
    "softhsm2-util",
    ["--init-token", "--slot", "0", "--label", "large-sign-test-token", "--pin", PIN, "--so-pin", SO_PIN],
    { encoding: "utf8", env: softEnv() },
  ) as string;
  const slotMatch = /slot (\d+)/.exec(initOut);
  assert.ok(slotMatch, `could not parse slot id from softhsm2-util output: ${initOut}`);
  slot = Number(slotMatch[1]);
  execFileSync(
    "pkcs11-tool",
    ["--module", LIBRARY, "--slot", String(slot), "--login", "--pin", PIN, "--keypairgen", "--key-type", "EC:edwards25519", "--usage-sign", "--label", "large-sign-key", "--id", "01"],
    { encoding: "utf8", env: softEnv(), stdio: "pipe" },
  );
  signer = new Pkcs11Signer({ libraryPath: LIBRARY, slot, keyLabel: "large-sign-key", pin: PIN });
  assert.equal(await signer.initialize(PROVIDER), true, "Pkcs11Signer must initialize against the real SoftHSM2 token");
});

after(() => {
  if (signer) signer.close();
  if (workDir) rmSync(workDir, { recursive: true, force: true });
  delete process.env["SOFTHSM2_CONF"];
});

function verifyWithTokenPublicKey(message: Buffer, signature: Buffer): boolean {
  assert.ok(signer);
  const meta = signer.activeKeyMetadata();
  const pub = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: meta.publicKey }, format: "jwk" });
  return edVerify(null, message, pub, signature);
}

test("provider signs a 4096-byte message via the real SoftHSM2 token (over the 1024-byte CLI chunk limit)", () => {
  assert.ok(signer);
  const message = randomBytes(4096);
  const { keyId, signature } = signer.sign(message);
  assert.equal(keyId, signer.activeKeyId);
  assert.equal(signature.length, 64);
  assert.equal(verifyWithTokenPublicKey(message, signature), true);
  // A tampered copy of the same large message must NOT verify.
  const tampered = Buffer.from(message);
  tampered[2048] = tampered[2048]! ^ 0x01;
  assert.equal(verifyWithTokenPublicKey(tampered, signature), false);
});

test("provider signs an ~8 KB message via the real SoftHSM2 token", () => {
  assert.ok(signer);
  const message = randomBytes(8192);
  const { signature } = signer.sign(message);
  assert.equal(signature.length, 64);
  assert.equal(verifyWithTokenPublicKey(message, signature), true);
});
