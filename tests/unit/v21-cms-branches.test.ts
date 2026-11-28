// CMS / DER branches (v21 testing slice, V18-TEST-001): the core/cms.js
// paths the TSA happy-path tests never exercise — DER helper error
// branches, certificate-extension accessors, verifySignature algorithm
// branches, and the verifyCmsTimestampToken negative paths that need a
// hand-mutated token (future genTime, bad TSTInfo, digest-algorithm
// mismatches, signed-attribute mismatches, unparseable trusted cert).
//
// No server, no database, no network. Tokens and certificates are the
// shipped local test-TSA fixtures (tests/fixtures/tsa/). Keys for the
// verifySignature branches are fresh synthetic keypairs generated in-test.
//
// NOT covered here (recorded, not hidden): parseSignerInfo's SKID sid
// branch (0x80) and the CMS_SIGNER_CERT_NOT_FOUND / CMS_CHAIN_BROKEN /
// CMS_CA_CONSTRAINT / CMS_TSA_KEY_USAGE / chain verifySignature-throw
// branches — no shipped fixture exercises them and building a full CMS
// SignedData by hand to reach them is out of scope for this slice;
// CMS_NO_SIGNER / CMS_MULTIPLE_SIGNERS likewise need a re-signed token.

import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  hexToBytes,
  bytesToHex,
  bytesEqual,
  b64uToBytes,
  bytesToB64u,
  parseDer,
  derEncodeLength,
  derStringValue,
  parseTimeValue,
  childWithTag,
  childrenWithTag,
  parseTstInfoDer,
  parseCmsSignedData,
  renderName,
  parseCertificate,
  certExtension,
  certBasicConstraintsCa,
  certKeyUsage,
  certExtKeyUsage,
  certSubjectKeyId,
  certAuthorityKeyId,
  verifySignature,
  verifyCmsTimestampToken,
  OID_BASIC_CONSTRAINTS,
  OID_KEY_USAGE,
  OID_EXT_KEY_USAGE,
  OID_SUBJECT_KEY_ID,
  OID_AUTHORITY_KEY_ID,
  OID_CONTENT_TYPE_ATTR,
  OID_SIGNING_TIME_ATTR,
  OID_MESSAGE_DIGEST_ATTR,
  OID_TIME_STAMPING_EKU,
  KEY_USAGE_DIGITAL_SIGNATURE,
  KEY_USAGE_KEY_CERT_SIGN,
} from "../../core/cms.js";
import { pemBlockToDer, extractCmsTokenBytes } from "../../src/server/crypto/tsa.js";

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
const FX = join(repoRoot, "tests", "fixtures", "tsa");
const manifest = JSON.parse(readFileSync(join(FX, "manifest.json"), "utf8"));
const DATA_HASH: string = manifest.dataHash;
const PIN: string = manifest.fingerprints.rootCa;
const tokenOf = (name: string): Buffer => extractCmsTokenBytes(readFileSync(join(FX, name)));
const caDer = new Uint8Array(pemBlockToDer(readFileSync(join(FX, "ca-cert.pem"), "utf8")));

// --- tiny DER builder (test scaffolding only) --------------------------------
function der(tag: number, content: Uint8Array): Uint8Array {
  const len = derEncodeLength(content.length);
  const out = new Uint8Array(1 + len.length + content.length);
  out[0] = tag;
  out.set(len, 1);
  out.set(content, 1 + len.length);
  return out;
}
const seq = (...parts: Uint8Array[]) => der(0x30, concat(...parts));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
function oidBytes(oid: string): Uint8Array {
  const parts = oid.split(".").map(Number);
  const out: number[] = [(parts[0] as number) * 40 + (parts[1] as number)];
  for (let i = 2; i < parts.length; i += 1) {
    let v = parts[i] as number;
    const stack = [v & 0x7f];
    v >>= 7;
    while (v > 0) { stack.unshift((v & 0x7f) | 0x80); v >>= 7; }
    out.push(...stack);
  }
  return new Uint8Array(out);
}
const derOid = (oid: string) => der(0x06, oidBytes(oid));
const derInt = (n: number) => der(0x02, new Uint8Array([n]));
const derOctet = (b: Uint8Array) => der(0x04, b);
const ascii = (s: string) => new TextEncoder().encode(s);

