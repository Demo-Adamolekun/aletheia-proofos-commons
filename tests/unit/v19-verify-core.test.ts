// V19 unit tests for core/verify-core.js — the largest coverage gap found by
// node --experimental-test-coverage on 2026-11-21 (17.64% line coverage from
// unit tests alone; the rest was exercised only via integration tests that need
// a running server). These tests run with no server, no database and no network:
// they sign with a fresh local Ed25519 keypair and verify the v18 synthetic
// v17 package that ships in evidence/v18/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../../core/canonical.js";
import {
  decodeEvidenceBytes,
  parseEvidenceJson,
  EvidenceJsonError,
  base64urlDecode,
  sha256Hex,
  loadTrustedKeys,
  loadKeysetStatement,
  isUsablePublicKey,
  verifyEnvelope,
  verifyPackage,
  SIGNATURE_DOMAIN,
  TRUSTED_KEYS_FORMAT,
  KEYSET_FORMAT,
  PURPOSE_DOMAINS,
} from "../../core/verify-core.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/, node and bun). */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const repoRoot = findRoot();
const syntheticPkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
const syntheticKeys = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-public-keys.json"), "utf8"));

function nestedEmpty(n: number): unknown {
  let v: unknown = [];
  for (let i = 1; i < n; i += 1) v = [v];
  return v;
}

const VALID_FROM = "2026-01-01T00:00:00.000Z";
const SIGNED_AT = "2026-06-01T12:00:00.000Z";

function makeKey(overrides: Record<string, unknown> = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" });
  const raw = Buffer.from(jwk.x as string, "base64url");
  const fingerprint = createHashHex(raw);
  const keyId = `ed25519:${fingerprint.slice(0, 32)}`;
  return {
    priv: privateKey,
    publicKeyB64u: raw.toString("base64url"),
    fingerprint,
    keyId,
    meta: {
      keyId,
      alg: "Ed25519",
      publicKey: raw.toString("base64url"),
      fingerprint,
      status: "active",
      validFrom: VALID_FROM,
      validUntil: null,
      ...overrides,
    },
  };
}

// sha256Hex is async; the fingerprint needs a sync hash here.
import { createHash } from "node:crypto";
function createHashHex(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function signEnvelope(key: ReturnType<typeof makeKey>, payload: unknown, signedAt = SIGNED_AT) {
  const message = new TextEncoder().encode(SIGNATURE_DOMAIN + canonicalize({ alg: "Ed25519", keyId: key.keyId, payload, signedAt }));
  const value = sign(null, message, key.priv).toString("base64url");
  return { payload, signature: { alg: "Ed25519", keyId: key.keyId, signedAt, value } };
}

function keysetFor(key: ReturnType<typeof makeKey>) {
  return { format: TRUSTED_KEYS_FORMAT, keys: [key.meta] };
}

test("decodeEvidenceBytes: valid UTF-8 passes, invalid bytes and BOM handling are strict", () => {
  assert.equal(decodeEvidenceBytes(new TextEncoder().encode('{"a":1}')), '{"a":1}');
  assert.throws(() => decodeEvidenceBytes(new Uint8Array([0x7b, 0xff, 0x7d])), EvidenceJsonError);
  // A byte-order mark is kept by the decoder (ignoreBOM) so the strict parser refuses it.
  const withBom = decodeEvidenceBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d]));
  assert.equal(withBom.charCodeAt(0), 0xfeff);
  assert.throws(() => parseEvidenceJson(withBom), EvidenceJsonError);
});

test("parseEvidenceJson: strict JSON — duplicates, fractions, exponents, -0, big ints, depth, trailing data", () => {
  assert.deepEqual(parseEvidenceJson('{"b":[1,2],"a":null}'), { b: [1, 2], a: null });
  assert.deepEqual(parseEvidenceJson("[]"), []);
  assert.equal(parseEvidenceJson("9007199254740991"), 9007199254740991);
  for (const bad of [
    '{"a":1,"a":2}',
    "1.5",
    "1e3",
    "-0",
    "9007199254740992",
    '{"a":1} extra',
    '{"a":',
    '"unterminated',
    '"bad\u0001char"',
    '{"a" 1}',
    "[1,]",
    "tru",
    "",
    "  ",
  ]) {
    assert.throws(() => parseEvidenceJson(bad), EvidenceJsonError, bad);
  }
  const deep = "[".repeat(202) + "]".repeat(202);
  assert.throws(() => parseEvidenceJson(deep), /too deep/);
  assert.throws(() => parseEvidenceJson("[".repeat(201) + "1" + "]".repeat(201)), /too deep/);
  assert.deepEqual(parseEvidenceJson("[".repeat(201) + "]".repeat(201)), nestedEmpty(201), "201 nested arrays are the accepted boundary");
  const ok = parseEvidenceJson('{"__proto__":{"polluted":true}}') as Record<string, unknown>;
  assert.equal(Object.prototype.hasOwnProperty.call(ok, "__proto__"), true);
  assert.equal(({} as Record<string, unknown>)["polluted"], undefined, "__proto__ must stay an ordinary member");
});

