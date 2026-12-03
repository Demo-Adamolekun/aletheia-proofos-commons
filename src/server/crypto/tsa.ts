// Aletheia ProofOS v19 — RFC 3161 timestamping client + local test TSA.
//
// What is implemented (no new dependencies; DER is hand-rolled):
//   * TimeStampReq  (RFC 3161 §2.4.1): DER SEQUENCE { version=1,
//     messageImprint { hashAlgorithm SHA-256 OID 2.16.840.1.101.3.4.2.1,
//     hashedMessage }, nonce, certReq=true }.
//     certReq is TRUE (v21 fix, V18-EVID-004): the native CMS verifier
//     (core/cms.js) identifies the signer certificate from the token's
//     embedded certificates, and a TSA only includes its certificate
//     chain when the request asks for it. With certReq=false (the v20
//     behaviour) a real TSA returns a token with no certificates at all
//     and verification fails with CMS_SIGNER_CERT_NOT_FOUND — found by
//     the v21 live-TSA run (scripts/tsa-live-verify.mjs), where the
//     openssl TSA honoured certReq=false by omitting the chain.
//   * TimeStampResp (RFC 3161 §2.4.2): DER SEQUENCE { status { status INTEGER,
//     ... }, timeStampToken [0] EXPLICIT OCTET STRING } — parsed with a small
//     generic DER TLV parser; status 0/1 = granted, anything else = rejection
//     with the status string surfaced.
//   * The token carried in the response: see below.
//   * Verification of the local JSON test token: the token's messageImprint
//     must equal the requested hash, genTime must parse, and the token
//     signature must verify against the TSA public key supplied out-of-band
//     (config), over canonical JSON of the TSTInfo. The TSA key is NEVER
//     taken from the token itself.
//   * Verification of a production CMS SignedData token (v20): the token
//     bytes are a CMS ContentInfo (RFC 5652). Verification is NATIVE —
//     core/cms.js parses the CMS/X.509 DER and checks every signature with
//     WebCrypto; openssl is never invoked at runtime (it is only a
//     test-oracle for minting fixture tokens). The chain built from the
//     token's embedded certificates must terminate at a self-signed root
//     whose SHA-256 fingerprint equals the operator-pinned fingerprint
//     (cmsPinnedCertFingerprint, for the certificate in cmsPinnedCertPath);
//     the leaf must carry id-kp-timeStamping EKU and digitalSignature key
//     usage, every chain certificate must be valid at genTime, and the
//     TSTInfo imprint, nonce and genTime are checked. If no pinned
//     certificate is configured, a CMS token is rejected with
//     CMS_TOKEN_NOT_SUPPORTED and the caller must fail closed. The local
//     test TSA (startTestTsaServer, below) issues JSON tokens signed with
//     Ed25519 so the full request/response/verify loop is exercised in
//     tests without a real TSA.
//
// Wire the client into evidence export/seal via timestampEvidence() in
// src/server/proofspine/export-v2.ts.
//
// Production TSA exercised in v20 (see evidence/v20/tsa-cms.log):
// a local openssl test TSA (test-oracle only) mints real CMS tokens for the
// fixtures in tests/fixtures/tsa/; freetsa.org remains the documented
// public-TSA example, with its certificate pinned out-of-band from the
// operator's copy of the TSA certificate and its fingerprint recorded by
// the operator. No remote URL is embedded here: the client endpoint and
// pinned-certificate path come from operator configuration, not literals.
// Note freetsa returns the ContentInfo directly as the second element of
// the TimeStampResp (no [0] wrapper) and encodes TSTInfo ordering/nonce
// as bare BOOLEAN/INTEGER; parseResponse accepts both the [0]-wrapped form
// (test TSA, RFC form) and the bare-ContentInfo form.

import { createHash, generateKeyPairSync, sign as edSign, verify as edVerify, createPublicKey } from "node:crypto";
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { canonicalize } from "../../../core/canonical.js";
import {
  bytesEqual,
  certRevocationInfo,
  parseCertificate,
  parseCmsSignedData,
  parseCrlDer,
  parseTstInfoDer,
  verifyCmsTimestampToken as verifyCmsNative,
  verifySignature,
} from "../../../core/cms.js";
import { keyIdFor } from "./keystore.js";

export { parseTstInfoDer };

export const TSA_SHA256_OID = "2.16.840.1.101.3.4.2.1";
export const TSA_TEST_POLICY_OID = "1.3.6.1.4.1.99999.1"; // test policy OID, not a real TSA policy

export interface TstInfo {
  version: 1;
  policy: string;
  messageImprint: { hashAlgorithm: string; hashedMessage: string }; // hex
  serialNumber: string; // decimal string (arbitrary precision)
  genTime: string; // ISO-8601 UTC ms
  nonce: string | null; // decimal string or null
  tsa: string; // TSA identifier (URL or name)
}

export interface TimestampToken {
  format: "aletheia.rfc3161-timestamp/v1";
  tstInfo: TstInfo;
  signatureB64u: string; // Ed25519 over canonical JSON of tstInfo
  tsaKeyId: string;
  tsaPublicKeyB64u: string; // echoed for convenience; NOT a trust anchor
  tokenFormat: "aletheia-json-token/v1";
  cmsVerification: "not-supported";
}

