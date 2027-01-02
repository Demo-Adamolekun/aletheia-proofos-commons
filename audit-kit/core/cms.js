// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v20 — native RFC 3161 CMS SignedData / X.509 timestamp-token verification.
//
// This module is the single implementation of production timestamp-token
// verification, shared by the server (src/server/crypto/tsa.ts) and the
// offline JavaScript verifier (core/verify-core.js). It is dependency-free
// and runtime-free of openssl: DER parsing, CMS SignedData parsing, TSTInfo
// parsing and X.509 certificate parsing are hand-rolled here, and all
// signature checks go through WebCrypto (globalThis.crypto.subtle by
// default, or an injected provider — see core/subtle.js), which is
// available in Node.js 22+ and in browsers. The Python mirror is
// verifier/python/aletheia_verify.py (same checks, same reason codes).
//
// Trust model (docs/CRYPTOGRAPHY.md, docs/EVIDENCE_FORMAT.md §11.2):
//   * The trust anchor is a TSA root certificate fingerprint supplied
//     OUT OF BAND by the operator (server config, or the offline verifier's
//     --tsa-root-fingerprint flag). A certificate embedded in the token is
//     NEVER trusted on its own: the chain built from the token's embedded
//     certificates must terminate at a self-signed root whose SHA-256
//     fingerprint equals the pinned fingerprint.
//   * Without a pin, verification still checks every signature in the chain,
//     validity at genTime, the TSA extended-key-usage and key-usage
//     constraints, but the result is marked pinned:false and callers must
//     warn that the root was not pinned out of band.
//   * Revocation (v21): the certificate parser extracts CRL distribution
//     points and OCSP responder URLs (certRevocationInfo) and parses CRLs
//     (parseCrlDer). CRL checking itself lives in src/server/crypto/tsa.ts
//     (checkChainRevocation, opt-in: the TsaClient only fetches CRLs when
//     configured with revocationCheck:"crl", because fetching is network
//     access the offline verifiers must not do silently). OCSP is NOT
//     checked: an OCSP responder URL is reported, with the exact openssl
//     command to check it, but no OCSP client is implemented — a verifier
//     that needs OCSP status must obtain it out of band. This is a
//     documented limitation, not a silent assumption.
//
// What is verified (all must hold):
//   * ContentInfo is SignedData; encapsulated content type is id-ct-TSTInfo;
//     exactly one SignerInfo; its digest algorithm is SHA-256/384/512
//     (SHA-1/MD5 rejected); the signed-attributes messageDigest equals the
//     hash of the encapsulated TSTInfo and the contentType attribute equals
//     id-ct-TSTInfo; a present signingTime must agree with genTime.
//   * The CMS signature verifies over the DER SET OF the signed attributes
//     (or over the content when there are none) with the signer certificate's
//     public key. RSA PKCS#1 v1.5, ECDSA (P-256/P-384/P-521) and Ed25519 are
//     supported; RSA-PSS is rejected as unsupported.
//   * The signer certificate is identified by issuer+serial or by subject
//     key identifier, and chains through the embedded certificates (plus any
//     caller-supplied candidates) to a self-signed root, with every link's
//     signature verified.
//   * Every chain certificate is valid at the token's genTime; the leaf has
//     extended key usage id-kp-timeStamping and key usage digitalSignature;
//     every CA certificate has basicConstraints cA:true and, when key usage
//     is present, keyCertSign.
//   * The TSTInfo messageImprint equals the expected hash, its hash
//     algorithm is SHA-256 (the algorithm this system requests), genTime is
//     not in the future (5-minute skew), and nonce/policy match when the
//     caller supplies an expected value.
//
// openssl is NEVER a runtime dependency of this module. It is used only as a
// test-oracle to mint real tokens for the fixtures in tests/fixtures/tsa/.

import { getSubtle } from "./subtle.js";

export const OID_SIGNED_DATA = "1.2.840.113549.1.7.2";
export const OID_TST_INFO = "1.2.840.113549.1.9.16.1.4";
export const OID_TIME_STAMPING_EKU = "1.3.6.1.5.5.7.3.8";
export const OID_ANY_EKU = "2.5.29.37.0";
export const CMS_SHA256_OID = "2.16.840.1.101.3.4.2.1";
export const OID_SHA1 = "1.3.14.3.2.26";
export const OID_RSA_ENCRYPTION = "1.2.840.113549.1.1.1";
export const OID_RSASSA_PSS = "1.2.840.113549.1.1.10";
export const OID_EC_PUBLIC_KEY = "1.2.840.10045.2.1";
export const OID_ED25519 = "1.3.101.112";
export const OID_BASIC_CONSTRAINTS = "2.5.29.19";
export const OID_KEY_USAGE = "2.5.29.15";
export const OID_EXT_KEY_USAGE = "2.5.29.37";
export const OID_SUBJECT_KEY_ID = "2.5.29.14";
export const OID_AUTHORITY_INFO_ACCESS = "1.3.6.1.5.5.7.1.1";
export const OID_AUTHORITY_KEY_ID = "2.5.29.35";
export const OID_CRL_DISTRIBUTION_POINTS = "2.5.29.31";
export const OID_OCSP = "1.3.6.1.5.5.7.48.1";
export const OID_CRL_NUMBER = "2.5.29.20";
export const OID_CONTENT_TYPE_ATTR = "1.2.840.113549.1.9.3";
export const OID_SIGNING_TIME_ATTR = "1.2.840.113549.1.9.5";
export const OID_MESSAGE_DIGEST_ATTR = "1.2.840.113549.1.9.4";

/** Hash algorithm OIDs this module accepts, mapped to WebCrypto names. */
export const HASH_OID_TO_NAME = Object.freeze({
  "2.16.840.1.101.3.4.2.1": "SHA-256",
  "2.16.840.1.101.3.4.2.2": "SHA-384",
  "2.16.840.1.101.3.4.2.3": "SHA-512",
});

/** Signature-algorithm OIDs that name their hash, mapped to WebCrypto names. */
const SIG_HASH_OIDS = Object.freeze({
  "1.2.840.113549.1.1.11": "SHA-256", // sha256WithRSAEncryption
  "1.2.840.113549.1.1.12": "SHA-384", // sha384WithRSAEncryption
  "1.2.840.113549.1.1.13": "SHA-512", // sha512WithRSAEncryption
  "1.2.840.113549.1.1.14": "SHA-224", // sha224WithRSAEncryption (rejected below: not in HASH_OID_TO_NAME)
  "1.2.840.10045.4.3.2": "SHA-256", // ecdsa-with-SHA256
  "1.2.840.10045.4.3.3": "SHA-384", // ecdsa-with-SHA384
  "1.2.840.10045.4.3.4": "SHA-512", // ecdsa-with-SHA512
  "1.2.840.10045.4.3.1": "SHA-224", // ecdsa-with-SHA224 (rejected below)
});

/** EC curve OIDs mapped to WebCrypto named curves and signature sizes. */
const EC_CURVES = Object.freeze({
  "1.2.840.10045.3.1.7": { namedCurve: "P-256", size: 32 },
  "1.3.132.0.34": { namedCurve: "P-384", size: 48 },
  "1.3.132.0.35": { namedCurve: "P-521", size: 66 },
});

/** Key-usage bit positions (RFC 5280 §4.2.1.3); bit 0 is the MSB of byte 0. */
export const KEY_USAGE_DIGITAL_SIGNATURE = 0;
export const KEY_USAGE_KEY_CERT_SIGN = 5;

// -------------------------------------------------------------------------------- utilities

