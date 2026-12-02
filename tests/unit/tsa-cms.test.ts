// Aletheia ProofOS v20 — Workstream E: native RFC 3161 CMS SignedData / X.509
// timestamp-token verification.
//
// These tests use REAL tokens minted with `openssl ts` (test-oracle only)
// from the synthetic test PKI in ~/workspace/tools/tsa-test/, committed as
// fixtures in tests/fixtures/tsa/ (see tests/fixtures/tsa/README.md and
// evidence/v20/tsa-cms.log). No test in this file runs openssl, and no
// production code path does either: verification is native (core/cms.js,
// WebCrypto) on the server and in the offline JS verifier, and pure-stdlib
// Python in verifier/python/aletheia_verify.py (cross-checked here via the
// Python CLI, and directly in verifier/python/test_aletheia_verify.py).
//
// Every negative case asserts the exact reason code, so a verifier that
// fails closed for the wrong reason (or accepts) fails the test.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseCmsSignedData, parseDer, parseTstInfoDer, verifyCmsTimestampToken as verifyCmsNative } from "../../core/cms.js";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import {
  TsaClient,
  buildTimeStampRequest,
  certFingerprintSha256,
  cmsTimestampTokenRecord,
  extractCmsTokenBytes,
  parseTimeStampRequest,
  pemBlockToDer,
  verifyCmsTimestampToken,
} from "../../src/server/crypto/tsa.js";
import { upgradeToV2 } from "../../src/server/proofspine/export-v2.js";

const ROOT = packageRoot();
const FX = join(ROOT, "tests", "fixtures", "tsa");
const manifest = JSON.parse(readFileSync(join(FX, "manifest.json"), "utf8")) as {
  dataHash: string;
  policy: string;
  fingerprints: Record<string, string>;
  nonces: { valid: string; wrongNonce: string };
  tokens: Record<string, { tstInfo: { nonce: string | null; genTime: string } }>;
};
const DATA_HASH = manifest.dataHash;
const PIN = manifest.fingerprints.rootCa!;
const OTHER_PIN = manifest.fingerprints.otherRootCa!;
const VALID_NONCE = BigInt(manifest.nonces.valid);
const WRONG_NONCE = BigInt(manifest.nonces.wrongNonce);

const readFx = (name: string): Buffer => readFileSync(join(FX, name));
const caDer = new Uint8Array(pemBlockToDer(readFileSync(join(FX, "ca-cert.pem"), "utf8")));
const otherCaDer = new Uint8Array(pemBlockToDer(readFileSync(join(FX, "other-ca-cert.pem"), "utf8")));
const tokenOf = (respName: string): Buffer => extractCmsTokenBytes(readFx(respName));
const b64u = (b: Buffer): string => b.toString("base64url");

function flipByte(buf: Buffer, offset: number): Buffer {
  const out = Buffer.from(buf);
  out[offset] = out[offset]! ^ 0xff;
  return out;
}

test("TimeStampReq asks for certificates (certReq=true) — v21 regression", () => {
  // v20 sent certReq=false, and a real TSA honours that by returning a
  // token with NO embedded certificates, which the native verifier
  // rejects with CMS_SIGNER_CERT_NOT_FOUND (the signer certificate must
  // come from the token). Found by scripts/tsa-live-verify.mjs.
  const req = buildTimeStampRequest(DATA_HASH, VALID_NONCE);
  const parsed = parseTimeStampRequest(req);
  assert.equal(parsed.hashedMessageHex, DATA_HASH);
  assert.equal(parsed.nonce, VALID_NONCE);
  // The request ends with the certReq BOOLEAN: 0x01 0x01 0xff (TRUE).
  assert.deepEqual([...req.subarray(req.length - 3)], [0x01, 0x01, 0xff]);
  const noNonce = buildTimeStampRequest(DATA_HASH, null);
  assert.deepEqual([...noNonce.subarray(noNonce.length - 3)], [0x01, 0x01, 0xff]);
  assert.equal(parseTimeStampRequest(noNonce).nonce, null);
});