/**
 * A production CMS SignedData timestamp token as stored in a v2 package.
 * `tokenDerB64u` carries the full DER ContentInfo so an offline verifier
 * can re-verify the CMS signature, the X.509 chain and the TSTInfo itself
 * (core/cms.js, verifier/python/aletheia_verify.py). `tsaCertFingerprint`
 * is the SHA-256 fingerprint of the pinned TSA root certificate; it is a
 * record of the pin the server used, not a trust anchor on its own — an
 * offline verifier must be given the pin out of band
 * (--tsa-root-fingerprint) for the chain to be anchored, and warns when it
 * was not. `cmsVerification` is informational only and is never trusted.
 */
export interface CmsTimestampToken {
  format: "aletheia.rfc3161-timestamp/v1";
  tstInfo: TstInfo;
  tokenFormat: "aletheia-cms-token/v1";
  cmsVerification: "verified-native";
  tsaCertFingerprint: string; // lowercase hex SHA-256 of the pinned root cert
  tokenDerB64u: string; // base64url of the DER CMS ContentInfo
}

/** Build the v2-package record for a natively verified CMS token. */
export function cmsTimestampTokenRecord(cms: NonNullable<TimestampResult["cms"]>): CmsTimestampToken {
  return {
    format: "aletheia.rfc3161-timestamp/v1",
    tstInfo: cms.tstInfo,
    tokenFormat: "aletheia-cms-token/v1",
    cmsVerification: "verified-native",
    tsaCertFingerprint: cms.tsaCertFingerprint,
    tokenDerB64u: cms.tokenDerB64u,
  };
}

export interface TimestampResult {
  verified: boolean;
  reason: string;
  token: TimestampToken | null;
  status: number | null;
  statusString: string | null;
  /** Set when the token was a production CMS SignedData token verified natively (core/cms.js). */
  cms?: { tstInfo: TstInfo; tsaCertFingerprint: string; tokenDerB64u: string } | null;
  /** Set when revocationCheck:"crl" was configured on the client (see checkChainRevocation). */
  revocation?: RevocationCheckResult;
}

// -------------------------------------------------------------------------------- revocation (v21, V18-EVID-004)

/**
 * Result of CRL revocation checking for a CMS timestamp token's chain.
 *
 * `checked` is true only when at least one CRL was fetched, was current,
 * and had its signature verified against its issuer certificate from the
 * token's chain. `checked:false` with reason NO_CRL_DP means no chain
 * certificate carries a CRL distribution point at all — the common case
 * for the v20 test fixtures — and revocation was therefore NOT checked.
 * OCSP is NOT checked by this function (no OCSP client is implemented):
 * responder URLs found in the chain are reported in `ocspUrls`, with the
 * exact `openssl ocsp` command to run in `ocspCommand`. A verifier that
 * needs OCSP status must obtain it out of band.
 */
export interface RevocationCheckResult {
  checked: boolean;
  reason: string;
  detail?: string;
  revoked: boolean;
  revokedSerials: string[];
  crlUrls: string[];
  ocspUrls: string[];
  crlsFetched: number;
  /** Exact openssl command to check OCSP status, when a responder URL is known. */
  ocspCommand?: string;
}

/** Decode a CRL body that may be DER or PEM (openssl emits PEM by default). */
function crlBodyToDer(body: Uint8Array): Uint8Array {
  const text = new TextDecoder("ascii").decode(body);
  const m = /-----BEGIN X509 CRL-----([A-Za-z0-9+/=\s]+?)-----END X509 CRL-----/.exec(text);
  if (m) return new Uint8Array(Buffer.from(m[1]!.replace(/\s+/g, ""), "base64"));
  return body;
}

/**
 * Check the certificates embedded in a CMS timestamp token against the
 * CRLs their distribution points name. Fetches each CRL over HTTP(S)
 * (operator-configured timeout), parses it with core/cms.js, verifies the
 * CRL signature against the issuer certificate from the token's own chain,
 * and reports whether any chain certificate's serial appears in a revoked
 * list. A CRL that cannot be fetched, is stale, or fails its signature
 * check is reported in `detail` and does not count as checked; when no
 * CRL at all could be checked the result is checked:false rather than a
 * false "not revoked".
 */
