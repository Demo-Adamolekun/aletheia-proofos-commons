import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verify as edVerify } from "node:crypto";
import { canonicalize, CanonicalizationError } from "../../core/canonical.js";
import { scanText, applyRedactions, passesLuhn } from "../../core/redaction-scan.js";
import { validatePolicyDefinition, defaultPolicyDefinition } from "../../core/policy.js";
import { KeyStore, keyIdFor, publicKeyFromRaw } from "../../src/server/crypto/keystore.js";
import { signPayload, signingInput, verifyEnvelope, SIGNATURE_DOMAIN } from "../../src/server/crypto/signing.js";
import { hashPassword, verifyPassword } from "../../src/server/crypto/passwords.js";
import { openRecord, sealRecord } from "../../src/server/crypto/hash.js";
import { computeEventHash, verifyChain, type ChainEvent } from "../../src/server/events.js";

test("canonical JSON: sorted keys, no whitespace, JCS string escaping", () => {
  assert.equal(canonicalize({ b: 1, a: [true, null, "x"], c: { z: 0, y: -5 } }), '{"a":[true,null,"x"],"b":1,"c":{"y":-5,"z":0}}');
  assert.equal(canonicalize("é\n\u0001 "), '"é\\n\\u0001 "');
  assert.equal(canonicalize({ "￿": 1, "\u{1F600}": 2 }), '{"\u{1F600}":2,"￿":1}', "UTF-16 code-unit order");
});

test("canonical JSON rejects values that independent implementations could serialize differently", () => {
  for (const bad of [1.5, NaN, Infinity, -0, 2 ** 53, undefined, () => 1, new Date(0), { a: undefined }, "\ud800", 10n]) {
    assert.throws(() => canonicalize(bad as unknown), CanonicalizationError, String(bad));
  }
  const cyclic: Record<string, unknown> = {};
  cyclic["self"] = cyclic;
  assert.throws(() => canonicalize(cyclic), CanonicalizationError);
});

test("sealed records detect any change to the stored JSON", () => {
  const sealed = sealRecord({ id: "x", n: 1 });
  assert.equal(openRecord(sealed.json, sealed.hash).valid, true);
  assert.equal(openRecord(sealed.json.replace('"n":1', '"n":2'), sealed.hash).valid, false);
  assert.equal(openRecord('{"n":1,"id":"x"}', sealed.hash).valid, false, "non-canonical JSON is rejected");
});