/** @param {Uint8Array} bytes @returns {string} */
export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** @param {string} hex @returns {Uint8Array} */
export function hexToBytes(hex) {
  if (hex.length % 2 !== 0 || /[^0-9a-fA-F]/.test(hex)) throw new Error("hexToBytes: not even hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** @param {Uint8Array} a @param {Uint8Array} b @returns {boolean} */
export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** @param {string} s @returns {Uint8Array} */
export function b64uToBytes(s) {
  if (typeof s !== "string" || s.length === 0) throw new Error("b64uToBytes: empty input");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** @param {Uint8Array} bytes @returns {string} */
export function bytesToB64u(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(/** @type {number} */ (bytes[i]));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * SHA-256 of bytes, as lowercase hex, via WebCrypto.
 * @param {Uint8Array} data
 * @returns {Promise<string>}
 */
export async function sha256Hex(data) {
  const subtle = webCryptoSubtle();
  return bytesToHex(new Uint8Array(await subtle.digest("SHA-256", /** @type {Uint8Array<ArrayBuffer>} */ (data))));
}

/** @returns {SubtleCrypto} */
export function webCryptoSubtle() {
  try {
    return getSubtle();
  } catch {
    // getSubtle() throws when no SubtleCrypto exists anywhere; translate
    // that into this module's coded error, unchanged from before the seam.
    throw new Error("CMS_WEBCRYPTO_UNAVAILABLE: WebCrypto is not available in this environment");
  }
}

/**
 * @param {boolean} cond
 * @param {string} message
 * @returns {asserts cond}
 */
function need(cond, message) {
  if (!cond) throw new Error(message);
}

// -------------------------------------------------------------------------------- DER

/**
 * A parsed DER TLV node. `raw` is the complete TLV (tag + length + content)
 * and `content` the value octets; both are views into the buffer passed to
 * parseDer. `start` is the offset of the tag byte relative to the PARENT
 * node's content (0 for the node returned by a top-level parseDer call):
 * the absolute offset of a nested node is the sum of its ancestors'
 * (start + headerLength) values down from the top-level node.
 * @typedef {Object} DerNode
 * @property {number} tag raw tag byte
 * @property {number} tagClass 0 universal, 1 application, 2 context, 3 private
 * @property {boolean} constructed
 * @property {number} tagNumber
 * @property {number} start absolute offset of the tag byte
 * @property {number} headerLength tag + length bytes
 * @property {number} length content length
 * @property {Uint8Array} content
 * @property {Uint8Array} raw
 * @property {DerNode[]} children
 */

/**
 * Parse one DER TLV at `offset`. Definite lengths only (DER requires them);
 * indefinite length (0x80) and multi-byte tags are rejected.
 * @param {Uint8Array} buf
 * @param {number} [offset]
 * @returns {{ node: DerNode, next: number }}
 */
export function parseDer(buf, offset = 0) {
  const tagByte = buf[offset];
  need(tagByte !== undefined, "DER: truncated tag");
  need(offset + 1 < buf.length, "DER: truncated length");
  const tagClass = (tagByte >> 6) & 0x03;
  const constructed = (tagByte & 0x20) !== 0;
  const tagNumber = tagByte & 0x1f;
  need(tagNumber !== 0x1f, "DER: multi-byte tags are not supported");
  let i = offset + 1;
  const firstLen = /** @type {number} */ (buf[i]);
  i += 1;
  let length;
  if ((firstLen & 0x80) === 0) {
    length = firstLen;
  } else {
    const n = firstLen & 0x7f;
    need(n !== 0, "DER: indefinite length is not DER");
    need(n <= 4, "DER: unsupported length form");
    need(i + n <= buf.length, "DER: truncated long-form length");
    length = 0;
    // Accumulate with arithmetic, NOT bitwise shift/or: (length << 8) wraps
    // at 32 bits, so a 4-byte length >= 2^31 turned NEGATIVE and the overrun
    // check below passed. A child TLV's `next` then pointed backwards and
    // the constructed-value loop re-parsed earlier bytes forever (OOM/DoS).
    // With arithmetic, length stays exact up to 2^32-1 and the overrun check
    // throws, matching the Python parser (unbounded ints).
    for (let k = 0; k < n; k += 1) length = length * 256 + /** @type {number} */ (buf[i + k]);
    i += n;
  }
  need(i + length <= buf.length, "DER: content overruns buffer");
  const content = buf.subarray(i, i + length);
  const raw = buf.subarray(offset, i + length);
  /** @type {DerNode[]} */
  const children = [];
  if (constructed) {
    if (tagClass === 0) {
      // Universal constructed types (SEQUENCE, SET, ...) always contain
      // child TLVs; malformed content is an error.
      let j = 0;
      while (j < content.length) {
        const child = parseDer(content, j);
        children.push(child.node);
        j = child.next;
      }
      need(j === content.length, "DER: trailing bytes in constructed value");
    } else {
      // Context-specific constructed tags may be IMPLICIT tagging of a
      // primitive value (e.g. TSTInfo nonce [2] IMPLICIT INTEGER, whose
      // content is integer bytes, not TLVs). Try children; fall back to a
      // leaf when the content is not a sequence of TLVs.
      try {
        let j = 0;
        while (j < content.length) {
          const child = parseDer(content, j);
          children.push(child.node);
          j = child.next;
        }
        need(j === content.length, "DER: trailing bytes in constructed value");
      } catch {
        children.length = 0;
      }
    }
  }
  return {
    node: { tag: tagByte, tagClass, constructed, tagNumber, start: offset, headerLength: i - offset, length, content, raw, children },
    next: i + length,
  };
}

/**
 * Parse a whole DER value; trailing bytes are an error.
 * @param {Uint8Array} buf
 * @returns {DerNode}
 */
export function parseDerRoot(buf) {
  const { node, next } = parseDer(buf, 0);
  need(next === buf.length, "DER: trailing bytes after top-level value");
  return node;
}

/** @param {number} len @returns {Uint8Array} DER length octets */
export function derEncodeLength(len) {
  if (len < 128) return new Uint8Array([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

/**
 * Re-encode `content` bytes as a DER SET OF (tag 0x31). Used for the signed
 * attributes: CMS signs the SET OF encoding, while the attributes travel in
 * the SignerInfo as [0] IMPLICIT (tag 0xa0) with identical content octets.
 * @param {Uint8Array} content
 * @returns {Uint8Array}
 */
export function derEncodeSetOf(content) {
  const len = derEncodeLength(content.length);
  const out = new Uint8Array(1 + len.length + content.length);
  out[0] = 0x31;
  out.set(len, 1);
  out.set(content, 1 + len.length);
  return out;
}

/**
 * Decode an OBJECT IDENTIFIER node's content.
 * @param {DerNode} node
 * @returns {string}
 */
export function derOidValue(node) {
  need(node.tag === 0x06, "DER: not an OBJECT IDENTIFIER");
  need(node.content.length >= 1, "DER: empty OBJECT IDENTIFIER");
  const first = /** @type {number} */ (node.content[0]);
  const parts = [Math.floor(first / 40), first % 40];
  let v = 0;
  for (let i = 1; i < node.content.length; i += 1) {
    const b = /** @type {number} */ (node.content[i]);
    v = (v << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) {
      parts.push(v);
      v = 0;
    }
  }
  need((/** @type {number} */ (node.content[node.content.length - 1]) & 0x80) === 0, "DER: truncated OBJECT IDENTIFIER");
  return parts.join(".");
}

/**
 * Decode an INTEGER node as a BigInt (two's complement, as DER specifies).
 * @param {DerNode} node
 * @returns {bigint}
 */
export function derIntegerValue(node) {
  need(node.tag === 0x02, "DER: not an INTEGER");
  const b = node.content;
  if (b.length === 0) return 0n;
  const negative = (/** @type {number} */ (b[0]) & 0x80) !== 0;
  let v = 0n;
  for (const byte of b) v = (v << 8n) | BigInt(byte);
  if (negative) v -= 1n << BigInt(b.length * 8);
  return v;
}

/** @param {DerNode} node @returns {string} decimal string */
export function derIntegerDecimal(node) {
  return derIntegerValue(node).toString();
}

/**
 * Decode a BIT STRING node.
 * @param {DerNode} node
 * @returns {{ unusedBits: number, bytes: Uint8Array }}
 */
export function derBitStringValue(node) {
  need(node.tag === 0x03, "DER: not a BIT STRING");
  need(node.content.length >= 1, "DER: empty BIT STRING");
  const unusedBits = /** @type {number} */ (node.content[0]);
  need(unusedBits <= 7, "DER: bad BIT STRING unused-bits count");
  return { unusedBits, bytes: node.content.subarray(1) };
}

/**
 * Decode a DirectoryString-like node to text. PrintableString, UTF8String,
 * IA5String and TeletexString are read as UTF-8/Latin-1 text; BMPString
 * (UTF-16BE) is decoded as such.
 * @param {DerNode} node
 * @returns {string}
 */
export function derStringValue(node) {
  if (node.tag === 0x1e) {
    // BMPString: UTF-16BE.
    const bytes = node.content;
    need(bytes.length % 2 === 0, "DER: odd-length BMPString");
    let s = "";
    for (let i = 0; i < bytes.length; i += 2) s += String.fromCharCode(((/** @type {number} */ (bytes[i]) << 8) | /** @type {number} */ (bytes[i + 1])));
    return s;
  }
  if (node.tag === 0x0c || node.tag === 0x13 || node.tag === 0x16 || node.tag === 0x14) {
    return new TextDecoder("utf-8", { fatal: true }).decode(node.content);
  }
  throw new Error(`DER: unsupported string tag 0x${node.tag.toString(16)}`);
}

/**
 * Parse a UTCTime (0x17) or GeneralizedTime (0x18) node.
 * @param {DerNode} node
 * @returns {{ iso: string, ms: number }}
 */
export function parseTimeValue(node) {
  need(node.tag === 0x17 || node.tag === 0x18, "DER: not a UTCTime or GeneralizedTime");
  const s = new TextDecoder("ascii").decode(node.content);
  let year;
  let rest;
  if (node.tag === 0x17) {
    const m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(Z|[+-]\d{4})?$/.exec(s);
    need(m !== null, `DER: bad UTCTime ${s}`);
    const yy = Number(m[1]);
    year = yy < 50 ? 2000 + yy : 1900 + yy;
    rest = /** @type {RegExpExecArray} */ (m).slice(2);
  } else {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.(\d+))?(Z|[+-]\d{4})?$/.exec(s);
    need(m !== null, `DER: bad GeneralizedTime ${s}`);
    year = Number(m[1]);
    rest = /** @type {RegExpExecArray} */ (m).slice(2);
  }
  const month = Number(rest[0]);
  const day = Number(rest[1]);
  const hour = Number(rest[2]);
  const minute = Number(rest[3]);
  const second = Number(rest[4]);
  const frac = node.tag === 0x18 ? /** @type {string | undefined} */ (rest[5]) : undefined;
  const zone = /** @type {string | undefined} */ (rest[node.tag === 0x18 ? 6 : 5]);
  const ms = frac ? Number((frac + "000").slice(0, 3)) : 0;
  // Build the date from components and verify they round-trip: Date.UTC
  // silently NORMALISES out-of-range fields (2026-02-30 becomes
  // 2026-03-02, month 13 becomes next January, hour 25 rolls over), so
  // the old code accepted impossible times that the Python verifier
  // (datetime()) rejects — the two verifiers disagreed on the same token.
  // setUTCFullYear handles years 0-99 literally (Date.UTC treats them as
  // 1900+year), and the round-trip check rejects every normalisation,
  // including leap second 60.
  const base = new Date(0);
  base.setUTCFullYear(year, month - 1, day);
  base.setUTCHours(hour, minute, second, ms);
  need(
    base.getUTCFullYear() === year &&
      base.getUTCMonth() === month - 1 &&
      base.getUTCDate() === day &&
      base.getUTCHours() === hour &&
      base.getUTCMinutes() === minute &&
      base.getUTCSeconds() === second,
    `DER: bad time ${s}`,
  );
  let epoch = base.getTime();
  need(!Number.isNaN(epoch), `DER: bad time ${s}`);
  if (zone && zone !== "Z") {
    const sign = zone[0] === "+" ? 1 : -1;
    const offH = Number(zone.slice(1, 3));
    const offM = Number(zone.slice(3, 5));
    epoch -= sign * (offH * 60 + offM) * 60_000;
  }
  const d = new Date(epoch);
  /** @param {number} n @param {number} [w] @returns {string} */
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const iso = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.${pad(d.getUTCMilliseconds(), 3)}Z`;
  return { iso, ms: epoch };
}

/**
 * The first child of `parent` with the given tag, or null. Children are
 * matched by raw tag byte (so 0xa0, 0xa2, 0x30, 0x31, 0x02, 0x06 ...).
 * @param {DerNode} parent
 * @param {number} tag
 * @returns {DerNode | null}
 */
export function childWithTag(parent, tag) {
  for (const c of parent.children) if (c.tag === tag) return c;
  return null;
}

/**
 * All children of `parent` with the given tag.
 * @param {DerNode} parent
 * @param {number} tag
 * @returns {DerNode[]}
 */
export function childrenWithTag(parent, tag) {
  return parent.children.filter((c) => c.tag === tag);
}

/**
 * The AlgorithmIdentifier OID of a SEQUENCE node (first child must be an OID).
 * @param {DerNode} node
 * @returns {string}
 */
export function algorithmOid(node) {
  need(node.tag === 0x30 && node.children.length >= 1, "DER: not an AlgorithmIdentifier");
  return derOidValue(/** @type {DerNode} */ (node.children[0]));
}

// -------------------------------------------------------------------------------- TSTInfo

/**
 * Parsed RFC 3161 TSTInfo. Same shape as TstInfo in src/server/crypto/tsa.ts.
 * @typedef {Object} TstInfo
 * @property {1} version
 * @property {string} policy
 * @property {{ hashAlgorithm: string, hashedMessage: string }} messageImprint
 * @property {string} serialNumber decimal string
 * @property {string} genTime ISO-8601 UTC with milliseconds
 * @property {string | null} nonce decimal string or null
 * @property {string} tsa hex of the GeneralName content, or "cms-tsa" when absent
 */

/**
 * Parse TSTInfo DER (as extracted from a CMS SignedData eContent).
 * Strict DER uses context tags 0x81 (ordering) / 0xa2 (nonce); some public
 * TSAs encode ordering/nonce as bare BOOLEAN/INTEGER — both are accepted.
 * @param {Uint8Array} der
 * @returns {TstInfo}
 */
export function parseTstInfoDer(der) {
  const node = parseDerRoot(der);
  need(node.tag === 0x30 && node.children.length >= 5, "TSTInfo: not a SEQUENCE with version/policy/imprint/serial/genTime");
  const versionNode = /** @type {DerNode} */ (node.children[0]);
  const policyNode = /** @type {DerNode} */ (node.children[1]);
  const imprintNode = /** @type {DerNode} */ (node.children[2]);
  const serialNode = /** @type {DerNode} */ (node.children[3]);
  const genTimeNode = /** @type {DerNode} */ (node.children[4]);
  need(Number(derIntegerValue(versionNode)) === 1, "TSTInfo: version is not 1");
  const policy = derOidValue(policyNode);
  need(imprintNode.children.length >= 2, "TSTInfo: bad messageImprint");
  const algNode = /** @type {DerNode} */ (imprintNode.children[0]);
  need(algNode.children.length >= 1, "TSTInfo: bad hash algorithm");
  const hashAlgorithm = derOidValue(/** @type {DerNode} */ (algNode.children[0]));
  const hashedMessage = bytesToHex(/** @type {DerNode} */ (imprintNode.children[1]).content);
  const serialNumber = derIntegerDecimal(serialNode);
  const genTime = parseTimeValue(genTimeNode).iso;
  let nonce = null;
  let tsa = null;
  for (const child of node.children.slice(5)) {
    if (child.tag === 0xa2) {
      // [2] IMPLICIT INTEGER: content is the integer bytes.
      let v = 0n;
      for (const byte of child.content) v = (v << 8n) | BigInt(byte);
      nonce = v.toString();
    } else if (child.tag === 0x02) {
      nonce = derIntegerDecimal(child);
    } else if (child.tag === 0xa3) {
      tsa = bytesToHex(child.content);
    }
  }
  return { version: 1, policy, messageImprint: { hashAlgorithm, hashedMessage }, serialNumber, genTime, nonce, tsa: tsa ?? "cms-tsa" };
}

// -------------------------------------------------------------------------------- CMS SignedData

/**
 * One CMS SignerInfo.
 * @typedef {Object} CmsSignerInfo
 * @property {number} version
 * @property {Uint8Array | null} sidIssuerRaw DER of the issuer Name, or null
 * @property {string | null} sidSerial decimal serial, or null
 * @property {Uint8Array | null} sidSubjectKeyId key identifier, or null
 * @property {string} digestAlgorithmOid
 * @property {{ oid: string, values: DerNode[] }[] | null} signedAttrs null when absent
 * @property {Uint8Array | null} signedAttrsSetDer DER SET OF encoding the signature covers, or null
 * @property {string} signatureAlgorithmOid
 * @property {Uint8Array} signature
 */

/**
 * Parsed CMS ContentInfo carrying a SignedData.
 * @typedef {Object} ParsedCms
 * @property {string} contentType
 * @property {number} signedDataVersion
 * @property {string[]} digestAlgorithmOids
 * @property {string} encapContentType
 * @property {Uint8Array | null} eContent encapsulated content octets, or null
 * @property {Uint8Array[]} certificates DER of each embedded certificate
 * @property {CmsSignerInfo[]} signerInfos
 */

/**
 * Parse a CMS ContentInfo (RFC 5652) and require it to carry a SignedData.
 * Throws Error("CMS_...") on any structural problem.
 * @param {Uint8Array} der
 * @returns {ParsedCms}
 */
export function parseCmsSignedData(der) {
  const root = parseDerRoot(der);
  need(root.tag === 0x30 && root.children.length >= 2, "CMS: not a ContentInfo SEQUENCE");
  const contentType = derOidValue(/** @type {DerNode} */ (root.children[0]));
  if (contentType !== OID_SIGNED_DATA) throw new Error(`CMS_NOT_SIGNED_DATA: contentType is ${contentType}, not SignedData`);
  const wrapper = /** @type {DerNode} */ (root.children[1]);
  need(wrapper.tag === 0xa0 && wrapper.children.length >= 1, "CMS: SignedData [0] wrapper missing");
  const sd = /** @type {DerNode} */ (wrapper.children[0]);
  need(sd.tag === 0x30 && sd.children.length >= 3, "CMS: SignedData is not a SEQUENCE");
  const versionNode = /** @type {DerNode} */ (sd.children[0]);
  const digestSet = /** @type {DerNode} */ (sd.children[1]);
  const encap = /** @type {DerNode} */ (sd.children[2]);
  need(digestSet.tag === 0x31, "CMS: digestAlgorithms is not a SET");
  need(encap.tag === 0x30 && encap.children.length >= 1, "CMS: encapContentInfo is malformed");
  const digestAlgorithmOids = digestSet.children.map((alg) => algorithmOid(alg));
  const encapContentType = derOidValue(/** @type {DerNode} */ (encap.children[0]));
  let eContent = null;
  if (encap.children.length >= 2) {
    const eContentWrapper = /** @type {DerNode} */ (encap.children[1]);
    need(eContentWrapper.tag === 0xa0 && eContentWrapper.children.length === 1, "CMS: eContent [0] wrapper malformed");
    const octet = /** @type {DerNode} */ (eContentWrapper.children[0]);
    need(octet.tag === 0x04, "CMS: eContent is not an OCTET STRING");
    eContent = octet.content;
  }
  /** @type {Uint8Array[]} */
  const certificates = [];
  /** @type {CmsSignerInfo[]} */
  let signerInfos = [];
  for (const child of sd.children.slice(3)) {
    if (child.tag === 0xa0) {
      // [0] IMPLICIT SET OF certificates: each child is a certificate SEQUENCE.
      for (const certNode of child.children) {
        need(certNode.tag === 0x30, "CMS: certificate in [0] is not a SEQUENCE");
        certificates.push(certNode.raw);
      }
    } else if (child.tag === 0x31) {
      signerInfos = child.children.map((si) => parseSignerInfo(si));
    }
    // [1] CRLs and anything else are ignored: revocation is out of band.
  }
  return {
    contentType,
    signedDataVersion: Number(derIntegerValue(versionNode)),
    digestAlgorithmOids,
    encapContentType,
    eContent,
    certificates,
    signerInfos,
  };
}

/**
 * Parse one SignerInfo SEQUENCE.
 * @param {DerNode} si
 * @returns {CmsSignerInfo}
 */
function parseSignerInfo(si) {
  need(si.tag === 0x30 && si.children.length >= 5, "CMS: SignerInfo is not a SEQUENCE");
  const version = Number(derIntegerValue(/** @type {DerNode} */ (si.children[0])));
  const sid = /** @type {DerNode} */ (si.children[1]);
  let sidIssuerRaw = null;
  let sidSerial = null;
  let sidSubjectKeyId = null;
  if (sid.tag === 0x30) {
    need(sid.children.length >= 2, "CMS: issuerAndSerialNumber is malformed");
    sidIssuerRaw = /** @type {DerNode} */ (sid.children[0]).raw;
    sidSerial = derIntegerDecimal(/** @type {DerNode} */ (sid.children[1]));
  } else if (sid.tag === 0x80) {
    sidSubjectKeyId = sid.content;
  } else {
    throw new Error(`CMS: unsupported SignerInfo sid tag 0x${sid.tag.toString(16)}`);
  }
  const digestAlgorithmOid = algorithmOid(/** @type {DerNode} */ (si.children[2]));
  let idx = 3;
  /** @type {{ oid: string, values: DerNode[] }[] | null} */
  let signedAttrs = null;
  /** @type {Uint8Array | null} */
  let signedAttrsSetDer = null;
  const maybeAttrs = /** @type {DerNode} */ (si.children[idx]);
  if (maybeAttrs.tag === 0xa0) {
    signedAttrs = maybeAttrs.children.map((attr) => {
      need(attr.tag === 0x30 && attr.children.length >= 2, "CMS: signed attribute is malformed");
      const valuesNode = /** @type {DerNode} */ (attr.children[1]);
      need(valuesNode.tag === 0x31, "CMS: signed attribute values are not a SET");
      return { oid: derOidValue(/** @type {DerNode} */ (attr.children[0])), values: valuesNode.children };
    });
    signedAttrsSetDer = derEncodeSetOf(maybeAttrs.content);
    idx += 1;
  }
  const sigAlgNode = /** @type {DerNode} */ (si.children[idx]);
  need(sigAlgNode !== undefined, "CMS: SignerInfo is missing signatureAlgorithm");
  const signatureAlgorithmOid = algorithmOid(sigAlgNode);
  idx += 1;
  const sigNode = /** @type {DerNode} */ (si.children[idx]);
  need(sigNode !== undefined && sigNode.tag === 0x04, "CMS: SignerInfo is missing signature OCTET STRING");
  return { version, sidIssuerRaw, sidSerial, sidSubjectKeyId, digestAlgorithmOid, signedAttrs, signedAttrsSetDer, signatureAlgorithmOid, signature: sigNode.content };
}

// -------------------------------------------------------------------------------- X.509

/**
 * Parsed X.509 certificate (RFC 5280). Only the fields verification needs
 * are extracted; the TBS bytes are kept so signatures can be checked.
 * @typedef {Object} ParsedCertificate
 * @property {Uint8Array} der
 * @property {Uint8Array} tbsRaw
 * @property {number} version
 * @property {string} serial decimal string
 * @property {string} signatureAlgorithmOid
 * @property {Uint8Array} issuerRaw DER of the issuer Name
 * @property {string} issuerString human-readable issuer
 * @property {Uint8Array} subjectRaw DER of the subject Name
 * @property {string} subjectString human-readable subject
 * @property {number} notBeforeMs
 * @property {number} notAfterMs
 * @property {string} notBeforeIso
 * @property {string} notAfterIso
 * @property {Uint8Array} spkiRaw DER of subjectPublicKeyInfo
 * @property {string} spkiAlgorithmOid
 * @property {Uint8Array} subjectPublicKeyBytes BIT STRING contents
 * @property {Uint8Array} signatureValue BIT STRING contents
 * @property {Map<string, { critical: boolean, value: Uint8Array }>} extensions OID -> {critical, value (OCTET STRING contents)}
 * @property {string[]} crlDistributionPointUris CRL distribution-point URIs from extension 2.5.29.31 (empty when absent)
 * @property {string[]} ocspResponderUris OCSP responder URIs from authorityInfoAccess 1.3.6.1.5.5.7.1.1 (empty when absent)
 */

const NAME_OID_SHORT = Object.freeze({
  "2.5.4.3": "CN",
  "2.5.4.4": "SN",
  "2.5.4.5": "serialNumber",
  "2.5.4.6": "C",
  "2.5.4.7": "L",
  "2.5.4.8": "ST",
  "2.5.4.10": "O",
  "2.5.4.11": "OU",
  "2.5.4.42": "GN",
  "1.2.840.113549.1.9.1": "email",
});

/**
 * Render a Name SEQUENCE as "CN=..., O=..., C=..." (display only; matching
 * uses the raw DER bytes, never this string).
 * @param {DerNode} nameNode
 * @returns {string}
 */
export function renderName(nameNode) {
  const parts = [];
  for (const rdn of nameNode.children) {
    need(rdn.tag === 0x31, "X.509: RDN is not a SET");
    for (const atv of rdn.children) {
      need(atv.tag === 0x30 && atv.children.length >= 2, "X.509: AttributeTypeAndValue is malformed");
      const oid = derOidValue(/** @type {DerNode} */ (atv.children[0]));
      const valueNode = /** @type {DerNode} */ (atv.children[1]);
      let value;
      try {
        value = derStringValue(valueNode);
      } catch {
        value = bytesToHex(valueNode.content);
      }
      const short = /** @type {Record<string, string>} */ (NAME_OID_SHORT)[oid] ?? oid;
      parts.push(`${short}=${value}`);
    }
  }
  return parts.join(", ");
}

/**
 * Parse a DER X.509 certificate.
 * @param {Uint8Array} der
 * @returns {ParsedCertificate}
 */
export function parseCertificate(der) {
  const root = parseDerRoot(der);
  need(root.tag === 0x30 && root.children.length >= 3, "X.509: not a certificate SEQUENCE");
  const tbs = /** @type {DerNode} */ (root.children[0]);
  need(tbs.tag === 0x30, "X.509: TBSCertificate is not a SEQUENCE");
  let idx = 0;
  let version = 1;
  const first = /** @type {DerNode} */ (tbs.children[idx]);
  if (first.tag === 0xa0) {
    need(first.children.length === 1, "X.509: version [0] is malformed");
    version = Number(derIntegerValue(/** @type {DerNode} */ (first.children[0]))) + 1;
    idx += 1;
  }
  const serialNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(serialNode !== undefined, "X.509: missing serialNumber");
  const serial = derIntegerDecimal(serialNode);
  idx += 1;
  const sigAlgNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(sigAlgNode !== undefined, "X.509: missing signature algorithm");
  const signatureAlgorithmOid = algorithmOid(sigAlgNode);
  idx += 1;
  const issuerNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(issuerNode !== undefined && issuerNode.tag === 0x30, "X.509: missing issuer");
  const issuerRaw = issuerNode.raw;
  const issuerString = renderName(issuerNode);
  idx += 1;
  const validityNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(validityNode !== undefined && validityNode.tag === 0x30 && validityNode.children.length >= 2, "X.509: missing validity");
  const notBefore = parseTimeValue(/** @type {DerNode} */ (validityNode.children[0]));
  const notAfter = parseTimeValue(/** @type {DerNode} */ (validityNode.children[1]));
  idx += 1;
  const subjectNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(subjectNode !== undefined && subjectNode.tag === 0x30, "X.509: missing subject");
  const subjectRaw = subjectNode.raw;
  const subjectString = renderName(subjectNode);
  idx += 1;
  const spkiNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(spkiNode !== undefined && spkiNode.tag === 0x30 && spkiNode.children.length >= 2, "X.509: missing subjectPublicKeyInfo");
  const spkiRaw = spkiNode.raw;
  const spkiAlgorithmOid = algorithmOid(/** @type {DerNode} */ (spkiNode.children[0]));
  const subjectPublicKeyBytes = derBitStringValue(/** @type {DerNode} */ (spkiNode.children[1])).bytes;
  idx += 1;
  /** @type {Map<string, { critical: boolean, value: Uint8Array }>} */
  const extensions = new Map();
  for (const child of tbs.children.slice(idx)) {
    if (child.tag === 0xa3) {
      need(child.children.length === 1, "X.509: extensions [3] is malformed");
      const extSeq = /** @type {DerNode} */ (child.children[0]);
      need(extSeq.tag === 0x30, "X.509: extensions value is not a SEQUENCE");
      for (const ext of extSeq.children) {
        need(ext.tag === 0x30 && ext.children.length >= 2, "X.509: extension is malformed");
        const oid = derOidValue(/** @type {DerNode} */ (ext.children[0]));
        let eIdx = 1;
        let critical = false;
        const maybeBool = /** @type {DerNode} */ (ext.children[eIdx]);
        if (maybeBool.tag === 0x01) {
          critical = (/** @type {number} */ (maybeBool.content[0])) !== 0;
          eIdx += 1;
        }
        const valueNode = /** @type {DerNode} */ (ext.children[eIdx]);
        need(valueNode !== undefined && valueNode.tag === 0x04, "X.509: extension value is not an OCTET STRING");
        extensions.set(oid, { critical, value: valueNode.content });
      }
    }
    // issuerUniqueID [1] / subjectUniqueID [2] are ignored.
  }
  const sigValueNode = /** @type {DerNode} */ (root.children[2]);
  need(sigValueNode !== undefined && sigValueNode.tag === 0x03, "X.509: missing signatureValue");
  const signatureValue = derBitStringValue(sigValueNode).bytes;
  const cert = {
    der,
    tbsRaw: tbs.raw,
    version,
    serial,
    signatureAlgorithmOid,
    issuerRaw,
    issuerString,
    subjectRaw,
    subjectString,
    notBeforeMs: notBefore.ms,
    notAfterMs: notAfter.ms,
    notBeforeIso: notBefore.iso,
    notAfterIso: notAfter.iso,
    spkiRaw,
    spkiAlgorithmOid,
    subjectPublicKeyBytes,
    signatureValue,
    extensions,
    crlDistributionPointUris: /** @type {string[]} */ ([]),
    ocspResponderUris: /** @type {string[]} */ ([]),
  };
  const revocation = certRevocationInfo(cert);
  cert.crlDistributionPointUris = revocation.crlDistributionPointUris;
  cert.ocspResponderUris = revocation.ocspResponderUris;
  return cert;
}

/** @param {ParsedCertificate} cert @param {string} oid @returns {{ critical: boolean, value: Uint8Array } | null} */
export function certExtension(cert, oid) {
  return cert.extensions.get(oid) ?? null;
}

/**
 * basicConstraints cA flag: true/false, or null when the extension is absent.
 * @param {ParsedCertificate} cert
 * @returns {boolean | null}
 */
export function certBasicConstraintsCa(cert) {
  const ext = certExtension(cert, OID_BASIC_CONSTRAINTS);
  if (!ext) return null;
  const seq = parseDer(ext.value, 0).node;
  need(seq.tag === 0x30, "X.509: basicConstraints is not a SEQUENCE");
  for (const c of seq.children) if (c.tag === 0x01) return (/** @type {number} */ (c.content[0])) !== 0;
  return false;
}

/**
 * keyUsage as a bitmask (bit n = usage n, RFC 5280 §4.2.1.3), or null when
 * the extension is absent.
 * @param {ParsedCertificate} cert
 * @returns {number | null}
 */
export function certKeyUsage(cert) {
  const ext = certExtension(cert, OID_KEY_USAGE);
  if (!ext) return null;
  const { unusedBits, bytes } = derBitStringValue(parseDer(ext.value, 0).node);
  let mask = 0;
  const totalBits = bytes.length * 8 - unusedBits;
  for (let i = 0; i < totalBits; i += 1) {
    const byte = /** @type {number} */ (bytes[Math.floor(i / 8)]);
    if ((byte & (0x80 >> (i % 8))) !== 0) mask |= 1 << i;
  }
  return mask;
}

/**
 * Extended key usage OIDs, or null when the extension is absent.
 * @param {ParsedCertificate} cert
 * @returns {string[] | null}
 */
export function certExtKeyUsage(cert) {
  const ext = certExtension(cert, OID_EXT_KEY_USAGE);
  if (!ext) return null;
  const seq = parseDer(ext.value, 0).node;
  need(seq.tag === 0x30, "X.509: extKeyUsage is not a SEQUENCE");
  return seq.children.map((c) => derOidValue(c));
}

/**
 * Subject key identifier bytes, or null when the extension is absent.
 * @param {ParsedCertificate} cert
 * @returns {Uint8Array | null}
 */
export function certSubjectKeyId(cert) {
  const ext = certExtension(cert, OID_SUBJECT_KEY_ID);
  if (!ext) return null;
  return parseDer(ext.value, 0).node.content;
}

/**
 * Authority key identifier bytes ([0] IMPLICIT keyIdentifier), or null.
 * @param {ParsedCertificate} cert
 * @returns {Uint8Array | null}
 */
export function certAuthorityKeyId(cert) {
  const ext = certExtension(cert, OID_AUTHORITY_KEY_ID);
  if (!ext) return null;
  const seq = parseDer(ext.value, 0).node;
  need(seq.tag === 0x30, "X.509: authorityKeyIdentifier is not a SEQUENCE");
  for (const c of seq.children) if (c.tag === 0x80) return c.content;
  return null;
}

/**
 * Revocation pointers carried by a certificate (v21, V18-EVID-004).
 *
 * CRL distribution points (extension 2.5.29.31): each DistributionPoint's
 * [0] distributionPoint holds fullName GeneralNames; tag 0x86 is a
 * uniformResourceIdentifier (IA5String). AuthorityInfoAccess (extension
 * 1.3.6.1.5.5.7.1.1): each AccessDescription whose OID is id-ad-ocsp
 * (1.3.6.1.5.5.7.48.1) contributes its [6] location URI.
 *
 * A certificate with neither extension carries no revocation pointer at
 * all: a caller that needs revocation status must obtain it out of band
 * (see checkChainRevocation in src/server/crypto/tsa.ts). Unparseable
 * extensions are ignored here (they do not make the certificate itself
 * invalid); the caller reports the absence.
 * @param {ParsedCertificate} cert
 * @returns {{ crlDistributionPointUris: string[], ocspResponderUris: string[] }}
 */
export function certRevocationInfo(cert) {
  /** @type {string[]} */
  const crlDistributionPointUris = [];
  /** @type {string[]} */
  const ocspResponderUris = [];
  /** @param {DerNode} node @param {string[]} out */
  const collectUris = (node, out) => {
    for (const c of node.children ?? []) {
      if (c.tag === 0x86) out.push(new TextDecoder("ascii").decode(c.content));
      else if (c.children && c.children.length > 0) collectUris(c, out);
    }
  };
  const crlExt = certExtension(cert, OID_CRL_DISTRIBUTION_POINTS);
  if (crlExt) {
    try {
      const seq = parseDer(crlExt.value, 0).node;
      if (seq.tag === 0x30) {
        for (const dp of seq.children) {
          if (dp.tag !== 0x30) continue;
          for (const child of dp.children) {
            // [0] distributionPoint (fullName, IMPLICIT GeneralNames).
            if (child.tag === 0xa0) collectUris(child, crlDistributionPointUris);
          }
        }
      }
    } catch {
      // Unparseable CRL DP extension: treated as absent (see doc comment).
    }
  }
  const aiaExt = certExtension(cert, OID_AUTHORITY_INFO_ACCESS);
  if (aiaExt) {
    try {
      const seq = parseDer(aiaExt.value, 0).node;
      if (seq.tag === 0x30) {
        for (const ad of seq.children) {
          if (ad.tag !== 0x30 || ad.children.length < 2) continue;
          if (derOidValue(/** @type {DerNode} */ (ad.children[0])) !== OID_OCSP) continue;
          const loc = /** @type {DerNode} */ (ad.children[1]);
          if (loc.tag === 0x86) ocspResponderUris.push(new TextDecoder("ascii").decode(loc.content));
        }
      }
    } catch {
      // Unparseable AIA extension: treated as absent (see doc comment).
    }
  }
  return { crlDistributionPointUris, ocspResponderUris };
}

/**
 * Parsed X.509 certificate revocation list (RFC 5280 §5).
 * @typedef {Object} ParsedCrl
 * @property {Uint8Array} der
 * @property {Uint8Array} tbsRaw
 * @property {string} signatureAlgorithmOid
 * @property {Uint8Array} issuerRaw DER of the issuer Name
 * @property {number} thisUpdateMs
 * @property {number | null} nextUpdateMs
 * @property {string[]} revokedSerials decimal serial numbers of revoked certificates
 * @property {string | null} crlNumber decimal CRL number, or null when the extension is absent
 * @property {Uint8Array} signatureValue BIT STRING contents
 */

/**
 * Parse a DER CRL. Accepts both the strict form (version as [0]) and the
 * form openssl emits (version as a bare INTEGER, the same leniency the
 * TSTInfo parser applies to ordering/nonce). The revokedCertificates
 * SEQUENCE is absent when the list is empty.
 * @param {Uint8Array} der
 * @returns {ParsedCrl}
 */
export function parseCrlDer(der) {
  const root = parseDerRoot(der);
  need(root.tag === 0x30 && root.children.length >= 3, "CRL: not a SEQUENCE with tbsCertList/signatureAlgorithm/signatureValue");
  const tbs = /** @type {DerNode} */ (root.children[0]);
  need(tbs.tag === 0x30 && tbs.children.length >= 4, "CRL: TBSCertList is malformed");
  let idx = 0;
  const versionNode = /** @type {DerNode} */ (tbs.children[idx]);
  if (versionNode.tag === 0x02) {
    idx += 1; // openssl's bare-INTEGER version
  } else if (versionNode.tag === 0xa0) {
    idx += 1; // strict [0] EXPLICIT version
  }
  const sigAlgNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(sigAlgNode !== undefined, "CRL: missing signature algorithm");
  const signatureAlgorithmOid = algorithmOid(sigAlgNode);
  idx += 1;
  const issuerNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(issuerNode !== undefined && issuerNode.tag === 0x30, "CRL: missing issuer");
  const issuerRaw = issuerNode.raw;
  idx += 1;
  const thisUpdateNode = /** @type {DerNode} */ (tbs.children[idx]);
  need(thisUpdateNode !== undefined, "CRL: missing thisUpdate");
  const thisUpdateMs = parseTimeValue(thisUpdateNode).ms;
  idx += 1;
  let nextUpdateMs = null;
  const maybeNext = /** @type {DerNode} */ (tbs.children[idx]);
  if (maybeNext !== undefined && (maybeNext.tag === 0x17 || maybeNext.tag === 0x18)) {
    nextUpdateMs = parseTimeValue(maybeNext).ms;
    idx += 1;
  }
  /** @type {string[]} */
  const revokedSerials = [];
  let crlNumber = null;
  for (const child of tbs.children.slice(idx)) {
    if (child.tag === 0x30) {
      // revokedCertificates: SEQUENCE OF { userCertificate INTEGER, ... }.
      for (const entry of child.children) {
        need(entry.tag === 0x30 && entry.children.length >= 1, "CRL: revoked-certificate entry is malformed");
        revokedSerials.push(derIntegerDecimal(/** @type {DerNode} */ (entry.children[0])));
      }
    } else if (child.tag === 0xa0) {
      // [0] extensions: find the CRL number (OID 2.5.29.20).
      for (const extSeq of child.children) {
        if (extSeq.tag !== 0x30) continue;
        for (const ext of extSeq.children) {
          if (ext.tag !== 0x30 || ext.children.length < 2) continue;
          if (derOidValue(/** @type {DerNode} */ (ext.children[0])) !== OID_CRL_NUMBER) continue;
          const valueNode = /** @type {DerNode} */ (ext.children[ext.children.length - 1]);
          if (valueNode.tag === 0x04) crlNumber = derIntegerDecimal(parseDer(valueNode.content, 0).node);
        }
      }
    }
  }
  const sigValueNode = /** @type {DerNode} */ (root.children[2]);
  need(sigValueNode !== undefined && sigValueNode.tag === 0x03, "CRL: missing signatureValue");
  return {
    der,
    tbsRaw: tbs.raw,
    signatureAlgorithmOid,
    issuerRaw,
    thisUpdateMs,
    nextUpdateMs,
    revokedSerials,
    crlNumber,
    signatureValue: derBitStringValue(sigValueNode).bytes,
  };
}

/** @param {ParsedCertificate} cert @returns {Promise<string>} SHA-256 fingerprint, lowercase hex */
export async function certFingerprint(cert) {
  return sha256Hex(cert.der);
}

// -------------------------------------------------------------------------------- signature verification (WebCrypto)

/** @param {string} oid @returns {string | null} WebCrypto hash name, or null */
function hashNameForOid(oid) {
  return /** @type {Record<string, string>} */ (HASH_OID_TO_NAME)[oid] ?? null;
}

/**
 * Parse a SubjectPublicKeyInfo into its algorithm OID and parameters node.
 * @param {Uint8Array} spkiRaw
 * @returns {{ algorithmOid: string, params: DerNode | null }}
 */
function parseSpki(spkiRaw) {
  const spki = parseDerRoot(spkiRaw);
  need(spki.tag === 0x30 && spki.children.length >= 2, "X.509: subjectPublicKeyInfo is malformed");
  const alg = /** @type {DerNode} */ (spki.children[0]);
  const algorithmOid = algorithmOidOf(alg);
  const params = alg.children.length >= 2 ? /** @type {DerNode} */ (alg.children[1]) : null;
  return { algorithmOid, params };
}

/** @param {DerNode} algNode @returns {string} */
function algorithmOidOf(algNode) {
  return algorithmOid(algNode);
}

/**
 * Convert an ECDSA ASN.1 DER signature (SEQUENCE { INTEGER r, INTEGER s })
 * to the raw r||s form WebCrypto expects.
 * @param {Uint8Array} derSig
 * @param {number} size bytes per integer for the curve
 * @returns {Uint8Array}
 */
function ecdsaDerToRaw(derSig, size) {
  const seq = parseDerRoot(derSig);
  need(seq.tag === 0x30 && seq.children.length === 2, "CMS: ECDSA signature is not a SEQUENCE of two INTEGERs");
  const out = new Uint8Array(size * 2);
  for (let k = 0; k < 2; k += 1) {
    const intNode = /** @type {DerNode} */ (seq.children[k]);
    need(intNode.tag === 0x02, "CMS: ECDSA signature component is not an INTEGER");
    let bytes = intNode.content;
    while (bytes.length > 1 && bytes[0] === 0) bytes = bytes.subarray(1);
    need(bytes.length <= size, "CMS: ECDSA signature component is too large for the curve");
    out.set(bytes, k * size + (size - bytes.length));
  }
  return out;
}

/**
 * Verify a signature with the public key in `spkiRaw`.
 * `sigAlgOid` is the signature algorithm (CMS SignerInfo signatureAlgorithm
 * or X.509 certificate signature algorithm); `digestAlgOid` is the CMS
 * digest algorithm, used only when `sigAlgOid` does not name a hash
 * (e.g. rsaEncryption). Returns false for a bad signature; throws
 * Error("CMS_UNSUPPORTED_SIGNATURE_ALGORITHM...") for an algorithm this
 * module cannot check at all.
 * @param {Uint8Array} spkiRaw
 * @param {string} sigAlgOid
 * @param {string | null} digestAlgOid
 * @param {Uint8Array} data
 * @param {Uint8Array} signature
 * @returns {Promise<boolean>}
 */
export async function verifySignature(spkiRaw, sigAlgOid, digestAlgOid, data, signature) {
  if (sigAlgOid === OID_RSASSA_PSS) throw new Error("CMS_UNSUPPORTED_SIGNATURE_ALGORITHM: RSA-PSS is not supported");
  const { algorithmOid: keyAlgOid, params } = parseSpki(spkiRaw);
  const subtle = webCryptoSubtle();
  if (keyAlgOid === OID_ED25519) {
    const key = await subtle.importKey("spki", /** @type {Uint8Array<ArrayBuffer>} */ (spkiRaw), { name: "Ed25519" }, false, ["verify"]);
    try {
      return await subtle.verify({ name: "Ed25519" }, key, /** @type {Uint8Array<ArrayBuffer>} */ (signature), /** @type {Uint8Array<ArrayBuffer>} */ (data));
    } catch {
      return false;
    }
  }
  const hash = /** @type {Record<string, string>} */ (SIG_HASH_OIDS)[sigAlgOid] ?? (digestAlgOid ? hashNameForOid(digestAlgOid) : null);
  if (hash !== "SHA-256" && hash !== "SHA-384" && hash !== "SHA-512") {
    throw new Error(`CMS_UNSUPPORTED_SIGNATURE_ALGORITHM: signature algorithm ${sigAlgOid} with digest ${digestAlgOid ?? "none"}`);
  }
  if (keyAlgOid === OID_RSA_ENCRYPTION) {
    const key = await subtle.importKey("spki", /** @type {Uint8Array<ArrayBuffer>} */ (spkiRaw), { name: "RSASSA-PKCS1-v1_5", hash }, false, ["verify"]);
    try {
      return await subtle.verify({ name: "RSASSA-PKCS1-v1_5" }, key, /** @type {Uint8Array<ArrayBuffer>} */ (signature), /** @type {Uint8Array<ArrayBuffer>} */ (data));
    } catch {
      return false;
    }
  }
  if (keyAlgOid === OID_EC_PUBLIC_KEY) {
    need(params !== null && params.tag === 0x06, "CMS: EC public key has no curve OID");
    const curveOid = derOidValue(params);
    const curve = /** @type {Record<string, { namedCurve: string, size: number }>} */ (EC_CURVES)[curveOid];
    if (!curve) throw new Error(`CMS_UNSUPPORTED_SIGNATURE_ALGORITHM: EC curve ${curveOid} is not supported`);
    const key = await subtle.importKey("spki", /** @type {Uint8Array<ArrayBuffer>} */ (spkiRaw), { name: "ECDSA", namedCurve: /** @type {"P-256" | "P-384" | "P-521"} */ (curve.namedCurve) }, false, ["verify"]);
    let raw;
    try {
      raw = ecdsaDerToRaw(signature, curve.size);
    } catch {
      return false;
    }
    try {
      return await subtle.verify({ name: "ECDSA", hash }, key, /** @type {Uint8Array<ArrayBuffer>} */ (raw), /** @type {Uint8Array<ArrayBuffer>} */ (data));
    } catch {
      return false;
    }
  }
  throw new Error(`CMS_UNSUPPORTED_SIGNATURE_ALGORITHM: public key algorithm ${keyAlgOid} is not supported`);
}

// -------------------------------------------------------------------------------- verification

/**
 * Options for verifyCmsTimestampToken.
 * @typedef {Object} CmsVerifyOptions
 * @property {string} [pinnedRootFingerprint] lowercase hex SHA-256 of the trusted TSA root certificate (out of band). When omitted the chain must still end at a self-signed root, but the result is marked pinned:false.
 * @property {string | bigint} [expectedNonce] nonce the requester sent; checked when supplied.
 * @property {string} [expectedPolicy] policy OID the requester asked for; checked when supplied.
 * @property {Uint8Array[]} [trustedCerts] extra DER certificates usable as chain-building candidates (e.g. the operator's pinned root file). They are never trust anchors by themselves.
 * @property {number} [nowMs] verification time, default Date.now().
 * @property {number} [maxClockSkewMs] allowed genTime future skew, default 300000 (5 minutes).
 */

/**
 * Result of verifyCmsTimestampToken.
 * @typedef {Object} CmsVerifyResult
 * @property {boolean} verified
 * @property {string} reason "OK" or a CMS_* / IMPRINT_MISMATCH / NONCE_MISMATCH / ... code
 * @property {string} [detail] human-readable context for a failure
 * @property {TstInfo | null} tstInfo parsed TSTInfo (null when parsing failed)
 * @property {string | null} signerCertFingerprint SHA-256 of the signer certificate
 * @property {string | null} rootFingerprint SHA-256 of the chain root
 * @property {number} chainLength certificates in the verified chain (0 when unverified)
 * @property {boolean} pinned true when the root fingerprint equalled the pinned fingerprint
 */

/**
 * Verify a production RFC 3161 TimeStampToken (CMS SignedData) natively.
 * Never throws for a bad token: structural and cryptographic failures are
 * returned as {verified:false, reason}. Throws only when WebCrypto itself
 * is unavailable.
 * @param {Uint8Array} tokenDer DER ContentInfo
 * @param {string} expectedHashHex lowercase hex hash the requester asked to have timestamped
 * @param {CmsVerifyOptions} [opts]
 * @returns {Promise<CmsVerifyResult>}
 */
export async function verifyCmsTimestampToken(tokenDer, expectedHashHex, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const maxSkew = opts.maxClockSkewMs ?? 300_000;
  /**
   * @param {string} reason
   * @param {string} [detail]
   * @param {TstInfo | null} [tstInfo]
   * @returns {CmsVerifyResult}
   */
  const fail = (reason, detail, tstInfo = null) => ({
    verified: false, reason, detail, tstInfo, signerCertFingerprint: null, rootFingerprint: null, chainLength: 0, pinned: false,
  });
  let cms;
  try {
    cms = parseCmsSignedData(tokenDer);
  } catch (e) {
    return fail("CMS_BAD_TOKEN", e instanceof Error ? e.message : String(e));
  }
  if (cms.encapContentType !== OID_TST_INFO) return fail("CMS_WRONG_CONTENT_TYPE", `encapContentType is ${cms.encapContentType}, not id-ct-TSTInfo`);
  if (cms.eContent === null) return fail("CMS_NO_CONTENT", "SignedData carries no encapsulated content");
  const eContent = cms.eContent;
  let tstInfo;
  try {
    tstInfo = parseTstInfoDer(eContent);
  } catch (e) {
    return fail("CMS_BAD_TSTINFO", e instanceof Error ? e.message : String(e), null);
  }
  if (tstInfo.messageImprint.hashedMessage.toLowerCase() !== expectedHashHex.toLowerCase()) {
    return fail("IMPRINT_MISMATCH", "TSTInfo messageImprint does not equal the expected hash", tstInfo);
  }
  if (tstInfo.messageImprint.hashAlgorithm !== CMS_SHA256_OID) {
    return fail("UNSUPPORTED_HASH_ALGORITHM", `TSTInfo hash algorithm is ${tstInfo.messageImprint.hashAlgorithm}, not SHA-256`, tstInfo);
  }
  const genTimeMs = Date.parse(tstInfo.genTime);
  if (Number.isNaN(genTimeMs)) return fail("BAD_GENTIME", `genTime does not parse: ${tstInfo.genTime}`, tstInfo);
  if (genTimeMs > nowMs + maxSkew) return fail("GENTIME_IN_FUTURE", `genTime ${tstInfo.genTime} is more than ${maxSkew / 1000}s ahead of verification time`, tstInfo);
  if (opts.expectedNonce !== undefined && opts.expectedNonce !== null && tstInfo.nonce !== String(opts.expectedNonce)) {
    return fail("NONCE_MISMATCH", `TSTInfo nonce is ${tstInfo.nonce ?? "absent"}, expected ${String(opts.expectedNonce)}`, tstInfo);
  }
  if (opts.expectedPolicy !== undefined && opts.expectedPolicy !== null && tstInfo.policy !== opts.expectedPolicy) {
    return fail("POLICY_MISMATCH", `TSTInfo policy is ${tstInfo.policy}, expected ${opts.expectedPolicy}`, tstInfo);
  }
  if (cms.signerInfos.length === 0) return fail("CMS_NO_SIGNER", "SignedData carries no SignerInfo", tstInfo);
  if (cms.signerInfos.length > 1) return fail("CMS_MULTIPLE_SIGNERS", `SignedData carries ${cms.signerInfos.length} SignerInfos; exactly one is supported`, tstInfo);
  const signerInfo = /** @type {CmsSignerInfo} */ (cms.signerInfos[0]);
  const digestName = hashNameForOid(signerInfo.digestAlgorithmOid);
  if (digestName === null) return fail("CMS_UNSUPPORTED_DIGEST", `signer digest algorithm is ${signerInfo.digestAlgorithmOid}`, tstInfo);
  if (!cms.digestAlgorithmOids.includes(signerInfo.digestAlgorithmOid)) {
    return fail("CMS_DIGEST_ALG_MISMATCH", "signer digest algorithm is not listed in SignedData digestAlgorithms", tstInfo);
  }
  const subtle = webCryptoSubtle();
  const eContentDigest = bytesToHex(new Uint8Array(await subtle.digest(digestName, /** @type {Uint8Array<ArrayBuffer>} */ (eContent))));
  /** @type {Uint8Array} */
  let signedData;
  if (signerInfo.signedAttrs !== null) {
    let contentTypeOk = false;
    let messageDigestOk = false;
    for (const attr of signerInfo.signedAttrs) {
      if (attr.oid === OID_CONTENT_TYPE_ATTR) {
        if (attr.values.length === 1 && derOidValue(/** @type {DerNode} */ (attr.values[0])) === OID_TST_INFO) contentTypeOk = true;
      } else if (attr.oid === OID_MESSAGE_DIGEST_ATTR) {
        if (attr.values.length === 1 && bytesToHex(/** @type {DerNode} */ (attr.values[0]).content).toLowerCase() === eContentDigest) messageDigestOk = true;
      } else if (attr.oid === OID_SIGNING_TIME_ATTR) {
        try {
          const st = parseTimeValue(/** @type {DerNode} */ (attr.values[0]));
          if (Math.abs(st.ms - genTimeMs) > 600_000) return fail("CMS_SIGNING_TIME_MISMATCH", `signingTime ${st.iso} differs from genTime ${tstInfo.genTime} by more than 10 minutes`, tstInfo);
        } catch {
          return fail("CMS_SIGNING_TIME_MISMATCH", "signingTime attribute does not parse", tstInfo);
        }
      }
    }
    if (!contentTypeOk) return fail("CMS_CONTENT_TYPE_MISMATCH", "signed attributes do not carry contentType id-ct-TSTInfo", tstInfo);
    if (!messageDigestOk) return fail("CMS_MESSAGE_DIGEST_MISMATCH", "signed attributes messageDigest does not equal the hash of the encapsulated TSTInfo", tstInfo);
    signedData = /** @type {Uint8Array} */ (signerInfo.signedAttrsSetDer);
  } else {
    signedData = eContent;
  }
  // Signer certificate: from the embedded certificates, by issuer+serial
  // or by subject key identifier. It is never taken from anywhere else.
  /** @type {ParsedCertificate[]} */
  const embedded = [];
  try {
    for (const certDer of cms.certificates) embedded.push(parseCertificate(certDer));
  } catch (e) {
    return fail("CMS_BAD_CERTIFICATE", e instanceof Error ? e.message : String(e), tstInfo);
  }
  /** @type {ParsedCertificate[]} */
  const extra = [];
  try {
    for (const certDer of opts.trustedCerts ?? []) extra.push(parseCertificate(certDer));
  } catch (e) {
    return fail("CMS_BAD_CERTIFICATE", `trusted certificate does not parse: ${e instanceof Error ? e.message : String(e)}`, tstInfo);
  }
  const candidates = [...embedded, ...extra];
  let signerCert = null;
  for (const cert of candidates) {
    if (signerInfo.sidIssuerRaw !== null && signerInfo.sidSerial !== null) {
      if (bytesEqual(cert.issuerRaw, signerInfo.sidIssuerRaw) && cert.serial === signerInfo.sidSerial) { signerCert = cert; break; }
    } else if (signerInfo.sidSubjectKeyId !== null) {
      const skid = certSubjectKeyId(cert);
      if (skid !== null && bytesEqual(skid, signerInfo.sidSubjectKeyId)) { signerCert = cert; break; }
    }
  }
  if (signerCert === null) return fail("CMS_SIGNER_CERT_NOT_FOUND", "no embedded certificate matches the SignerInfo sid", tstInfo);
  let sigOk;
  try {
    sigOk = await verifySignature(signerCert.spkiRaw, signerInfo.signatureAlgorithmOid, signerInfo.digestAlgorithmOid, signedData, signerInfo.signature);
  } catch (e) {
    return fail("CMS_UNSUPPORTED_SIGNATURE_ALGORITHM", e instanceof Error ? e.message : String(e), tstInfo);
  }
  if (!sigOk) return fail("CMS_BAD_SIGNATURE", "CMS signature does not verify with the signer certificate", tstInfo);
  // Chain: signer -> issuer -> ... -> self-signed root, every link verified.
  const chain = [signerCert];
  for (let guard = 0; guard < 10; guard += 1) {
    const current = /** @type {ParsedCertificate} */ (chain[chain.length - 1]);
    if (bytesEqual(current.subjectRaw, current.issuerRaw)) {
      let selfOk;
      try {
        selfOk = await verifySignature(current.spkiRaw, current.signatureAlgorithmOid, null, current.tbsRaw, current.signatureValue);
      } catch (e) {
        return fail("CMS_UNSUPPORTED_SIGNATURE_ALGORITHM", e instanceof Error ? e.message : String(e), tstInfo);
      }
      if (!selfOk) return fail("CMS_CHAIN_BROKEN", `self-signed root ${current.subjectString} does not verify with its own key`, tstInfo);
      break;
    }
    const issuer = candidates.find((c) => bytesEqual(c.subjectRaw, current.issuerRaw)) ?? null;
    if (issuer === null) return fail("CMS_CHAIN_BROKEN", `no embedded certificate issues ${current.subjectString} (issuer ${current.issuerString})`, tstInfo);
    let linkOk;
    try {
      linkOk = await verifySignature(issuer.spkiRaw, current.signatureAlgorithmOid, null, current.tbsRaw, current.signatureValue);
    } catch (e) {
      return fail("CMS_UNSUPPORTED_SIGNATURE_ALGORITHM", e instanceof Error ? e.message : String(e), tstInfo);
    }
    if (!linkOk) return fail("CMS_CHAIN_BROKEN", `signature on ${current.subjectString} does not verify with its issuer's key`, tstInfo);
    chain.push(issuer);
  }
  const root = /** @type {ParsedCertificate} */ (chain[chain.length - 1]);
  if (!bytesEqual(root.subjectRaw, root.issuerRaw)) return fail("CMS_CHAIN_TOO_LONG", "chain did not reach a self-signed root within 10 links", tstInfo);
  // Per-certificate constraints, all evaluated at genTime (the time the
  // timestamp attests), not at verification time.
  for (let i = 0; i < chain.length; i += 1) {
    const cert = /** @type {ParsedCertificate} */ (chain[i]);
    if (!(cert.notBeforeMs <= genTimeMs && genTimeMs <= cert.notAfterMs)) {
      return fail("CMS_CERT_NOT_VALID_AT_GENTIME", `${cert.subjectString} is not valid at genTime ${tstInfo.genTime} (valid ${cert.notBeforeIso} to ${cert.notAfterIso})`, tstInfo);
    }
    if (i === 0) {
      const eku = certExtKeyUsage(cert);
      if (eku === null || (!eku.includes(OID_TIME_STAMPING_EKU) && !eku.includes(OID_ANY_EKU))) {
        return fail("CMS_TSA_EKU_MISSING", `TSA leaf ${cert.subjectString} has no id-kp-timeStamping extended key usage`, tstInfo);
      }
      const ku = certKeyUsage(cert);
      if (ku !== null && (ku & (1 << KEY_USAGE_DIGITAL_SIGNATURE)) === 0) {
        return fail("CMS_TSA_KEY_USAGE", `TSA leaf ${cert.subjectString} key usage does not allow digitalSignature`, tstInfo);
      }
    } else {
      const ca = certBasicConstraintsCa(cert);
      if (ca !== true) return fail("CMS_CA_CONSTRAINT", `${cert.subjectString} is used as a CA but has no basicConstraints cA:true`, tstInfo);
      const ku = certKeyUsage(cert);
      if (ku !== null && (ku & (1 << KEY_USAGE_KEY_CERT_SIGN)) === 0) {
        return fail("CMS_CA_CONSTRAINT", `${cert.subjectString} key usage does not allow keyCertSign`, tstInfo);
      }
    }
  }
  const signerCertFingerprint = await certFingerprint(signerCert);
  const rootFingerprint = await certFingerprint(root);
  const pin = opts.pinnedRootFingerprint ? opts.pinnedRootFingerprint.toLowerCase().replace(/:/g, "") : null;
  if (pin !== null && rootFingerprint !== pin) {
    return {
      verified: false, reason: "CMS_UNTRUSTED_CHAIN",
      detail: `chain root fingerprint is ${rootFingerprint}, pinned fingerprint is ${pin}`,
      tstInfo, signerCertFingerprint, rootFingerprint, chainLength: chain.length, pinned: false,
    };
  }
  return { verified: true, reason: "OK", tstInfo, signerCertFingerprint, rootFingerprint, chainLength: chain.length, pinned: pin !== null };
}