export async function checkChainRevocation(
  tokenDer: Buffer,
  opts: { fetchTimeoutMs?: number; nowMs?: number } = {},
): Promise<RevocationCheckResult> {
  const empty = (reason: string, detail?: string): RevocationCheckResult => ({
    checked: false, reason, detail, revoked: false, revokedSerials: [], crlUrls: [], ocspUrls: [], crlsFetched: 0,
  });
  let cms;
  try {
    cms = parseCmsSignedData(new Uint8Array(tokenDer));
  } catch (e) {
    return empty("CMS_BAD_TOKEN", e instanceof Error ? e.message : String(e));
  }
  const certs: ReturnType<typeof parseCertificate>[] = [];
  try {
    for (const der of cms.certificates) certs.push(parseCertificate(der));
  } catch (e) {
    return empty("CMS_BAD_CERTIFICATE", e instanceof Error ? e.message : String(e));
  }
  const crlUrls = [...new Set(certs.flatMap((c) => certRevocationInfo(c).crlDistributionPointUris))];
  const ocspUrls = [...new Set(certs.flatMap((c) => certRevocationInfo(c).ocspResponderUris))];
  const ocspCommand =
    ocspUrls.length > 0
      ? `openssl ocsp -issuer <tsa-ca-cert.pem> -cert <tsa-cert.pem> -url ${ocspUrls[0]!} -resp_text`
      : undefined;
  const base: Pick<RevocationCheckResult, "crlUrls" | "ocspUrls" | "ocspCommand"> = { crlUrls, ocspUrls, ocspCommand };
  if (crlUrls.length === 0) {
    return {
      ...base,
      checked: false,
      reason: "NO_CRL_DP",
      detail:
        "No chain certificate carries a CRL distribution point, so no CRL was fetched and revocation was not checked." +
        (ocspUrls.length > 0 ? " An OCSP responder URL is present; OCSP is not implemented — run the ocspCommand out of band." : " No OCSP responder URL is present either; revocation status must be obtained out of band."),
      revoked: false,
      revokedSerials: [],
      crlsFetched: 0,
    };
  }
  const nowMs = opts.nowMs ?? Date.now();
  const revokedSerials: string[] = [];
  const warnings: string[] = [];
  let fetched = 0;
  for (const url of crlUrls) {
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(opts.fetchTimeoutMs ?? 10000) });
    } catch (e) {
      warnings.push(`${url}: fetch failed (${e instanceof Error ? e.message : String(e)})`);
      continue;
    }
    if (!res.ok) {
      warnings.push(`${url}: HTTP ${res.status}`);
      continue;
    }
    let crl;
    try {
      crl = parseCrlDer(crlBodyToDer(new Uint8Array(await res.arrayBuffer())));
    } catch (e) {
      warnings.push(`${url}: CRL does not parse (${e instanceof Error ? e.message : String(e)})`);
      continue;
    }
    if (nowMs < crl.thisUpdateMs || (crl.nextUpdateMs !== null && nowMs > crl.nextUpdateMs)) {
      warnings.push(`${url}: CRL is stale (thisUpdate/nextUpdate do not cover verification time)`);
      continue;
    }
    const issuer = certs.find((c) => bytesEqual(c.subjectRaw, crl.issuerRaw)) ?? null;
    if (issuer === null) {
      warnings.push(`${url}: CRL issuer is not in the token chain; CRL signature not verified, list not trusted`);
      continue;
    }
    let sigOk: boolean;
    try {
      sigOk = await verifySignature(issuer.spkiRaw, crl.signatureAlgorithmOid, null, crl.tbsRaw, crl.signatureValue);
    } catch (e) {
      warnings.push(`${url}: CRL signature cannot be checked (${e instanceof Error ? e.message : String(e)})`);
      continue;
    }
    if (!sigOk) {
      warnings.push(`${url}: CRL signature does not verify with its issuer certificate`);
      continue;
    }
    fetched += 1;
    for (const cert of certs) {
      if (crl.revokedSerials.includes(cert.serial) && !revokedSerials.includes(cert.serial)) revokedSerials.push(cert.serial);
    }
  }
  if (fetched === 0) {
    return { ...base, checked: false, reason: "CRL_FETCH_FAILED", detail: warnings.join("; ") || "no CRL could be fetched", revoked: false, revokedSerials: [], crlsFetched: 0 };
  }
  return {
    ...base,
    checked: true,
    reason: revokedSerials.length > 0 ? "CRL_REVOKED" : "CRL_OK",
    detail: warnings.length > 0 ? warnings.join("; ") : undefined,
    revoked: revokedSerials.length > 0,
    revokedSerials,
    crlsFetched: fetched,
  };
}

// -------------------------------------------------------------------------------- DER

