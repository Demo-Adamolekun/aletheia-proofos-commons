// SoftHSM2 Ed25519 re-verification through the repo's real PKCS#11
// interface (v20, V18-EVID-003).
//
// Drives Pkcs11Signer + the pkcs11-cli-provider (pkcs11-tool) against a
// REAL SoftHSM2 token — not the SoftHsmTestBackend software mimic. The
// token/key must already exist (see evidence/v20/crypto-reverify.log for
// the softhsm2-util / pkcs11-tool commands that provisioned it).
//
// Env:
//   SOFTHSM_LIBRARY  path to libsofthsm2.so (default /usr/lib/softhsm/libsofthsm2.so)
//   SOFTHSM_SLOT     slot id (default 1)
//   SOFTHSM_PIN      user PIN for the token (required; never logged)
//   SOFTHSM_LABEL    key label (default aletheia-reverify-key)
//   SOFTHSM2_CONF    softhsm2.conf path (passed through to the provider's
//                      pkcs11-tool children via the environment)
// Checks:
//   1. initialize() succeeds and activeKeyId is ed25519:<32 hex>.
//   2. sign() returns a 64-byte signature that Node Ed25519 verifies
//      against the signer's public key.
//   3. The same signature does NOT verify for a tampered message.
//   4. findKey for a wrong label fails (initialize returns false).
//   5. A second, different message signs and verifies (no state reuse bug).
// Exit 0 when every check passes. Requires a built dist/.

import { createHash, verify as nodeVerify, createPublicKey } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const library = process.env["SOFTHSM_LIBRARY"] ?? "/usr/lib/softhsm/libsofthsm2.so";
const slot = Number(process.env["SOFTHSM_SLOT"] ?? "1");
const pin = process.env["SOFTHSM_PIN"] ?? "";
const label = process.env["SOFTHSM_LABEL"] ?? "aletheia-reverify-key";
if (!pin) {
  console.error("SOFTHSM_PIN is required (user PIN for the SoftHSM token).");
  process.exit(2);
}

const { Pkcs11Signer } = await import(join(root, "dist/src/server/crypto/signer.js"));
const providerPath = join(root, "dist/src/server/crypto/pkcs11-cli-provider.js");

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const signer = new Pkcs11Signer({ libraryPath: library, slot, keyLabel: label, pin });
const ok = await signer.initialize(providerPath);
check("Pkcs11Signer.initialize()", ok, ok ? "" : "provider/session/key lookup failed");
if (!ok) {
  console.log("RESULT: SOFTHSM RE-VERIFY FAIL (initialize)");
  process.exit(1);
}
const keyId = signer.activeKeyId;
check("activeKeyId is ed25519:<32 hex>", /^ed25519:[0-9a-f]{32}$/.test(keyId), `keyId=${keyId}`);
const meta = signer.activeKeyMetadata();
const raw = Buffer.from(meta.publicKey, "base64url");
check("public key is 32 raw bytes", raw.length === 32, `bytes=${raw.length}`);
check("keyId matches SHA-256(public key)", keyId === `ed25519:${createHash("sha256").update(raw).digest("hex").slice(0, 32)}`);
const pub = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: raw.toString("base64url") }, format: "jwk" });

const msg = Buffer.from("Aletheia ProofOS v20 SoftHSM re-verification, 2026-11-22.", "utf8");
const { signature } = signer.sign(msg);
check("signature is 64 bytes", signature.length === 64, `bytes=${signature.length}`);
check("Node Ed25519 verifies the SoftHSM signature", nodeVerify(null, msg, pub, signature));
const tampered = Buffer.from(msg);
tampered[0] ^= 0x01;
check("NEGATIVE tampered message does NOT verify", !nodeVerify(null, tampered, pub, signature));
const msg2 = Buffer.from("Second message: the signer holds no per-message state.", "utf8");
const sig2 = signer.sign(msg2).signature;
check("second message signs and verifies", nodeVerify(null, msg2, pub, sig2) && !sig2.equals(signature));

const wrong = new Pkcs11Signer({ libraryPath: library, slot, keyLabel: "no-such-label", pin });
const wrongOk = await wrong.initialize(providerPath);
check("NEGATIVE wrong key label fails to initialize", wrongOk === false);

const pass = results.every((r) => r.ok);
console.log(`RESULT: SOFTHSM RE-VERIFY ${pass ? "PASS" : "FAIL"} (${results.filter((r) => r.ok).length}/${results.length} checks) keyId=${keyId}`);
process.exit(pass ? 0 : 1);