test("fixtures are present and the pinned root fingerprint matches the CA file", () => {
  for (const f of ["ca-cert.pem", "tsa-cert.pem", "valid.tsr", "valid-token.der", "valid-ecdsa.tsr", "expired.tsr", "untrusted.tsr", "noeku.tsr", "tampered-signature.tsr", "tampered-content.tsr", "v2-package-cms.json", "manifest.json"]) {
    assert.equal(existsSync(join(FX, f)), true, `missing fixture ${f}`);
  }
  assert.equal(certFingerprintSha256(join(FX, "ca-cert.pem")), PIN);
  assert.equal(certFingerprintSha256(join(FX, "other-ca-cert.pem")), OTHER_PIN);
  assert.notEqual(PIN, OTHER_PIN);
});

test("CMS token parses: SignedData, TSTInfo content type, one signer, two embedded certs", () => {
  const token = tokenOf("valid.tsr");
  const cms = parseCmsSignedData(new Uint8Array(token));
  assert.equal(cms.contentType, "1.2.840.113549.1.7.2");
  assert.equal(cms.encapContentType, "1.2.840.113549.1.9.16.1.4");
  assert.equal(cms.certificates.length, 2);
  assert.equal(cms.signerInfos.length, 1);
  assert.equal(cms.signerInfos[0]!.digestAlgorithmOid, "2.16.840.1.101.3.4.2.1");
  // openssl's CMS SignerInfo names rsaEncryption here; the hash comes from
  // the digestAlgorithm above (verifySignature falls back to it).
  assert.equal(cms.signerInfos[0]!.signatureAlgorithmOid, "1.2.840.113549.1.1.1");
  assert.ok(cms.signerInfos[0]!.signedAttrs !== null);
  const tst = parseTstInfoDer(new Uint8Array(cms.eContent!));
  assert.equal(tst.messageImprint.hashedMessage, DATA_HASH);
  assert.equal(tst.messageImprint.hashAlgorithm, "2.16.840.1.101.3.4.2.1");
  assert.equal(tst.nonce, manifest.nonces.valid);
  assert.equal(tst.policy, manifest.policy);
  // The bare token file and the token inside the response are identical.
  assert.deepEqual(Buffer.from(token), readFx("valid-token.der"));
});

test("native CMS verification accepts the valid RSA token, pinned and unpinned", async () => {
  const token = new Uint8Array(tokenOf("valid.tsr"));
  const pinned = await verifyCmsNative(token, DATA_HASH, { pinnedRootFingerprint: PIN, expectedNonce: VALID_NONCE, trustedCerts: [caDer] });
  assert.equal(pinned.verified, true, pinned.reason);
  assert.equal(pinned.reason, "OK");
  assert.equal(pinned.pinned, true);
  assert.equal(pinned.chainLength, 2);
  assert.equal(pinned.rootFingerprint, PIN);
  assert.equal(pinned.signerCertFingerprint, manifest.fingerprints.tsaLeaf);
  assert.equal(pinned.tstInfo?.messageImprint.hashedMessage, DATA_HASH);
  const unpinned = await verifyCmsNative(token, DATA_HASH, {});
  assert.equal(unpinned.verified, true, unpinned.reason);
  assert.equal(unpinned.pinned, false);
  assert.equal(unpinned.rootFingerprint, PIN);
});

test("native CMS verification accepts the valid ECDSA P-256 token", async () => {
  const token = new Uint8Array(tokenOf("valid-ecdsa.tsr"));
  const res = await verifyCmsNative(token, DATA_HASH, { pinnedRootFingerprint: PIN, trustedCerts: [caDer] });
  assert.equal(res.verified, true, res.reason);
  assert.equal(res.chainLength, 2);
  assert.equal(res.signerCertFingerprint, manifest.fingerprints.tsaEcdsaLeaf);
});