function derLength(len: number): Buffer {
  if (len < 128) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derInteger(value: bigint): Buffer {
  let hex = value.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  let bytes = Buffer.from(hex, "hex");
  if (bytes.length === 0) bytes = Buffer.from([0]);
  if (bytes[0]! & 0x80) bytes = Buffer.concat([Buffer.from([0]), bytes]);
  return derTlv(0x02, bytes);
}

function derOid(oid: string): Buffer {
  const parts = oid.split(".").map(Number);
  const out: number[] = [(parts[0]! * 40 + parts[1]!)];
  for (const p of parts.slice(2)) {
    const enc: number[] = [];
    let v = p;
    do {
      enc.unshift(v & 0x7f);
      v >>= 7;
    } while (v > 0);
    for (let i = 0; i < enc.length - 1; i += 1) enc[i] = enc[i]! | 0x80;
    out.push(...enc);
  }
  return derTlv(0x06, Buffer.from(out));
}

function derOctetString(data: Buffer): Buffer {
  return derTlv(0x04, data);
}
function derUtf8(s: string): Buffer {
  return derTlv(0x0c, Buffer.from(s, "utf8"));
}
function derBoolean(v: boolean): Buffer {
  return derTlv(0x01, Buffer.from([v ? 0xff : 0x00]));
}
function derNull(): Buffer {
  return Buffer.from([0x05, 0x00]);
}
function derSequence(...children: Buffer[]): Buffer {
  return derTlv(0x30, Buffer.concat(children));
}
function derGeneralizedTime(iso: string): Buffer {
  const d = new Date(iso);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const s = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  return derTlv(0x18, Buffer.from(s, "ascii"));
}

export interface DerNode {
  tag: number;
  constructed: boolean;
  content: Buffer;
  children: DerNode[];
}

/** Minimal DER TLV parser (definite lengths only, as RFC 3161 requires DER). */
export function parseDer(buf: Buffer, offset = 0): { node: DerNode; next: number } {
  const tag = buf[offset]!;
  const constructed = (tag & 0x20) !== 0;
  let i = offset + 1;
  let len = buf[i]!;
  i += 1;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4) throw new Error("DER: unsupported length form");
    len = 0;
    // Accumulate with arithmetic, NOT bitwise shift/or: (len << 8) wraps at
    // 32 bits, so a 4-byte length >= 2^31 turned NEGATIVE; the constructed
    // loop below then re-parsed earlier bytes forever (OOM/DoS). With
    // arithmetic the length stays exact and a huge length simply makes the
    // content slice empty (or the child loop terminate), matching the
    // Python parser (unbounded ints).
    for (let k = 0; k < n; k += 1) len = len * 256 + buf[i + k]!;
    i += n;
  }
  // Same overrun guard as core/cms.js: without it a huge declared length
  // silently truncates the content slice (subarray clamps), letting
  // malformed DER pass the parser.
  if (i + len > buf.length) throw new Error("DER: content overruns buffer");
  const content = buf.subarray(i, i + len);
  const children: DerNode[] = [];
  if (constructed) {
    let j = 0;
    while (j < content.length) {
      const child = parseDer(content, j);
      children.push(child.node);
      j = child.next;
    }
  }
  return { node: { tag, constructed, content, children }, next: i + len };
}

function derIntegerValue(node: DerNode): bigint {
  const b = node.content;
  let v = 0n;
  for (const byte of b) v = (v << 8n) | BigInt(byte);
  return v;
}

function derOidValue(node: DerNode): string {
  const b = node.content;
  const parts = [Math.floor(b[0]! / 40), b[0]! % 40];
  let v = 0;
  for (let i = 1; i < b.length; i += 1) {
    v = (v << 7) | (b[i]! & 0x7f);
    if ((b[i]! & 0x80) === 0) {
      parts.push(v);
      v = 0;
    }
  }
  return parts.join(".");
}

// -------------------------------------------------------------------------------- request

export function buildTimeStampRequest(hashedMessageHex: string, nonce: bigint | null): Buffer {
  const hash = Buffer.from(hashedMessageHex, "hex");
  if (hash.length !== 32) throw new Error("TSA request: hashedMessage must be a 32-byte SHA-256 hex digest");
  const imprint = derSequence(derSequence(derOid(TSA_SHA256_OID), derNull()), derOctetString(hash));
  const parts: Buffer[] = [derInteger(1n), imprint];
  if (nonce !== null) parts.push(derInteger(nonce));
  parts.push(derBoolean(true)); // certReq = TRUE: the TSA must embed its certificate chain (see header)
  return derSequence(...parts);
}

/** Extract { hashedMessageHex, nonce } from a DER TimeStampReq. Throws on malformed input. */
export function parseTimeStampRequest(buf: Buffer): { hashedMessageHex: string; nonce: bigint | null } {
  const { node } = parseDer(buf);
  if (node.tag !== 0x30 || node.children.length < 2) throw new Error("TSA request: not a SEQUENCE with version+imprint");
  const imprint = node.children[1]!;
  if (imprint.children.length < 2) throw new Error("TSA request: bad messageImprint");
  const hashedMessageHex = Buffer.from(imprint.children[1]!.content).toString("hex");
  let nonce: bigint | null = null;
  for (const child of node.children.slice(2)) {
    if (child.tag === 0x02) nonce = derIntegerValue(child);
  }
  return { hashedMessageHex, nonce };
}

// -------------------------------------------------------------------------------- token

export function tokenSigningInput(tstInfo: TstInfo): Uint8Array {
  return new TextEncoder().encode(canonicalize(tstInfo));
}

export function verifyTimestampToken(token: TimestampToken, expectedHashHex: string, tsaPublicKeyB64u: string): { verified: boolean; reason: string } {
  if (token.format !== "aletheia.rfc3161-timestamp/v1") return { verified: false, reason: "BAD_TOKEN_FORMAT" };
  if (token.tstInfo.messageImprint.hashedMessage.toLowerCase() !== expectedHashHex.toLowerCase()) {
    return { verified: false, reason: "IMPRINT_MISMATCH" };
  }
  if (token.tstInfo.messageImprint.hashAlgorithm !== TSA_SHA256_OID) return { verified: false, reason: "UNSUPPORTED_HASH_ALGORITHM" };
  if (Number.isNaN(Date.parse(token.tstInfo.genTime))) return { verified: false, reason: "BAD_GENTIME" };
  if (token.tsaPublicKeyB64u !== tsaPublicKeyB64u) return { verified: false, reason: "TSA_KEY_MISMATCH" };
  const raw = Buffer.from(tsaPublicKeyB64u, "base64url");
  if (raw.length !== 32 || token.tsaKeyId !== keyIdFor(raw)) return { verified: false, reason: "BAD_TSA_KEY" };
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: tsaPublicKeyB64u }, format: "jwk" });
  const ok = edVerify(null, tokenSigningInput(token.tstInfo), key, Buffer.from(token.signatureB64u, "base64url"));
  return ok ? { verified: true, reason: "OK" } : { verified: false, reason: "BAD_TOKEN_SIGNATURE" };
}

