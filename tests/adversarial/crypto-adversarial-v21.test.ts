// Aletheia ProofOS v21 — ADVERSARIAL crypto / verification review.
//
// Threat model: an attacker can submit arbitrary evidence packages, tamper
// with stored data, and (separately) holds a revoked/expired key or TSA
// token. These tests try to make a verifier accept something it must
// reject, or make the server sign/accept something it must not.
//
// Every tamper test asserts BOTH offline verifiers (JS core/verify-core.js
// and Python verifier/python/aletheia_verify.py) reject the mutated
// package — a package one accepts and the other rejects is a finding.
//
// Tests whose names contain KNOWN OPEN are characterization tests: they
// assert the CURRENT (vulnerable) behaviour so the hole is locked in and
// visible until a fix lands. They are not passing-by-accident; see the
// comment at each one and the review report for the fix each one needs.
//
// Run (do NOT run the full suite or a build in the shared repo):
//   ./node_modules/.bin/esbuild tests/adversarial/crypto-adversarial-v21.test.ts \
//     --bundle --platform=node --format=esm \
//     --outfile=/tmp/advrun/crypto-adversarial-v21.test.mjs
//   ALETHEIA_REPO_ROOT=$PWD node --test /tmp/advrun/crypto-adversarial-v21.test.mjs
// (The repo pipeline compiles this file with tsc to dist/ instead.)

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign as edSign, type KeyObject } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { CanonicalizationError, canonicalize, parseTimestamp } from "../../core/canonical.js";
import { derEncodeLength, parseDer, parseTimeValue, verifyCmsTimestampToken as verifyCmsNative } from "../../core/cms.js";
import { SIGNATURE_DOMAIN, TRUSTED_KEYS_FORMAT, verifyPackage } from "../../core/verify-core.js";
import { loadTotpSecretAsync } from "../../src/server/auth/totp-store.js";
import { type KeyMetadata } from "../../src/server/crypto/keystore.js";
import { decryptContent, decryptSecret, encryptContent, encryptSecret, loadContentKek } from "../../src/server/crypto/envelope.js";
import { computeEventHash, verifyAuthenticatedChain, verifyChain, type ChainEvent } from "../../src/server/events.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { signRevocationList, type RevocationList } from "../../src/server/crypto/revocation.js";
import { signPayload, verifyEnvelope } from "../../src/server/crypto/signing.js";
import { TsaClient } from "../../src/server/crypto/tsa.js";

/** Repo root: walk up to package.json (works from src/ and dist/); the esbuild-bundle run sets ALETHEIA_REPO_ROOT. */
function findRoot(): string {
  if (process.env["ALETHEIA_REPO_ROOT"]) return process.env["ALETHEIA_REPO_ROOT"];
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();
const FX = join(ROOT, "tests", "fixtures", "tsa");
const PY = join(ROOT, "verifier", "python", "aletheia_verify.py");
const NODE = process.execPath;
const WORK = mkdtempSync(join(tmpdir(), "aletheia-adv-crypto-"));
let fileCounter = 0;
after(() => rmSync(WORK, { recursive: true, force: true }));

// -------------------------------------------------------------------------------- helpers

const VALID_FROM = "2026-01-01T00:00:00.000Z";
const SIGNED_AT = "2026-06-01T12:00:00.000Z";
const GENERATED_AT = "2026-06-01T12:00:00.000Z";
const SYNTHETIC_NOTICE =
  "SYNTHETIC DEMONSTRATION DATA. Verify with a trusted copy of the institution's public keys, not the embedded keyset.";

function sha256Sync(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}
function hashOf(value: unknown): string {
  return sha256Sync(canonicalize(value));
}

interface TestKey {
  priv: KeyObject;
  publicKeyB64u: string;
  fingerprint: string;
  keyId: string;
  meta: KeyMetadata;
}

function makeKey(): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" });
  const raw = Buffer.from(jwk.x as string, "base64url");
  const fingerprint = sha256Sync(raw);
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
      revokedAt: null,
      revocationReason: null,
    },
  };
}

function trustedKeysFor(key: TestKey): Record<string, unknown> {
  return { format: TRUSTED_KEYS_FORMAT, issuer: "Adversarial Test Institution", generatedAt: GENERATED_AT, keys: [key.meta] };
}

function signEnvelope(key: TestKey, payload: Record<string, unknown>, signedAt = SIGNED_AT): Record<string, unknown> {
  const message = new TextEncoder().encode(SIGNATURE_DOMAIN + canonicalize({ alg: "Ed25519", keyId: key.keyId, payload, signedAt }));
  const value = edSign(null, message, key.priv).toString("base64url");
  return { payload, signature: { alg: "Ed25519", keyId: key.keyId, signedAt, value } };
}

function pemToDer(pem: string): Uint8Array {
  const m = /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+?)-----END CERTIFICATE-----/.exec(pem);
  if (!m) throw new Error("no certificate in PEM text");
  return new Uint8Array(Buffer.from(m[1]!.replace(/\s+/g, ""), "base64"));
}

interface MinimalPackage {
  pkg: Record<string, any>;
  trustedKeys: Record<string, unknown>;
  key: TestKey;
}

/**
 * A minimal but fully valid evidence package, signed with a fresh key:
 * one matterCreation record, one recommendation, three hash-chained events
 * attesting them, no evaluations/receipts. v1 by default; v2 adds a null
 * timestamp (with an explicit reason), a null transparency log and a
 * caller-supplied revocation list.
 */
function buildMinimalPackage(opts: {
  version?: 1 | 2;
  matterId?: string;
  key?: TestKey;
  exportMode?: "hashes-only" | "full";
  contentBody?: string;
  revocationList?: RevocationList | null;
  timestamp?: Record<string, unknown> | null;
  timestampUnavailableReason?: string | null;
} = {}): MinimalPackage {
  const version = opts.version ?? 1;
  const matterId = opts.matterId ?? "mat_adv001";
  const key = opts.key ?? makeKey();
  const exportMode = opts.exportMode ?? "hashes-only";
  const scope = `matter:${matterId}`;
  const actor = { kind: "user", userId: "user_adv" };
  const matterCreation = { id: matterId, reference: "ADV-001", title: "Adversarial test matter", status: "open", createdAt: "2026-06-01T09:00:00.000Z" };
  const recommendation = { id: "rec_adv001", matterId, text: "Test recommendation", createdAt: "2026-06-01T09:30:00.000Z" };
  const mkEvent = (seq: number, eventId: string, type: string, occurredAt: string, payload: Record<string, unknown>, subject: unknown, prevHash: string | null) => {
    const payloadHash = hashOf(payload);
    const subjectHash = hashOf(subject);
    const eventHash = hashOf({ scope, seq, eventId, type, occurredAt, actor, payloadHash, subjectHash, prevHash });
    return { scope, seq, eventId, type, occurredAt, actor, payload, payloadHash, subjectHash, prevHash, eventHash };
  };
  const e1 = mkEvent(1, "evt_adv1", "matter.created", "2026-06-01T10:00:00.000Z", { matterId, reference: "ADV-001" }, matterCreation, null);
  const e2 = mkEvent(2, "evt_adv2", "matter.created", "2026-06-01T10:05:00.000Z", { note: "second event" }, matterCreation, e1.eventHash);
  const e3 = mkEvent(3, "evt_adv3", "recommendation.recorded", "2026-06-01T10:10:00.000Z", { recommendationId: "rec_adv001" }, recommendation, e2.eventHash);
  const events = [e1, e2, e3];
  const records: Record<string, unknown[]> = {
    matterCreation: [matterCreation],
    recommendations: [recommendation],
    actionRevisions: [],
    approvals: [],
    approvalRevocations: [],
    consents: [],
    consentRevocations: [],
    redactionReviews: [],
    policyVersions: [],
    evaluations: [],
    exportReceipts: [],
    replayVerifications: [],
    ledgerRecords: [],
    events,
  };
  let contents: Record<string, string> = {};
  let contentHashes: string[] = [];
  if (exportMode === "full" && opts.contentBody !== undefined) {
    const h = sha256Sync(opts.contentBody);
    contents = { [h]: opts.contentBody };
    contentHashes = [h];
  }
  const entries = [
    { collection: "matterCreation", id: matterId, sha256: hashOf(matterCreation) },
    { collection: "recommendations", id: "rec_adv001", sha256: hashOf(recommendation) },
    ...events.map((e) => ({ collection: "events", id: e.eventId, sha256: hashOf(e) })),
  ];
  const manifestPayload: Record<string, unknown> = {
    schema: version === 2 ? "aletheia.verification-manifest/v2" : "aletheia.verification-manifest/v1",
    matterId,
    matterReference: "ADV-001",
    institution: "Adversarial Test Institution",
    exportMode,
    isSyntheticData: true,
    generatedAt: GENERATED_AT,
    chainHead: { seq: 3, eventHash: e3.eventHash },
    entries,
    contentHashes,
    // v22 (D1): a v2 manifest commits to its embedded revocation list, so
    // the list cannot be swapped without breaking the manifest signature.
    ...(version === 2 && opts.revocationList ? { revocationListHash: hashOf(opts.revocationList) } : {}),
  };
  const pkg: Record<string, any> = {
    format: version === 2 ? "aletheia.evidence-package/v2" : "aletheia.evidence-package/v1",
    notice: SYNTHETIC_NOTICE,
    manifest: signEnvelope(key, manifestPayload),
    records,
    contents,
    embeddedKeyset: { format: TRUSTED_KEYS_FORMAT, keys: [key.meta] },
  };
  if (version === 2) {
    pkg["transparencyLog"] = null;
    pkg["timestamp"] = opts.timestamp ?? null;
    pkg["timestampUnavailableReason"] = opts.timestampUnavailableReason ?? "ADVERSARIAL_TEST_NO_TSA";
    pkg["revocationList"] = opts.revocationList ?? null;
  }
  return { pkg, trustedKeys: trustedKeysFor(key), key };
}

