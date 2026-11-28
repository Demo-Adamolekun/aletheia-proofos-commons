// Unit tests for the v22 crypto hardening:
//   * TOTP secret envelopes are bound to their owner by AAD (D4)
//     (src/server/crypto/envelope.ts + src/server/auth/totp-store.ts)
//   * verifyEnvelope rejects schemaless payloads and future-dated
//     signatures (src/server/crypto/signing.ts)
// Pure crypto + a fake store: no server, no database.

import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign as edSign } from "node:crypto";
import {
  decryptSecret,
  decryptSecretDetailed,
  encryptSecret,
  loadContentKek,
  secretAadForOwner,
} from "../../src/server/crypto/envelope.js";
import { loadTotpSecretAsync } from "../../src/server/auth/totp-store.js";
import { signPayload, verifyEnvelope } from "../../src/server/crypto/signing.js";
import { type KeyMetadata } from "../../src/server/crypto/keystore.js";

const KEK_B64 = randomBytes(32).toString("base64");
const kek = loadContentKek({ kekBase64: KEK_B64, kekFile: null });
if (!kek) throw new Error("test setup: KEK did not load");

function fakeTotpApp(rows: Record<string, { secret: string; secret_envelope: string | null; enabled: number }>) {
  return {
    store: { get: async (_sql: string, userId: string) => rows[userId] },
    config: { totpKekBase64: KEK_B64, totpKekFile: null },
  } as unknown as Parameters<typeof loadTotpSecretAsync>[0];
}

test("crypto-v22: owner-bound AAD differs per owner; legacy AAD is the constant", () => {
  assert.equal(secretAadForOwner("alice"), "aletheia-secret/v1:totp:alice");
  assert.notEqual(secretAadForOwner("alice"), secretAadForOwner("bob"));
  assert.equal(secretAadForOwner(), "aletheia-secret/v1:totp");
  assert.equal(secretAadForOwner(null), "aletheia-secret/v1:totp");
});

test("crypto-v22: an owner-bound envelope decrypts only for its owner; the detailed result reports binding", () => {
  const env = encryptSecret("JBSWY3DPEHPK3PXP", kek, "alice");
  assert.deepEqual(decryptSecretDetailed(env, kek, "alice"), { secret: "JBSWY3DPEHPK3PXP", ownerBound: true });
  assert.equal(decryptSecret(env, kek, "alice"), "JBSWY3DPEHPK3PXP");
  assert.throws(() => decryptSecret(env, kek, "bob"));
  assert.throws(() => decryptSecret(env, kek, undefined), "an owner-bound envelope must not fall back to the legacy AAD for the wrong caller");
  assert.throws(() => decryptSecretDetailed(env, kek, "bob"));
});

test("crypto-v22: a legacy (pre-v22) envelope still decrypts and reports ownerBound: false", () => {
  const env = encryptSecret("JBSWY3DPEHPK3PXP", kek);
  assert.deepEqual(decryptSecretDetailed(env, kek, "alice"), { secret: "JBSWY3DPEHPK3PXP", ownerBound: false });
  assert.equal(decryptSecret(env, kek, "alice"), "JBSWY3DPEHPK3PXP");
});

test("crypto-v22: totp-store round-trips owner-bound envelopes and reports legacy rows as unbound", async () => {
  const rows: Record<string, { secret: string; secret_envelope: string | null; enabled: number }> = {};
  const app = fakeTotpApp(rows);
  // storeTotpSecretAsync writes through app.store.run — the fake store has
  // no run, so seed the row the way the store would: envelope + enabled.
  rows["alice"] = { secret: "", secret_envelope: JSON.stringify(encryptSecret("JBSWY3DPEHPK3PXP", kek, "alice")), enabled: 1 };
  const loaded = await loadTotpSecretAsync(app, "alice");
  assert.deepEqual(loaded, { secret: "JBSWY3DPEHPK3PXP", enabled: true, encrypted: true, legacy: false, ownerBound: true });
  // Swap the envelope into Bob's row: Bob's load must fail closed.
  rows["bob"] = { secret: "", secret_envelope: rows["alice"]!.secret_envelope, enabled: 1 };
  await assert.rejects(() => loadTotpSecretAsync(app, "bob"), (e: unknown) => (e as { code?: string }).code === "TOTP_UNAVAILABLE");
  // A legacy pre-v22 envelope loads for its owner, reported unbound.
  rows["carol"] = { secret: "", secret_envelope: JSON.stringify(encryptSecret("JBSWY3DPEHPK3PXQ", kek)), enabled: 0 };
  assert.deepEqual(await loadTotpSecretAsync(app, "carol"), { secret: "JBSWY3DPEHPK3PXQ", enabled: false, encrypted: true, legacy: false, ownerBound: false });
});