test("keystore: Ed25519 key IDs derive from the key; files are private; rotation destroys the old private key", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-keys-"));
  try {
    const { store, created } = KeyStore.initialize(dir, null, "2026-01-01T00:00:00.000Z");
    assert.equal(created, true);
    const first = store.list()[0]!;
    assert.equal(first.keyId, keyIdFor(Buffer.from(first.publicKey, "base64url")));
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    const privFile = join(dir, "private", `${first.keyId.replace(":", "_")}.pem`);
    assert.equal(statSync(privFile).mode & 0o777, 0o600);
    assert.ok(!readFileSync(join(dir, "keyset.json"), "utf8").includes("PRIVATE"), "keyset.json holds public data only");

    const env = signPayload(store, { schema: "test/v1", n: 1 }, "2026-01-02T00:00:00.000Z");
    assert.equal(verifyEnvelope(env, store.list()).valid, true);

    const { newKeyId, retiredKeyId } = store.rotate("2026-02-01T00:00:00.000Z");
    assert.equal(retiredKeyId, first.keyId);
    assert.equal(existsSync(privFile), false, "retired private key destroyed");
    assert.equal(store.activeKeyId, newKeyId);
    assert.equal(verifyEnvelope(env, store.list()).valid, true, "old signatures remain verifiable");

    const forgedLate = { ...env, signature: { ...env.signature, signedAt: "2026-03-01T00:00:00.000Z" } };
    assert.equal(verifyEnvelope(forgedLate, store.list()).reason, "SIGNED_OUTSIDE_KEY_VALIDITY");

    store.revoke(first.keyId, "test", "2026-03-01T00:00:00.000Z");
    assert.equal(verifyEnvelope(env, store.list()).reason, "KEY_REVOKED");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("keystore with a passphrase encrypts private keys at rest", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-keys-"));
  try {
    const { store } = KeyStore.initialize(dir, "a long passphrase for tests", "2026-01-01T00:00:00.000Z");
    const pem = readFileSync(join(dir, "private", `${store.activeKeyId.replace(":", "_")}.pem`), "utf8");
    assert.match(pem, /ENCRYPTED PRIVATE KEY/);
    assert.throws(() => KeyStore.open(dir, "wrong passphrase"));
    assert.equal(KeyStore.open(dir, "a long passphrase for tests").activeKeyId, store.activeKeyId);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("signatures bind algorithm, key ID, time and the domain prefix", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-keys-"));
  try {
    const { store } = KeyStore.initialize(dir, null, "2026-01-01T00:00:00.000Z");
    const env = signPayload(store, { schema: "test/v1", value: "a" }, "2026-01-02T00:00:00.000Z");
    const key = publicKeyFromRaw(store.list()[0]!.publicKey);
    const sig = Buffer.from(env.signature.value, "base64url");
    assert.equal(edVerify(null, signingInput(env.payload, "Ed25519", env.signature.keyId, env.signature.signedAt), key, sig), true);
    const withoutDomain = Buffer.from(canonicalize({ alg: "Ed25519", keyId: env.signature.keyId, payload: env.payload, signedAt: env.signature.signedAt }));
    assert.equal(edVerify(null, withoutDomain, key, sig), false, "signature is not valid outside its domain");
    assert.ok(SIGNATURE_DOMAIN.endsWith("\n"));
    for (const mutate of [
      (e: any) => (e.payload.value = "b"),
      (e: any) => (e.signature.signedAt = "2026-01-03T00:00:00.000Z"),
      (e: any) => (e.payload.schema = "other/v1"),
    ]) {
      const copy = JSON.parse(JSON.stringify(env));
      mutate(copy);
      assert.equal(verifyEnvelope(copy, store.list()).valid, false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("passwords: scrypt with stored parameters; short passwords refused", () => {
  const params = { N: 1024, r: 8, p: 1 };
  const h = hashPassword("a sufficiently long password", params);
  assert.match(h, /^scrypt\$1024\$8\$1\$/);
  assert.equal(verifyPassword("a sufficiently long password", h), true);
  assert.equal(verifyPassword("a sufficiently long passworD", h), false);
  assert.throws(() => hashPassword("short", params));
  assert.notEqual(hashPassword("a sufficiently long password", params), h, "salted");
});

test("hash chain verification detects edits, deletions and reordering", () => {
  const events: ChainEvent[] = [];
  let prev: string | null = null;
  for (let seq = 1; seq <= 4; seq += 1) {
    const payload = { n: seq };
    const base: Omit<ChainEvent, "eventHash" | "payload"> = { scope: "matter:x", seq, eventId: `evt_${seq}`, type: "t", occurredAt: "2026-01-01T00:00:00.000Z", actor: { kind: "system", userId: null }, payloadHash: sealRecord(payload).hash, subjectHash: null, prevHash: prev };
    const e: ChainEvent = { ...base, payload, eventHash: computeEventHash(base) };
    events.push(e);
    prev = e.eventHash;
  }
  assert.equal(verifyChain(events).valid, true);
  const edited = JSON.parse(JSON.stringify(events)) as ChainEvent[];
  edited[1]!.payload = { n: 99 };
  assert.equal(verifyChain(edited).valid, false);
  assert.equal(verifyChain([events[0]!, events[2]!, events[3]!]).valid, false);
  assert.equal(verifyChain([events[1]!, events[0]!, events[2]!, events[3]!]).valid, false);
});

test("redaction scan: categories, ordinal fingerprints, Luhn filtering, merged redactions", () => {
  const text = "Call 555-201-3344, email jo@example.invalid, SSN 123-45-6789, card 4111-1111-1111-1111, ref 1234 5678 9012 3456, A-123-456-789, acct no. 12345678, DOB: 1/2/1990";
  const fps = scanText(text).map((f) => f.fingerprint);
  assert.deepEqual(fps, ["ssn#1", "payment_card#1", "bank_account#1", "alien_number#1", "date_of_birth#1", "phone#1", "email#1"]);
  assert.equal(passesLuhn("4111111111111111"), true);
  assert.equal(passesLuhn("1234567890123456"), false);
  const redacted = applyRedactions(text, scanText(text));
  assert.equal(scanText(redacted).length, 0);
  assert.match(redacted, /\[REDACTED:ssn\]/);
});

test("policy validation: default policy is valid; unknown fields and floor violations are rejected", () => {
  assert.equal(validatePolicyDefinition(defaultPolicyDefinition()).ok, true);
  const extra = { ...defaultPolicyDefinition(), bypass: true };
  assert.equal(validatePolicyDefinition(extra).ok, false);
  const def = defaultPolicyDefinition() as any;
  def.actionRules.send_client_notice.approvalTtlSeconds = 10;
  def.actionRules.send_client_notice.approverRoles = [];
  def.actionRules.wire_funds = def.actionRules.send_client_notice;
  const res = validatePolicyDefinition(def);
  assert.equal(res.ok, false);
  if (!res.ok) assert.ok(res.errors.length >= 3, res.errors.join("; "));
});