/** Run the Python offline verifier CLI on a package file; returns its JSON report. */
function pyVerify(pkgPath: string, keysPath: string, extra: string[] = []): { valid: boolean; exitCode: number | null; report: any } {
  const res = spawnSync("python3", ["-I", PY, pkgPath, "--trusted-keys", keysPath, "--json", ...extra], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 120000,
  });
  let report: any = null;
  try {
    report = JSON.parse(res.stdout ?? "");
  } catch {
    // Leave null; the test will fail on valid !== true with the stderr attached.
    report = { parseError: res.stdout, stderr: res.stderr };
  }
  return { valid: report?.valid === true, exitCode: res.status, report };
}

async function verifyBothAsync(
  pkg: Record<string, any>,
  trustedKeys: Record<string, unknown>,
  extra: string[] = [],
): Promise<{ jsValid: boolean; js: Awaited<ReturnType<typeof verifyPackage>>; py: { valid: boolean; exitCode: number | null; report: any } }> {
  const n = fileCounter;
  fileCounter += 1;
  const pkgPath = join(WORK, `pkg-${n}.json`);
  const keysPath = join(WORK, `keys-${n}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(trustedKeys));
  const js = await verifyPackage(structuredClone(pkg), { trustedKeys: structuredClone(trustedKeys) });
  const py = pyVerify(pkgPath, keysPath, extra);
  return { jsValid: js.valid, js, py };
}

function assertBothReject(
  label: string,
  js: Awaited<ReturnType<typeof verifyPackage>>,
  py: { valid: boolean; exitCode: number | null; report: any },
): void {
  assert.equal(js.valid, false, `${label}: JS verifier accepted the package: ${JSON.stringify(js.checks.filter((c) => !c.ok))}`);
  assert.equal(py.valid, false, `${label}: Python verifier accepted the package: ${JSON.stringify(py.report)}`);
}

function assertBothAccept(
  label: string,
  js: Awaited<ReturnType<typeof verifyPackage>>,
  py: { valid: boolean; exitCode: number | null; report: any },
): void {
  assert.equal(js.valid, true, `${label}: JS verifier rejected the package: ${JSON.stringify(js.checks.filter((c) => !c.ok))}`);
  assert.equal(py.valid, true, `${label}: Python verifier rejected the package: ${JSON.stringify(py.report)}`);
}

/** Run a Python -c snippet against verifier/python/aletheia_verify.py; returns stdout. */
function pySnippet(code: string, args: string[] = []): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync("python3", ["-I", "-c", code, ...args], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

/** Embed a revocation list and re-sign the manifest so it commits to
 * the list via revocationListHash (v22, D1). Returns a fresh package. */
function bindManifestToList(pkg: Record<string, any>, list: RevocationList, key: TestKey): Record<string, any> {
  const bound = structuredClone(pkg);
  bound.revocationList = structuredClone(list);
  const payload = { ...(bound.manifest.payload as Record<string, unknown>), revocationListHash: hashOf(list) };
  bound.manifest = signEnvelope(key, payload);
  return bound;
}

/** Sign a revocation list with a test key (same envelope scheme as the server). */
function signList(key: TestKey, entries: { keyId: string; revokedAt: string; reason: string }[], issuedAt: string): RevocationList {
  const fakeStore = {
    activeKeyId: key.keyId,
    sign: (message: Uint8Array) => ({ keyId: key.keyId, signature: edSign(null, message, key.priv) }),
  };
  return signRevocationList(fakeStore as never, { issuer: "Adversarial Test Institution", issuedAt, entries });
}

/** Re-encode DER helpers for CMS token surgery. */
function derTlv(tag: number, content: Uint8Array): Uint8Array {
  const len = derEncodeLength(content.length);
  const out = new Uint8Array(1 + len.length + content.length);
  out[0] = tag;
  out.set(len, 1);
  out.set(content, 1 + len.length);
  return out;
}
function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** Remove the [0] certificate set from a CMS SignedData token (signature stays intact). */
function stripCmsCertificates(tokenDer: Uint8Array): Uint8Array {
  const root = parseDer(tokenDer, 0).node;
  const wrapper = root.children[1]!;
  const sd = wrapper.children[0]!;
  const kept = sd.children.filter((c) => c.tag !== 0xa0).map((c) => new Uint8Array(c.raw));
  const sdNew = derTlv(0x30, concatBytes(kept));
  const wrapNew = derTlv(0xa0, sdNew);
  return derTlv(0x30, concatBytes([new Uint8Array(root.children[0]!.raw), wrapNew]));
}

function pemToDerLocal(pem: string): Uint8Array {
  return pemToDer(pem);
}

/** Build a JSON (test-TSA) timestamp token over a manifest envelope hash. */
function buildJsonTimestampToken(
  manifestEnvelopeHash: string,
  genTime: string,
  opts: { tsaKey?: TestKey; tsaKeyIdOverride?: string; nonce?: string } = {},
): Record<string, unknown> {
  const tsaKey = opts.tsaKey ?? makeKey();
  const tstInfo = {
    version: 1,
    policy: "1.3.6.1.4.1.99999.1",
    messageImprint: { hashAlgorithm: "2.16.840.1.101.3.4.2.1", hashedMessage: manifestEnvelopeHash },
    serialNumber: "4242",
    genTime,
    nonce: opts.nonce ?? "12345",
    tsa: "adversarial-test-tsa",
  };
  const sig = edSign(null, new TextEncoder().encode(canonicalize(tstInfo)), tsaKey.priv).toString("base64url");
  return {
    format: "aletheia.rfc3161-timestamp/v1",
    tstInfo,
    signatureB64u: sig,
    tsaKeyId: opts.tsaKeyIdOverride ?? tsaKey.keyId,
    tsaPublicKeyB64u: tsaKey.publicKeyB64u,
    tokenFormat: "aletheia-json-token/v1",
    cmsVerification: "not-supported",
  };
}

function tsaManifest(): { dataHash: string; fingerprints: Record<string, string>; nonces: Record<string, string> } {
  return JSON.parse(readFileSync(join(FX, "manifest.json"), "utf8")) as { dataHash: string; fingerprints: Record<string, string>; nonces: Record<string, string> };
}
function tokenDer(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(FX, name)));
}
function caDer(): Uint8Array {
  return pemToDerLocal(readFileSync(join(FX, "ca-cert.pem"), "utf8"));
}
function otherCaDer(): Uint8Array {
  return pemToDerLocal(readFileSync(join(FX, "other-ca-cert.pem"), "utf8"));
}

// -------------------------------------------------------------------------------- baselines

test("baseline: minimal v1 package verifies in JS and Python", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const { js, py } = await verifyBothAsync(pkg, trustedKeys);
  assertBothAccept("baseline v1", js, py);
});

test("baseline: minimal v2 package verifies in JS and Python", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 2 });
  const { js, py } = await verifyBothAsync(pkg, trustedKeys);
  assertBothAccept("baseline v2", js, py);
});

test("baseline: v2 fixture with a real CMS timestamp verifies in JS and Python (pinned)", async () => {
  const pkg = JSON.parse(readFileSync(join(FX, "v2-package-cms.json"), "utf8")) as Record<string, any>;
  const keys = JSON.parse(readFileSync(join(FX, "v2-package-cms-trusted-keys.json"), "utf8")) as Record<string, unknown>;
  const pin = tsaManifest().fingerprints["rootCa"]!;
  const js = await verifyPackage(structuredClone(pkg), { trustedKeys: structuredClone(keys), tsaRootFingerprint: pin });
  const pkgPath = join(WORK, "v2fx-pkg.json");
  const keysPath = join(WORK, "v2fx-keys.json");
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(keys));
  const py = pyVerify(pkgPath, keysPath, ["--tsa-root-fingerprint", pin]);
  assertBothAccept("v2 CMS fixture", js, py);
});

// -------------------------------------------------------------------------------- evidence tampering

test("tamper: one flipped byte in document content is rejected by both verifiers", async () => {
  const body = "Adversarial test document body. Do not alter.";
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1, exportMode: "full", contentBody: body });
  const mutated = structuredClone(pkg);
  const h = Object.keys(mutated.contents)[0]!;
  mutated.contents[h] = body.replace("Do not", "Do NOT");
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("content byte flip", js, py);
  assert.ok(js.checks.some((c) => c.id === "contents" && !c.ok));
});

test("tamper: content hash key altered is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1, exportMode: "full", contentBody: "Adversarial test document body." });
  const mutated = structuredClone(pkg);
  const h = Object.keys(mutated.contents)[0]!;
  const flipped = `${h.slice(0, 4)}${h[4] === "a" ? "b" : "a"}${h.slice(5)}`;
  mutated.contents = { [flipped]: mutated.contents[h] };
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("content hash flip", js, py);
});

test("tamper: record field flipped is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  mutated.records.recommendations[0].text = "Forged recommendation";
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("record field flip", js, py);
  assert.ok(js.checks.some((c) => c.id === "manifest.coverage" && !c.ok));
});

test("tamper: manifest signature byte flipped is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  const sig = Buffer.from(mutated.manifest.signature.value, "base64url");
  sig[0] = sig[0]! ^ 0x01;
  mutated.manifest.signature.value = sig.toString("base64url");
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("manifest signature flip", js, py);
  assert.ok(js.checks.some((c) => c.id === "manifest.signature" && !c.ok));
});

test("tamper: event timestamp flipped is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  mutated.records.events[0].occurredAt = "2026-06-02T10:00:00.000Z";
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("event timestamp flip", js, py);
});

test("tamper: record moved to a different matter is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  mutated.records.recommendations[0].matterId = "mat_someone_else";
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("matter binding", js, py);
  assert.ok(js.checks.some((c) => c.id === "matter.binding" && !c.ok));
});

test("tamper: manifest matterId flipped without re-signing is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  mutated.manifest.payload.matterId = "mat_forged";
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("manifest matterId flip", js, py);
  assert.ok(js.checks.some((c) => c.id === "manifest.signature" && !c.ok));
});

test("tamper: entry swapped between two packages is rejected by both verifiers", async () => {
  const key = makeKey();
  const a = buildMinimalPackage({ version: 1, matterId: "mat_advA", key });
  const b = buildMinimalPackage({ version: 1, matterId: "mat_advB", key });
  const mutated = structuredClone(a.pkg);
  // Attacker transplants B's recommendation (a genuine record from another
  // matter, signed under the same key) into A's package.
  mutated.records.recommendations[0] = structuredClone(b.pkg.records.recommendations[0]);
  const { js, py } = await verifyBothAsync(mutated, a.trustedKeys);
  assertBothReject("cross-package swap", js, py);
});

test("tamper: Ed25519 S+L signature malleation is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  const sig = Buffer.from(mutated.manifest.signature.value, "base64url");
  const L = 2n ** 252n + 27742317777372353535851937790883648493n;
  const s = BigInt(`0x${Buffer.from(sig.subarray(32)).reverse().toString("hex")}`);
  const s2 = s + L;
  const sig2 = Buffer.concat([sig.subarray(0, 32), Buffer.from(s2.toString(16).padStart(64, "0"), "hex").reverse()]);
  mutated.manifest.signature.value = sig2.toString("base64url");
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("S+L malleation", js, py);
});

// -------------------------------------------------------------------------------- hash chain

test("chain: truncating the last event is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  mutated.records.events = mutated.records.events.slice(0, 2);
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("chain truncation", js, py);
  assert.ok(js.checks.some((c) => c.id === "chain.head" && !c.ok));
});

test("chain: reordering events is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  const ev = mutated.records.events;
  mutated.records.events = [ev[1], ev[0], ev[2]];
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("chain reorder", js, py);
  assert.ok(js.checks.some((c) => c.id === "chain" && !c.ok));
});

test("chain: duplicating an event is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  mutated.records.events.push(structuredClone(mutated.records.events[1]));
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("chain duplicate", js, py);
});

test("chain: a gap in the middle is rejected by both verifiers", async () => {
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  mutated.records.events = [mutated.records.events[0], mutated.records.events[2]];
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("chain gap", js, py);
});

test("chain: forged head with a VALID re-signature is rejected by both verifiers", async () => {
  // The attacker holds the signing key (compromised) and re-signs a manifest
  // whose chainHead points at a sequence that never existed. The signature
  // is genuine; only the chain-head cross-check can catch it.
  const { pkg, trustedKeys, key } = buildMinimalPackage({ version: 1 });
  const mutated = structuredClone(pkg);
  mutated.manifest = signEnvelope(key, { ...mutated.manifest.payload, chainHead: { seq: 99, eventHash: mutated.manifest.payload.chainHead.eventHash } });
  const { js, py } = await verifyBothAsync(mutated, trustedKeys);
  assertBothReject("forged head re-signed", js, py);
  assert.ok(js.checks.some((c) => c.id === "chain.head" && !c.ok));
  assert.ok(js.checks.some((c) => c.id === "manifest.signature" && c.ok), "the re-signed manifest itself verifies — the head check is the tripwire");
});

// -------------------------------------------------------------------------------- key revocation

test("revocation: list revoking the manifest key is enforced by both verifiers", async () => {
  const { pkg, trustedKeys, key } = buildMinimalPackage({ version: 2 });
  const list = signList(key, [{ keyId: key.keyId, revokedAt: "2026-06-02T00:00:00.000Z", reason: "adversarial test revocation" }], "2026-06-02T00:00:00.000Z");
  const revoked = bindManifestToList(pkg, list, key);
  const { js, py } = await verifyBothAsync(revoked, trustedKeys);
  assertBothReject("revoked key via embedded list", js, py);
  assert.ok(js.checks.some((c) => c.id === "manifest.signature" && /KEY_REVOKED_BY_LIST/.test(c.message)));
});

test("revocation: externally supplied revocation list is enforced by both verifiers", async () => {
  const { pkg, trustedKeys, key } = buildMinimalPackage({ version: 1 });
  const list = signList(key, [{ keyId: key.keyId, revokedAt: "2026-06-02T00:00:00.000Z", reason: "adversarial test revocation" }], "2026-06-02T00:00:00.000Z");
  const js = await verifyPackage(structuredClone(pkg), { trustedKeys: structuredClone(trustedKeys), revocationList: list });
  assert.equal(js.valid, false, "JS verifier accepted a package whose key is revoked by the external list");
  assert.ok(js.checks.some((c) => c.id === "manifest.signature" && /KEY_REVOKED_BY_LIST/.test(c.message)));
  const n = fileCounter;
  fileCounter += 1;
  const pkgPath = join(WORK, `pkg-${n}.json`);
  const keysPath = join(WORK, `keys-${n}.json`);
  const listPath = join(WORK, `list-${n}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(trustedKeys));
  writeFileSync(listPath, JSON.stringify(list));
  const py = pySnippet(
    [
      "import sys, json",
      "sys.path.insert(0, 'verifier/python')",
      "from aletheia_verify import verify_package, parse_evidence_json, decode_evidence_bytes",
      "pkg = parse_evidence_json(decode_evidence_bytes(open(sys.argv[1], 'rb').read()))",
      "keys = parse_evidence_json(decode_evidence_bytes(open(sys.argv[2], 'rb').read()))",
      "lst = parse_evidence_json(decode_evidence_bytes(open(sys.argv[3], 'rb').read()))",
      "print(json.dumps({'valid': verify_package(pkg, trusted_keys=keys, revocation_list=lst)['valid']}))",
    ].join("\n"),
    [pkgPath, keysPath, listPath],
  );
  assert.equal(py.status, 0, py.stderr);
  assert.equal(JSON.parse(py.stdout).valid, false, "Python verifier accepted a package whose key is revoked by the external list");
});