test("base64urlDecode and sha256Hex: known vectors and rejected alphabets", async () => {
  assert.equal(new TextDecoder().decode(base64urlDecode("aGVsbG8")), "hello");
  assert.equal(base64urlDecode("").length, 0);
  assert.equal(base64urlDecode("AB").length, 1);
  for (const bad of ["a+b", "a/b", "ab=", "a b", 123, null]) {
    assert.throws(() => base64urlDecode(bad as unknown as string), /invalid base64url/);
  }
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(await sha256Hex(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(await sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
});

test("loadTrustedKeys: a well-formed keyset loads; fingerprint, key ID, algorithm and length are checked", async () => {
  const key = makeKey();
  const { keys, problems } = await loadTrustedKeys(keysetFor(key));
  assert.deepEqual(problems, []);
  assert.equal(keys.size, 1);
  assert.equal(keys.get(key.keyId)?.publicKey, key.publicKeyB64u);

  const badFormat = await loadTrustedKeys({ format: "other/v1", keys: [] });
  assert.equal(badFormat.keys.size, 0);
  assert.ok(badFormat.problems.length > 0);
  const notArray = await loadTrustedKeys({ format: TRUSTED_KEYS_FORMAT, keys: "nope" });
  assert.equal(notArray.keys.size, 0);
  assert.ok(notArray.problems.length > 0);
  assert.equal((await loadTrustedKeys(null)).keys.size, 0);

  const wrongFp = await loadTrustedKeys({ format: TRUSTED_KEYS_FORMAT, keys: [{ ...key.meta, fingerprint: "0".repeat(64) }] });
  assert.equal(wrongFp.keys.size, 0);
  assert.match(wrongFp.problems.join(" "), /fingerprint/);
  const wrongId = await loadTrustedKeys({ format: TRUSTED_KEYS_FORMAT, keys: [{ ...key.meta, keyId: "ed25519:00000000000000000000000000000000" }] });
  assert.equal(wrongId.keys.size, 0);
  assert.match(wrongId.problems.join(" "), /key ID/);
  const wrongAlg = await loadTrustedKeys({ format: TRUSTED_KEYS_FORMAT, keys: [{ ...key.meta, alg: "RS256" }] });
  assert.equal(wrongAlg.keys.size, 0);
  const shortKey = makeKey();
  const shortRaw = Buffer.from(shortKey.publicKeyB64u, "base64url").subarray(0, 31);
  const shortFp = createHashHex(shortRaw);
  const short = await loadTrustedKeys({
    format: TRUSTED_KEYS_FORMAT,
    keys: [{ keyId: `ed25519:${shortFp.slice(0, 32)}`, alg: "Ed25519", publicKey: shortRaw.toString("base64url"), fingerprint: shortFp, status: "active", validFrom: VALID_FROM, validUntil: null }],
  });
  assert.equal(short.keys.size, 0);
});

function metaForRaw(raw: Buffer) {
  const fingerprint = createHashHex(raw);
  return {
    keyId: `ed25519:${fingerprint.slice(0, 32)}`,
    alg: "Ed25519",
    publicKey: raw.toString("base64url"),
    fingerprint,
    status: "active",
    validFrom: VALID_FROM,
    validUntil: null,
  };
}

const ED25519_P = (1n << 255n) - 19n;
function encodeY(y: bigint, signBit = 0): Buffer {
  let v = (y & ((1n << 255n) - 1n)) | (BigInt(signBit) << 255n);
  const out = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) { out[i] = Number(v & 255n); v >>= 8n; }
  return out;
}

// The small-order encodings (both sign variants) plus non-canonical encodings of the
// identity point and of y = p itself. Every one must be refused when trust is loaded:
// under the identity key the verification equation reduces to R = [s]B, which anyone
// can satisfy for any message, and non-canonical encodings are accepted by some crypto
// libraries and refused by others, which would let the two verifiers disagree.
const WEAK_PUBLIC_KEYS: [string, Buffer][] = [
  ["identity", Buffer.from("0100000000000000000000000000000000000000000000000000000000000000", "hex")],
  ["identity, sign bit set", Buffer.from("0100000000000000000000000000000000000000000000000000000000000080", "hex")],
  ["all zero", Buffer.alloc(32)],
  ["all zero, sign bit set", Buffer.from("0000000000000000000000000000000000000000000000000000000000000080", "hex")],
  ["order-4 point", Buffer.from("ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", "hex")],
  ["order-8 point", Buffer.from("c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a", "hex")],
  ["order-8 point, other sign", Buffer.from("c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa", "hex")],
  ["order-8 point (26e8…)", Buffer.from("26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05", "hex")],
  ["order-8 point (26e8…), other sign", Buffer.from("26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85", "hex")],
  ["non-canonical identity (y = 1 + p)", encodeY(1n + ED25519_P)],
  ["y = p", encodeY(ED25519_P)],
];

test("isUsablePublicKey: genuine keys pass; small-order and non-canonical encodings fail", () => {
  const key = makeKey();
  assert.equal(isUsablePublicKey(Buffer.from(key.publicKeyB64u, "base64url")), true);
  for (const [name, raw] of WEAK_PUBLIC_KEYS) {
    assert.equal(isUsablePublicKey(raw), false, name);
  }
  assert.equal(isUsablePublicKey(Buffer.alloc(31)), false, "short input");
});

test("loadTrustedKeys: small-order and non-canonical keys are refused at load", async () => {
  for (const [name, raw] of WEAK_PUBLIC_KEYS) {
    const { keys, problems } = await loadTrustedKeys({ format: TRUSTED_KEYS_FORMAT, keys: [metaForRaw(raw)] });
    assert.equal(keys.size, 0, name);
    assert.match(problems.join(" "), /not a usable Ed25519 public key/, name);
  }
});

function keysetStatement(root: ReturnType<typeof makeKey>, entries: unknown[], issuedAt = "2026-01-01T00:00:00.000Z") {
  const payload = { schema: KEYSET_FORMAT, format: KEYSET_FORMAT, issuer: "TEST-ONLY", issuedAt, rootPublicKey: root.publicKeyB64u, entries };
  const msg = new TextEncoder().encode(PURPOSE_DOMAINS.keyset + canonicalize({ alg: "Ed25519", keyId: root.keyId, payload, purpose: "keyset", signedAt: issuedAt }));
  const value = sign(null, msg, root.priv).toString("base64url");
  return {
    format: KEYSET_FORMAT, issuer: "TEST-ONLY", issuedAt, rootFingerprint: root.fingerprint, rootPublicKey: root.publicKeyB64u, entries,
    signature: { alg: "Ed25519", keyId: root.keyId, signedAt: issuedAt, value, purpose: "keyset" },
  };
}

test("loadKeysetStatement: a small-order entry key and a small-order root key are refused", async () => {
  const root = makeKey();
  const identity = Buffer.from("0100000000000000000000000000000000000000000000000000000000000000", "hex");
  const weakEntry = { ...metaForRaw(identity), purpose: "release" };
  const stmt = keysetStatement(root, [weakEntry]);
  const res = await loadKeysetStatement(stmt, root.fingerprint);
  assert.equal(res.keys.size, 0);
  assert.match(res.problems.join(" "), /not a usable Ed25519 public key/);

  const weakRootMeta = metaForRaw(identity);
  const weakRootStmt = {
    format: KEYSET_FORMAT, issuer: "TEST-ONLY", issuedAt: "2026-01-01T00:00:00.000Z",
    rootFingerprint: weakRootMeta.fingerprint, rootPublicKey: weakRootMeta.publicKey, entries: [],
    signature: { alg: "Ed25519", keyId: weakRootMeta.keyId, signedAt: "2026-01-01T00:00:00.000Z", value: Buffer.alloc(64).toString("base64url"), purpose: "keyset" },
  };
  const rootRes = await loadKeysetStatement(weakRootStmt, weakRootMeta.fingerprint);
  assert.match(rootRes.problems.join(" "), /keyset root key is not a usable Ed25519 public key/);
});

test("verifyEnvelope: OK, tampering, unknown/revoked/out-of-validity keys, malformed envelopes", async () => {
  const key = makeKey();
  const { keys } = await loadTrustedKeys(keysetFor(key));
  const payload = { schema: "test/v1", value: "a" };
  const env = signEnvelope(key, payload);
  assert.deepEqual(await verifyEnvelope(env, keys), { ok: true, reason: "OK" });

  const tamperedPayload = signEnvelope(key, payload);
  (tamperedPayload.payload as Record<string, unknown>)["value"] = "b";
  assert.deepEqual(await verifyEnvelope(tamperedPayload, keys), { ok: false, reason: "BAD_SIGNATURE" });

  const tamperedSig = signEnvelope(key, payload);
  const sigBytes = Buffer.from(tamperedSig.signature.value, "base64url");
  sigBytes[0] = sigBytes[0]! ^ 1;
  tamperedSig.signature.value = sigBytes.toString("base64url");
  assert.deepEqual(await verifyEnvelope(tamperedSig, keys), { ok: false, reason: "BAD_SIGNATURE" });

  const other = makeKey();
  const otherEnv = signEnvelope(other, payload);
  assert.deepEqual(await verifyEnvelope(otherEnv, keys), { ok: false, reason: "UNTRUSTED_OR_UNKNOWN_KEY" });

  const revoked = makeKey({ status: "revoked" });
  const { keys: revokedKeys } = await loadTrustedKeys(keysetFor(revoked));
  assert.deepEqual(await verifyEnvelope(signEnvelope(revoked, payload), revokedKeys), { ok: false, reason: "KEY_REVOKED" });
  assert.deepEqual(await verifyEnvelope(env, keys, new Set([key.keyId])), { ok: false, reason: "KEY_REVOKED_BY_LIST" });

  assert.deepEqual(await verifyEnvelope(signEnvelope(key, payload, "2025-12-31T23:59:59.999Z"), keys), { ok: false, reason: "SIGNED_OUTSIDE_KEY_VALIDITY" });
  const expiring = makeKey({ validUntil: "2026-06-01T12:00:00.000Z" });
  const { keys: expKeys } = await loadTrustedKeys(keysetFor(expiring));
  assert.deepEqual(await verifyEnvelope(signEnvelope(expiring, payload, "2026-06-02T00:00:00.000Z"), expKeys), { ok: false, reason: "SIGNED_OUTSIDE_KEY_VALIDITY" });
  assert.deepEqual(await verifyEnvelope(signEnvelope(expiring, payload, "2026-06-01T12:00:00.000Z"), expKeys), { ok: true, reason: "OK" });

  assert.deepEqual(await verifyEnvelope({ payload }, keys), { ok: false, reason: "MALFORMED_ENVELOPE" });
  assert.deepEqual(await verifyEnvelope(null, keys), { ok: false, reason: "MALFORMED_ENVELOPE" });
  const wrongAlg = signEnvelope(key, payload);
  (wrongAlg.signature as Record<string, unknown>)["alg"] = "RS256";
  assert.deepEqual(await verifyEnvelope(wrongAlg, keys), { ok: false, reason: "UNSUPPORTED_ALGORITHM" });
  const uncanonical = { payload: { big: 10n }, signature: { alg: "Ed25519", keyId: key.keyId, signedAt: SIGNED_AT, value: "AA" } };
  assert.deepEqual(await verifyEnvelope(uncanonical, keys), { ok: false, reason: "NOT_CANONICALIZABLE" });
});

test("verifyPackage: structural tampering — manifest schema, collections, duplicate entries, chain head, revocation list", async () => {
  const badSchema = structuredClone(syntheticPkg);
  badSchema.manifest.payload.schema = "aletheia.verification-manifest/v9";
  const r1 = await verifyPackage(badSchema, { trustedKeys: syntheticKeys });
  assert.equal(r1.valid, false);
  assert.ok(r1.checks.some((c) => c.id === "manifest.schema" && !c.ok));

  const missingCollection = structuredClone(syntheticPkg);
  delete missingCollection.records.consents;
  const r2 = await verifyPackage(missingCollection, { trustedKeys: syntheticKeys });
  assert.equal(r2.valid, false);
  assert.ok(r2.checks.some((c) => c.id === "format.collections" && !c.ok));

  const dupEntry = structuredClone(syntheticPkg);
  dupEntry.manifest.payload.entries.push(dupEntry.manifest.payload.entries[0]);
  const r3 = await verifyPackage(dupEntry, { trustedKeys: syntheticKeys });
  assert.equal(r3.valid, false);
  assert.ok(r3.checks.some((c) => c.id === "manifest.entries" && !c.ok));

  const badHead = structuredClone(syntheticPkg);
  badHead.manifest.payload.chainHead.seq = 999;
  const r4 = await verifyPackage(badHead, { trustedKeys: syntheticKeys });
  assert.equal(r4.valid, false);
  assert.ok(r4.checks.some((c) => c.id === "chain.head" && !c.ok));

  // A malformed revocation list is an error, never a silent downgrade — but
  // revocationList is only an allowed member of v2 packages, so the probe
  // package must claim v2 (the manifest-schema error that follows is expected;
  // the revocation error is recorded first, in §2b).
  const badRevocation = structuredClone(syntheticPkg);
  badRevocation.format = "aletheia.evidence-package/v2";
  badRevocation.revocationList = { format: "wrong/v1", entries: [] };
  const r5 = await verifyPackage(badRevocation, { trustedKeys: syntheticKeys });
  assert.equal(r5.valid, false);
  assert.ok(r5.checks.some((c) => c.id === "revocation" && !c.ok));

  const noReplay = await verifyPackage(structuredClone(syntheticPkg), { trustedKeys: syntheticKeys, replay: false });
  assert.equal(noReplay.valid, true, "replay:false still verifies structure and signatures");
});

test("verifyPackage: the v18 synthetic v17 package verifies with trusted keys", async () => {
  const result = await verifyPackage(structuredClone(syntheticPkg), { trustedKeys: syntheticKeys });
  assert.equal(result.valid, true, JSON.stringify(result.checks.filter((c) => !c.ok)));
  assert.equal(result.trust, "trusted-keys-file");
  assert.equal(result.errorCount, 0);
  const counts = (result.summary as Record<string, Record<string, number> | undefined>).counts;
  assert.ok(counts, "summary.counts present");
  assert.equal(counts.events, 10);
  assert.equal(counts.evaluations, 2);
});

test("verifyPackage: no keys, embedded-keys trust, fingerprint pinning, and tampering all fail closed", async () => {
  const noKeys = await verifyPackage(structuredClone(syntheticPkg), {});
  assert.equal(noKeys.valid, false);
  assert.ok(noKeys.checks.some((c) => c.id === "trust" && !c.ok));

  const embedded = await verifyPackage(structuredClone(syntheticPkg), { allowEmbeddedKeys: true });
  assert.equal(embedded.valid, true, "embedded keys prove internal consistency only");
  assert.equal(embedded.trust, "embedded-keys-UNTRUSTED");
  assert.ok(embedded.checks.some((c) => c.severity === "warning" && c.id === "trust"));

  const fp = syntheticKeys.keys[0].fingerprint as string;
  const pinned = await verifyPackage(structuredClone(syntheticPkg), { fingerprints: [fp] });
  assert.equal(pinned.valid, true, JSON.stringify(pinned.checks.filter((c) => !c.ok)));
  assert.equal(pinned.trust, "pinned-fingerprints");
  const wrongPin = await verifyPackage(structuredClone(syntheticPkg), { fingerprints: ["0".repeat(64)] });
  assert.equal(wrongPin.valid, false);

  const both = await verifyPackage(structuredClone(syntheticPkg), { trustedKeys: syntheticKeys, fingerprints: [fp] });
  assert.equal(both.valid, false, "keys file and fingerprints together are refused");

  const tamperedRecord = structuredClone(syntheticPkg);
  tamperedRecord.records.approvals[0].decision = "reject";
  const tampered = await verifyPackage(tamperedRecord, { trustedKeys: syntheticKeys });
  assert.equal(tampered.valid, false);
  assert.ok(tampered.checks.some((c) => c.id === "manifest.coverage" && !c.ok));

  const extraMember = structuredClone(syntheticPkg);
  extraMember.surprise = true;
  assert.equal((await verifyPackage(extraMember, { trustedKeys: syntheticKeys })).valid, false);

  const wrongNotice = structuredClone(syntheticPkg);
  wrongNotice.notice = "Trust me.";
  assert.equal((await verifyPackage(wrongNotice, { trustedKeys: syntheticKeys })).valid, false);

  const wrongFormat = structuredClone(syntheticPkg);
  wrongFormat.format = "aletheia.evidence-package/v9";
  assert.equal((await verifyPackage(wrongFormat, { trustedKeys: syntheticKeys })).valid, false);

  const tamperedManifest = structuredClone(syntheticPkg);
  tamperedManifest.manifest.payload.matterReference = "OTHER-1";
  assert.equal((await verifyPackage(tamperedManifest, { trustedKeys: syntheticKeys })).valid, false);
});
