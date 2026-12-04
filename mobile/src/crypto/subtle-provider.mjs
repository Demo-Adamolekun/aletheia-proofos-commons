// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// subtle-provider.mjs — the production crypto provider for the
// AgentCounselor mobile app (Phase One, M2). It implements the
// WebCrypto SubtleCrypto surface the shared verification core calls
// (digest / importKey / verify) over pure-JavaScript libraries, for
// runtimes that ship no WebCrypto of their own (Hermes, JavaScriptCore
// in a React Native context):
//
//   SHA-256 / SHA-384 / SHA-512 .... @noble/hashes
//   Ed25519 verify ................. @noble/curves
//   ECDSA P-256 / P-384 / P-521 .... @noble/curves (lowS: false — see below)
//   RSA RSASSA-PKCS1-v1_5 verify ... jsrsasign (verify-only)
//
// The provider is injected through the shared seam (core/subtle.js):
//
//   import { setSubtleProvider } from "../../../core/subtle.js";
//   import { createMobileSubtle } from "./subtle-provider.mjs";
//   setSubtleProvider({ subtle: createMobileSubtle() });
//
// Injecting a provider changes WHERE the cryptography executes, never
// WHAT is verified: every verification rule lives in core/, untouched.
// A provider that returned wrong results would produce failed
// verifications, not weaker ones. Conformance of this provider is
// established by the differential harness in mobile/conformance/
// against the pinned corpus and the platform WebCrypto implementation
// — see mobile/docs/crypto-provider-decision.md for the production
// RSA decision and its evidence.
//
// Semantics are WebCrypto semantics, not library defaults. The one
// place this bites: WebCrypto ECDSA verification accepts high-S
// signatures; @noble/curves rejects them by default. The TSA fixture
// valid-ecdsa token carries a high-S signature that platform WebCrypto
// accepts, so ECDSA verification here passes { lowS: false }
// (found by the M1 spike; pinned by the conformance harness).
//
// The small DER reader below extracts key material (algorithm OID,
// curve OID, RSA modulus/exponent, EC point) from SPKI structures. It
// parses public keys only; it implements no cryptographic primitive.
// All signature mathematics is library code.
//
// Verification only: this module never signs, never generates keys,
// and uses no randomness. It is replay/verification infrastructure —
// it cannot authorize anything.

import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { p256, p384, p521 } from "@noble/curves/nist.js";
import { KEYUTIL, KJUR } from "jsrsasign";

const HASHES = { "SHA-256": sha256, "SHA-384": sha384, "SHA-512": sha512 };
const CURVES = { "P-256": p256, "P-384": p384, "P-521": p521 };
const CURVE_DEFAULT_HASH = { "P-256": "SHA-256", "P-384": "SHA-384", "P-521": "SHA-512" };
const RSA_SIGN_ALG = { "SHA-256": "SHA256withRSA", "SHA-384": "SHA384withRSA", "SHA-512": "SHA512withRSA" };

const OID_ED25519 = "1.3.101.112";
const OID_RSA = "1.2.840.113549.1.1.1";
const OID_EC = "1.2.840.10045.2.1";
const CURVE_OIDS = { "1.2.840.10045.3.1.7": "P-256", "1.3.132.0.34": "P-384", "1.3.132.0.35": "P-521" };

function hashBytes(name, data) {
  const h = HASHES[name];
  if (!h) throw new Error(`MOBILE_PROVIDER_UNSUPPORTED_DIGEST: ${name}`);
  return h(new Uint8Array(data));
}

function toHex(u8) {
  let out = "";
  for (const b of u8) out += b.toString(16).padStart(2, "0");
  return out;
}

// --- minimal DER reader (SPKI public-key material extraction only) ---
function readLen(b, i) {
  let len = b[i++];
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let k = 0; k < n; k++) len = len * 256 + b[i++];
  }
  return [len, i];
}
function readTlv(b, i) {
  const tag = b[i++];
  const [len, j] = readLen(b, i);
  return { tag, start: j, end: j + len, next: j + len };
}
function decodeOid(bytes) {
  let oid = String(Math.floor(bytes[0] / 40)) + "." + String(bytes[0] % 40);
  let v = 0;
  for (let i = 1; i < bytes.length; i++) {
    v = v * 128 + (bytes[i] & 0x7f);
    if (!(bytes[i] & 0x80)) {
      oid += "." + v;
      v = 0;
    }
  }
  return oid;
}
function parseSpki(spki) {
  const b = new Uint8Array(spki);
  const outer = readTlv(b, 0); // SEQUENCE
  const algSeq = readTlv(b, outer.start); // SEQUENCE { OID, params? }
  const oidTlv = readTlv(b, algSeq.start);
  const oid = decodeOid(b.slice(oidTlv.start, oidTlv.end));
  let paramsOid = null;
  if (oidTlv.next < algSeq.end) {
    const p = readTlv(b, oidTlv.next);
    if (p.tag === 0x06) paramsOid = decodeOid(b.slice(p.start, p.end));
  }
  const bit = readTlv(b, algSeq.next); // BIT STRING
  const bitContent = b.slice(bit.start + 1, bit.end); // skip unused-bits byte
  return { oid, paramsOid, bitContent };
}
function rsaComponents(rsaPubDer) {
  const seq = readTlv(rsaPubDer, 0); // SEQUENCE { INTEGER n, INTEGER e }
  const nTlv = readTlv(rsaPubDer, seq.start);
  const eTlv = readTlv(rsaPubDer, nTlv.next);
  return { nHex: toHex(rsaPubDer.slice(nTlv.start, nTlv.end)), eHex: toHex(rsaPubDer.slice(eTlv.start, eTlv.end)) };
}