test("revocation: tampered list signature is an error, never a silent downgrade (both verifiers)", async () => {
  const { pkg, trustedKeys, key } = buildMinimalPackage({ version: 2 });
  const list = signList(key, [], "2026-06-02T00:00:00.000Z");
  const bad = structuredClone(list) as unknown as Record<string, any>;
  const sig = Buffer.from((bad["signature"] as { value: string }).value, "base64url");
  sig[0] = sig[0]! ^ 0x01;
  (bad["signature"] as { value: string }).value = sig.toString("base64url");
  // Layer 1 (v22, D1): the manifest commits to the GOOD list, so swapping
  // in the tampered list fails the binding check before any signature is
  // consulted.
  const boundToGood = bindManifestToList(pkg, list, key);
  const swapped = structuredClone(boundToGood);
  swapped.revocationList = bad;
  const swappedRes = await verifyBothAsync(swapped, trustedKeys);
  assertBothReject("tampered revocation list (binding)", swappedRes.js, swappedRes.py);
  assert.ok(swappedRes.js.checks.some((c) => c.id === "revocation.binding" && !c.ok));
  assert.ok(swappedRes.py.report.checks.some((c: any) => c.id === "revocation.binding" && !c.ok));
  // Layer 2: the manifest commits to the TAMPERED list itself, so binding
  // passes and the list's own signature check must fail.
  const boundToBad = bindManifestToList(pkg, bad as unknown as RevocationList, key);
  const { js, py } = await verifyBothAsync(boundToBad, trustedKeys);
  assertBothReject("tampered revocation list (signature)", js, py);
  assert.ok(js.checks.some((c) => c.id === "revocation" && !c.ok));
  assert.ok(py.report.checks.some((c: any) => c.id === "revocation" && !c.ok));
});

