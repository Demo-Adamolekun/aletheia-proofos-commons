// Envelope encryption unit tests (v19 WS5, V18-OPS-003).
// AES-256-GCM, per-item DEK wrapped under the KEK; decrypt re-checks SHA-256.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { decryptContent, encryptContent, loadContentKek } from "../../src/server/crypto/envelope.js";
import { sha256Hex } from "../../src/server/crypto/hash.js";

const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64") })!;

describe("envelope encryption", () => {
  test("round-trip returns the plaintext and identifies the KEK", () => {
    const body = "Dear Jordan Example, synthetic notice text.";
    const env = encryptContent(body, kek);
    assert.equal(env.kekId, kek.id);
    assert.equal(decryptContent(env, kek, sha256Hex(Buffer.from(body, "utf8"))), body);
  });

  test("two encryptions of the same plaintext differ (random DEK and IV)", () => {
    const a = encryptContent("same", kek);
    const b = encryptContent("same", kek);
    assert.notEqual(a.ciphertext, b.ciphertext);
    assert.notEqual(a.dekWrapped, b.dekWrapped);
  });

  test("tampered ciphertext fails the GCM tag check", () => {
    const env = encryptContent("secret", kek);
    const tampered = { ...env, ciphertext: Buffer.from("AAAA", "base64").toString("base64") + env.ciphertext.slice(8) };
    assert.throws(() => decryptContent(tampered, kek, sha256Hex(Buffer.from("secret", "utf8"))));
  });

  test("tampered wrapped DEK fails", () => {
    const env = encryptContent("secret", kek);
    const tampered = { ...env, dekWrapped: env.dekWrapped.slice(0, -4) + "AAAA" };
    assert.throws(() => decryptContent(tampered, kek, sha256Hex(Buffer.from("secret", "utf8"))));
  });

  test("a different KEK cannot open the envelope", () => {
    const other = loadContentKek({ kekBase64: randomBytes(32).toString("base64") })!;
    const env = encryptContent("secret", kek);
    assert.throws(() => decryptContent(env, other, sha256Hex(Buffer.from("secret", "utf8"))), /different KEK/);
  });

  test("a wrong expected hash fails even with the right KEK", () => {
    const env = encryptContent("secret", kek);
    assert.throws(() => decryptContent(env, kek, sha256Hex(Buffer.from("other", "utf8"))));
  });

  test("KEK must be exactly 32 bytes; absent KEK means encryption off", () => {
    assert.equal(loadContentKek({}), null);
    assert.throws(() => loadContentKek({ kekBase64: randomBytes(16).toString("base64") }), /32 bytes/);
  });
});