// Absolute content offset of a DerNode reached by child indices from the
// root: a node's `start` is relative to its parent's content, so accumulate
// (start + headerLength) down the path.
function locate(root: any, path: number[]): { node: any; contentAbs: number } {
  let node = root;
  let abs = 0; // absolute offset of node's tag byte
  for (const idx of path) {
    const child = node.children[idx];
    abs = abs + node.headerLength + child.start;
    node = child;
  }
  return { node, contentAbs: abs + node.headerLength };
}

test("cms helpers: hex / base64url / bytesEqual edges", () => {
  assert.throws(() => hexToBytes("abc"), /not even hex/);
  assert.throws(() => hexToBytes("zz"), /not even hex/);
  assert.deepEqual(hexToBytes(""), new Uint8Array(0));
  assert.deepEqual(hexToBytes("00ff10"), new Uint8Array([0, 255, 16]));
  assert.equal(bytesToHex(new Uint8Array([0, 255, 16])), "00ff10");
  assert.equal(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])), false);
  assert.equal(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3])), false);
  assert.equal(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2])), true);
  assert.throws(() => b64uToBytes(""), /empty input/);
  assert.throws(() => b64uToBytes(42 as unknown as string), /empty input/);
  const round = new Uint8Array([0, 1, 2, 250, 255]);
  assert.deepEqual(b64uToBytes(bytesToB64u(round)), round);
  assert.equal(bytesToB64u(new Uint8Array(0)), "");
});

test("cms helpers: derEncodeLength long form, derStringValue, parseTimeValue, child finders", () => {
  assert.deepEqual(derEncodeLength(127), new Uint8Array([127]));
  assert.deepEqual(derEncodeLength(200), new Uint8Array([0x81, 200]));
  assert.deepEqual(derEncodeLength(0x1234), new Uint8Array([0x82, 0x12, 0x34]));
  // BMPString (UTF-16BE) decodes; odd length throws; unknown tag throws.
  assert.equal(derStringValue({ tag: 0x1e, content: new Uint8Array([0x00, 0x41, 0x00, 0x42]) } as never), "AB");
  assert.throws(() => derStringValue({ tag: 0x1e, content: new Uint8Array([0x00]) } as never), /odd-length BMPString/);
  assert.equal(derStringValue({ tag: 0x0c, content: ascii("hello") } as never), "hello");
  assert.throws(() => derStringValue({ tag: 0x02, content: new Uint8Array([1]) } as never), /unsupported string tag/);
  // UTCTime with a +05:30 zone shifts back to UTC; GeneralizedTime keeps ms.
  const utc = parseTimeValue({ tag: 0x17, content: ascii("261122233801+0530") } as never);
  assert.equal(utc.iso, "2026-11-22T18:08:01.000Z");
  const gen = parseTimeValue({ tag: 0x18, content: ascii("20261122233801.123Z") } as never);
  assert.equal(gen.iso, "2026-11-22T23:38:01.123Z");
  assert.throws(() => parseTimeValue({ tag: 0x17, content: ascii("garbage") } as never), /DER: bad UTCTime/);
  // Child finders over a fabricated parent.
  const kid = (tag: number) => ({ tag, content: new Uint8Array(0), children: [] });
  const parent = { tag: 0x30, children: [kid(0x02), kid(0x06), kid(0x02)] } as never;
  assert.equal(childWithTag(parent, 0x06)?.tag, 0x06);
  assert.equal(childWithTag(parent, 0x05), null);
  assert.equal(childrenWithTag(parent, 0x02).length, 2);
  assert.deepEqual(childrenWithTag(parent, 0x05), []);
});