// -------------------------------------------------------------------------------- CMS SignedData tokens (v20)

// TSTInfo ::= SEQUENCE {
//   version        INTEGER (1),
//   policy         OBJECT IDENTIFIER,
//   messageImprint SEQUENCE { hashAlgorithm AlgorithmIdentifier, hashedMessage OCTET STRING },
//   serialNumber   INTEGER,
//   genTime        GeneralizedTime,
//   accuracy       [0] IMPLICIT Accuracy OPTIONAL,
//   ordering       [1] IMPLICIT BOOLEAN DEFAULT FALSE,
//   nonce          [2] IMPLICIT INTEGER OPTIONAL,
//   tsa            [3] IMPLICIT GeneralName OPTIONAL }
//
// Strict DER uses context tags 0x81 (ordering) / 0xA2 (nonce). Some public
// TSAs (freetSA) encode ordering/nonce as bare BOOLEAN/INTEGER; the parser
// accepts both, and the builder emits the strict form.
function derIntegerBytes(value: bigint): Buffer {
  let hex = value.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  let bytes = Buffer.from(hex, "hex");
  if (bytes.length === 0) bytes = Buffer.from([0]);
  if (bytes[0]! & 0x80) bytes = Buffer.concat([Buffer.from([0]), bytes]);
  return bytes;
}

/** Build strict-DER TSTInfo (inverse of parseTstInfoDer; used by tests). */
export function buildTstInfoDer(info: TstInfo): Buffer {
  const imprint = derSequence(derSequence(derOid(info.messageImprint.hashAlgorithm), derNull()), derOctetString(Buffer.from(info.messageImprint.hashedMessage, "hex")));
  const parts: Buffer[] = [derInteger(1n), derOid(info.policy), imprint, derInteger(BigInt(info.serialNumber)), derGeneralizedTime(info.genTime)];
  if (info.nonce !== null) parts.push(derTlv(0xa2, derIntegerBytes(BigInt(info.nonce))));
  return derSequence(...parts);
}

/** DER bytes of the first PEM certificate block in `pemText`. Throws when none is present. */
export function pemBlockToDer(pemText: string): Buffer {
  const m = /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+?)-----END CERTIFICATE-----/.exec(pemText);
  if (!m) throw new Error("No certificate found in PEM text");
  return Buffer.from(m[1]!.replace(/\s+/g, ""), "base64");
}

/** SHA-256 fingerprint (lowercase hex, no colons) of a PEM certificate file (first block). */
export function certFingerprintSha256(pemPath: string): string {
  const pem = readFileSync(pemPath, "utf8");
  return createHash("sha256").update(pemBlockToDer(pem)).digest("hex");
}

export interface CmsVerifyResult {
  verified: boolean;
  reason: string;
  /** Human-readable context for a failure; undefined when verified. */
  detail?: string;
  tstInfo: TstInfo | null;
  /** SHA-256 fingerprint of the chain root (the pinned certificate when verified). */
  tsaCertFingerprint: string | null;
  signerCertFingerprint: string | null;
  rootFingerprint: string | null;
  chainLength: number;
  pinned: boolean;
}

/**
 * Verify a production CMS SignedData timestamp token, NATIVELY.
 *
 * Trust anchor: the TSA certificate PEM at `pinnedCertPath`, whose SHA-256
 * fingerprint must equal `pinnedCertFingerprint` (operator-supplied
 * out-of-band). The pinned certificate file is also offered to the chain
 * builder as a candidate, but it is never a trust anchor by itself: the
 * chain built from the token's embedded certificates must terminate at a
 * self-signed root whose fingerprint equals the pin. The CMS signature,
 * the chain signatures, validity at genTime, the TSA leaf's
 * id-kp-timeStamping EKU / digitalSignature key usage, the CA constraints,
 * the TSTInfo imprint, hash algorithm, genTime and nonce are all checked
 * by core/cms.js (verifyCmsTimestampToken) with WebCrypto. No subprocess,
 * no openssl binary, no network access is involved at verification time.
 *
 * Returns verified false with a reason on any failure; never throws for a
 * bad token (throws only for a missing pinned-cert file or an unreadable
 * pinned certificate).
 */