test("revocation: stale signed empty list cannot downgrade a revoked key — manifest binding (FIXED-IN-v22, D1)", async () => {
  // v22 fix: the v2 manifest commits to its embedded revocation list via
  // revocationListHash (SHA-256 of the canonical JSON of the list). An
  // attacker who holds a package exported after a revocation can no longer
  // swap in an older, genuinely-signed empty list: the swapped list does
  // not match the manifest's commitment, so both verifiers reject the
  // package with a revocation.binding error instead of applying the stale
  // list. An external list is UNIONED with the embedded list, never a
  // replacement, so a stale empty external list cannot downgrade either.
  // A package honestly exported BEFORE the revocation — bound to the then
  // empty list — still verifies: binding stops substitution, it does not
  // time-travel. Post-export revocations are covered when the operator
  // supplies a current external list.
  const { pkg, trustedKeys, key } = buildMinimalPackage({ version: 2 });
  const currentList = signList(key, [{ keyId: key.keyId, revokedAt: "2026-06-02T00:00:00.000Z", reason: "adversarial test revocation" }], "2026-06-02T00:00:00.000Z");
  const staleList = signList(key, [], "2026-05-01T00:00:00.000Z");
  // (a) Package bound to the current revoking list: rejected, key revoked.
  const withCurrent = bindManifestToList(pkg, currentList, key);
  const current = await verifyBothAsync(withCurrent, trustedKeys);
  assertBothReject("current revoking list", current.js, current.py);
  assert.ok(current.js.checks.some((c) => c.id === "manifest.signature" && /KEY_REVOKED_BY_LIST/.test(c.message)));
  // (b) Same package, stale empty list swapped in: rejected by the BINDING
  // check, not by applying the stale list.
  const withStale = structuredClone(withCurrent);
  withStale.revocationList = staleList;
  const stale = await verifyBothAsync(withStale, trustedKeys);
  assertBothReject("stale swapped list", stale.js, stale.py);
  assert.ok(stale.js.checks.some((c) => c.id === "revocation.binding" && !c.ok), JSON.stringify(stale.js.checks));
  assert.ok(stale.py.report.checks.some((c: any) => c.id === "revocation.binding" && !c.ok), JSON.stringify(stale.py.report));
  // (c) A v2 package with an embedded list but NO manifest commitment is
  // a LEGACY (v21-era) export: it warns that the list is unbound, and the
  // list is still applied after its signature verifies — so the revoked
  // key is still rejected. Erroring here would make every v21 v2 export
  // unverifiable. The residual is the pre-v22 behaviour for legacy
  // packages only (a swapped list cannot be detected); v22 exports always
  // carry revocationListHash, so case (b) above is the live protection.
  const unbound = structuredClone(pkg);
  unbound.revocationList = currentList;
  const unboundRes = await verifyBothAsync(unbound, trustedKeys);
  assertBothReject("unbound embedded list still revokes", unboundRes.js, unboundRes.py);
  assert.ok(unboundRes.js.checks.some((c) => c.id === "revocation" && c.severity === "warning" && /unbound/.test(c.message)), JSON.stringify(unboundRes.js.checks));
  assert.ok(unboundRes.py.report.checks.some((c: any) => c.id === "revocation" && c.severity === "warning" && /unbound/.test(c.message)), JSON.stringify(unboundRes.py.report));
  // (d) Package honestly bound to the stale empty list (exported before the
  // revocation): still verifies — binding stops substitution, not history.
  const honestStale = bindManifestToList(pkg, staleList, key);
  const honest = await verifyBothAsync(honestStale, trustedKeys);
  assertBothAccept("honest pre-revocation package", honest.js, honest.py);
  // (e) Union: the same bound package verified with a stale empty EXTERNAL
  // list still rejects — the external list adds nothing, it never replaces
  // the embedded revoking list.
  const n = fileCounter;
  fileCounter += 1;
  const pkgPath = join(WORK, `pkg-${n}.json`);
  const keysPath = join(WORK, `keys-${n}.json`);
  const listPath = join(WORK, `list-${n}.json`);
  writeFileSync(pkgPath, JSON.stringify(withCurrent));
  writeFileSync(keysPath, JSON.stringify(trustedKeys));
  writeFileSync(listPath, JSON.stringify(staleList));
  const jsUnion = await verifyPackage(structuredClone(withCurrent), { trustedKeys: structuredClone(trustedKeys), revocationList: staleList });
  assert.equal(jsUnion.valid, false, "JS verifier downgraded under a stale external list");
  const pyUnion = pyVerify(pkgPath, keysPath, ["--revocation-list", listPath]);
  assert.equal(pyUnion.valid, false, "Python verifier downgraded under a stale external list");
});

// -------------------------------------------------------------------------------- CMS / TSA

test("cms: token without embedded certificates is rejected by both verifiers", async () => {
  const m = tsaManifest();
  const stripped = stripCmsCertificates(tokenDer("valid-token.der"));
  const js = await verifyCmsNative(stripped, m.dataHash, { pinnedRootFingerprint: m.fingerprints["rootCa"], trustedCerts: [caDer()] });
  assert.equal(js.verified, false, "JS verifier accepted a token with no certificates");
  assert.equal(js.reason, "CMS_SIGNER_CERT_NOT_FOUND", js.reason);
  const strippedPath = join(WORK, "nocerts.der");
  writeFileSync(strippedPath, stripped);
  const py = pySnippet(
    [
      "import sys, json",
      "sys.path.insert(0, 'verifier/python')",
      "from aletheia_verify import verify_cms_timestamp_token",
      "tok = open(sys.argv[1], 'rb').read()",
      "print(json.dumps(verify_cms_timestamp_token(tok, sys.argv[2], pinned_root_fingerprint=sys.argv[3])))",
    ].join("\n"),
    [strippedPath, m.dataHash, m.fingerprints["rootCa"]!],
  );
  assert.equal(py.status, 0, py.stderr);
  const pyRes = JSON.parse(py.stdout) as { verified: boolean; reason: string };
  assert.equal(pyRes.verified, false, "Python verifier accepted a token with no certificates");
  assert.equal(pyRes.reason, "CMS_SIGNER_CERT_NOT_FOUND", pyRes.reason);
});

test("cms: expired TSA certificate is rejected by both verifiers", async () => {
  const m = tsaManifest();
  const js = await verifyCmsNative(tokenDer("expired-token.der"), m.dataHash, { pinnedRootFingerprint: m.fingerprints["rootCa"], trustedCerts: [caDer()] });
  assert.equal(js.verified, false);
  assert.equal(js.reason, "CMS_CERT_NOT_VALID_AT_GENTIME", js.reason);
  const py = pySnippet(
    [
      "import sys, json",
      "sys.path.insert(0, 'verifier/python')",
      "from aletheia_verify import verify_cms_timestamp_token",
      "tok = open(sys.argv[1], 'rb').read()",
      "print(json.dumps(verify_cms_timestamp_token(tok, sys.argv[2], pinned_root_fingerprint=sys.argv[3])))",
    ].join("\n"),
    [join(FX, "expired-token.der"), m.dataHash, m.fingerprints["rootCa"]!],
  );
  assert.equal(py.status, 0, py.stderr);
  const pyRes = JSON.parse(py.stdout) as { verified: boolean; reason: string };
  assert.equal(pyRes.verified, false);
  assert.equal(pyRes.reason, "CMS_CERT_NOT_VALID_AT_GENTIME", pyRes.reason);
});