test("cms helpers: renderName falls back to hex for an undecodable value", () => {
  const oidNode = { tag: 0x06, content: oidBytes("2.5.4.3") };
  const badValue = { tag: 0x14, content: new Uint8Array([0xff, 0xfe]) };
  const atv = { tag: 0x30, children: [oidNode, badValue] };
  const rdn = { tag: 0x31, children: [atv] };
  assert.equal(renderName({ tag: 0x30, children: [rdn] } as never), "CN=fffe");
  assert.throws(() => renderName({ tag: 0x30, children: [{ tag: 0x30, children: [atv] }] } as never), /RDN is not a SET/);
  assert.throws(() => renderName({ tag: 0x30, children: [{ tag: 0x31, children: [{ tag: 0x31, children: [] }] }] } as never), /AttributeTypeAndValue is malformed/);
});

test("cms helpers: parseTstInfoDer with IMPLICIT nonce and [3] TSA name", () => {
  const sha256Oid = "2.16.840.1.101.3.4.2.1";
  const tst = seq(
    derInt(1),
    derOid("1.3.6.1.4.1.99999.1"),
    seq(seq(derOid(sha256Oid)), derOctet(new Uint8Array(32).fill(0xab))),
    derInt(35),
    der(0x18, ascii("20261122233801Z")),
    der(0xa2, new Uint8Array([0x01, 0x02, 0x03])),
    der(0xa3, ascii("TSA")),
  );
  const info = parseTstInfoDer(tst);
  assert.equal(info.version, 1);
  assert.equal(info.policy, "1.3.6.1.4.1.99999.1");
  assert.equal(info.messageImprint.hashAlgorithm, sha256Oid);
  assert.equal(info.messageImprint.hashedMessage, "ab".repeat(32));
  assert.equal(info.serialNumber, "35");
  assert.equal(info.genTime, "2026-11-22T23:38:01.000Z");
  assert.equal(info.nonce, "66051");
  assert.equal(info.tsa, "545341");
  // Without the optional fields the defaults apply.
  const minimal = seq(
    derInt(1),
    derOid("1.3.6.1.4.1.99999.1"),
    seq(seq(derOid(sha256Oid)), derOctet(new Uint8Array(32).fill(0x01))),
    derInt(7),
    der(0x17, ascii("261122233801Z")),
  );
  const info2 = parseTstInfoDer(minimal);
  assert.equal(info2.nonce, null);
  assert.equal(info2.tsa, "cms-tsa");
  assert.throws(() => parseTstInfoDer(new Uint8Array([0x31, 0x00])), /TSTInfo: not a SEQUENCE/);
});

test("cms helpers: certificate extension accessors (fabricated + real certs)", () => {
  const fake = (entries: [string, Uint8Array][]): never => ({ extensions: new Map(entries.map(([oid, value]) => [oid, { critical: false, value }])) }) as never;
  // basicConstraints: absent -> null; empty SEQUENCE -> false; BOOLEAN TRUE -> true.
  assert.equal(certBasicConstraintsCa(fake([])), null);
  assert.equal(certBasicConstraintsCa(fake([[OID_BASIC_CONSTRAINTS, der(0x30, new Uint8Array(0))]])), false);
  assert.equal(certBasicConstraintsCa(fake([[OID_BASIC_CONSTRAINTS, seq(der(0x01, new Uint8Array([0xff])))]])), true);
  // keyUsage bitmask: bit 0 digitalSignature; bit 5 keyCertSign.
  assert.equal(certKeyUsage(fake([])), null);
  assert.equal(certKeyUsage(fake([[OID_KEY_USAGE, der(0x03, new Uint8Array([0x07, 0x80]))]])), 1 << KEY_USAGE_DIGITAL_SIGNATURE);
  assert.equal(certKeyUsage(fake([[OID_KEY_USAGE, der(0x03, new Uint8Array([0x02, 0x84]))]])), (1 << KEY_USAGE_DIGITAL_SIGNATURE) | (1 << KEY_USAGE_KEY_CERT_SIGN));
  // extKeyUsage: absent -> null; SEQUENCE of OIDs -> the list.
  assert.equal(certExtKeyUsage(fake([])), null);
  assert.deepEqual(certExtKeyUsage(fake([[OID_EXT_KEY_USAGE, seq(derOid(OID_TIME_STAMPING_EKU))]])), [OID_TIME_STAMPING_EKU]);
  // Subject / authority key identifiers.
  assert.equal(certSubjectKeyId(fake([])), null);
  assert.deepEqual(certSubjectKeyId(fake([[OID_SUBJECT_KEY_ID, derOctet(new Uint8Array([0xaa, 0xbb, 0xcc]))]])), new Uint8Array([0xaa, 0xbb, 0xcc]));
  assert.equal(certAuthorityKeyId(fake([])), null);
  assert.equal(certAuthorityKeyId(fake([[OID_AUTHORITY_KEY_ID, der(0x30, new Uint8Array(0))]])), null);
  assert.deepEqual(
    certAuthorityKeyId(fake([[OID_AUTHORITY_KEY_ID, seq(der(0x80, new Uint8Array([0x01, 0x02])))]])),
    new Uint8Array([0x01, 0x02]),
  );
  // Real certs: the TSA leaf carries SKID/AKID and the CA is a CA.
  const leaf = parseCertificate(new Uint8Array(pemBlockToDer(readFileSync(join(FX, "tsa-cert.pem"), "utf8"))));
  assert.ok(certSubjectKeyId(leaf));
  assert.ok(certAuthorityKeyId(leaf));
  assert.equal(certExtension(leaf, OID_EXT_KEY_USAGE) !== null, true);
  assert.ok((certExtKeyUsage(leaf) ?? []).includes(OID_TIME_STAMPING_EKU));
  const ca = parseCertificate(caDer);
  assert.equal(certBasicConstraintsCa(ca), true);
  assert.notEqual((certKeyUsage(ca) ?? 0) & (1 << KEY_USAGE_KEY_CERT_SIGN), 0);
});