export async function verifyCmsTimestampToken(
  tokenDer: Buffer,
  expectedHashHex: string,
  opts: {
    pinnedCertPath: string;
    pinnedCertFingerprint: string;
    expectedNonce?: bigint | null;
    expectedPolicy?: string | null;
    /** When { check: "crl" }, fetch the chain's CRLs after CMS verification (see checkChainRevocation). Default: no revocation check. */
    revocation?: { check: "crl"; fetchTimeoutMs?: number };
  },
): Promise<CmsVerifyResult> {
  if (!existsSync(opts.pinnedCertPath)) throw new Error(`Pinned TSA certificate not found: ${opts.pinnedCertPath}`);
  const actualFingerprint = certFingerprintSha256(opts.pinnedCertPath);
  if (actualFingerprint.toLowerCase() !== opts.pinnedCertFingerprint.toLowerCase().replace(/:/g, "")) {
    return { verified: false, reason: "CMS_PIN_MISMATCH", detail: `pinned certificate file fingerprint is ${actualFingerprint}`, tstInfo: null, tsaCertFingerprint: actualFingerprint, signerCertFingerprint: null, rootFingerprint: null, chainLength: 0, pinned: false };
  }
  const pinnedDer = pemBlockToDer(readFileSync(opts.pinnedCertPath, "utf8"));
  const res = await verifyCmsNative(new Uint8Array(tokenDer), expectedHashHex, {
    pinnedRootFingerprint: opts.pinnedCertFingerprint,
    expectedNonce: opts.expectedNonce ?? undefined,
    expectedPolicy: opts.expectedPolicy ?? undefined,
    trustedCerts: [new Uint8Array(pinnedDer)],
  });
  if (res.verified && opts.revocation?.check === "crl") {
    const revocation = await checkChainRevocation(tokenDer, { fetchTimeoutMs: opts.revocation.fetchTimeoutMs });
    if (revocation.checked && revocation.revoked) {
      return {
        verified: false,
        reason: "CMS_CERT_REVOKED",
        detail: `chain certificate serial(s) revoked: ${revocation.revokedSerials.join(", ")}`,
        tstInfo: res.tstInfo,
        tsaCertFingerprint: res.rootFingerprint ?? actualFingerprint,
        signerCertFingerprint: res.signerCertFingerprint,
        rootFingerprint: res.rootFingerprint,
        chainLength: res.chainLength,
        pinned: res.pinned,
      };
    }
  }
  return {
    verified: res.verified,
    reason: res.reason,
    detail: res.detail,
    tstInfo: res.tstInfo,
    tsaCertFingerprint: res.rootFingerprint ?? actualFingerprint,
    signerCertFingerprint: res.signerCertFingerprint,
    rootFingerprint: res.rootFingerprint,
    chainLength: res.chainLength,
    pinned: res.pinned,
  };
}

/**
 * Extract the CMS ContentInfo token bytes from a TimeStampResp's second
 * element. Real TSAs vary: the RFC form wraps the token in [0] EXPLICIT
 * (often an OCTET STRING, as the local test TSA does); freetsa.org returns
 * the ContentInfo SEQUENCE directly with no [0] wrapper. Both are
 * accepted; anything else throws.
 */
export function extractCmsTokenBytes(respDer: Buffer): Buffer {
  const { node } = parseDer(respDer);
  if (node.tag !== 0x30 || node.children.length < 2) throw new Error("TimeStampResp: not a SEQUENCE with status+token");
  const tokenNode = node.children[1]!;
  if (tokenNode.tag === 0x30) {
    // Bare ContentInfo SEQUENCE: re-encode canonically (DER lengths are minimal).
    return Buffer.concat([Buffer.from([0x30]), derLength(tokenNode.content.length), Buffer.from(tokenNode.content)]);
  }
  if (tokenNode.tag === 0xa0) {
    const inner = tokenNode.children[0];
    if (!inner) throw new Error("TimeStampResp: empty [0] token wrapper");
    if (inner.tag === 0x04) return Buffer.from(inner.content);
    if (inner.tag === 0x30) {
      return Buffer.concat([Buffer.from([0x30]), derLength(inner.content.length), Buffer.from(inner.content)]);
    }
    throw new Error(`TimeStampResp: unsupported token wrapper child tag 0x${inner.tag.toString(16)}`);
  }
  throw new Error(`TimeStampResp: unsupported token tag 0x${tokenNode.tag.toString(16)}`);
}

// -------------------------------------------------------------------------------- client

export interface TsaClientConfig {
  url: string;
  /** TSA public key (base64url raw Ed25519), supplied out-of-band by the operator. */
  tsaPublicKeyB64u: string;
  timeoutMs?: number;
  /** PEM file with the production TSA certificate, pinned out-of-band. Required for CMS tokens. */
  cmsPinnedCertPath?: string;
  /** Expected SHA-256 fingerprint (hex) of the pinned TSA certificate. Required for CMS tokens. */
  cmsPinnedCertFingerprint?: string;
  /**
   * Revocation checking for CMS tokens (v21). "off" (default) preserves the
   * v20 behaviour: the chain is verified but revocation is not checked.
   * "crl" fetches the CRLs the chain's distribution points name after the
   * CMS verification succeeds and rejects a token whose chain certificate
   * is revoked (reason CMS_CERT_REVOKED). When the chain carries no CRL
   * distribution point the token still verifies and the result records
   * revocation {checked:false, reason:"NO_CRL_DP"} — callers that require
   * revocation evidence must treat that as insufficient. OCSP is never
   * checked (see checkChainRevocation).
   */
  revocationCheck?: "off" | "crl";
  /** Timeout for each CRL fetch when revocationCheck is "crl". */
  revocationFetchTimeoutMs?: number;
}