test("native CMS verification rejects every negative case with its exact reason", async () => {
  const valid = new Uint8Array(tokenOf("valid.tsr"));
  const cases: { name: string; token: Uint8Array; hash: string; opts: { pinnedRootFingerprint?: string; expectedNonce?: bigint; expectedPolicy?: string }; reason: string }[] = [
    { name: "wrong hash", token: valid, hash: "00".repeat(32), opts: { pinnedRootFingerprint: PIN }, reason: "IMPRINT_MISMATCH" },
    { name: "wrong nonce", token: valid, hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN, expectedNonce: WRONG_NONCE }, reason: "NONCE_MISMATCH" },
    { name: "wrong policy", token: valid, hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN, expectedPolicy: "1.2.3.4" }, reason: "POLICY_MISMATCH" },
    { name: "tampered signature", token: new Uint8Array(tokenOf("tampered-signature.tsr")), hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN }, reason: "CMS_BAD_SIGNATURE" },
    { name: "tampered content", token: new Uint8Array(tokenOf("tampered-content.tsr")), hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN }, reason: "IMPRINT_MISMATCH" },
    { name: "expired TSA cert", token: new Uint8Array(tokenOf("expired.tsr")), hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN }, reason: "CMS_CERT_NOT_VALID_AT_GENTIME" },
    { name: "untrusted chain", token: new Uint8Array(tokenOf("untrusted.tsr")), hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN }, reason: "CMS_UNTRUSTED_CHAIN" },
    { name: "wrong pin", token: valid, hash: DATA_HASH, opts: { pinnedRootFingerprint: "00".repeat(32) }, reason: "CMS_UNTRUSTED_CHAIN" },
    { name: "no-EKU TSA cert", token: new Uint8Array(tokenOf("noeku.tsr")), hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN }, reason: "CMS_TSA_EKU_MISSING" },
    { name: "truncated DER", token: valid.slice(0, 40), hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN }, reason: "CMS_BAD_TOKEN" },
    { name: "garbage bytes", token: new Uint8Array(Buffer.from("not a cms token at all........", "utf8")), hash: DATA_HASH, opts: { pinnedRootFingerprint: PIN }, reason: "CMS_BAD_TOKEN" },
  ];
  for (const c of cases) {
    const res = await verifyCmsNative(c.token, c.hash, c.opts);
    assert.equal(res.verified, false, `${c.name}: unexpectedly verified`);
    assert.equal(res.reason, c.reason, `${c.name}: got ${res.reason}`);
  }
  // Positive control for the untrusted case: the same token verifies when
  // its own root is the pin, proving the rejection is the pin, not the CA.
  const other = await verifyCmsNative(new Uint8Array(tokenOf("untrusted.tsr")), DATA_HASH, { pinnedRootFingerprint: OTHER_PIN, trustedCerts: [otherCaDer] });
  assert.equal(other.verified, true, other.reason);
  assert.equal(other.rootFingerprint, OTHER_PIN);
});

test("native CMS verification rejects a token whose content type is not TSTInfo", async () => {
  // Change the last sub-identifier of the encapContentType OID value in the
  // valid token: 1.2.840.113549.1.9.16.1.4 -> 1.2.840.113549.1.9.16.1.5.
  // (XOR 0x01 keeps the OID well-formed; XOR 0xFF would set the continuation
  // bit and break DER parsing instead of testing the content-type check.)
  const token = Buffer.from(tokenOf("valid.tsr"));
  const root = parseDer(new Uint8Array(token), 0).node;
  // Walk with accumulated absolute offsets (DerNode.start is relative to parent content).
  let node = root;
  let abs = root.start;
  for (const idx of [1, 0, 2, 0]) {
    const child = node.children[idx]!;
    abs = abs + node.headerLength + child.start;
    node = child;
  }
  const oidContentOff = abs + node.headerLength + node.length - 1;
  const tampered = Buffer.from(token);
  tampered[oidContentOff] = tampered[oidContentOff]! ^ 0x01;
  const res = await verifyCmsNative(new Uint8Array(tampered), DATA_HASH, { pinnedRootFingerprint: PIN });
  assert.equal(res.verified, false);
  assert.equal(res.reason, "CMS_WRONG_CONTENT_TYPE");
});