test("cms verifySignature: algorithm branches", async () => {
  const data = new TextEncoder().encode("synthetic data to sign");
  // RSA-PSS is rejected outright.
  const { publicKey: rsaPub } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rsaSpki = new Uint8Array(rsaPub.export({ format: "der", type: "spki" }));
  await assert.rejects(
    verifySignature(rsaSpki, "1.2.840.113549.1.1.10", null, data, new Uint8Array(256)),
    /RSA-PSS is not supported/,
  );
  // SHA-224 is not an accepted hash.
  await assert.rejects(
    verifySignature(rsaSpki, "1.2.840.113549.1.1.14", null, data, new Uint8Array(256)),
    /CMS_UNSUPPORTED_SIGNATURE_ALGORITHM/,
  );
  // RSA verify with a short signature returns false (subtle.verify throws).
  assert.equal(await verifySignature(rsaSpki, "1.2.840.113549.1.1.11", null, data, new Uint8Array(10)), false);
  // A real RSA signature verifies; a signature over other data does not.
  const kp = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const spki = new Uint8Array(kp.publicKey.export({ format: "der", type: "spki" }));
  const sig = sign(null, data, kp.privateKey);
  assert.equal(await verifySignature(spki, "1.2.840.113549.1.1.11", null, data, new Uint8Array(sig)), true);
  assert.equal(await verifySignature(spki, "1.2.840.113549.1.1.11", null, new TextEncoder().encode("other data"), new Uint8Array(sig)), false);
  // Ed25519: truncated signature returns false (subtle.verify throws).
  const ed = generateKeyPairSync("ed25519");
  const edSpki = new Uint8Array(ed.publicKey.export({ format: "der", type: "spki" }));
  const edSig = sign(null, data, ed.privateKey);
  assert.equal(await verifySignature(edSpki, "1.3.101.112", null, data, new Uint8Array(edSig)), true);
  assert.equal(await verifySignature(edSpki, "1.3.101.112", null, data, new Uint8Array(edSig.subarray(0, 32))), false);
  // ECDSA P-256: a non-DER signature returns false (der-to-raw throws).
  const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const ecSpki = new Uint8Array(ec.publicKey.export({ format: "der", type: "spki" }));
  assert.equal(await verifySignature(ecSpki, "1.2.840.10045.4.3.2", "2.16.840.1.101.3.4.2.1", data, new Uint8Array([1, 2, 3, 4])), false);
  // ECDSA component too large for the curve returns false.
  const bigR = new Uint8Array(33).fill(1);
  const bigS = new Uint8Array(32).fill(2);
  const bigDer = seq(der(0x02, bigR), der(0x02, bigS));
  assert.equal(await verifySignature(ecSpki, "1.2.840.10045.4.3.2", "2.16.840.1.101.3.4.2.1", data, bigDer), false);
  // Unknown EC curve (secp256k1) throws.
  const k1 = generateKeyPairSync("ec", { namedCurve: "secp256k1" });
  const k1Spki = new Uint8Array(k1.publicKey.export({ format: "der", type: "spki" }));
  await assert.rejects(
    verifySignature(k1Spki, "1.2.840.10045.4.3.2", "2.16.840.1.101.3.4.2.1", data, new Uint8Array(64)),
    /EC curve .* is not supported/,
  );
  // Unsupported public-key algorithm (DSA) throws.
  const dsa = generateKeyPairSync("dsa", { modulusLength: 2048, divisorLength: 256 });
  const dsaSpki = new Uint8Array(dsa.publicKey.export({ format: "der", type: "spki" }));
  await assert.rejects(
    verifySignature(dsaSpki, "1.2.840.10045.4.3.2", "2.16.840.1.101.3.4.2.1", data, new Uint8Array(64)),
    /public key algorithm .* is not supported/,
  );
});