// -------------------------------------------------------------------------------- verifyEnvelope

function makeKeyPair(validFrom = "2026-01-01T00:00:00.000Z") {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x as string, "base64url");
  const keyId = `ed25519:${raw.toString("hex").slice(0, 32)}`;
  const meta: KeyMetadata = {
    keyId,
    alg: "Ed25519",
    publicKey: raw.toString("base64url"),
    fingerprint: raw.toString("hex"),
    status: "active" as const,
    validFrom,
    validUntil: null,
    revokedAt: null,
    revocationReason: null,
  };
  const store = {
    activeKeyId: keyId,
    sign: (message: Uint8Array) => ({ keyId, signature: edSign(null, message, privateKey) }),
  };
  return { meta, store };
}

test("crypto-v22: verifyEnvelope accepts a well-formed envelope and rejects a tampered signature", () => {
  const { meta, store } = makeKeyPair();
  const env = signPayload(store as never, { schema: "aletheia.test/v1", value: "ok" }, "2026-06-01T12:00:00.000Z");
  assert.deepEqual(verifyEnvelope(env, [meta], { nowIso: "2026-06-01T12:00:00.000Z" }), { valid: true, reason: "OK" });
  const tampered = structuredClone(env);
  const sig = Buffer.from(tampered.signature.value, "base64url");
  sig[0] = sig[0]! ^ 0x01;
  tampered.signature.value = sig.toString("base64url");
  assert.deepEqual(verifyEnvelope(tampered, [meta], { nowIso: "2026-06-01T12:00:00.000Z" }), { valid: false, reason: "BAD_SIGNATURE" });
  assert.deepEqual(verifyEnvelope(env, []), { valid: false, reason: "UNKNOWN_KEY" });
});

test("crypto-v22: verifyEnvelope rejects payloads without a schema (MALFORMED_ENVELOPE)", () => {
  const { meta, store } = makeKeyPair();
  const noSchema = signPayload(store as never, {} as never, "2026-06-01T12:00:00.000Z");
  assert.deepEqual(verifyEnvelope(noSchema, [meta]), { valid: false, reason: "MALFORMED_ENVELOPE" });
  const emptySchema = signPayload(store as never, { schema: "" } as never, "2026-06-01T12:00:00.000Z");
  assert.deepEqual(verifyEnvelope(emptySchema, [meta]), { valid: false, reason: "MALFORMED_ENVELOPE" });
  const arrayPayload = signPayload(store as never, [] as never, "2026-06-01T12:00:00.000Z");
  assert.deepEqual(verifyEnvelope(arrayPayload, [meta]), { valid: false, reason: "MALFORMED_ENVELOPE" });
});

test("crypto-v22: verifyEnvelope rejects future-dated signatures beyond skew, allows within-skew", () => {
  const { meta, store } = makeKeyPair();
  const future = signPayload(store as never, { schema: "aletheia.test/v1", value: "future" }, "2026-06-02T00:00:00.000Z");
  assert.deepEqual(verifyEnvelope(future, [meta], { nowIso: "2026-06-01T00:00:00.000Z" }), { valid: false, reason: "SIGNED_IN_FUTURE" });
  // 1 minute of skew is within the default 5-minute allowance.
  const nearFuture = signPayload(store as never, { schema: "aletheia.test/v1", value: "near" }, "2026-06-01T00:01:00.000Z");
  assert.deepEqual(verifyEnvelope(nearFuture, [meta], { nowIso: "2026-06-01T00:00:00.000Z" }), { valid: true, reason: "OK" });
  // A caller can tighten the skew to zero.
  assert.deepEqual(verifyEnvelope(nearFuture, [meta], { nowIso: "2026-06-01T00:00:00.000Z", maxFutureSkewMs: 0 }), {
    valid: false,
    reason: "SIGNED_IN_FUTURE",
  });
});

test("crypto-v22: verifyEnvelope still rejects revoked keys and signatures outside key validity", () => {
  const { meta, store } = makeKeyPair();
  const env = signPayload(store as never, { schema: "aletheia.test/v1", value: "ok" }, "2026-06-01T12:00:00.000Z");
  assert.deepEqual(verifyEnvelope(env, [{ ...meta, status: "revoked" as const }]), { valid: false, reason: "KEY_REVOKED" });
  const early = signPayload(store as never, { schema: "aletheia.test/v1", value: "early" }, "2025-06-01T12:00:00.000Z");
  assert.deepEqual(verifyEnvelope(early, [meta], { nowIso: "2026-06-01T00:00:00.000Z" }), { valid: false, reason: "SIGNED_OUTSIDE_KEY_VALIDITY" });
});