test("cms: untrusted chain is rejected with the pin and accepted with its own root (both verifiers)", async () => {
  const m = tsaManifest();
  const token = tokenDer("untrusted-token.der");
  const jsBad = await verifyCmsNative(token, m.dataHash, { pinnedRootFingerprint: m.fingerprints["rootCa"], trustedCerts: [otherCaDer()] });
  assert.equal(jsBad.verified, false);
  assert.equal(jsBad.reason, "CMS_UNTRUSTED_CHAIN", jsBad.reason);
  const jsOk = await verifyCmsNative(token, m.dataHash, { pinnedRootFingerprint: m.fingerprints["otherRootCa"], trustedCerts: [otherCaDer()] });
  assert.equal(jsOk.verified, true, "the same token must verify when its own root is the pin (control)");
  const runPy = (pin: string): { verified: boolean; reason: string } => {
    const py = pySnippet(
      [
        "import sys, json",
        "sys.path.insert(0, 'verifier/python')",
        "from aletheia_verify import verify_cms_timestamp_token",
        "tok = open(sys.argv[1], 'rb').read()",
        "print(json.dumps(verify_cms_timestamp_token(tok, sys.argv[2], pinned_root_fingerprint=sys.argv[3])))",
      ].join("\n"),
      [join(FX, "untrusted-token.der"), m.dataHash, pin],
    );
    assert.equal(py.status, 0, py.stderr);
    return JSON.parse(py.stdout) as { verified: boolean; reason: string };
  };
  const pyBad = runPy(m.fingerprints["rootCa"]!);
  assert.equal(pyBad.verified, false);
  assert.equal(pyBad.reason, "CMS_UNTRUSTED_CHAIN", pyBad.reason);
  const pyOk = runPy(m.fingerprints["otherRootCa"]!);
  assert.equal(pyOk.verified, true, "Python control: same token must verify when its own root is the pin");
});

test("cms: nonce mismatch is rejected by both verifiers; the client checks the nonce it sent", async () => {
  const m = tsaManifest();
  const validNonce = BigInt(m.nonces["valid"]!);
  const wrongNonce = BigInt(m.nonces["wrongNonce"]!);
  const token = tokenDer("valid-token.der");
  const jsOk = await verifyCmsNative(token, m.dataHash, { pinnedRootFingerprint: m.fingerprints["rootCa"], expectedNonce: validNonce, trustedCerts: [caDer()] });
  assert.equal(jsOk.verified, true, jsOk.reason);
  const jsBad = await verifyCmsNative(token, m.dataHash, { pinnedRootFingerprint: m.fingerprints["rootCa"], expectedNonce: wrongNonce, trustedCerts: [caDer()] });
  assert.equal(jsBad.verified, false);
  assert.equal(jsBad.reason, "NONCE_MISMATCH", jsBad.reason);
  const py = pySnippet(
    [
      "import sys, json",
      "sys.path.insert(0, 'verifier/python')",
      "from aletheia_verify import verify_cms_timestamp_token",
      "tok = open(sys.argv[1], 'rb').read()",
      "print(json.dumps(verify_cms_timestamp_token(tok, sys.argv[2], pinned_root_fingerprint=sys.argv[3], expected_nonce=int(sys.argv[4]))))",
    ].join("\n"),
    [join(FX, "valid-token.der"), m.dataHash, m.fingerprints["rootCa"]!, m.nonces["wrongNonce"]!],
  );
  assert.equal(py.status, 0, py.stderr);
  const pyRes = JSON.parse(py.stdout) as { verified: boolean; reason: string };
  assert.equal(pyRes.verified, false);
  assert.equal(pyRes.reason, "NONCE_MISMATCH", pyRes.reason);
  // Server path: TsaClient checks the nonce it sent in the request.
  const client = new TsaClient({
    url: "http://127.0.0.1:1/tsa",
    tsaPublicKeyB64u: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    cmsPinnedCertPath: join(FX, "ca-cert.pem"),
    cmsPinnedCertFingerprint: m.fingerprints["rootCa"]!,
  });
  const okRes = await client.parseResponse(readFileSync(join(FX, "valid.tsr")), m.dataHash, { expectedNonce: validNonce });
  assert.equal(okRes.verified, true, okRes.reason);
  const badRes = await client.parseResponse(readFileSync(join(FX, "valid.tsr")), m.dataHash, { expectedNonce: wrongNonce });
  assert.equal(badRes.verified, false);
  assert.equal(badRes.reason, "NONCE_MISMATCH", badRes.reason);
});

test("cms: future genTime fails closed in both verifiers; within-skew genTime verifies", async () => {
  // The valid fixture token's genTime is 2026-11-22T23:38:01Z. Verify it
  // with a clock 6 minutes behind (genTime is more than the 5-minute skew
  // ahead) and 4 minutes behind (inside the skew).
  const m = tsaManifest();
  const token = tokenDer("valid-token.der");
  const sixMinBefore = Date.parse("2026-11-22T23:32:01.000Z");
  const fourMinBefore = Date.parse("2026-11-22T23:34:01.000Z");
  const jsFuture = await verifyCmsNative(token, m.dataHash, { pinnedRootFingerprint: m.fingerprints["rootCa"], nowMs: sixMinBefore, trustedCerts: [caDer()] });
  assert.equal(jsFuture.verified, false);
  assert.equal(jsFuture.reason, "GENTIME_IN_FUTURE", jsFuture.reason);
  const jsOk = await verifyCmsNative(token, m.dataHash, { pinnedRootFingerprint: m.fingerprints["rootCa"], nowMs: fourMinBefore, trustedCerts: [caDer()] });
  assert.equal(jsOk.verified, true, jsOk.reason);
  const runPy = (nowIso: string): { verified: boolean; reason: string } => {
    const py = pySnippet(
      [
        "import sys, json",
        "sys.path.insert(0, 'verifier/python')",
        "from aletheia_verify import verify_cms_timestamp_token",
        "from datetime import datetime",
        "tok = open(sys.argv[1], 'rb').read()",
        "now = datetime.fromisoformat(sys.argv[4].replace('Z', '+00:00'))",
        "print(json.dumps(verify_cms_timestamp_token(tok, sys.argv[2], pinned_root_fingerprint=sys.argv[3], now=now)))",
      ].join("\n"),
      [join(FX, "valid-token.der"), m.dataHash, m.fingerprints["rootCa"]!, nowIso],
    );
    assert.equal(py.status, 0, py.stderr);
    return JSON.parse(py.stdout) as { verified: boolean; reason: string };
  };
  const pyFuture = runPy("2026-11-22T23:32:01Z");
  assert.equal(pyFuture.verified, false);
  assert.equal(pyFuture.reason, "GENTIME_IN_FUTURE", pyFuture.reason);
  const pyOk = runPy("2026-11-22T23:34:01Z");
  assert.equal(pyOk.verified, true, pyOk.reason);
});

test("cms: DER long-form length overflow hangs the JS parser — regression (child process)", () => {
  // core/cms.js parseDer accumulated the length with `(length << 8) | byte`,
  // which wraps to a NEGATIVE number for 4-byte lengths >= 2^31. The
  // overrun check then passes, the child TLV's `next` points backwards,
  // and the constructed-value loop re-parses earlier bytes forever,
  // allocating unboundedly (OOM in ~2s). The Python parser uses unbounded
  // ints and rejects the input. Post-fix the child must throw promptly.
  // The parse runs in a child process with a heap cap so a hang cannot
  // take down this test runner.
  const script = join(WORK, "der-overflow-cms.mjs");
  writeFileSync(
    script,
    [
      `import { parseDer } from ${JSON.stringify(join(ROOT, "core", "cms.js"))};`,
      "const buf = new Uint8Array(206);",
      "buf[0]=0x30; buf[1]=0x81; buf[2]=0xc8; buf[3]=0x04; buf[4]=0x33;",
      "buf[56]=0x02; buf[57]=0x5c;",
      "buf[150]=0x02; buf[151]=0x84; buf[152]=0xff; buf[153]=0xff; buf[154]=0xff; buf[155]=0x9c;",
      "try { parseDer(buf, 0); console.log('PARSED-UNEXPECTEDLY'); } catch (e) { console.log('THREW:' + e.message); }",
    ].join("\n"),
  );
  const res = spawnSync(NODE, ["--max-old-space-size=256", script], { encoding: "utf8", timeout: 8000 });
  assert.equal(res.status, 0, `child did not exit cleanly (status ${res.status}, signal ${res.signal}, stderr: ${(res.stderr ?? "").slice(0, 300)})`);
  assert.match(res.stdout ?? "", /THREW:/, "child must reject the overflowing length instead of looping");
});