export class TsaClient {
  constructor(private readonly config: TsaClientConfig) {}

  async timestamp(hashHex: string, opts: { nonce?: bigint } = {}): Promise<TimestampResult> {
    const nonce = opts.nonce ?? BigInt(`0x${createHash("sha256").update(Buffer.from(hashHex, "hex")).digest("hex").slice(0, 16)}`);
    const reqDer = buildTimeStampRequest(hashHex, nonce);
    let res: Response;
    try {
      res = await fetch(this.config.url, {
        method: "POST",
        headers: { "content-type": "application/timestamp-query" },
        body: reqDer,
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 10000),
      });
    } catch (e) {
      return { verified: false, reason: `TSA_UNREACHABLE: ${e instanceof Error ? e.message : String(e)}`, token: null, status: null, statusString: null };
    }
    if (!res.ok) return { verified: false, reason: `TSA_HTTP_${res.status}`, token: null, status: null, statusString: null };
    const respDer = Buffer.from(await res.arrayBuffer());
    return this.parseResponse(respDer, hashHex, { expectedNonce: nonce });
  }

  async parseResponse(respDer: Buffer, expectedHashHex: string, opts: { expectedNonce?: bigint | null } = {}): Promise<TimestampResult> {
    let root: DerNode;
    try {
      root = parseDer(respDer).node;
    } catch (e) {
      return { verified: false, reason: `TSA_BAD_DER: ${e instanceof Error ? e.message : String(e)}`, token: null, status: null, statusString: null };
    }
    if (root.tag !== 0x30 || root.children.length < 1) {
      return { verified: false, reason: "TSA_BAD_RESPONSE", token: null, status: null, statusString: null };
    }
    const statusSeq = root.children[0]!;
    const status = statusSeq.children.length > 0 ? Number(derIntegerValue(statusSeq.children[0]!)) : -1;
    let statusString: string | null = null;
    if (statusSeq.children.length > 1) {
      try {
        statusString = statusSeq.children[1]!.children.map((c) => c.content.toString("utf8")).join("; ");
      } catch {
        statusString = null;
      }
    }
    if (status !== 0 && status !== 1) {
      return { verified: false, reason: `TSA_REJECTED_STATUS_${status}`, token: null, status, statusString };
    }
    if (root.children.length < 2) {
      return { verified: false, reason: "TSA_NO_TOKEN", token: null, status, statusString };
    }
    const tokenWrapper = root.children[1]!;
    // [0] EXPLICIT wrapping an OCTET STRING holding the token bytes (test TSA,
    // RFC form) — or, for real TSAs such as freetsa.org, the ContentInfo
    // SEQUENCE directly with no [0] wrapper.
    const octet = tokenWrapper.tag === 0x30 ? null : (tokenWrapper.children.find((c) => c.tag === 0x04) ?? tokenWrapper.children[0]);
    if (tokenWrapper.tag !== 0x30 && !octet) return { verified: false, reason: "TSA_NO_TOKEN", token: null, status, statusString };
    const tokenBytes = tokenWrapper.tag === 0x30
      ? Buffer.concat([Buffer.from([0x30]), derLength(tokenWrapper.content.length), Buffer.from(tokenWrapper.content)])
      : Buffer.from(octet!.content);
    let token: TimestampToken;
    try {
      token = JSON.parse(tokenBytes.toString("utf8")) as TimestampToken;
      if (token.format !== "aletheia.rfc3161-timestamp/v1") throw new Error("not an aletheia JSON token");
    } catch {
      // A real TSA's CMS SignedData token lands here. Verify it natively
      // (core/cms.js) against the out-of-band pinned TSA certificate when
      // one is configured; otherwise fail closed — a CMS token is never
      // accepted unverified. The nonce this client sent is checked too.
      if (!this.config.cmsPinnedCertPath || !this.config.cmsPinnedCertFingerprint) {
        return { verified: false, reason: "CMS_TOKEN_NOT_SUPPORTED", token: null, status, statusString };
      }
      let cms: CmsVerifyResult;
      try {
        cms = await verifyCmsTimestampToken(tokenBytes, expectedHashHex, {
          pinnedCertPath: this.config.cmsPinnedCertPath,
          pinnedCertFingerprint: this.config.cmsPinnedCertFingerprint,
          expectedNonce: opts.expectedNonce ?? null,
        });
      } catch (e) {
        return { verified: false, reason: `CMS_VERIFY_ERROR: ${e instanceof Error ? e.message : String(e)}`, token: null, status, statusString };
      }
      if (!cms.verified || !cms.tstInfo) {
        return { verified: false, reason: cms.reason, token: null, status, statusString };
      }
      let revocation: RevocationCheckResult | undefined;
      if (this.config.revocationCheck === "crl") {
        revocation = await checkChainRevocation(tokenBytes, { fetchTimeoutMs: this.config.revocationFetchTimeoutMs });
        if (revocation.checked && revocation.revoked) {
          return {
            verified: false,
            reason: "CMS_CERT_REVOKED",
            token: null,
            status,
            statusString,
            revocation,
          };
        }
      }
      return {
        verified: true,
        reason: "OK",
        token: null,
        status,
        statusString,
        cms: { tstInfo: cms.tstInfo, tsaCertFingerprint: cms.tsaCertFingerprint ?? "", tokenDerB64u: tokenBytes.toString("base64url") },
        revocation,
      };
    }
    const check = verifyTimestampToken(token, expectedHashHex, this.config.tsaPublicKeyB64u);
    return { verified: check.verified, reason: check.reason, token: check.verified ? token : null, status, statusString };
  }
}