test("cms token: genTime in the future, bad TSTInfo, digest mismatches, bad trusted cert", async () => {
  const valid = new Uint8Array(tokenOf("valid.tsr"));
  // genTime (2026-11-22T23:38Z) more than 5 minutes ahead of verification time.
  const future = await verifyCmsTimestampToken(valid, DATA_HASH, { pinnedRootFingerprint: PIN, nowMs: Date.parse("2026-11-22T23:00:00.000Z") });
  assert.equal(future.verified, false);
  assert.equal(future.reason, "GENTIME_IN_FUTURE");
  // Unparseable trusted certificate.
  const badCert = await verifyCmsTimestampToken(valid, DATA_HASH, { pinnedRootFingerprint: PIN, trustedCerts: [new Uint8Array([1, 2, 3])] });
  assert.equal(badCert.verified, false);
  assert.equal(badCert.reason, "CMS_BAD_CERTIFICATE");

  // Walk the DER to the mutable nodes, then flip one byte per case. Each
  // flip is checked BEFORE the signature, so the token still parses.
  // Paths from the ContentInfo root: [1,0] SignedData, [2] encapContentInfo,
  // [4] signerInfos SET, [0] first SignerInfo, [2] digestAlgorithm,
  // [3] signedAttrs [0].
  const root = parseDer(valid, 0).node;
  // eContent OCTET STRING: [1,0,2,1,0]; its content IS the TSTInfo DER.
  const { contentAbs: tstDerAbs } = locate(root, [1, 0, 2, 1, 0]);
  const badTst = Buffer.from(valid);
  badTst[tstDerAbs] = 0x31; // SEQUENCE -> SET: TSTInfo no longer parses.
  const badTstRes = await verifyCmsTimestampToken(new Uint8Array(badTst), DATA_HASH, { pinnedRootFingerprint: PIN });
  assert.equal(badTstRes.verified, false);
  assert.equal(badTstRes.reason, "CMS_BAD_TSTINFO");

  // SignerInfo digest-algorithm OID node: [1,0,4,0,2,0].
  const { node: digestAlgOidNode, contentAbs: digestOidAbs } = locate(root, [1, 0, 4, 0, 2, 0]);
  const digestOidLast = digestOidAbs + (digestAlgOidNode.content as Uint8Array).length - 1;
  const unknownDigest = Buffer.from(valid);
  unknownDigest[digestOidLast] = 0x7f; // 2.16.840.1.101.3.4.2.127: no known hash.
  const unknownRes = await verifyCmsTimestampToken(new Uint8Array(unknownDigest), DATA_HASH, { pinnedRootFingerprint: PIN });
  assert.equal(unknownRes.verified, false);
  assert.equal(unknownRes.reason, "CMS_UNSUPPORTED_DIGEST");
  const sha384Digest = Buffer.from(valid);
  sha384Digest[digestOidLast] = 0x02; // SHA-384: known hash, not in digestAlgorithms.
  const mismatchRes = await verifyCmsTimestampToken(new Uint8Array(sha384Digest), DATA_HASH, { pinnedRootFingerprint: PIN });
  assert.equal(mismatchRes.verified, false);
  assert.equal(mismatchRes.reason, "CMS_DIGEST_ALG_MISMATCH");

  // Signed attributes: [1,0,4,0,3] is [0] IMPLICIT; its children are the
  // attribute SEQUENCEs, in the same order parseCmsSignedData reports them.
  const parsed = parseCmsSignedData(valid);
  const siAttrs = parsed.signerInfos[0]?.signedAttrs ?? [];
  const findAttr = (oid: string) => siAttrs.find((a) => a.oid === oid);
  const contentTypeAttr = findAttr(OID_CONTENT_TYPE_ATTR);
  const digestAttr = findAttr(OID_MESSAGE_DIGEST_ATTR);
  const signingTimeAttr = findAttr(OID_SIGNING_TIME_ATTR);
  assert.ok(contentTypeAttr && digestAttr && signingTimeAttr, "fixture token carries contentType, messageDigest and signingTime attrs");
  const idxOf = (oid: string) => siAttrs.findIndex((a) => a.oid === oid);
  const attrValueAbs = (idx: number) => {
    const { node: valueNode, contentAbs } = locate(root, [1, 0, 4, 0, 3, idx, 1, 0]);
    return { abs: contentAbs, len: (valueNode.content as Uint8Array).length };
  };
  // contentType OID value: last byte 0x04 -> 0x05 (id-ct-TSTInfo -> .5).
  {
    const { abs, len } = attrValueAbs(idxOf(OID_CONTENT_TYPE_ATTR));
    const buf = Buffer.from(valid);
    buf[abs + len - 1] = 0x05;
    const res = await verifyCmsTimestampToken(new Uint8Array(buf), DATA_HASH, { pinnedRootFingerprint: PIN });
    assert.equal(res.verified, false);
    assert.equal(res.reason, "CMS_CONTENT_TYPE_MISMATCH");
  }
  // messageDigest value: flip a byte -> digest no longer matches.
  {
    const { abs } = attrValueAbs(idxOf(OID_MESSAGE_DIGEST_ATTR));
    const buf = Buffer.from(valid);
    buf[abs] = (buf[abs] as number) ^ 0xff;
    const res = await verifyCmsTimestampToken(new Uint8Array(buf), DATA_HASH, { pinnedRootFingerprint: PIN });
    assert.equal(res.verified, false);
    assert.equal(res.reason, "CMS_MESSAGE_DIGEST_MISMATCH");
  }
  // signingTime: move the hour 23 -> 03 (20h from genTime). UTCTime is
  // YYMMDDHHMMSSZ, so the hour's first digit is at content offset 6.
  {
    const { abs } = attrValueAbs(idxOf(OID_SIGNING_TIME_ATTR));
    const buf = Buffer.from(valid);
    buf[abs + 6] = 0x30; // '2' -> '0': hour 23 -> 03.
    const res = await verifyCmsTimestampToken(new Uint8Array(buf), DATA_HASH, { pinnedRootFingerprint: PIN });
    assert.equal(res.verified, false);
    assert.equal(res.reason, "CMS_SIGNING_TIME_MISMATCH");
  }
  // signingTime: unparseable value.
  {
    const { abs } = attrValueAbs(idxOf(OID_SIGNING_TIME_ATTR));
    const buf = Buffer.from(valid);
    buf[abs] = 0x58; // 'X': UTCTime no longer parses.
    const res = await verifyCmsTimestampToken(new Uint8Array(buf), DATA_HASH, { pinnedRootFingerprint: PIN });
    assert.equal(res.verified, false);
    assert.equal(res.reason, "CMS_SIGNING_TIME_MISMATCH");
  }
});