test("cms: DER long-form length overflow hangs the server TSA parser — regression (child process, esbuild bundle)", { skip: !existsSync(join(ROOT, "node_modules", ".bin", "esbuild")) }, () => {
  // Same 32-bit length wrap in src/server/crypto/tsa.ts parseDer (used for
  // TimeStampReq/TimeStampResp). The probe entry is bundled with the repo's
  // esbuild at test time so it exercises current source, not a stale dist/.
  const entry = join(WORK, "der-overflow-tsa-entry.ts");
  writeFileSync(
    entry,
    [
      `import { parseDer } from ${JSON.stringify(join(ROOT, "src", "server", "crypto", "tsa.ts"))};`,
      "const buf = Buffer.alloc(206);",
      "buf[0]=0x30; buf[1]=0x81; buf[2]=0xc8; buf[3]=0x04; buf[4]=0x33;",
      "buf[56]=0x02; buf[57]=0x5c;",
      "buf[150]=0x02; buf[151]=0x84; buf[152]=0xff; buf[153]=0xff; buf[154]=0xff; buf[155]=0x9c;",
      "try { parseDer(buf, 0); console.log('PARSED-UNEXPECTEDLY'); } catch (e) { console.log('THREW:' + (e as Error).message); }",
    ].join("\n"),
  );
  const bundle = join(WORK, "der-overflow-tsa.bundle.mjs");
  const built = spawnSync(join(ROOT, "node_modules", ".bin", "esbuild"), [entry, "--bundle", "--platform=node", "--format=esm", `--outfile=${bundle}`, "--log-level=warning"], {
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(built.status, 0, `esbuild probe bundle failed: ${built.stderr}`);
  const res = spawnSync(NODE, ["--max-old-space-size=256", bundle], { encoding: "utf8", timeout: 8000 });
  assert.equal(res.status, 0, `child did not exit cleanly (status ${res.status}, signal ${res.signal}, stderr: ${(res.stderr ?? "").slice(0, 300)})`);
  assert.match(res.stdout ?? "", /THREW:/, "child must reject the overflowing length instead of looping");
});

test("cms: parseTimeValue rejects impossible calendar dates like Python; valid leap dates still parse", () => {
  // JS Date.UTC normalises out-of-range fields (2026-02-30 becomes
  // 2026-03-02, month 13 becomes next January, hour 25 rolls over), so the
  // old parser silently accepted impossible times that Python's
  // datetime() rejects — the two verifiers disagreed on the same token.
  const bad: [number, string][] = [
    [0x17, "260230000000Z"],
    [0x17, "260229000000Z"],
    [0x17, "261301000000Z"],
    [0x17, "260101250000Z"],
    [0x17, "260101000060Z"],
    [0x18, "20260230000000Z"],
    [0x18, "20260229000000Z"],
    [0x18, "20260431000000Z"],
  ];
  const good: [number, string][] = [
    [0x17, "240229000000Z"],
    [0x17, "260101000000Z"],
    [0x18, "20240229000000Z"],
    [0x18, "20260101000000Z"],
  ];
  for (const [tag, s] of bad) {
    assert.throws(() => parseTimeValue({ tag, content: new TextEncoder().encode(s) } as never), /bad time/, `JS accepted impossible time ${s}`);
    const py = pySnippet(
      [
        "import sys",
        "sys.path.insert(0, 'verifier/python')",
        "from aletheia_verify import _parse_time_value",
        "node = {'tag': int(sys.argv[1]), 'content': sys.argv[2].encode('ascii')}",
        "try:",
        "    print('OK ' + _parse_time_value(node)[0])",
        "except Exception as e:",
        "    print('RAISED ' + type(e).__name__)",
      ].join("\n"),
      [String(tag), s],
    );
    assert.equal(py.status, 0, py.stderr);
    assert.match(py.stdout, /^RAISED/, `Python accepted impossible time ${s}: ${py.stdout}`);
  }
  for (const [tag, s] of good) {
    const parsed = parseTimeValue({ tag, content: new TextEncoder().encode(s) } as never);
    assert.match(parsed.iso, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, s);
    const py = pySnippet(
      [
        "import sys",
        "sys.path.insert(0, 'verifier/python')",
        "from aletheia_verify import _parse_time_value",
        "node = {'tag': int(sys.argv[1]), 'content': sys.argv[2].encode('ascii')}",
        "print('OK ' + _parse_time_value(node)[0])",
      ].join("\n"),
      [String(tag), s],
    );
    assert.equal(py.status, 0, py.stderr);
    assert.equal(py.stdout.trim(), `OK ${parsed.iso}`, `Python/JS disagree on valid time ${s}`);
  }
});

test("canonical: parseTimestamp rejects impossible calendar days like Python; valid leap dates still parse", () => {
  // Date.parse normalises Feb 30 / Feb 29 in a non-leap year to March,
  // while Python's parse_ts (strptime) rejects them — so a gate snapshot
  // dated 2026-02-30 would replay differently in the two verifiers.
  for (const bad of ["2026-02-30T00:00:00.000Z", "2026-02-29T00:00:00.000Z", "2026-04-31T00:00:00.000Z"]) {
    assert.throws(() => parseTimestamp(bad, "evaluatedAt"), /not a valid date/, `JS accepted ${bad}`);
    const py = pySnippet(
      [
        "import sys",
        "sys.path.insert(0, 'verifier/python')",
        "from aletheia_verify import parse_ts",
        "try:",
        "    print('OK ' + str(parse_ts(sys.argv[1])))",
        "except Exception as e:",
        "    print('RAISED ' + type(e).__name__)",
      ].join("\n"),
      [bad],
    );
    assert.equal(py.status, 0, py.stderr);
    assert.match(py.stdout, /^RAISED/, `Python accepted ${bad}: ${py.stdout}`);
  }
  assert.equal(parseTimestamp("2024-02-29T00:00:00.000Z", "evaluatedAt"), Date.parse("2024-02-29T00:00:00.000Z"));
});

// -------------------------------------------------------------------------------- timestamp token binding

test("timestamp: JSON token whose tsaKeyId does not match its TSA public key is rejected by both verifiers", async () => {
  // The offline verifiers never checked that the token's tsaKeyId is the
  // key ID derived from the tsaPublicKeyB64u it carries, while the server's
  // verifyTimestampToken rejects the mismatch (BAD_TSA_KEY). A token could
  // therefore claim (via tsaKeyId) to be from the real TSA while carrying
  // an attacker's key and a signature valid under that key.
  const { pkg, trustedKeys, key } = buildMinimalPackage({ version: 2 });
  const manifestEnvelopeHash = hashOf(pkg.manifest);
  const good = buildJsonTimestampToken(manifestEnvelopeHash, "2026-06-01T12:00:01.000Z");
  const goodPkg = structuredClone(pkg);
  goodPkg.timestamp = good;
  const goodRes = await verifyBothAsync(goodPkg, trustedKeys);
  assertBothAccept("JSON token, matching tsaKeyId (control)", goodRes.js, goodRes.py);
  const badPkg = structuredClone(pkg);
  badPkg.timestamp = buildJsonTimestampToken(manifestEnvelopeHash, "2026-06-01T12:00:01.000Z", { tsaKeyIdOverride: key.keyId });
  const badRes = await verifyBothAsync(badPkg, trustedKeys);
  assertBothReject("JSON token, mismatched tsaKeyId", badRes.js, badRes.py);
  assert.ok(badRes.js.checks.some((c) => c.id === "timestamp" && /tsaKeyId/.test(c.message)));
});

test("timestamp: token whose genTime predates the manifest is rejected by both verifiers", async () => {
  // genTime is the time the TSA attests the manifest hash existed. A token
  // minted before the manifest was generated is impossible for an honest
  // TSA; the verifiers never compared genTime to the signed manifest's
  // generatedAt, so a backdated token passed.
  const { pkg, trustedKeys } = buildMinimalPackage({ version: 2 });
  const manifestEnvelopeHash = hashOf(pkg.manifest);
  const predated = structuredClone(pkg);
  predated.timestamp = buildJsonTimestampToken(manifestEnvelopeHash, "2026-05-01T00:00:00.000Z");
  const predatedRes = await verifyBothAsync(predated, trustedKeys);
  assertBothReject("genTime a month before generatedAt", predatedRes.js, predatedRes.py);
  assert.ok(predatedRes.js.checks.some((c) => c.id === "timestamp" && /predates the manifest/.test(c.message)));
  const justAfter = structuredClone(pkg);
  justAfter.timestamp = buildJsonTimestampToken(manifestEnvelopeHash, "2026-06-01T12:00:01.000Z");
  const justAfterRes = await verifyBothAsync(justAfter, trustedKeys);
  assertBothAccept("genTime just after generatedAt (control)", justAfterRes.js, justAfterRes.py);
  const withinSkew = structuredClone(pkg);
  withinSkew.timestamp = buildJsonTimestampToken(manifestEnvelopeHash, "2026-06-01T11:56:00.000Z");
  const withinSkewRes = await verifyBothAsync(withinSkew, trustedKeys);
  assertBothAccept("genTime 4 minutes before generatedAt, inside the 5-minute skew tolerance (control)", withinSkewRes.js, withinSkewRes.py);
});

// -------------------------------------------------------------------------------- transparency log

test("transparency: fixture STH tampering is rejected by both verifiers", async () => {
  const pkg = JSON.parse(readFileSync(join(FX, "v2-package-cms.json"), "utf8")) as Record<string, any>;
  const keys = JSON.parse(readFileSync(join(FX, "v2-package-cms-trusted-keys.json"), "utf8")) as Record<string, unknown>;
  const pin = tsaManifest().fingerprints["rootCa"]!;
  const badLeaf = structuredClone(pkg);
  badLeaf.transparencyLog.leafIndex = 1;
  const leafRes = await verifyBothAsync(badLeaf, keys, ["--tsa-root-fingerprint", pin]);
  assertBothReject("leafIndex tampered", leafRes.js, leafRes.py);
  const badRoot = structuredClone(pkg);
  const rootHash = badRoot.transparencyLog.sth.rootHash as string;
  badRoot.transparencyLog.sth.rootHash = `${rootHash[0] === "a" ? "b" : "a"}${rootHash.slice(1)}`;
  const rootRes = await verifyBothAsync(badRoot, keys, ["--tsa-root-fingerprint", pin]);
  assertBothReject("STH rootHash tampered", rootRes.js, rootRes.py);
});

// -------------------------------------------------------------------------------- canonicalization

test("canonical: key order does not change the hash; JS and Python agree", () => {
  const a = canonicalize({ b: 1, a: [true, null, "x"] });
  assert.equal(a, '{"a":[true,null,"x"],"b":1}');
  const py = pySnippet(
    [
      "import sys",
      "sys.path.insert(0, 'verifier/python')",
      "from aletheia_verify import canonicalize",
      "print(canonicalize({'b': 1, 'a': [True, None, 'x']}))",
    ].join("\n"),
  );
  assert.equal(py.status, 0, py.stderr);
  assert.equal(py.stdout.trim(), a);
});

test("canonical: astral-plane and BMP keys sort identically in JS and Python", () => {
  const text = '{"\\uD83D\\uDE00":1,"\\uE000":2}';
  const js = canonicalize(JSON.parse(text));
  const py = pySnippet(
    [
      "import sys, json",
      "sys.path.insert(0, 'verifier/python')",
      "from aletheia_verify import canonicalize",
      "print(canonicalize(json.loads(sys.argv[1])))",
    ].join("\n"),
    [text],
  );
  assert.equal(py.status, 0, py.stderr);
  assert.equal(py.stdout.trim(), js, "JS and Python canonical forms differ for astral-plane keys");
});

test("canonical: lone surrogates are refused by both implementations", () => {
  assert.throws(() => canonicalize(JSON.parse('{"a":"\\ud800"}')), CanonicalizationError, "JS accepted a lone surrogate value");
  assert.throws(() => canonicalize(JSON.parse('{"\\ud800":1}')), CanonicalizationError, "JS accepted a lone surrogate key");
  for (const text of ['{"a":"\\ud800"}', '{"\\ud800":1}']) {
    const py = pySnippet(
      [
        "import sys, json",
        "sys.path.insert(0, 'verifier/python')",
        "from aletheia_verify import canonicalize",
        "try:",
        "    print('OK ' + canonicalize(json.loads(sys.argv[1])))",
        "except Exception as e:",
        "    print('RAISED ' + type(e).__name__)",
      ].join("\n"),
      [text],
    );
    assert.equal(py.status, 0, py.stderr);
    assert.match(py.stdout, /^RAISED/, `Python accepted lone surrogate in ${text}: ${py.stdout}`);
  }
});

test("canonical: strict-JSON rejections agree between the JS and Python CLIs", () => {
  const badTexts = ['{"a":1,"\\u0061":2}', "1.5", "1e3", "-0", "9007199254740992", '{"a":1} trailing'];
  for (const [i, text] of badTexts.entries()) {
    const file = join(WORK, `badjson-${i}.json`);
    writeFileSync(file, text);
    const js = spawnSync(NODE, [join(ROOT, "verifier", "aletheia-verify.mjs"), file, "--json"], { encoding: "utf8", timeout: 60000 });
    assert.equal(js.status, 1, `JS CLI accepted ${JSON.stringify(text)}: ${js.stdout}`);
    assert.equal(JSON.parse(js.stdout).valid, false);
    const py = spawnSync("python3", ["-I", PY, file, "--json"], { cwd: ROOT, encoding: "utf8", timeout: 60000 });
    assert.equal(py.status, 1, `Python CLI accepted ${JSON.stringify(text)}: ${py.stdout}`);
    assert.equal(JSON.parse(py.stdout).valid, false);
  }
});

// -------------------------------------------------------------------------------- hash chain after restore

function buildChainEvents(): ChainEvent[] {
  const scope = "matter:mat_advchain";
  const actor = { kind: "user" as const, userId: "user_adv" };
  const mk = (seq: number, payload: Record<string, unknown>, prevHash: string | null): ChainEvent => {
    const payloadHash = sha256Sync(canonicalize(payload));
    const base = {
      scope,
      seq,
      eventId: `evt_chain${seq}`,
      type: "note.added",
      occurredAt: `2026-06-01T10:0${seq}:00.000Z`,
      actor,
      payloadHash,
      subjectHash: null,
      prevHash,
    };
    return { ...base, payload, eventHash: computeEventHash(base) };
  };
  const e1 = mk(1, { n: 1 }, null);
  const e2 = mk(2, { n: 2 }, e1.eventHash);
  const e3 = mk(3, { n: 3 }, e2.eventHash);
  return [e1, e2, e3];
}

test("verify-chains: untampered chain passes; tampering without recompute fails", () => {
  const events = buildChainEvents();
  assert.equal(verifyChain(events).valid, true, JSON.stringify(verifyChain(events).errors));
  const tampered = structuredClone(events);
  (tampered[1]!.payload as Record<string, unknown>)["n"] = 22;
  const res = verifyChain(tampered);
  assert.equal(res.valid, false, "verifyChain accepted a tampered payload");
  assert.ok(res.errors.some((e) => /payload hash mismatch/.test(e)));
});

test("verify-chains: fully recomputed tampered chain fails authentication — attestations required (FIXED-IN-v22, D2)", () => {
  // verifyChain recomputes unkeyed hashes only, by design: it is the hash
  // primitive, and a fully recomputed tampered chain still passes IT. The
  // boundary is verifyAuthenticatedChain (what `aletheia verify-chains`
  // now calls): it additionally requires a valid attestation for every
  // event, signed against trusted keys, and the CLI anchors the head to
  // the latest signed ledger record. A chain rebuilt by someone with
  // database write access carries no attestations and must fail.
  const key = makeKey();
  const scope = "matter:mat_advchain";
  const events = buildChainEvents();
  const rebuilt = structuredClone(events);
  const e2 = rebuilt[1]!;
  (e2.payload as Record<string, unknown>)["n"] = 22;
  e2.payloadHash = sha256Sync(canonicalize(e2.payload));
  e2.eventHash = computeEventHash(e2);
  const e3 = rebuilt[2]!;
  e3.prevHash = e2.eventHash;
  e3.eventHash = computeEventHash(e3);
  // The hash primitive still passes a consistent rebuild — that is its
  // documented limit, not a verdict.
  assert.equal(verifyChain(rebuilt).valid, true, "verifyChain is hash-only by design");
  // (a) No attestations at all: the authenticated check rejects.
  const unattested = verifyAuthenticatedChain(rebuilt, new Map(), [key.meta], scope);
  assert.equal(unattested.valid, false, "verifyAuthenticatedChain accepted a chain with no attestations");
  assert.ok(unattested.errors.every((e) => e.kind === "unsigned"), JSON.stringify(unattested.errors));
  // (b) Positive control: attestations signed for the ORIGINAL events verify.
  const fakeStore = {
    activeKeyId: key.keyId,
    sign: (message: Uint8Array) => ({ keyId: key.keyId, signature: edSign(null, message, key.priv) }),
  };
  const attest = (e: ChainEvent) =>
    signPayload(fakeStore as never, { schema: "aletheia.matter-event-attestation/v1", scope, seq: e.seq, eventId: e.eventId, eventHash: e.eventHash }, e.occurredAt) as never;
  const goodAttestations = new Map(events.map((e) => [e.seq, attest(e)] as const));
  const good = verifyAuthenticatedChain(events, goodAttestations, [key.meta], scope);
  assert.equal(good.valid, true, JSON.stringify(good.errors));
  assert.equal(good.attestedCount, 3);
  // (c) The original attestations do NOT cover the rebuilt chain: the
  // tampered event's hash changed, so its attestation mismatches.
  const stale = verifyAuthenticatedChain(rebuilt, goodAttestations, [key.meta], scope);
  assert.equal(stale.valid, false, "verifyAuthenticatedChain accepted a rebuilt chain under stale attestations");
  assert.ok(stale.errors.some((e) => e.kind === "bad-signature"), JSON.stringify(stale.errors));
  // (d) An attestation signed at the wrong time (signedAt !== occurredAt)
  // is rejected even though the signature itself verifies.
  const wrongTime = new Map(goodAttestations);
  const e1 = events[0]!;
  wrongTime.set(
    1,
    signPayload(fakeStore as never, { schema: "aletheia.matter-event-attestation/v1", scope, seq: e1.seq, eventId: e1.eventId, eventHash: e1.eventHash }, "2026-06-01T11:00:00.000Z") as never,
  );
  const mistimed = verifyAuthenticatedChain(events, wrongTime, [key.meta], scope);
  assert.equal(mistimed.valid, false, "verifyAuthenticatedChain accepted a mistimed attestation");
  assert.ok(mistimed.errors.some((e) => e.kind === "bad-signature"), JSON.stringify(mistimed.errors));
});

// -------------------------------------------------------------------------------- envelope encryption / TOTP

test("envelope: content decryption fails closed on wrong hash, flipped bits, and swapped DEK wraps", () => {
  const kekBytes = randomBytes(32);
  const kek = loadContentKek({ kekBase64: kekBytes.toString("base64"), kekFile: null });
  assert.ok(kek);
  const body = "Adversarial test document body.";
  const env = encryptContent(body, kek);
  assert.equal(decryptContent(env, kek, sha256Sync(body)), body);
  // The expected hash is bound into the GCM AAD, so a wrong hash fails the
  // authentication tag before the (defense-in-depth) hash comparison runs.
  assert.throws(() => decryptContent(env, kek, sha256Sync("different body")));
  const flipped = structuredClone(env);
  const ct = Buffer.from(flipped.ciphertext, "base64");
  ct[0] = ct[0]! ^ 0x01;
  flipped.ciphertext = ct.toString("base64");
  assert.throws(() => decryptContent(flipped, kek, sha256Sync(body)), /decrypt|tag|unable/i, "flipped ciphertext decrypted");
  const env2 = encryptContent("A second document.", kek);
  const swapped = structuredClone(env);
  swapped.dekWrapped = env2.dekWrapped;
  assert.throws(() => decryptContent(swapped, kek, sha256Sync(body)), /decrypt|tag|unable/i, "swapped DEK wrap decrypted");
  const otherKek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  assert.ok(otherKek);
  assert.throws(() => decryptContent(env, otherKek, sha256Sync(body)), /decrypt|tag|unable|different KEK/i, "wrong KEK decrypted");
});

test("envelope: TOTP secret envelope swapped between users is rejected — owner-bound AAD (FIXED-IN-v22, D4)", async () => {
  // v22 fix: a TOTP secret envelope is bound to its owner by AAD
  // "aletheia-secret/v1:totp:<userId>" (envelope.ts + totp-store.ts). An
  // attacker with database write access who copies Alice's secret_envelope
  // into Bob's user_totp row gets TOTP_UNAVAILABLE on Bob's load path: the
  // owner-bound AAD fails under Bob, and the legacy constant AAD fails
  // because the envelope was sealed owner-bound. The GCM tag still
  // verifies for the envelope itself — what fails is the binding.
  const kekBytes = randomBytes(32);
  const kekB64 = kekBytes.toString("base64");
  const kek = loadContentKek({ kekBase64: kekB64, kekFile: null });
  assert.ok(kek);
  const aliceSecret = "JBSWY3DPEHPK3PXP";
  const bobSecret = "JBSWY3DPEHPK3PXQ";
  const rows: Record<string, { secret: string; secret_envelope: string | null; enabled: number }> = {
    alice: { secret: "", secret_envelope: JSON.stringify(encryptSecret(aliceSecret, kek, "alice")), enabled: 1 },
    bob: { secret: "", secret_envelope: JSON.stringify(encryptSecret(bobSecret, kek, "bob")), enabled: 1 },
  };
  const fakeApp = {
    store: { get: async (_sql: string, userId: string) => rows[userId] },
    config: { totpKekBase64: kekB64, totpKekFile: null },
  } as unknown as Parameters<typeof loadTotpSecretAsync>[0];
  const aliceLoaded = await loadTotpSecretAsync(fakeApp, "alice");
  assert.equal(aliceLoaded?.secret, aliceSecret);
  assert.equal(aliceLoaded?.ownerBound, true);
  assert.equal((await loadTotpSecretAsync(fakeApp, "bob"))?.secret, bobSecret);
  // Attacker moves Alice's envelope into Bob's row (a pure DB write).
  rows["bob"]!.secret_envelope = rows["alice"]!.secret_envelope;
  await assert.rejects(
    () => loadTotpSecretAsync(fakeApp, "bob"),
    (e: unknown) => (e as { code?: string }).code === "TOTP_UNAVAILABLE",
    "Bob's account must not load Alice's owner-bound TOTP secret",
  );
  // Envelope-layer controls: right owner decrypts, wrong owner does not,
  // and the wrong KEK still fails.
  assert.equal(decryptSecret(encryptSecret(aliceSecret, kek, "alice"), kek, "alice"), aliceSecret);
  assert.throws(() => decryptSecret(encryptSecret(aliceSecret, kek, "alice"), kek, "bob"));
  const otherKek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  assert.ok(otherKek);
  assert.throws(() => decryptSecret(encryptSecret(aliceSecret, kek, "alice"), otherKek, "alice"));
});

test("envelope: legacy (pre-v22, constant-AAD) TOTP envelopes still load, reported unbound", async () => {
  // Migration path, by design: envelopes sealed before v22 (no owner) keep
  // working until the user re-enrolls, but loadTotpSecretAsync reports
  // ownerBound: false so the UI can prompt re-enrollment. A legacy envelope
  // copied across users still loads — that is the known residual for
  // pre-v22 rows only, not for any envelope minted after the fix.
  const kekBytes = randomBytes(32);
  const kekB64 = kekBytes.toString("base64");
  const kek = loadContentKek({ kekBase64: kekB64, kekFile: null });
  assert.ok(kek);
  const secret = "JBSWY3DPEHPK3PXP";
  const rows: Record<string, { secret: string; secret_envelope: string | null; enabled: number }> = {
    alice: { secret: "", secret_envelope: JSON.stringify(encryptSecret(secret, kek)), enabled: 1 },
  };
  const fakeApp = {
    store: { get: async (_sql: string, userId: string) => rows[userId] },
    config: { totpKekBase64: kekB64, totpKekFile: null },
  } as unknown as Parameters<typeof loadTotpSecretAsync>[0];
  const loaded = await loadTotpSecretAsync(fakeApp, "alice");
  assert.equal(loaded?.secret, secret);
  assert.equal(loaded?.ownerBound, false, "legacy envelope must be reported unbound");
});

// -------------------------------------------------------------------------------- key rotation

test("keys: rotation deletes the retired private key and old signatures stay verifiable", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-adv-keystore-"));
  try {
    const { store } = KeyStore.initialize(dir, null, "2026-06-01T00:00:00.000Z");
    const env = signPayload(store, { schema: "aletheia.test/v1", value: "before-rotation" }, "2026-06-01T12:00:00.000Z");
    const oldKeyId = store.activeKeyId;
    const rotated = store.rotate("2026-06-02T00:00:00.000Z");
    assert.notEqual(rotated.newKeyId, oldKeyId);
    assert.equal(
      existsSync(join(dir, "private", `${oldKeyId.replace(":", "_")}.pem`)),
      false,
      "retired private key file must be deleted so the retired key cannot backdate new records",
    );
    assert.deepEqual(verifyEnvelope(env, store.list()), { valid: true, reason: "OK" }, "records signed before rotation must stay verifiable");
    const env2 = signPayload(store, { schema: "aletheia.test/v1", value: "after-rotation" }, "2026-06-02T12:00:00.000Z");
    assert.equal(env2.signature.keyId, rotated.newKeyId, "new signatures must use the rotated key");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