// -------------------------------------------------------------------------------- test TSA

export interface TestTsaServer {
  url: string;
  tsaPublicKeyB64u: string;
  tsaKeyId: string;
  requests: number;
  close(): Promise<void>;
}

/** Local test TSA: parses a real DER TimeStampReq and returns a real DER TimeStampResp. Test-only. */
export async function startTestTsaServer(): Promise<TestTsaServer> {
  const pair = generateKeyPairSync("ed25519");
  const jwk = pair.publicKey.export({ format: "jwk" });
  const tsaPublicKeyB64u = String(jwk.x);
  const tsaKeyId = keyIdFor(Buffer.from(tsaPublicKeyB64u, "base64url"));
  let requests = 0;
  let serial = 0n;
  const server: Server = createServer((req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "POST only" }));
      return;
    }
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      requests += 1;
      const body = Buffer.concat(chunks);
      let parsed: { hashedMessageHex: string; nonce: bigint | null };
      try {
        parsed = parseTimeStampRequest(body);
      } catch (e) {
        const status = derSequence(derInteger(2n), derSequence(derUtf8("bad request")));
        res.writeHead(200, { "content-type": "application/timestamp-reply" });
        res.end(derSequence(status));
        void e;
        return;
      }
      serial += 1n;
      const tstInfo: TstInfo = {
        version: 1,
        policy: TSA_TEST_POLICY_OID,
        messageImprint: { hashAlgorithm: TSA_SHA256_OID, hashedMessage: parsed.hashedMessageHex },
        serialNumber: serial.toString(),
        genTime: new Date().toISOString(),
        nonce: parsed.nonce === null ? null : parsed.nonce.toString(),
        tsa: "aletheia-test-tsa",
      };
      const signature = edSign(null, tokenSigningInput(tstInfo), pair.privateKey);
      const token: TimestampToken = {
        format: "aletheia.rfc3161-timestamp/v1",
        tstInfo,
        signatureB64u: signature.toString("base64url"),
        tsaKeyId,
        tsaPublicKeyB64u,
        tokenFormat: "aletheia-json-token/v1",
        cmsVerification: "not-supported",
      };
      const tokenBytes = Buffer.from(canonicalize(token), "utf8");
      const resp = derSequence(
        derSequence(derInteger(0n)),
        derTlv(0xa0, derOctetString(tokenBytes)),
      );
      res.writeHead(200, { "content-type": "application/timestamp-reply" });
      res.end(resp);
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test TSA failed to bind");
  return {
    url: `http://127.0.0.1:${address.port}/tsa`,
    tsaPublicKeyB64u,
    tsaKeyId,
    get requests() {
      return requests;
    },
    close: () =>
      new Promise<void>((ok) => {
        server.close(() => ok());
      }),
  };
}

/** Convenience: SHA-256 hex of canonical JSON, the usual timestamp input. */
export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

// -------------------------------------------------------------------------------- v23 (F6) dual-TSA policy

/**
 * The two OWNER-approved RFC 3161 TSAs for v23 (owner-decisions item 2,
 * 2026-12-01): DigiCert and Sectigo free public endpoints (endpoint URLs
 * are operator configuration via ALETHEIA_TSA_URLS — no remote URL is
 * embedded in source, per the security lint). Their roots
 * MUST be pinned in configuration (ALETHEIA_TSA_PINNED_ROOTS /
 * ALETHEIA_TSA_CERT_FILES) AND in both verifiers. Neither free endpoint
 * is an eIDAS-qualified timestamp service, and neither carries an SLA;
 * a paid qualified TSA is a later, separately-budgeted step and no
 * production claim may be made on the free endpoints alone.
 */
export const APPROVED_TSA_NAMES = ["DigiCert", "Sectigo"] as const;

/**
 * Timestamp `hashHex` with EVERY configured TSA client. Production
 * anchoring requires all of them to verify (two independent TSAs);
 * any failure makes the whole result unverified so callers fail closed.
 */
export async function timestampWithAllTsas(
  clients: TsaClient[],
  hashHex: string,
): Promise<{ verified: boolean; reason: string; tokens: (TimestampToken | CmsTimestampToken)[] }> {
  if (clients.length === 0) return { verified: false, reason: "NO_TSA_CONFIGURED", tokens: [] };
  const tokens: (TimestampToken | CmsTimestampToken)[] = [];
  for (const client of clients) {
    const result = await client.timestamp(hashHex);
    if (result.verified && result.token) tokens.push(result.token);
    else if (result.verified && result.cms) tokens.push(cmsTimestampTokenRecord(result.cms));
    else return { verified: false, reason: result.reason, tokens };
  }
  return { verified: true, reason: "OK", tokens };
}