function rsaVerify(rsaPubDer, hashName, signature, data) {
  const alg = RSA_SIGN_ALG[hashName];
  if (!alg) return false;
  const { nHex, eHex } = rsaComponents(rsaPubDer);
  const key = KEYUTIL.getKey({ n: nHex, e: eHex });
  const sig = new KJUR.crypto.Signature({ alg });
  sig.init(key);
  sig.updateHex(toHex(new Uint8Array(data)));
  return sig.verify(toHex(new Uint8Array(signature)));
}

/**
 * Create the SubtleCrypto-shaped provider object the shared core
 * consumes through core/subtle.js. Keys returned by importKey are
 * opaque handles meaningful only to this provider's verify().
 */
export function createMobileSubtle() {
  return {
    async digest(algorithm, data) {
      const name = typeof algorithm === "string" ? algorithm : algorithm.name;
      const out = hashBytes(name, data);
      return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    },
    async importKey(format, keyData, algorithm, _extractable, _usages) {
      const algName = algorithm.name;
      if (format === "raw") {
        if (algName !== "Ed25519") throw new Error(`MOBILE_PROVIDER_UNSUPPORTED_RAW: ${algName}`);
        return { __mobileProvider: true, kind: "ed25519-raw", raw: new Uint8Array(keyData) };
      }
      if (format === "spki") {
        const { oid, paramsOid, bitContent } = parseSpki(keyData);
        if (oid === OID_ED25519) return { __mobileProvider: true, kind: "ed25519-raw", raw: bitContent };
        if (oid === OID_RSA) return { __mobileProvider: true, kind: "rsa", rsaPubDer: bitContent, hash: algorithm.hash };
        if (oid === OID_EC) {
          const curveName = CURVE_OIDS[paramsOid];
          if (!curveName) throw new Error(`MOBILE_PROVIDER_UNSUPPORTED_CURVE_OID: ${paramsOid}`);
          return { __mobileProvider: true, kind: "ecdsa", point: bitContent, namedCurve: algorithm.namedCurve || curveName };
        }
        throw new Error(`MOBILE_PROVIDER_UNSUPPORTED_SPKI_OID: ${oid}`);
      }
      throw new Error(`MOBILE_PROVIDER_UNSUPPORTED_FORMAT: ${format}`);
    },
    async verify(algorithm, key, signature, data) {
      if (!key?.__mobileProvider) throw new Error("MOBILE_PROVIDER_BAD_KEY");
      const name = typeof algorithm === "string" ? algorithm : algorithm.name;
      if (name === "Ed25519") {
        try {
          return ed25519.verify(new Uint8Array(signature), new Uint8Array(data), key.raw);
        } catch {
          return false;
        }
      }
      if (name === "RSASSA-PKCS1-v1_5") {
        const hashName = typeof key.hash === "string" ? key.hash : key.hash?.name;
        try {
          return rsaVerify(key.rsaPubDer, hashName, signature, data);
        } catch {
          return false;
        }
      }
      if (name === "ECDSA") {
        const curve = CURVES[key.namedCurve];
        if (!curve) return false;
        const hashName = typeof algorithm.hash === "string" ? algorithm.hash : algorithm.hash?.name;
        try {
          // WebCrypto semantics: no low-S enforcement (see header).
          if (hashName === CURVE_DEFAULT_HASH[key.namedCurve]) {
            return curve.verify(new Uint8Array(signature), new Uint8Array(data), key.point, { lowS: false });
          }
          const digest = hashBytes(hashName, data);
          return curve.verify(new Uint8Array(signature), digest, key.point, { prehash: false, lowS: false });
        } catch {
          return false;
        }
      }
      throw new Error(`MOBILE_PROVIDER_UNSUPPORTED_VERIFY: ${name}`);
    },
  };
}