test("server verifyCmsTimestampToken: pinned file + fingerprint, pin mismatch, missing file", async () => {
  const token = tokenOf("valid.tsr");
  const ok = await verifyCmsTimestampToken(token, DATA_HASH, {
    pinnedCertPath: join(FX, "ca-cert.pem"),
    pinnedCertFingerprint: PIN,
    expectedNonce: VALID_NONCE,
  });
  assert.equal(ok.verified, true, ok.reason);
  assert.equal(ok.tsaCertFingerprint, PIN);
  assert.equal(ok.chainLength, 2);
  assert.equal(ok.pinned, true);
  const pinMismatch = await verifyCmsTimestampToken(token, DATA_HASH, {
    pinnedCertPath: join(FX, "ca-cert.pem"),
    pinnedCertFingerprint: OTHER_PIN,
  });
  assert.equal(pinMismatch.verified, false);
  assert.equal(pinMismatch.reason, "CMS_PIN_MISMATCH");
  await assert.rejects(
    verifyCmsTimestampToken(token, DATA_HASH, { pinnedCertPath: join(FX, "does-not-exist.pem"), pinnedCertFingerprint: PIN }),
    /Pinned TSA certificate not found/,
  );
});

test("TsaClient.parseResponse verifies a CMS TimeStampResp end to end, nonce included", async () => {
  const client = new TsaClient({
    url: "http://127.0.0.1:1/tsa",
    tsaPublicKeyB64u: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    cmsPinnedCertPath: join(FX, "ca-cert.pem"),
    cmsPinnedCertFingerprint: PIN,
  });
  const res = await client.parseResponse(readFx("valid.tsr"), DATA_HASH, { expectedNonce: VALID_NONCE });
  assert.equal(res.verified, true, res.reason);
  assert.equal(res.status, 0);
  assert.equal(res.token, null);
  assert.ok(res.cms);
  assert.equal(res.cms.tstInfo.messageImprint.hashedMessage, DATA_HASH);
  assert.equal(res.cms.tsaCertFingerprint, PIN);
  assert.equal(res.cms.tokenDerB64u, b64u(tokenOf("valid.tsr")));
  // The client checks the nonce it sent: a different nonce is rejected.
  const badNonce = await client.parseResponse(readFx("valid.tsr"), DATA_HASH, { expectedNonce: WRONG_NONCE });
  assert.equal(badNonce.verified, false);
  assert.equal(badNonce.reason, "NONCE_MISMATCH");
  // A tampered token inside a well-formed response is rejected.
  const tampered = await client.parseResponse(readFx("tampered-signature.tsr"), DATA_HASH);
  assert.equal(tampered.verified, false);
  assert.equal(tampered.reason, "CMS_BAD_SIGNATURE");
  // Without a pinned certificate the client fails closed.
  const unpinned = new TsaClient({ url: "http://127.0.0.1:1/tsa", tsaPublicKeyB64u: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" });
  const noPin = await unpinned.parseResponse(readFx("valid.tsr"), DATA_HASH);
  assert.equal(noPin.verified, false);
  assert.equal(noPin.reason, "CMS_TOKEN_NOT_SUPPORTED");
});

test("export-v2 stores a verified CMS token as a CMS timestamp record", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-tsa-cms-export-"));
  try {
    const { store } = KeyStore.initialize(dir, null, "2026-11-22T12:00:00.000Z");
    const v1 = JSON.parse(readFileSync(join(ROOT, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
    const token = tokenOf("valid.tsr");
    const cms = await verifyCmsTimestampToken(token, DATA_HASH, { pinnedCertPath: join(FX, "ca-cert.pem"), pinnedCertFingerprint: PIN });
    assert.equal(cms.verified, true, cms.reason);
    const stubClient = {
      timestamp: async () => ({
        verified: true,
        reason: "OK",
        token: null,
        status: 0,
        statusString: null,
        cms: { tstInfo: cms.tstInfo, tsaCertFingerprint: cms.tsaCertFingerprint, tokenDerB64u: b64u(token) },
      }),
    } as unknown as TsaClient;
    const v2 = await upgradeToV2(v1, { releaseSigner: new FileKeyStoreAsyncSigner(store), tsaClient: stubClient, nowIso: "2026-11-22T12:00:00.000Z" });
    assert.ok(v2.timestamp);
    assert.equal(v2.timestamp.tokenFormat, "aletheia-cms-token/v1");
    assert.equal(v2.timestampUnavailableReason, null);
    assert.equal((v2.timestamp as { cmsVerification: string }).cmsVerification, "verified-native");
    assert.equal((v2.timestamp as { tsaCertFingerprint: string }).tsaCertFingerprint, PIN);
    // The stored record round-trips through the native verifier.
    const stored = v2.timestamp as { tokenDerB64u: string };
    const again = await verifyCmsNative(new Uint8Array(Buffer.from(stored.tokenDerB64u, "base64url")), DATA_HASH, { pinnedRootFingerprint: PIN });
    assert.equal(again.verified, true, again.reason);
    // The record builder is a pure function of the verified result.
    const built = cmsTimestampTokenRecord({ tstInfo: cms.tstInfo!, tsaCertFingerprint: PIN, tokenDerB64u: b64u(token) });
    assert.equal(built.tokenFormat, "aletheia-cms-token/v1");
    assert.equal(built.tstInfo.messageImprint.hashedMessage, DATA_HASH);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// -------------------------------------------------------------------------------- offline verifiers

const v2Pkg = JSON.parse(readFileSync(join(FX, "v2-package-cms.json"), "utf8")) as Record<string, unknown>;
const v2Trusted = JSON.parse(readFileSync(join(FX, "v2-package-cms-trusted-keys.json"), "utf8")) as Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function pyVerify(pkg: unknown, trusted: unknown, extra: string[] = []): { valid: boolean; errors: string[]; warnings: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-tsa-cms-py-"));
  try {
    const pkgPath = join(dir, "pkg.json");
    const keysPath = join(dir, "keys.json");
    writeFileSync(pkgPath, JSON.stringify(pkg));
    writeFileSync(keysPath, JSON.stringify(trusted));
    const res = spawnSync("python3", ["-I", join(ROOT, "verifier", "python", "aletheia_verify.py"), pkgPath, "--json", "--trusted-keys", keysPath, ...extra], { encoding: "utf8", env: {} });
    if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
    const report = JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string; message: string }[] };
    assert.equal(res.status, report.valid ? 0 : 1, "exit status reflects validity");
    return {
      valid: report.valid,
      errors: report.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`),
      warnings: report.checks.filter((c) => c.severity === "warning").map((c) => `${c.id}: ${c.message}`),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("JS offline verifier: v2 package with a real CMS timestamp verifies, pinned and unpinned", async () => {
  const unpinned = await verifyPackage(clone(v2Pkg), { trustedKeys: clone(v2Trusted) });
  assert.equal(unpinned.valid, true, unpinned.checks.filter((c) => c.severity === "error").map((c) => c.message).join("\n"));
  assert.ok(
    unpinned.checks.some((c) => c.severity === "warning" && c.id === "timestamp" && c.message.includes("NOT pinned out of band")),
    "unpinned CMS token must warn",
  );
  const pinned = await verifyPackage(clone(v2Pkg), { trustedKeys: clone(v2Trusted), tsaRootFingerprint: PIN });
  assert.equal(pinned.valid, true, pinned.checks.filter((c) => c.severity === "error").map((c) => c.message).join("\n"));
  assert.ok(
    pinned.checks.some((c) => c.severity === "info" && c.id === "timestamp" && c.message.includes("pinned TSA root")),
    "pinned CMS token must pass with a pinned-root message",
  );
  assert.equal(pinned.checks.some((c) => c.severity === "warning" && c.message.includes("NOT pinned")), false);
  // The Python verifier agrees on the same package, pinned and unpinned.
  const pyUnpinned = pyVerify(clone(v2Pkg), clone(v2Trusted));
  assert.equal(pyUnpinned.valid, true, pyUnpinned.errors.join("\n"));
  assert.ok(pyUnpinned.warnings.some((w) => w.includes("NOT pinned out of band")), "python unpinned must warn");
  const pyPinned = pyVerify(clone(v2Pkg), clone(v2Trusted), ["--tsa-root-fingerprint", PIN]);
  assert.equal(pyPinned.valid, true, pyPinned.errors.join("\n"));
  assert.equal(pyPinned.warnings.some((w) => w.includes("NOT pinned")), false);
});

test("JS + Python offline verifiers reject every CMS package mutation", async () => {
  const tokenDer = Buffer.from((v2Pkg.timestamp as { tokenDerB64u: string }).tokenDerB64u, "base64url");
  const mutations: { name: string; mutate: (p: Record<string, unknown>) => void }[] = [
    { name: "flipped token byte", mutate: (p) => { const t = p.timestamp as Record<string, unknown>; t.tokenDerB64u = flipByte(tokenDer, tokenDer.length - 10).toString("base64url"); } },
    { name: "genTime changed", mutate: (p) => { ((p.timestamp as Record<string, unknown>).tstInfo as Record<string, unknown>).genTime = "2026-11-22T00:00:00.000Z"; } },
    { name: "nonce changed", mutate: (p) => { ((p.timestamp as Record<string, unknown>).tstInfo as Record<string, unknown>).nonce = "1"; } },
    { name: "recorded fingerprint changed", mutate: (p) => { (p.timestamp as Record<string, unknown>).tsaCertFingerprint = OTHER_PIN; } },
    { name: "token DER removed", mutate: (p) => { delete (p.timestamp as Record<string, unknown>).tokenDerB64u; } },
  ];
  for (const m of mutations) {
    const bad = clone(v2Pkg);
    m.mutate(bad);
    const js = await verifyPackage(bad, { trustedKeys: clone(v2Trusted), tsaRootFingerprint: PIN });
    assert.equal(js.valid, false, `JS verifier accepted CMS mutation: ${m.name}`);
    assert.ok(js.checks.some((c) => c.severity === "error" && c.id === "timestamp"), `JS error must be on timestamp: ${m.name}`);
    const py = pyVerify(bad, clone(v2Trusted), ["--tsa-root-fingerprint", PIN]);
    assert.equal(py.valid, false, `Python verifier accepted CMS mutation: ${m.name}`);
    assert.ok(py.errors.some((e) => e.startsWith("timestamp:")), `Python error must be on timestamp: ${m.name}`);
  }
  // A wrong pin supplied out of band rejects the package in both verifiers.
  const jsWrongPin = await verifyPackage(clone(v2Pkg), { trustedKeys: clone(v2Trusted), tsaRootFingerprint: OTHER_PIN });
  assert.equal(jsWrongPin.valid, false, "JS verifier accepted a wrong out-of-band pin");
  const pyWrongPin = pyVerify(clone(v2Pkg), clone(v2Trusted), ["--tsa-root-fingerprint", OTHER_PIN]);
  assert.equal(pyWrongPin.valid, false, "Python verifier accepted a wrong out-of-band pin");
  // Positive control: the `cmsVerification` label is informational only.
  // Changing it must NOT change the verdict, because the token itself is
  // what is verified, not the label.
  const relabelled = clone(v2Pkg);
  (relabelled.timestamp as Record<string, unknown>).cmsVerification = "verified-externally";
  const jsRelabelled = await verifyPackage(relabelled, { trustedKeys: clone(v2Trusted), tsaRootFingerprint: PIN });
  assert.equal(jsRelabelled.valid, true, "changing the informational cmsVerification label must not invalidate the package");
});

test("JS offline verifier CLI accepts --tsa-root-fingerprint", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-tsa-cms-cli-"));
  try {
    const pkgPath = join(dir, "pkg.json");
    const keysPath = join(dir, "keys.json");
    writeFileSync(pkgPath, JSON.stringify(v2Pkg));
    writeFileSync(keysPath, JSON.stringify(v2Trusted));
    const res = spawnSync(process.execPath, [join(ROOT, "verifier", "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath, "--tsa-root-fingerprint", PIN, "--json"], { encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
    const report = JSON.parse(res.stdout) as { valid: boolean };
    assert.equal(report.valid, true);
    const wrong = spawnSync(process.execPath, [join(ROOT, "verifier", "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath, "--tsa-root-fingerprint", OTHER_PIN, "--json"], { encoding: "utf8" });
    assert.equal(wrong.status, 1, "CLI must exit 1 for a wrong pin");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
