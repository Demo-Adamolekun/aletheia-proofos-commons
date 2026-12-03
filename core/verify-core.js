// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v17 — evidence package verification.
//
// Runs anywhere WebCrypto with Ed25519 is available (Node.js 22 or later; current Chrome, Firefox and Safari).
// It needs no server, no database, no private key and no network access. It needs:
//   * the evidence package (JSON), and
//   * the institution's public keys, obtained through a channel YOU trust (a published file, a
//     fingerprint printed on letterhead, …). The keyset embedded in a package is never trusted
//     unless explicitly requested, because anyone who forges a package can embed their own key.
//
// The specification this implements is docs/EVIDENCE_FORMAT.md. An independent implementation in
// Python lives in verifier/python/aletheia_verify.py.

import { canonicalize } from "./canonical.js";
import { verifyCmsTimestampToken } from "./cms.js";
import { decide } from "./gate-decision.js";
import { scanForEvidence } from "./redaction-scan.js";
import { getSubtle } from "./subtle.js";

export const PACKAGE_FORMAT = "aletheia.evidence-package/v1";
export const PACKAGE_FORMAT_V2 = "aletheia.evidence-package/v2";
export const MANIFEST_SCHEMA_V1 = "aletheia.verification-manifest/v1";
export const MANIFEST_SCHEMA_V2 = "aletheia.verification-manifest/v2";
export const REVOCATION_LIST_SCHEMA = "aletheia.key-revocation-list/v1";
export const STH_SCHEMA = "aletheia.transparency-sth/v1";
export const CHECKPOINT_SCHEMA = "aletheia.migration-checkpoint/v1";
export const CHECKPOINT_NOTE =
  "This checkpoint records the observed head of a legacy (pre-signature) event chain at migration time. " +
  "It does NOT re-sign that history and does NOT attest individual legacy events.";
export const TIMESTAMP_TOKEN_FORMAT = "aletheia.rfc3161-timestamp/v1";
export const TSA_SHA256_OID = "2.16.840.1.101.3.4.2.1";
export const SECRET_ENVELOPE_FORMAT = "aletheia.totp-secret-envelope/v1";
export const ENVELOPE_ENCRYPTION_FORMAT = "aletheia.envelope-encryption/v1";
export const TRUSTED_KEYS_FORMAT = "aletheia.trusted-keys/v1";
export const SIGNATURE_DOMAIN = "aletheia-proofos/v1/signature\n";
// F5 (v23 Phase 1): purpose-separated domains + root-signed keysets.
export const PURPOSE_DOMAINS = { release: "aletheia-proofos/v1/release\n", checkpoint: "aletheia-proofos/v1/checkpoint\n", keyset: "aletheia-proofos/v1/keyset\n" };
export const KEYSET_FORMAT = "aletheia.keyset-statement/v1";
/** @param {any} schema */
export function purposeForSchema(schema) {
  const s = String(schema ?? "");
  if (s.includes("keyset") || s.includes("revocation")) return "keyset";
  if (s.includes("transparency-sth") || s.includes("checkpoint")) return "checkpoint";
  return "release";
}
/** @param {string} publicKeyB64u */
export async function rootFingerprintFor(publicKeyB64u) { return sha256Hex(base64urlDecode(publicKeyB64u)); }
/** @param {any} stmt @param {string} [pinnedRootFingerprint] */
export async function loadKeysetStatement(stmt, pinnedRootFingerprint) {
  const problems = []; const keys = new Map();
  if (!isObj(stmt) || stmt.format !== KEYSET_FORMAT || !Array.isArray(stmt.entries) || !isObj(stmt.signature)) return { keys, problems: ["keyset statement malformed"] };
  const fp = await rootFingerprintFor(stmt.rootPublicKey);
  if (fp !== stmt.rootFingerprint) problems.push("keyset rootFingerprint does not match rootPublicKey");
  if (pinnedRootFingerprint && String(pinnedRootFingerprint).toLowerCase() !== fp.toLowerCase()) problems.push("keyset root fingerprint does not match --root-fingerprint pin");
  const payload = { schema: KEYSET_FORMAT, format: KEYSET_FORMAT, issuer: stmt.issuer, issuedAt: stmt.issuedAt, rootPublicKey: stmt.rootPublicKey, entries: stmt.entries };
  try {
    const msg = new TextEncoder().encode(PURPOSE_DOMAINS.keyset + canonicalize({ alg: "Ed25519", keyId: stmt.signature.keyId, payload, purpose: "keyset", signedAt: stmt.signature.signedAt }));
    if (!(await ed25519Verify(stmt.rootPublicKey, stmt.signature.value, msg))) problems.push("keyset statement signature does not verify under the root key");
  } catch { problems.push("keyset statement signature does not verify under the root key"); }
  for (const e of stmt.entries) {
    try { const raw = base64urlDecode(e.publicKey); const f = await sha256Hex(raw);
      if (f !== e.fingerprint || e.keyId !== `ed25519:${f.slice(0,32)}`) throw new Error("entry mismatch");
      keys.set(e.keyId, { keyId: e.keyId, alg: "Ed25519", publicKey: e.publicKey, fingerprint: e.fingerprint, status: e.status, validFrom: e.validFrom, validUntil: e.validUntil ?? null, purpose: e.purpose });
    } catch { problems.push(`keyset entry ${e && e.keyId}: fingerprint/keyId mismatch`); }
  }
  return { keys, problems };
}

// -------------------------------------------------------------------------------------
// F6 (v23 Phase 2): C2SP checkpoint notes — parsing and inclusion folding
// for the anchoring check (section 13a2 below) and the top-level parser
// the server-side checkpoint code mirrors (core/checkpoint-note.js).
// F7 (v23 Phase 3): root-signed revocation statements + three outcomes.
//
// A revocation statement is signed by the offline root under the keyset
// domain (same machinery as keyset statements, Phase 1). Its entries
// carry compromisedAfter + reason. For a signature from a revoked key
// the outcomes are: "valid" (key not revoked); "valid-before-compromise"
// — ONLY with independent proof the record existed before
// compromisedAfter (a pinned TSA token, or inclusion in a checkpoint
// from before that time), naming the proof used; "invalid" (revoked, no
// such proof). The signature's own signedAt is self-asserted and is
// NEVER proof. An entry without compromisedAfter has no time dimension
// and keeps the pre-F7 semantics: every signature is invalid.
export const REVOCATION_STATEMENT_FORMAT = "aletheia.revocation-statement/v1";
/** @param {any} stmt @param {string} [pinnedRootFingerprint] @returns {Promise<{entries: Map<string, any>, problems: string[]}>} */
export async function loadRevocationStatement(stmt, pinnedRootFingerprint) {
  const problems = []; const entries = new Map();
  if (!isObj(stmt) || stmt.format !== REVOCATION_STATEMENT_FORMAT || !Array.isArray(stmt.entries) || !isObj(stmt.signature)) return { entries, problems: ["revocation statement malformed"] };
  const fp = await rootFingerprintFor(stmt.rootPublicKey);
  if (fp !== stmt.rootFingerprint) problems.push("revocation statement rootFingerprint does not match rootPublicKey");
  if (pinnedRootFingerprint && String(pinnedRootFingerprint).toLowerCase() !== fp.toLowerCase()) problems.push("revocation statement root fingerprint does not match --root-fingerprint pin");
  const payload = { schema: REVOCATION_STATEMENT_FORMAT, format: REVOCATION_STATEMENT_FORMAT, issuer: stmt.issuer, issuedAt: stmt.issuedAt, rootPublicKey: stmt.rootPublicKey, entries: stmt.entries };
  try {
    const msg = new TextEncoder().encode(PURPOSE_DOMAINS.keyset + canonicalize({ alg: "Ed25519", keyId: stmt.signature.keyId, payload, purpose: "keyset", signedAt: stmt.signature.signedAt }));
    if (!(await ed25519Verify(stmt.rootPublicKey, stmt.signature.value, msg))) problems.push("revocation statement signature does not verify under the root key");
  } catch { problems.push("revocation statement signature does not verify under the root key"); }
  if (problems.length === 0) {
    for (const e of stmt.entries) {
      if (!isObj(e) || typeof e.keyId !== "string" || typeof e.reason !== "string" || (e.compromisedAfter !== null && typeof e.compromisedAfter !== "string")) { problems.push("revocation statement entry malformed"); continue; }
      entries.set(e.keyId, { keyId: e.keyId, compromisedAfter: e.compromisedAfter ?? null, revokedAt: e.revokedAt ?? null, reason: e.reason, source: "root-statement" });
    }
  }
  return { entries, problems };
}


/** @param {Uint8Array} bytes */
function bytesToHexTop(bytes) { return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(""); }
/** @param {Uint8Array} bytes */
function bytesToB64uTop(bytes) { let bin = ""; for (const b of bytes) bin += String.fromCharCode(b); return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
/** @param {string} t */
function stdB64DecodeTop(t) {
  if (typeof t !== "string" || t.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(t)) return null;
  try { const bin = atob(t); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i); return out; } catch { return null; }
}
/** Parse a C2SP checkpoint note (top-level twin of the anchoring parser). @param {any} note */
export function parseCheckpointNoteText(note) {
  if (typeof note !== "string" || !note.endsWith("\n")) return null;
  const sep = note.lastIndexOf("\n\n");
  if (sep < 0) return null;
  const text = note.slice(0, sep + 1);
  const lines = text.slice(0, -1).split("\n");
  if (lines.length < 3 || lines.some((l) => l.length === 0)) return null;
  if (!/^(0|[1-9][0-9]*)$/.test(/** @type {string} */ (lines[1]))) return null;
  const rootBytes = stdB64DecodeTop(/** @type {string} */ (lines[2]));
  if (!rootBytes || rootBytes.length !== 32) return null;
  const signatures = [];
  for (const line of note.slice(sep + 2, -1).split("\n")) {
    if (!line.startsWith("— ")) return null;
    const rest = line.slice(2); const sp = rest.lastIndexOf(" ");
    if (sp < 1) return null;
    const decoded = stdB64DecodeTop(rest.slice(sp + 1));
    if (!decoded || decoded.length < 5) return null;
    signatures.push({ name: rest.slice(0, sp), keyId: decoded.slice(0, 4), signature: decoded.slice(4) });
  }
  const tsLine = lines.slice(3).find((l) => l.startsWith("aletheia-timestamp "));
  return { text, origin: /** @type {string} */ (lines[0]), treeSize: Number(lines[1]), rootHash: bytesToHexTop(rootBytes), signatures, timestampIso: tsLine ? tsLine.slice("aletheia-timestamp ".length) : null };
}
/** @param {Uint8Array} leafBytes @param {number} index @param {number} treeSize @param {any} proof */
async function foldInclusionTop(leafBytes, index, treeSize, proof) {
  const leafInput = new Uint8Array(leafBytes.length + 1);
  leafInput[0] = 0x00; leafInput.set(leafBytes, 1);
  let fn = index; let sn = treeSize - 1;
  let cur = await sha256Hex(leafInput);
  if (!Array.isArray(proof) || !Number.isSafeInteger(index) || index < 0 || index >= treeSize) return null;
  for (const siblingHex of proof) {
    if (sn === 0 || typeof siblingHex !== "string" || !/^[0-9a-f]{64}$/.test(siblingHex)) return null;
    const sibling = new Uint8Array(32); for (let i = 0; i < 32; i += 1) sibling[i] = parseInt(siblingHex.slice(i * 2, i * 2 + 2), 16);
    const curBytes = new Uint8Array(32); for (let i = 0; i < 32; i += 1) curBytes[i] = parseInt(cur.slice(i * 2, i * 2 + 2), 16);
    const combined = new Uint8Array(65); combined[0] = 0x01;
    if (fn % 2 === 1 || fn === sn) { combined.set(sibling, 1); combined.set(curBytes, 33); while (fn % 2 === 0 && fn !== 0) { fn = Math.floor(fn / 2); sn = Math.floor(sn / 2); } }
    else { combined.set(curBytes, 1); combined.set(sibling, 33); }
    cur = await sha256Hex(combined);
    fn = Math.floor(fn / 2); sn = Math.floor(sn / 2);
  }
  return sn === 0 ? cur : null;
}
/**
 * Validate one independent pre-compromise proof for an envelope.
 * Returns {time, name} naming the proof, or null. A proof is never the
 * signature's own signedAt: TSA proofs require the TSA key pinned out of
 * band (proof.pinnedTsaPublicKeyB64u, supplied by the caller — the key
 * inside the token is not trusted); checkpoint proofs require the
 * checkpoint log signature to verify against a trusted checkpoint key
 * and the inclusion proof to fold to the checkpoint root.
 * @param {any} envelope @param {any} proof @param {Map<string, any>} keys
 */
export async function validateRevocationProof(envelope, proof, keys) {
  if (!isObj(proof)) return null;
  if (proof.type === "tsa") {
    const tok = proof.token; const pinned = proof.pinnedTsaPublicKeyB64u;
    if (!isObj(tok) || typeof pinned !== "string" || tok.tsaPublicKeyB64u !== pinned || tok.tokenFormat !== "aletheia-json-token/v1") return null;
    const genTime = tok.tstInfo?.genTime;
    if (typeof genTime !== "string" || Number.isNaN(Date.parse(genTime))) return null;
    if (tok.tstInfo?.messageImprint?.hashAlgorithm !== TSA_SHA256_OID) return null;
    try {
      if (tok.tstInfo?.messageImprint?.hashedMessage !== (await hashOf(envelope))) return null;
      const raw = base64urlDecode(pinned);
      if (raw.length !== 32 || tok.tsaKeyId !== `ed25519:${(await sha256Hex(raw)).slice(0, 32)}`) return null;
      const msg = new TextEncoder().encode(canonicalize(tok.tstInfo));
      if (!(await ed25519Verify(pinned, tok.signatureB64u, msg))) return null;
    } catch { return null; }
    return { time: genTime, name: `pinned RFC 3161 TSA token (genTime ${genTime})` };
  }
  if (proof.type === "checkpoint") {
    const cp = parseCheckpointNoteText(proof.checkpointNote);
    if (!cp || !cp.timestampIso || Number.isNaN(Date.parse(cp.timestampIso))) return null;
    let logOk = false;
    for (const key of keys.values()) {
      try {
        const pub = base64urlDecode(key.publicKey);
        const pre = new Uint8Array(new TextEncoder().encode(cp.origin).length + 2 + pub.length);
        const nameBytes = new TextEncoder().encode(cp.origin);
        pre.set(nameBytes, 0); pre[nameBytes.length] = 0x0a; pre[nameBytes.length + 1] = 0x01; pre.set(pub, nameBytes.length + 2);
        const idHex = (await sha256Hex(pre)).slice(0, 8);
        const line = cp.signatures.find((sg) => sg.name === cp.origin && bytesToHexTop(sg.keyId) === idHex);
        if (line && (await ed25519Verify(key.publicKey, bytesToB64uTop(line.signature), new TextEncoder().encode(cp.text)))) { logOk = true; break; }
      } catch { /* try next key */ }
    }
    if (!logOk) return null;
    try {
      if (proof.recordHash !== (await hashOf(envelope))) return null;
      const leafBytes = new TextEncoder().encode(canonicalize({ recordHash: proof.recordHash, recordId: proof.recordId, recordKind: proof.recordKind }));
      const folded = await foldInclusionTop(leafBytes, proof.leafIndex, cp.treeSize, proof.inclusionProof);
      if (folded !== cp.rootHash) return null;
    } catch { return null; }
    return { time: cp.timestampIso, name: `checkpoint inclusion (checkpoint at ${cp.timestampIso}, tree size ${cp.treeSize})` };
  }
  return null;
}
/**
 * The F7 three-outcome verdict for one envelope.
 * @param {any} envelope @param {Map<string, any>} keys
 * @param {any} entries revocation entries by keyId ({compromisedAfter, ...}) as a Map; a Set is also accepted (legacy: no time dimension)
 * @param {any[]} [proofs] independent pre-compromise proof descriptors
 * @returns {Promise<{outcome: "valid"|"valid-before-compromise"|"invalid", reason: string, proof?: string}>}
 */
export async function revocationOutcome(envelope, keys, entries, proofs = []) {
  const keyId = envelope?.signature?.keyId;
  const origKey = typeof keyId === "string" ? keys.get(keyId) : undefined;
  let cryptoKeys = keys;
  if (origKey && origKey.status === "revoked") { cryptoKeys = new Map(keys); cryptoKeys.set(keyId, { ...origKey, status: "active" }); }
  const chk = await verifyEnvelope(envelope, cryptoKeys);
  if (!chk.ok) return { outcome: "invalid", reason: chk.reason };
  const entry = entries instanceof Map ? entries.get(keyId) : (entries instanceof Set && entries.has(keyId) ? { compromisedAfter: null } : null);
  const revokedByStatus = origKey?.status === "revoked";
  if (!entry && !revokedByStatus) return { outcome: "valid", reason: "OK" };
  const compromisedAfter = entry?.compromisedAfter ?? null;
  if (!compromisedAfter) return { outcome: "invalid", reason: entry ? "KEY_REVOKED_BY_LIST" : "KEY_REVOKED" };
  for (const proof of Array.isArray(proofs) ? proofs : []) {
    const v = await validateRevocationProof(envelope, proof, keys);
    if (v && v.time < compromisedAfter) return { outcome: "valid-before-compromise", reason: "VALID_BEFORE_COMPROMISE", proof: v.name };
  }
  return { outcome: "invalid", reason: "KEY_REVOKED_NO_PRE_COMPROMISE_PROOF" };
}

// -------------------------------------------------------------------------------------
// F8 (v23 Phase 3): evidence renewal verification (RFC 4998 model).
// A renewal record is a sidecar: layers over the UNCHANGED package.
// Each layer binds the package's canonical hash, links to the previous
// layer, and carries an RFC 3161 timestamp over the layer core. The
// timestamp counts only with the TSA pinned out of band (JSON token:
// --pinned-tsa-key; CMS token: --tsa-root-fingerprint).
export const RENEWAL_RECORD_FORMAT = "aletheia.evidence-renewal-record/v1";
export const RENEWAL_LAYER_FORMAT = "aletheia.evidence-renewal/v1";
/** @param {any} layer */
function renewalLayerCore(layer) {
  return { format: layer.format, kind: layer.kind, renewedAt: layer.renewedAt, originalPackageHash: layer.originalPackageHash, originalCanonicalHash: layer.originalCanonicalHash, previousRenewalHash: layer.previousRenewalHash ?? null, newCanonicalHash: layer.newCanonicalHash ?? null };
}
/** @param {string} alg @param {string} text */
async function hashTextWithAlg(alg, text) {
  return toHex(await globalThis.crypto.subtle.digest(alg, new TextEncoder().encode(text)));
}
/**
 * @param {any} pkg parsed package JSON
 * @param {any} record renewal record ({format, originalPackageHash, layers})
 * @param {{pinnedTsaPublicKeys?: string[], tsaRootFingerprint?: string}} [options]
 * @returns {Promise<{ok: boolean, checks: {ok: boolean, message: string}[]}>}
 */
export async function verifyRenewal(pkg, record, options = {}) {
  /** @type {{ok: boolean, message: string}[]} */
  const checks = [];
  /** @param {boolean} ok @param {string} message */
  const push = (ok, message) => checks.push({ ok, message });
  if (!isObj(record) || record.format !== RENEWAL_RECORD_FORMAT || !Array.isArray(record.layers) || record.layers.length === 0) {
    return { ok: false, checks: [{ ok: false, message: "renewal record is malformed" }] };
  }
  const canonicalHash = await hashOf(pkg);
  let prevCoreHash = null;
  for (let i = 0; i < record.layers.length; i += 1) {
    const layer = record.layers[i];
    const label = `renewal layer ${i + 1}`;
    if (!isObj(layer) || layer.format !== RENEWAL_LAYER_FORMAT || (layer.kind !== "timestamp-renewal" && layer.kind !== "hash-tree-renewal")) { push(false, `${label} is malformed`); continue; }
    if (layer.originalCanonicalHash?.alg !== "SHA-256" || layer.originalCanonicalHash?.value !== canonicalHash) push(false, `${label} does not bind this package (canonical hash mismatch — the package was altered after renewal)`);
    if (layer.originalPackageHash?.value !== record.originalPackageHash?.value || layer.originalPackageHash?.alg !== "SHA-256") push(false, `${label} original package hash does not match the renewal record`);
    const expectedPrev = i === 0 ? null : prevCoreHash;
    if ((layer.previousRenewalHash?.value ?? null) !== expectedPrev) push(false, `${label} does not link to the previous renewal layer (chain broken)`);
    if (layer.kind === "hash-tree-renewal") {
      const alg = layer.newCanonicalHash?.alg;
      if (alg !== "SHA-384" && alg !== "SHA-512") push(false, `${label} hash-tree renewal names no new hash algorithm`);
      else if ((await hashTextWithAlg(alg, canonicalize(pkg))) !== layer.newCanonicalHash.value) push(false, `${label} hash-tree renewal hash does not match the package under ${alg}`);
    } else if (layer.newCanonicalHash !== null && layer.newCanonicalHash !== undefined) {
      push(false, `${label} is a timestamp renewal but carries a re-hash (that is a hash-tree renewal)`);
    }
    const coreHash = await hashOf(renewalLayerCore(layer));
    prevCoreHash = coreHash;
    const tok = layer.timestamp;
    if (!isObj(tok)) { push(false, `${label} carries no timestamp (${layer.timestampUnavailableReason ?? "no reason recorded"}) — an untimestamped renewal proves nothing`); continue; }
    if (tok.tokenFormat === "aletheia-cms-token/v1" && typeof tok.tokenDerB64u === "string") {
      const pin = typeof options.tsaRootFingerprint === "string" && options.tsaRootFingerprint.length > 0 ? options.tsaRootFingerprint : null;
      if (pin === null) { push(false, `${label} CMS timestamp is not pinned out of band (--tsa-root-fingerprint required)`); continue; }
      try {
        const cmsRes = await verifyCmsTimestampToken(base64urlDecode(tok.tokenDerB64u), coreHash, { pinnedRootFingerprint: pin });
        if (!cmsRes.verified) push(false, `${label} CMS timestamp failed verification: ${cmsRes.reason}`);
      } catch (e) { push(false, `${label} CMS timestamp verification could not run: ${e instanceof Error ? e.message : String(e)}`); }
    } else if (tok.tokenFormat === "aletheia-json-token/v1") {
      const pinnedKeys = Array.isArray(options.pinnedTsaPublicKeys) ? options.pinnedTsaPublicKeys : [];
      if (!pinnedKeys.includes(tok.tsaPublicKeyB64u)) { push(false, `${label} timestamp TSA key is not pinned out of band (--pinned-tsa-key required)`); continue; }
      if (tok.tstInfo?.messageImprint?.hashedMessage !== coreHash) { push(false, `${label} timestamp imprint does not match the renewal layer hash`); continue; }
      if (Number.isNaN(Date.parse(tok.tstInfo?.genTime))) { push(false, `${label} timestamp genTime does not parse`); continue; }
      try {
        const raw = base64urlDecode(tok.tsaPublicKeyB64u);
        if (raw.length !== 32 || tok.tsaKeyId !== `ed25519:${(await sha256Hex(raw)).slice(0, 32)}`) push(false, `${label} timestamp tsaKeyId does not match its TSA public key`);
        else if (!(await ed25519Verify(tok.tsaPublicKeyB64u, tok.signatureB64u, new TextEncoder().encode(canonicalize(tok.tstInfo))))) push(false, `${label} timestamp signature does not verify against the pinned TSA key`);
      } catch { push(false, `${label} timestamp signature could not be verified`); }
    } else {
      push(false, `${label} timestamp token has an unknown format`);
    }
  }
  if (checks.length === 0) push(true, `renewal record verified (${record.layers.length} layer(s)) over the unchanged package`);
  return { ok: checks.every((c) => c.ok), checks };
}

/** The package's top-level members, exactly (v1). */

/** The package's top-level members, exactly (v1). */
export const PACKAGE_MEMBERS = Object.freeze(["format", "notice", "manifest", "records", "contents", "embeddedKeyset"]);
/** v2 adds eight optional top-level members; all other members are still forbidden. */
export const PACKAGE_MEMBERS_V2 = Object.freeze([
  ...PACKAGE_MEMBERS,
  "transparencyLog",
  "timestamp",
  "timestampUnavailableReason",
  "revocationList",
  "systemChain",
  "migrationCheckpoint",
  "saltedCommitments",
  "envelopeEncryption",
  "anchoring", "purgedContents",
]);
/** The only permitted values of the unsigned `notice` member (it must agree with manifest.isSyntheticData). */
export const PACKAGE_NOTICES = Object.freeze({
  real: "Verify with a trusted copy of the institution's public keys, not the embedded keyset.",
  synthetic: "SYNTHETIC DEMONSTRATION DATA. Verify with a trusted copy of the institution's public keys, not the embedded keyset.",
});
/** Printed with every result by the command-line verifiers (docs/CRYPTOGRAPHY.md §6). */
export const RESULT_LIMITS =
  "A valid result means: these records were signed by the trusted key(s), have not been altered since, are internally consistent, " +
  "and each recorded decision follows deterministically from its recorded inputs. It does not mean the underlying facts are true " +
  "or that every event was recorded (docs/CRYPTOGRAPHY.md section 6).";

/** Thrown by parseEvidenceJson for input that is not strict JSON in the sense of docs/EVIDENCE_FORMAT.md §2. */
export class EvidenceJsonError extends Error {}

/** Deepest nesting accepted (real packages nest about 10 levels). */
export const MAX_JSON_DEPTH = 200;

/**
 * Decode a file's bytes as UTF-8, refusing invalid sequences instead of replacing them (a lenient decoder
 * would let two verifiers read different text from the same bytes). A byte-order mark is kept, so it is
 * then refused by parseEvidenceJson, as by the Python verifier.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeEvidenceBytes(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new EvidenceJsonError("the file is not valid UTF-8");
  }
}

/**
 * Parse JSON text as JSON.parse does, but refuse what canonical JSON forbids and what different
 * parsers read differently: duplicate member names (one parser keeps the first value, another the
 * last), numbers that are not integers (fractions, exponents), integers beyond 2^53 - 1, negative
 * zero, and nesting deeper than MAX_JSON_DEPTH. The Python verifier applies the same rules.
 * @param {string} text
 * @returns {unknown}
 */
export function parseEvidenceJson(text) {
  let i = 0;
  /** @param {string} message @returns {never} */
  const fail = (message) => {
    throw new EvidenceJsonError(`${message} (at character ${i})`);
  };
  const ws = () => {
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) i += 1;
      else break;
    }
  };
  const NUMBER = /-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/y;
  const string = () => {
    const start = i;
    i += 1;
    for (;;) {
      if (i >= text.length) fail("unterminated string");
      const c = text.charCodeAt(i);
      if (c === 0x22) break;
      if (c < 0x20) fail("control character in a string");
      i += c === 0x5c ? 2 : 1;
    }
    i += 1;
    return /** @type {string} */ (JSON.parse(text.slice(start, i))); // exact JSON string decoding
  };
  /** @param {number} depth @returns {unknown} */
  const value = (depth) => {
    if (depth > MAX_JSON_DEPTH) fail("nesting is too deep");
    ws();
    const c = text[i];
    if (c === "{") {
      i += 1;
      /** @type {Record<string, unknown>} */
      const obj = {};
      const seen = new Set();
      ws();
      if (text[i] === "}") {
        i += 1;
        return obj;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') fail("expected a member name");
        const key = string();
        if (seen.has(key)) fail(`duplicate member name ${JSON.stringify(key)}`);
        seen.add(key);
        ws();
        if (text[i] !== ":") fail("expected ':'");
        i += 1;
        // defineProperty, like JSON.parse, so that a member named "__proto__" stays an ordinary member.
        Object.defineProperty(obj, key, { value: value(depth + 1), enumerable: true, writable: true, configurable: true });
        ws();
        if (text[i] === ",") i += 1;
        else if (text[i] === "}") {
          i += 1;
          return obj;
        } else fail("expected ',' or '}'");
      }
    }
    if (c === "[") {
      i += 1;
      /** @type {unknown[]} */
      const arr = [];
      ws();
      if (text[i] === "]") {
        i += 1;
        return arr;
      }
      for (;;) {
        arr.push(value(depth + 1));
        ws();
        if (text[i] === ",") i += 1;
        else if (text[i] === "]") {
          i += 1;
          return arr;
        } else fail("expected ',' or ']'");
      }
    }
    if (c === '"') return string();
    if (text.startsWith("true", i)) return (i += 4), true;
    if (text.startsWith("false", i)) return (i += 5), false;
    if (text.startsWith("null", i)) return (i += 4), null;
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(text);
    if (!m) fail("unexpected character");
    if (m[1] !== undefined || m[2] !== undefined) fail(`only integers are allowed, found ${m[0]}`);
    if (m[0] === "-0") fail("negative zero is not allowed");
    const n = Number(m[0]);
    if (!Number.isSafeInteger(n)) fail(`integer out of range: ${m[0]}`);
    i += m[0].length;
    return n;
  };
  const result = value(0);
  ws();
  if (i !== text.length) fail("unexpected content after the JSON value");
  return result;
}

const RECORD_COLLECTIONS = [
  "matterCreation",
  "recommendations",
  "actionRevisions",
  "approvals",
  "approvalRevocations",
  "consents",
  "consentRevocations",
  "redactionReviews",
  "policyVersions",
];
const ENVELOPE_COLLECTIONS = ["evaluations", "exportReceipts", "replayVerifications", "ledgerRecords"];
const ALL_COLLECTIONS = [...RECORD_COLLECTIONS, ...ENVELOPE_COLLECTIONS, "events"];

/** Event type that must attest each kind of record in the matter's hash chain. */
const ATTESTATION_TYPES = {
  matterCreation: ["matter.created"],
  recommendations: ["recommendation.recorded"],
  actionRevisions: ["action.created", "action.revised", "action.withdrawn"],
  approvals: ["approval.recorded"],
  approvalRevocations: ["approval.revoked"],
  consents: ["consent.recorded"],
  consentRevocations: ["consent.revoked"],
  redactionReviews: ["redaction_review.recorded"],
  evaluations: ["gate.evaluated"],
  exportReceipts: ["receipt.issued"],
  replayVerifications: ["replay.recorded"],
  ledgerRecords: ["matter.finalized"],
};

// ------------------------------------------------------------------------------------- encoding

/** @param {ArrayBuffer | Uint8Array} buf */
function toHex(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

/**
 * @param {string} s
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function base64urlDecode(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("invalid base64url");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** @param {string | Uint8Array<ArrayBuffer>} data */
export async function sha256Hex(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return toHex(await getSubtle().digest("SHA-256", bytes));
}

/** @param {unknown} value */
const hashOf = (value) => sha256Hex(canonicalize(value));

/**
 * @param {string} publicKeyB64u raw 32-byte Ed25519 public key, base64url
 * @param {string} signatureB64u
 * @param {Uint8Array<ArrayBuffer>} message
 */
async function ed25519Verify(publicKeyB64u, signatureB64u, message) {
  const raw = base64urlDecode(publicKeyB64u);
  const sig = base64urlDecode(signatureB64u);
  if (raw.length !== 32 || sig.length !== 64) return false;
  const subtle = getSubtle();
  const key = await subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
  return subtle.verify({ name: "Ed25519" }, key, sig, message);
}

// ------------------------------------------------------------------------------------- report

/**
 * @typedef {{id: string, ok: boolean, severity: "error"|"warning"|"info", message: string}} CheckResult
 */

class Report {
  constructor() {
    /** @type {CheckResult[]} */
    this.checks = [];
  }
  /** @param {string} id @param {string} message */
  pass(id, message) {
    this.checks.push({ id, ok: true, severity: "info", message });
  }
  /** @param {string} id @param {string} message */
  error(id, message) {
    this.checks.push({ id, ok: false, severity: "error", message });
  }
  /** @param {string} id @param {string} message */
  warn(id, message) {
    this.checks.push({ id, ok: true, severity: "warning", message });
  }
  get errors() {
    return this.checks.filter((c) => c.severity === "error");
  }
}

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * @param {string} collection
 * @param {Record<string, any>} item
 */
function itemId(collection, item) {
  if (collection === "events") return String(item.eventId);
  const p = item.payload ?? {};
  // Each signed record type has its own identifier field (a replay's evaluationId names the replayed
  // evaluation, not the replay, so it must not be used as the replay's identifier).
  if (collection === "evaluations") return String(p.evaluationId);
  if (collection === "exportReceipts") return String(p.receiptId);
  if (collection === "replayVerifications") return String(p.replayId);
  if (collection === "ledgerRecords") return String(p.ledgerRecordId);
  if (collection === "policyVersions") return `${item.policyId}@${item.version}`;
  if (collection === "actionRevisions") return `${item.actionId}#${item.revision}`;
  return String(item.id);
}

// ------------------------------------------------------------------------------------- keys

/**
 * Validate a trusted keyset and check every key ID is derived from its key.
 * @param {any} keyset
 * @returns {Promise<{keys: Map<string, any>, problems: string[]}>}
 */
export async function loadTrustedKeys(keyset) {
  const problems = [];
  const keys = new Map();
  if (!isObj(keyset) || keyset.format !== TRUSTED_KEYS_FORMAT || !Array.isArray(keyset.keys)) {
    return { keys, problems: [`trusted keys file must have format "${TRUSTED_KEYS_FORMAT}"`] };
  }
  for (const k of keyset.keys) {
    try {
      const raw = base64urlDecode(k.publicKey);
      const fingerprint = await sha256Hex(raw);
      if (raw.length !== 32 || k.alg !== "Ed25519") throw new Error("not an Ed25519 public key");
      if (fingerprint !== k.fingerprint) throw new Error("fingerprint does not match public key");
      if (k.keyId !== `ed25519:${fingerprint.slice(0, 32)}`) throw new Error("key ID is not derived from the public key");
      keys.set(k.keyId, k);
    } catch (e) {
      problems.push(`key ${k && k.keyId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { keys, problems };
}

/**
 * Verify one signed envelope against trusted keys.
 * @param {any} envelope
 * @param {Map<string, any>} keys
 * @param {Set<string> | {entries: Map<string, any>, proofsByHash?: Map<string, any[]>, outcomes?: any[]}} [revokedKeyIds] key IDs revoked by a verified revocation list, or an F7 revocation context
 * @returns {Promise<{ok: boolean, reason: string}>}
 */
export async function verifyEnvelope(envelope, keys, revokedKeyIds) {
  if (!isObj(envelope) || !isObj(envelope.payload) || !isObj(envelope.signature)) return { ok: false, reason: "MALFORMED_ENVELOPE" };
  const sig = envelope.signature;
  if (sig.alg !== "Ed25519") return { ok: false, reason: "UNSUPPORTED_ALGORITHM" };
  const key = keys.get(sig.keyId);
  if (!key) return { ok: false, reason: "UNTRUSTED_OR_UNKNOWN_KEY" };
  const expectedPurpose = purposeForSchema(envelope.payload && envelope.payload.schema);
  if (sig.purpose && sig.purpose !== expectedPurpose) return { ok: false, reason: "KEY_PURPOSE_VIOLATION" };
  if (key.purpose && key.purpose !== expectedPurpose) return { ok: false, reason: "KEY_PURPOSE_VIOLATION" };
  if (key.status === "revoked") return { ok: false, reason: "KEY_REVOKED" };
  // F7: a revocation CONTEXT ({entries: Map, proofsByHash, outcomes})
  // replaces the flat revoked set: the three-outcome verdict applies.
  if (revokedKeyIds && typeof revokedKeyIds === "object" && !(revokedKeyIds instanceof Set) && revokedKeyIds.entries instanceof Map) {
    const ctx = revokedKeyIds;
    let proofs = [];
    if (ctx.proofsByHash) { try { proofs = ctx.proofsByHash.get(await hashOf(envelope)) ?? []; } catch { proofs = []; } }
    const res = await revocationOutcome(envelope, keys, ctx.entries, proofs);
    if (Array.isArray(ctx.outcomes)) ctx.outcomes.push({ keyId: sig.keyId, outcome: res.outcome, reason: res.reason, ...(res.proof ? { proof: res.proof } : {}) });
    return { ok: res.outcome !== "invalid", reason: res.reason };
  }
  if (revokedKeyIds instanceof Set && revokedKeyIds.has(sig.keyId)) return { ok: false, reason: "KEY_REVOKED_BY_LIST" };
  if (typeof sig.signedAt !== "string" || sig.signedAt < key.validFrom || (key.validUntil !== null && sig.signedAt > key.validUntil)) {
    return { ok: false, reason: "SIGNED_OUTSIDE_KEY_VALIDITY" };
  }
  let message;
  try {
    message = sig.purpose
      ? new TextEncoder().encode((/** @type {any} */ (PURPOSE_DOMAINS))[sig.purpose] + canonicalize({ alg: sig.alg, keyId: sig.keyId, payload: envelope.payload, purpose: sig.purpose, signedAt: sig.signedAt }))
      : new TextEncoder().encode(SIGNATURE_DOMAIN + canonicalize({ alg: sig.alg, keyId: sig.keyId, payload: envelope.payload, signedAt: sig.signedAt }));
  } catch {
    return { ok: false, reason: "NOT_CANONICALIZABLE" };
  }
  try {
    return (await ed25519Verify(key.publicKey, sig.value, message)) ? { ok: true, reason: "OK" } : { ok: false, reason: "BAD_SIGNATURE" };
  } catch {
    return { ok: false, reason: "BAD_SIGNATURE" };
  }
}

// ------------------------------------------------------------------------------------- chain

/** @param {any} e */
async function eventHash(e) {
  // F9: a missing field canonicalizes as null (the Python verifier's
  // behaviour) so a malformed event fails its hash check instead of
  // aborting the whole verification with an exception.
  return hashOf({
    scope: e.scope ?? null,
    seq: e.seq ?? null,
    eventId: e.eventId ?? null,
    type: e.type ?? null,
    occurredAt: e.occurredAt ?? null,
    actor: e.actor ?? null,
    payloadHash: e.payloadHash ?? null,
    subjectHash: e.subjectHash ?? null,
    prevHash: e.prevHash ?? null,
  });
}

// ------------------------------------------------------------------------------------- main

/**
 * Verify an evidence package.
 * @param {any} pkg parsed package JSON
 * @param {{trustedKeys?: any, fingerprints?: string[], allowEmbeddedKeys?: boolean, replay?: boolean, revocationList?: any, tsaRootFingerprint?: string, keysetStatement?: any, rootFingerprint?: string, witnessVkeys?: string[], publishedCheckpointNote?: string, revocationStatement?: any, pinnedTsaPublicKeys?: string[], renewals?: any[], failClosed?: boolean, profile?: string, maxRevocationAgeDays?: number, nowMs?: number}} options
 */
export async function verifyPackage(pkg, options = {}) {
  const r = new Report();
  const summary = {};
  try {
    await run(pkg, options, r, summary);
  } catch (e) {
    r.error("verifier.exception", `verification could not complete: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Fail-closed mode (v23, Plan-to-10 task 17): every warning is a trust
  // gap the default mode tolerates for legacy packages — an unbound or
  // missing revocation list, an unpinned or self-asserted timestamp
  // authority, a missing transparency-log entry or system chain, trust
  // taken from the package itself. In fail-closed mode each such warning
  // is re-issued as an error, so the verdict is INVALID and the claim is
  // unverified. The run itself is identical: no check is added, removed
  // or loosened — only the severity of warnings changes. The single
  // exception is the "synthetic" notice: it classifies the package's
  // contents (demonstration data), it is not a verification gap, and it
  // stays a warning in both modes (the summary still reports
  // isSyntheticData). The Python verifier implements the identical rule.
  if (options.failClosed) {
    for (const c of r.checks) {
      if (c.severity === "warning" && c.id !== "synthetic") {
        c.severity = "error";
        c.ok = false;
      }
    }
  }
  // F9 (v23 Phase 4): verifier profiles. strict = root pin + fresh root-signed
  // revocation statement + outside anchor, PASS/FAIL only (no warning state:
  // every warning is promoted to an error). standard = current behaviour.
  // legacy = v1/v2 packages keep verifying, warnings name what they lack.
  const profile = ["strict", "standard", "legacy"].includes(/** @type {any} */ (options).profile) ? /** @type {any} */ (options).profile : "standard";
  (/** @type {any} */ (summary)).profile = profile;
  if (profile === "strict") {
    if ((/** @type {any} */ (summary)).trust !== "root-keyset") r.error("profile.strict", "strict profile requires a root pin: supply --root-fingerprint with a root-signed --keyset statement");
    const anch = isObj(pkg) ? pkg.anchoring : null;
    if (!isObj(anch) || typeof anch.checkpointNote !== "string" || !anch.checkpointNote) r.error("profile.strict", "strict profile requires an outside anchor: the package has no anchoring checkpoint note");
    const stmt = /** @type {any} */ (options).revocationStatement;
    if (!isObj(stmt)) r.error("profile.strict", "strict profile requires a root-signed revocation statement (--revocation-statement)");
    else {
      const issued = Date.parse(stmt.issuedAt ?? stmt.signature?.signedAt ?? "");
      const nowMs = Number.isFinite(/** @type {any} */ (options).nowMs) ? /** @type {any} */ (options).nowMs : Date.now();
      const maxAgeDays = Number.isFinite(/** @type {any} */ (options).maxRevocationAgeDays) ? /** @type {any} */ (options).maxRevocationAgeDays : 30;
      if (!Number.isFinite(issued) || nowMs - issued > maxAgeDays * 86400000 || issued > nowMs + 300000) r.error("profile.strict", `strict profile requires a revocation statement no older than ${maxAgeDays} day(s)`);
    }
    // The synthetic-data disclosure is a statement about the data, not a
    // verification weakness: in strict it is a pass-level notice, so the
    // strict result still has NO warning state.
    for (const c of r.checks) if (c.id === "synthetic" && c.severity === "warning") c.severity = "info";
    for (const c of r.checks) if (c.severity === "warning") { c.severity = "error"; c.ok = false; }
  }
  const errors = r.errors;
  // Invariant F (v22): the report says exactly which claims were verified
  // vs unverified. A passed check (severity "info") is a verified claim;
  // a failed check is an unverified claim; warnings are listed separately
  // — a warned claim is NOT verified. Additive fields only: existing
  // consumers read .checks / .valid.
  const claimIds = (/** @type {(c: any) => boolean} */ predicate) => [...new Set(r.checks.filter(predicate).map((c) => c.id))];
  const validNow = errors.length === 0;
  const warnCount = r.checks.filter((c) => c.severity === "warning").length;
  const verdict = validNow ? (profile === "legacy" && warnCount > 0 ? "PASS WITH WARNINGS" : "PASS") : "FAIL";
  const trustNow = /** @type {any} */ (summary).trust ?? "none";
  const oneLineVerdict = `VERDICT: ${verdict} — profile=${profile}, ${errors.length} error(s), ${warnCount} warning(s), trust=${trustNow}.`;
  const failLines = r.checks.filter((c) => !c.ok).map((c) => `  - FAILED: ${c.id}: ${c.message}`);
  const warnLines = r.checks.filter((c) => c.severity === "warning").map((c) => `  - WARNING: ${c.id}: ${c.message}`);
  const plainReport = [
    validNow ? "This evidence package passed verification." : "This evidence package FAILED verification and must not be relied on.",
    `Profile used: ${profile}. Trust basis: ${trustNow}. Checks passed: ${r.checks.filter((c) => c.ok).length}; failed: ${failLines.length}; warnings: ${warnCount}.`,
    ...(failLines.length ? ["What failed:", ...failLines] : []),
    ...(warnLines.length ? ["What is missing or weaker than ideal (warnings):", ...warnLines] : []),
    profile === "legacy" ? "Legacy profile note: this is an older-format package. Warnings above name exactly what it lacks compared with the current format." : "",
  ].filter(Boolean).join("\n");
  return {
    valid: validNow,
    failClosed: !!options.failClosed,
    trust: trustNow,
    profile,
    verdict,
    oneLineVerdict,
    plainReport,
    summary,
    checks: r.checks,
    errorCount: errors.length,
    warningCount: warnCount,
    verifiedClaims: claimIds((c) => c.ok && c.severity === "info"),
    unverifiedClaims: claimIds((c) => !c.ok),
    warningClaims: claimIds((c) => c.severity === "warning"),
  };
}

/**
 * @param {any} pkg
 * @param {{trustedKeys?: any, fingerprints?: string[], allowEmbeddedKeys?: boolean, replay?: boolean, revocationList?: any, tsaRootFingerprint?: string, keysetStatement?: any, rootFingerprint?: string, witnessVkeys?: string[], publishedCheckpointNote?: string, revocationStatement?: any, pinnedTsaPublicKeys?: string[], renewals?: any[], profile?: string, maxRevocationAgeDays?: number, nowMs?: number}} options
 * @param {Report} r
 * @param {Record<string, any>} summary
 */
async function run(pkg, options, r, summary) {
  // 1. Structure ------------------------------------------------------------------------------
  const isV2 = pkg.format === PACKAGE_FORMAT_V2;
  const allowedMembers = isV2 ? PACKAGE_MEMBERS_V2 : PACKAGE_MEMBERS;
  if (!isObj(pkg) || (pkg.format !== PACKAGE_FORMAT && pkg.format !== PACKAGE_FORMAT_V2) || !isObj(pkg.manifest) || !isObj(pkg.records) || !isObj(pkg.contents)) {
    r.error("format", `not an ${PACKAGE_FORMAT} or ${PACKAGE_FORMAT_V2} document`);
    return;
  }
  const extra = Object.keys(pkg).filter((k) => !allowedMembers.includes(k));
  if (extra.length > 0) {
    r.error("format", `unexpected top-level member(s): ${extra.join(", ")}`);
    return;
  }
  r.pass("format", pkg.format);
  if (isV2) summary.formatVersion = 2;
  const records = pkg.records;
  for (const c of ALL_COLLECTIONS) {
    if (!Array.isArray(records[c])) {
      r.error("format.collections", `records.${c} is missing`);
      return;
    }
  }
  for (const c of Object.keys(records)) if (!ALL_COLLECTIONS.includes(c)) r.error("format.collections", `unexpected collection records.${c}`);

  // 2. Trust anchors ---------------------------------------------------------------------------
  let keyset = options.trustedKeys;
  if (options.fingerprints && options.fingerprints.length > 0 && keyset) {
    r.error("trust", "Use either a trusted-keys file or fingerprints, not both.");
    return;
  }
  if (options.keysetStatement || (options.rootFingerprint && !options.revocationStatement)) {
    summary.trust = "root-keyset";
  } else if (options.fingerprints && options.fingerprints.length > 0) {
    const pinned = new Set(options.fingerprints.map((f) => f.toLowerCase()));
    keyset = { ...pkg.embeddedKeyset, keys: (pkg.embeddedKeyset?.keys ?? []).filter((/** @type {any} */ k) => pinned.has(String(k.fingerprint).toLowerCase())) };
    summary.trust = "pinned-fingerprints";
    r.warn(
      "trust",
      "A fingerprint establishes which key signed, not whether the institution later revoked it: the key's status comes from the package itself. Use the institution's current trusted-keys file to check revocation.",
    );
  } else if (keyset) {
    summary.trust = "trusted-keys-file";
  } else if (options.allowEmbeddedKeys) {
    keyset = pkg.embeddedKeyset;
    summary.trust = "embedded-keys-UNTRUSTED";
    r.warn("trust", "Using the keyset embedded in the package. This proves internal consistency only: anyone who forged the package could embed their own key. Supply trusted keys to establish authenticity.");
  } else {
    r.error("trust", "No trusted keys supplied. Provide the institution's published trusted-keys file or a key fingerprint.");
    return;
  }
  let keys;
  if (options.keysetStatement || (options.rootFingerprint && !options.revocationStatement)) {
    if (!options.keysetStatement) { r.error("trust.keyset", "a --root-fingerprint pin requires a root-signed keyset statement (--keyset)"); return; }
    // WP2.9: mirror of the rule above — a keyset statement without the
    // out-of-band root pin is self-asserted trust and must not verify.
    if (!options.rootFingerprint) { r.error("trust.keyset", "a --keyset statement requires a --root-fingerprint pin (--root-fingerprint)"); return; }
    const ks = await loadKeysetStatement(options.keysetStatement, options.rootFingerprint);
    for (const p of ks.problems) r.error("trust.keyset", p);
    if (ks.problems.length > 0) return;
    r.pass("trust.keyset", `root-signed keyset accepted (root ${String(options.keysetStatement.rootFingerprint).slice(0, 16)}…)`);
    keys = ks.keys;
    if (keys.size === 0) { r.error("trust.keys", "no usable root-certified keys"); return; }
    r.pass("trust.keys", `${keys.size} root-certified key(s) loaded`);
  } else {
    const loaded = await loadTrustedKeys(keyset);
    keys = loaded.keys;
    for (const p of loaded.problems) r.error("trust.keys", p);
    if (keys.size === 0) { r.error("trust.keys", "no usable trusted keys"); return; }
    r.pass("trust.keys", `${keys.size} trusted key(s) loaded`);
  }

  // 2b. Signed key revocation list (v22, D1). A v2 package embeds one and
  // the manifest commits to it via `revocationListHash` — SHA-256 of the
  // canonical JSON of the embedded list, including its signature. An
  // externally supplied list (options.revocationList, e.g. the operator's
  // current list) is UNIONED with the embedded list: it never replaces it,
  // so a stale empty external list cannot downgrade an embedded list that
  // revokes a key. Each list's own signature must verify against a trusted
  // key; a bad list is an error, never a silent downgrade. Binding rules:
  //   * embedded list + manifest revocationListHash: the digest of the
  //     embedded list must equal it, else "revocation.binding" — a swapped
  //     (stale or tampered) list is rejected, not applied.
  //   * embedded list + NO revocationListHash on a v2 manifest: the list is
  //     unbound — a warning, and the list is still applied after its
  //     signature verifies. v21 exports never wrote revocationListHash, so
  //     erroring here would make every v21 v2 export unverifiable; the
  //     residual is exactly the pre-v22 behaviour for legacy packages
  //     (a swapped list cannot be detected — re-export to bind it), and
  //     the warning says so. (v1 manifests have no such field by design.)
  //   * no list at all: a warning, not an error — revocation cannot be
  //     checked, and the report says so. Revocation applies to every
  //     signature the key ever made, including ones dated before revocation.
  // F7: revocation is a context of ENTRIES (with compromisedAfter where
  // the statement carries it), not a flat set. v1-list entries without
  // compromisedAfter keep the legacy semantics via the same machinery.
  /** @type {Map<string, any>} */
  const revocationEntries = new Map();
  const revocationContext = { entries: revocationEntries, proofsByHash: new Map(), outcomes: /** @type {any[]} */ ([]) };
  summary.revocationOutcomes = revocationContext.outcomes;
  const revokedKeyIds = revocationContext;
  /** @type {{ source: string, issuedAt: string, entries: number }[]} */
  const revocationListsApplied = [];
  const applyRevocationList = async (/** @type {any} */ list, /** @type {string} */ source) => {
    if (!isObj(list) || list.format !== REVOCATION_LIST_SCHEMA || !Array.isArray(list.entries)) {
      r.error("revocation", `${source} revocation list is malformed`);
      return;
    }
    const listEnvelope = {
      payload: { schema: REVOCATION_LIST_SCHEMA, format: list.format, issuer: list.issuer, issuedAt: list.issuedAt, entries: list.entries },
      signature: list.signature,
    };
    const listCheck = await verifyEnvelope(listEnvelope, keys);
    if (!listCheck.ok) {
      r.error("revocation", `${source} revocation list signature invalid: ${listCheck.reason}`);
      return;
    }
    for (const e of list.entries) revocationEntries.set(String(e.keyId), { keyId: String(e.keyId), compromisedAfter: e.compromisedAfter ?? null, revokedAt: e.revokedAt ?? null, reason: e.reason ?? null, source });
    revocationListsApplied.push({ source, issuedAt: list.issuedAt, entries: list.entries.length });
    r.pass("revocation", `${source} revocation list verified (${list.entries.length} entr${list.entries.length === 1 ? "y" : "ies"}, issued ${list.issuedAt})`);
  };
  const embeddedList = pkg.revocationList ?? null;
  const externalList = options.revocationList ?? null;
  if (embeddedList !== null && embeddedList !== undefined) {
    const boundHash = pkg.manifest?.payload?.revocationListHash;
    if (isV2) {
      if (typeof boundHash !== "string" || boundHash.length === 0) {
        r.warn("revocation", "v2 manifest does not commit to its embedded revocation list (revocationListHash missing) — the list is unbound: it was verified by signature, but a swapped list cannot be detected; re-export to bind it");
        await applyRevocationList(embeddedList, "embedded");
      } else if ((await hashOf(embeddedList)) !== boundHash) {
        r.error("revocation.binding", "embedded revocation list does not match the manifest's revocationListHash — the list was swapped or tampered with");
      } else {
        await applyRevocationList(embeddedList, "embedded");
      }
    } else {
      await applyRevocationList(embeddedList, "embedded");
    }
  }
  if (externalList !== null && externalList !== undefined) {
    await applyRevocationList(externalList, "external");
  }
  // F7: root-signed revocation statement (options.revocationStatement,
  // CLI --revocation-statement). Its signature must verify under the
  // root key, pinned by --root-fingerprint when supplied; a bad
  // statement is an error, never a silent downgrade.
  if (options.revocationStatement !== null && options.revocationStatement !== undefined) {
    const loaded = await loadRevocationStatement(options.revocationStatement, options.rootFingerprint);
    for (const p of loaded.problems) r.error("revocation.statement", p);
    if (loaded.problems.length === 0) {
      for (const [kid, entry] of loaded.entries) revocationEntries.set(kid, entry);
      revocationListsApplied.push({ source: "root-statement", issuedAt: options.revocationStatement.issuedAt, entries: loaded.entries.size });
      r.pass("revocation", `root-signed revocation statement verified (${loaded.entries.size} entr${loaded.entries.size === 1 ? "y" : "ies"}, issued ${options.revocationStatement.issuedAt})`);
    }
  }
  if (revocationListsApplied.length === 0 && r.errors.length === 0) {
    r.warn("revocation", "no revocation list was supplied or embedded — a revoked key cannot be detected");
  }
  summary.revokedKeyIds = [...revocationEntries.keys()];
  summary.revocationLists = revocationListsApplied;

  // F7: independent pre-compromise proofs available in this package.
  // (a) The manifest's RFC 3161 timestamp, ONLY when its TSA key is
  // pinned out of band (--pinned-tsa-key): the token's own key is not
  // trusted. (b) Per-record inclusion in the package's C2SP checkpoint
  // (Phase 2 anchoring): the checkpoint is signed by the checkpoint key
  // and carries its own timestamp line.
  if (pkg.timestamp?.tokenFormat === "aletheia-json-token/v1" && Array.isArray(options.pinnedTsaPublicKeys) && options.pinnedTsaPublicKeys.includes(pkg.timestamp.tsaPublicKeyB64u)) {
    try { revocationContext.proofsByHash.set(await hashOf(pkg.manifest), [{ type: "tsa", token: pkg.timestamp, pinnedTsaPublicKeyB64u: pkg.timestamp.tsaPublicKeyB64u }]); } catch { /* proof unavailable */ }
  }
  if (isObj(pkg.anchoring) && Array.isArray(pkg.anchoring.recordInclusions)) {
    const kindToCollectionP = { gate_evaluation: ["evaluations", "evaluationId"], receipt: ["exportReceipts", "receiptId"], replay_verification: ["replayVerifications", "replayId"], ledger_record: ["ledgerRecords", "ledgerRecordId"] };
    for (const inc of pkg.anchoring.recordInclusions) {
      const mapping = kindToCollectionP[/** @type {keyof typeof kindToCollectionP} */ (inc.recordKind)];
      if (!mapping) continue;
      const env = (records[/** @type {string} */ (mapping[0])] ?? []).find((/** @type {any} */ e) => e?.payload?.[/** @type {string} */ (mapping[1])] === inc.recordId);
      if (!env) continue;
      try {
        const h = await hashOf(env);
        const arr = revocationContext.proofsByHash.get(h) ?? [];
        arr.push({ type: "checkpoint", checkpointNote: pkg.anchoring.checkpointNote, recordKind: inc.recordKind, recordId: inc.recordId, recordHash: inc.recordHash, leafIndex: inc.leafIndex, inclusionProof: inc.inclusionProof });
        revocationContext.proofsByHash.set(h, arr);
      } catch { /* proof unavailable */ }
    }
  }

  // F8: renewal records supplied out of band (CLI --renewal) verify
  // against this package: the original is unchanged and nothing in it
  // was re-signed; the renewal only adds timestamp layers over it.
  if (Array.isArray(options.renewals)) {
    for (const record of options.renewals) {
      const res = await verifyRenewal(pkg, record, options);
      if (res.ok) r.pass("renewal", `renewal record verified (${record.layers.length} layer(s)) over the unchanged package; nothing was re-signed`);
      else for (const c of res.checks.filter((x) => !x.ok)) r.error("renewal", c.message);
    }
  }

  // 3. Manifest signature ----------------------------------------------------------------------
  const manifestCheck = await verifyEnvelope(pkg.manifest, keys, revokedKeyIds);
  const manifest = pkg.manifest.payload;
  if (!manifestCheck.ok) r.error("manifest.signature", `manifest signature invalid: ${manifestCheck.reason}`);
  else r.pass("manifest.signature", `manifest signed by ${pkg.manifest.signature.keyId}`);
  if (manifest?.schema !== (isV2 ? MANIFEST_SCHEMA_V2 : MANIFEST_SCHEMA_V1)) {
    r.error("manifest.schema", "unknown manifest schema");
    return;
  }
  const matterId = manifest.matterId;
  Object.assign(summary, {
    matterId,
    matterReference: manifest.matterReference,
    institution: manifest.institution,
    exportMode: manifest.exportMode,
    isSyntheticData: manifest.isSyntheticData,
    generatedAt: manifest.generatedAt,
    keyId: pkg.manifest.signature.keyId,
  });
  if (manifest.isSyntheticData) r.warn("synthetic", "This package contains synthetic demonstration data.");
  if (pkg.notice !== (manifest.isSyntheticData === true ? PACKAGE_NOTICES.synthetic : PACKAGE_NOTICES.real)) {
    r.error("format", "the package notice is not the standard text for this kind of export (it is not signed, so it must not be edited)");
  }

  // 4. Manifest coverage: every item listed, every listed item present, hashes equal -----------
  const expected = new Map();
  for (const e of Array.isArray(manifest.entries) ? manifest.entries : []) {
    const key = `${e.collection}\u0000${e.id}`;
    if (expected.has(key)) r.error("manifest.entries", `duplicate manifest entry ${e.collection}/${e.id}`);
    expected.set(key, e.sha256);
  }
  /** @type {Map<string, string>} hash of every item, by collection/id */
  const itemHashes = new Map();
  let coverageErrors = 0;
  for (const c of ALL_COLLECTIONS) {
    for (const item of records[c]) {
      const id = itemId(c, item);
      let h;
      try {
        h = await hashOf(item);
      } catch {
        r.error("manifest.coverage", `${c}/${id} is not canonical JSON`);
        coverageErrors += 1;
        continue;
      }
      if (itemHashes.has(`${c}\u0000${id}`)) {
        r.error("manifest.coverage", `${c}/${id} appears more than once in the package`);
        coverageErrors += 1;
        continue;
      }
      itemHashes.set(`${c}\u0000${id}`, h);
      const want = expected.get(`${c}\u0000${id}`);
      if (want === undefined) {
        r.error("manifest.coverage", `${c}/${id} is not listed in the manifest`);
        coverageErrors += 1;
      } else if (want !== h) {
        r.error("manifest.coverage", `${c}/${id} does not match its manifest hash (modified)`);
        coverageErrors += 1;
      }
    }
  }
  for (const key of expected.keys()) {
    if (!itemHashes.has(key)) {
      r.error("manifest.coverage", `manifest lists ${key.replace("\u0000", "/")} but the package does not contain it`);
      coverageErrors += 1;
    }
  }
  if (coverageErrors === 0) r.pass("manifest.coverage", `${expected.size} item(s) match their manifest hashes`);
  for (const c of ALL_COLLECTIONS) {
    for (const item of records[c]) {
      const m = c === "events" ? String(item.scope) === `matter:${matterId}` : ENVELOPE_COLLECTIONS.includes(c) ? item.payload?.matterId === matterId : c === "policyVersions" ? true : (c === "matterCreation" ? item.id : item.matterId) === matterId;
      if (!m) r.error("matter.binding", `${c}/${itemId(c, item)} belongs to a different matter`);
    }
  }

  // 5. Document contents -----------------------------------------------------------------------
  const listed = Array.isArray(manifest.contentHashes) ? manifest.contentHashes : [];
  const present = Object.keys(pkg.contents);
  let contentErrors = 0;
  // F13: a listed hash whose body was crypto-shredded is shown as
  // purged instead of present: the signed manifest must name it in
  // purgedContentHashes AND the package must carry a well-formed
  // purgedContents marker for it. The hash itself stays listed, so the
  // commitment is still verified; only the body is gone, by design.
  const purgedListed = Array.isArray(manifest.purgedContentHashes) ? manifest.purgedContentHashes : [];
  const purgedMarkers = isObj(pkg.purgedContents) ? pkg.purgedContents : {};
  let purgedCount = 0;
  for (const h of purgedListed) {
    const marker = purgedMarkers[h];
    if (!listed.includes(h)) {
      r.error("contents.purged", `purged content ${h.slice(0, 12)}… is not listed in the manifest content hashes`);
      contentErrors += 1;
    } else if (!isObj(marker) || marker.status !== "purged" || typeof marker.purgeId !== "string" || typeof marker.purgedAt !== "string") {
      r.error("contents.purged", `content ${h.slice(0, 12)}… is named purged in the manifest but has no valid purged marker`);
      contentErrors += 1;
    } else if (typeof pkg.contents[h] === "string") {
      r.error("contents.purged", `content ${h.slice(0, 12)}… is named purged but its body is present in the package`);
      contentErrors += 1;
    } else {
      purgedCount += 1;
    }
  }
  for (const h of Object.keys(purgedMarkers)) {
    if (!purgedListed.includes(h)) {
      r.error("contents.purged", `purged marker for ${h.slice(0, 12)}… is not bound by the signed manifest (purgedContentHashes)`);
      contentErrors += 1;
    }
  }
  for (const h of listed) {
    if (purgedListed.includes(h)) continue;
    if (typeof pkg.contents[h] !== "string") {
      r.error("contents", `content ${h.slice(0, 12)}… is listed but missing`);
      contentErrors += 1;
    } else if ((await sha256Hex(pkg.contents[h])) !== h) {
      r.error("contents", `content ${h.slice(0, 12)}… does not match its hash (modified)`);
      contentErrors += 1;
    }
  }
  for (const h of present) {
    if (!listed.includes(h)) {
      r.error("contents", `content ${h.slice(0, 12)}… is not listed in the manifest`);
      contentErrors += 1;
    }
  }
  if (manifest.exportMode === "full") {
    for (const rev of records.actionRevisions) {
      if (!listed.includes(rev.payloadHash)) {
        r.error("contents", `full export is missing the document for ${rev.actionId} revision ${rev.revision}`);
        contentErrors += 1;
      }
    }
  } else if (present.length > 0) {
    r.error("contents", "a hashes-only export must not contain document bodies");
    contentErrors += 1;
  }
  if (contentErrors === 0) {
    r.pass("contents", manifest.exportMode === "full" ? `${listed.length - purgedCount} document(s) match their hashes` : "hashes-only export: document bodies withheld");
    if (purgedCount > 0) r.pass("contents.purged", `${purgedCount} document(s) shown as purged (crypto-shredded): bodies destroyed, hashes and commitments retained and verified`);
  }

  // 6. Signed records --------------------------------------------------------------------------
  let sigErrors = 0;
  /** @type {Map<string, string>} envelope hash by collection/id */
  const envelopeHashes = new Map();
  for (const c of ENVELOPE_COLLECTIONS) {
    for (const env of records[c]) {
      const res = await verifyEnvelope(env, keys, revokedKeyIds);
      const id = itemId(c, env);
      envelopeHashes.set(`${c}\u0000${id}`, await hashOf(env));
      if (!res.ok) {
        r.error("signatures", `${c}/${id}: ${res.reason}`);
        sigErrors += 1;
      }
    }
  }
  const signedCount = ENVELOPE_COLLECTIONS.reduce((n, c) => n + records[c].length, 0);
  if (sigErrors === 0) r.pass("signatures", `${signedCount} signed record(s) verified`);

  // 7. Hash chain ------------------------------------------------------------------------------
  const events = records.events;
  let chainErrors = 0;
  let prev = null;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (e.seq !== i + 1) {
      r.error("chain", `event ${i + 1}: sequence is ${e.seq}`);
      chainErrors += 1;
    }
    if (e.prevHash !== prev) {
      r.error("chain", `event ${e.seq}: previous-hash link broken`);
      chainErrors += 1;
    }
    if ((await hashOf(e.payload)) !== e.payloadHash) {
      r.error("chain", `event ${e.seq}: payload does not match payloadHash`);
      chainErrors += 1;
    }
    if ((await eventHash(e)) !== e.eventHash) {
      r.error("chain", `event ${e.seq}: eventHash mismatch`);
      chainErrors += 1;
    }
    prev = e.eventHash;
  }
  const head = events[events.length - 1];
  if (!manifest.chainHead || manifest.chainHead.seq !== (head ? head.seq : 0) || manifest.chainHead.eventHash !== (head ? head.eventHash : null)) {
    r.error("chain.head", "chain head does not match the signed manifest (events added, removed or altered)");
    chainErrors += 1;
  }
  if (chainErrors === 0) r.pass("chain", `${events.length} event(s) linked; head matches the signed manifest`);

  /** @type {Map<string, any[]>} events by subject hash */
  const bySubject = new Map();
  for (const e of events) {
    if (!e.subjectHash) continue;
    const list = bySubject.get(e.subjectHash) ?? [];
    list.push(e);
    bySubject.set(e.subjectHash, list);
  }
  /** @param {string} hash @param {string[]} types */
  const attestation = (hash, types) => (bySubject.get(hash) ?? []).find((e) => types.includes(e.type)) ?? null;

  // 8. Every record is attested in the chain ----------------------------------------------------
  let attErrors = 0;
  for (const c of [...RECORD_COLLECTIONS, ...ENVELOPE_COLLECTIONS]) {
    if (c === "policyVersions") continue; // attested in the system chain, bound here via signed evaluations
    for (const item of records[c]) {
      const h = itemHashes.get(`${c}\u0000${itemId(c, item)}`);
      if (!h || !attestation(h, /** @type {any} */ (ATTESTATION_TYPES)[c])) {
        r.error("attestation", `${c}/${itemId(c, item)} has no attesting event in the matter's hash chain`);
        attErrors += 1;
      }
    }
  }
  if (attErrors === 0) r.pass("attestation", "every record is attested by an event in the hash chain");

  // 9. Policies ---------------------------------------------------------------------------------
  const policies = new Map();
  for (const pv of records.policyVersions) {
    if ((await hashOf(pv.definition)) !== pv.definitionHash) r.error("policy", `policy ${pv.policyId}@${pv.version}: definition does not match definitionHash`);
    policies.set(`${pv.policyId}@${pv.version}`, pv);
  }

  // 10. Evaluations: references, recorded facts versus records, deterministic replay -------------
  const approvals = new Map(records.approvals.map((/** @type {any} */ a) => [a.id, a]));
  const consents = new Map(records.consents.map((/** @type {any} */ c) => [c.id, c]));
  const reviews = new Map(records.redactionReviews.map((/** @type {any} */ x) => [x.id, x]));
  const evaluations = new Map();
  let refErrors = 0;
  let replayMatches = 0;
  for (const env of records.evaluations) {
    try {
    const ev = env.payload;
    const evHash = envelopeHashes.get(`evaluations\u0000${ev.evaluationId}`);
    evaluations.set(ev.evaluationId, { ev, envelopeHash: evHash });
    const evEvent = evHash ? attestation(evHash, ["gate.evaluated"]) : null;
    const evSeq = evEvent ? evEvent.seq : Infinity;
    const snap = ev.inputSnapshot;
    const bad = (/** @type {string} */ msg) => {
      r.error("evaluations", `${ev.evaluationId}: ${msg}`);
      refErrors += 1;
    };
    if ((await hashOf(snap)) !== ev.inputSnapshotHash) bad("input snapshot does not match inputSnapshotHash");
    if (snap.matter.id !== matterId || snap.action.id !== ev.actionId || ev.matterId !== matterId) bad("snapshot names a different matter or action");
    const pv = policies.get(`${ev.policyRef.policyId}@${ev.policyRef.version}`);
    if (!pv) bad(`policy ${ev.policyRef.policyId}@${ev.policyRef.version} is not in the package`);
    else if (pv.definitionHash !== ev.policyRef.definitionHash || snap.policy.definitionHash !== pv.definitionHash) bad("policy definition hash differs from the one evaluated");
    for (const [refs, map, kind, recordType, revokeType] of /** @type {const} */ ([
      [ev.approvalRefs, approvals, "approval", "approval.recorded", "approval.revoked"],
      [ev.consentRefs, consents, "consent", "consent.recorded", "consent.revoked"],
      [ev.redactionReviewRefs, reviews, "redaction review", "redaction_review.recorded", null],
    ])) {
      for (const ref of refs) {
        const rec = map.get(ref.id);
        if (!rec) {
          bad(`${kind} ${ref.id} is referenced but not in the package`);
          continue;
        }
        const h = await hashOf(rec);
        if (h !== ref.recordHash) bad(`${kind} ${ref.id} differs from the record that was evaluated`);
        const recorded = attestation(h, [recordType]);
        if (!recorded || recorded.seq > evSeq) bad(`${kind} ${ref.id} was not recorded before the evaluation`);
      }
    }
    // The facts recorded in the snapshot must agree with the records themselves.
    for (const a of snap.approvals) {
      const rec = approvals.get(a.id);
      if (!rec) continue;
      const fieldsAgree =
        rec.reviewerId === a.reviewerId && rec.decision === a.decision && rec.actionRevision === a.actionRevision && rec.payloadHash === a.payloadHash &&
        rec.policyId === a.policyId && rec.policyVersion === a.policyVersion && rec.expiresAt === a.expiresAt && rec.createdAt === a.createdAt;
      if (!fieldsAgree) bad(`snapshot facts for approval ${a.id} disagree with the approval record`);
      const revokedBefore = records.approvalRevocations.some((/** @type {any} */ rv) => rv.approvalId === a.id && (attestation(itemHashes.get(`approvalRevocations\u0000${rv.id}`) ?? "", ["approval.revoked"])?.seq ?? Infinity) < evSeq);
      if (revokedBefore !== a.revoked) bad(`snapshot says approval ${a.id} revoked=${a.revoked}, the chain says ${revokedBefore}`);
    }
    for (const c of snap.consents) {
      const rec = consents.get(c.id);
      if (!rec) continue;
      const revokedBefore = records.consentRevocations.some((/** @type {any} */ rv) => rv.consentId === c.id && (attestation(itemHashes.get(`consentRevocations\u0000${rv.id}`) ?? "", ["consent.revoked"])?.seq ?? Infinity) < evSeq);
      if (revokedBefore !== c.revoked) bad(`snapshot says consent ${c.id} revoked=${c.revoked}, the chain says ${revokedBefore}`);
      if (c.integrity.recordHashValid && canonicalize(rec.scope) !== canonicalize(c.scope)) bad(`snapshot scope for consent ${c.id} disagrees with the consent record`);
    }
    if (manifest.exportMode === "full" && typeof pkg.contents[snap.action.payloadHash] === "string") {
      const rescanned = scanForEvidence(pkg.contents[snap.action.payloadHash]);
      if (canonicalize(rescanned) !== canonicalize(snap.redaction.findings)) bad("redaction findings recorded in the snapshot differ from a fresh scan of the document");
    }
    if (options.replay !== false) {
      const result = decide(snap, pv ? pv.definition : null);
      const same = result.decision === ev.decision && canonicalize(result.checks) === canonicalize(ev.checks) && canonicalize(result.reasons) === canonicalize(ev.reasons);
      if (!same) bad(`replay produced ${result.decision} ${JSON.stringify(result.reasons)} but the record says ${ev.decision} ${JSON.stringify(ev.reasons)}`);
      else replayMatches += 1;
    }
    } catch (e) {
      // F9: a malformed evaluation is an evaluations error, not an abort
      // of the whole verification (Python verifier behaviour).
      r.error("evaluations", `evaluation cross-check could not complete: ${e instanceof Error ? e.message : String(e)}`);
      refErrors += 1;
    }
  }
  if (refErrors === 0) r.pass("evaluations", `${records.evaluations.length} evaluation(s): references resolve, recorded facts agree with records${options.replay !== false ? `, ${replayMatches} replayed deterministically` : ""}`);

  // 11. Export receipts ---------------------------------------------------------------------------
  let rcpErrors = 0;
  for (const env of records.exportReceipts) {
    try {
    const rc = env.payload;
    const bad = (/** @type {string} */ msg) => {
      r.error("receipts", `${rc.receiptId}: ${msg}`);
      rcpErrors += 1;
    };
    const auth = evaluations.get(rc.authorization.evaluationId);
    if (!auth) bad("authorizing evaluation not in package");
    else {
      if (auth.envelopeHash !== rc.authorization.envelopeHash) bad("authorizing evaluation hash mismatch");
      if (auth.ev.decision !== "PERMIT" || auth.ev.phase !== "execute") bad("execution was not authorized by an execute-phase PERMIT");
      if (auth.ev.actionId !== rc.actionId) bad("authorizing evaluation is for another action");
      const a = auth.ev.inputSnapshot.action;
      if (a.payloadHash !== rc.payloadHash || a.revision !== rc.actionRevision || canonicalize(a.recipient) !== canonicalize(rc.recipient)) {
        bad("released payload, revision or recipient differs from what was authorized");
      }
    }
    const disp = evaluations.get(rc.dispatchAuthorization.evaluationId);
    if (!disp) bad("dispatch-time evaluation not in package");
    else {
      if (disp.envelopeHash !== rc.dispatchAuthorization.envelopeHash) bad("dispatch evaluation hash mismatch");
      if (disp.ev.phase !== "dispatch" || disp.ev.decision !== rc.dispatchAuthorization.decision) bad("dispatch evaluation phase/decision mismatch");
      if (rc.outcome === "DELIVERED" && disp.ev.decision !== "PERMIT") bad("DELIVERED without a dispatch-time PERMIT");
      if (rc.outcome === "HALTED" && disp.ev.decision !== "DENY") bad("HALTED without a dispatch-time DENY");
      // A halt after earlier unconfirmed tries must say so: the recipient may have the document.
      const haltCode = rc.outcomeDetail.attempts > 1 ? "DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS" : "DISPATCH_GATE_DENIED";
      if (rc.outcome === "HALTED" && rc.outcomeDetail.code !== haltCode) bad(`HALTED after ${rc.outcomeDetail.attempts} attempt(s) must carry code ${haltCode}`);
    }
    } catch (e) {
      // F9: a malformed receipt is a receipts error, not an abort.
      r.error("receipts", `receipt cross-check could not complete: ${e instanceof Error ? e.message : String(e)}`);
      rcpErrors += 1;
    }
  }
  if (rcpErrors === 0) r.pass("receipts", `${records.exportReceipts.length} receipt(s) consistent with their authorizations`);

  // 12. Replay verifications and ledger -----------------------------------------------------------
  for (const env of records.replayVerifications) {
    const rp = env.payload;
    const target = evaluations.get(rp.evaluationId);
    if (!target || target.envelopeHash !== rp.evaluationEnvelopeHash) r.error("replays", `${rp.replayId}: refers to an evaluation not in the package`);
  }
  for (const env of records.ledgerRecords) {
    const led = env.payload;
    const sealed = events[led.chainHead.seq - 1];
    if (!sealed || sealed.eventHash !== led.chainHead.eventHash) r.error("ledger", `${led.ledgerRecordId}: sealed chain head does not match the chain`);
    for (const ref of led.evaluations) if (evaluations.get(ref.id)?.envelopeHash !== ref.envelopeHash) r.error("ledger", `${led.ledgerRecordId}: evaluation ${ref.id} missing or altered`);
    for (const ref of led.exportReceipts) if (envelopeHashes.get(`exportReceipts\u0000${ref.id}`) !== ref.envelopeHash) r.error("ledger", `${led.ledgerRecordId}: receipt ${ref.id} missing or altered`);
  }
  // 13. v2-only sections (skipped for v1 packages) -------------------------------------------
  if (isV2) {
    const manifestEnvelopeHash = await hashOf(pkg.manifest);

    // 13a. Transparency log: STH signature + inclusion proof for the manifest leaf.
    if (pkg.transparencyLog !== null && pkg.transparencyLog !== undefined) {
      const tl = pkg.transparencyLog;
      const sth = tl.sth;
      let tlErrors = 0;
      if (!isObj(sth) || sth.schema !== STH_SCHEMA) {
        r.error("transparency", "signed tree head has an unknown schema");
        tlErrors += 1;
      } else {
        const sthCheck = await verifyEnvelope(
          { payload: { schema: sth.schema, treeSize: sth.treeSize, rootHash: sth.rootHash, timestamp: sth.timestamp }, signature: sth.signature },
          keys,
          revokedKeyIds,
        );
        if (!sthCheck.ok) {
          r.error("transparency", `signed tree head signature invalid: ${sthCheck.reason}`);
          tlErrors += 1;
        }
        // Inclusion proof: leaf = UTF-8 bytes of the manifest envelope hash.
        const leafBytes = new TextEncoder().encode(manifestEnvelopeHash);
        const leafInput = new Uint8Array(leafBytes.length + 1);
        leafInput[0] = 0x00;
        leafInput.set(leafBytes, 1);
        let fn = tl.leafIndex;
        let sn = sth.treeSize - 1;
        let cur = await sha256Hex(leafInput);
        const proof = Array.isArray(tl.inclusionProof) ? tl.inclusionProof : [];
        let proofOk = Number.isSafeInteger(tl.leafIndex) && tl.leafIndex >= 0 && tl.leafIndex < sth.treeSize;
        for (const siblingHex of proof) {
          if (!proofOk) break;
          if (sn === 0 || typeof siblingHex !== "string" || !/^[0-9a-f]{64}$/.test(siblingHex)) {
            proofOk = false;
            break;
          }
          const sibling = new Uint8Array(32);
          for (let i = 0; i < 32; i += 1) sibling[i] = parseInt(siblingHex.slice(i * 2, i * 2 + 2), 16);
          const curBytes = new Uint8Array(32);
          for (let i = 0; i < 32; i += 1) curBytes[i] = parseInt(cur.slice(i * 2, i * 2 + 2), 16);
          const combined = new Uint8Array(65);
          combined[0] = 0x01;
          if (fn % 2 === 1 || fn === sn) {
            combined.set(sibling, 1);
            combined.set(curBytes, 33);
            while (fn % 2 === 0 && fn !== 0) {
              fn = Math.floor(fn / 2);
              sn = Math.floor(sn / 2);
            }
          } else {
            combined.set(curBytes, 1);
            combined.set(sibling, 33);
          }
          cur = await sha256Hex(combined);
          fn = Math.floor(fn / 2);
          sn = Math.floor(sn / 2);
        }
        if (!proofOk || sn !== 0 || cur !== sth.rootHash) {
          r.error("transparency", "inclusion proof does not establish the manifest in the transparency log");
          tlErrors += 1;
        }
        // Consistency proof (v20, RFC 9162 §2.1.2): when present, the node set
        // must partition [0, second) contiguously, split at `first`; the
        // prefix blocks must fold to the claimed first root and all blocks to
        // the signed second root (this STH). The fold mirrors foldBlocks in
        // core/merkle-log.js, using the same async SHA-256 as the inclusion
        // check above. The first root itself is not signed in this package —
        // it is the root of the earlier STH a monitor holds — so this proves
        // append-only growth relative to that claimed earlier root.
        const cp = tl.consistencyProof;
        if (cp !== null && cp !== undefined) {
          /** @param {string} h @returns {Uint8Array} */
          const hexToBytes = (h) => {
            const b = new Uint8Array(32);
            for (let i = 0; i < 32; i += 1) b[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
            return b;
          };
          /** @param {Array<{hash: Uint8Array, size: number}>} blocks @returns {Promise<Uint8Array>} */
          const fold = async (blocks) => {
            /** @type {Array<{hash: Uint8Array, size: number}>} */
            const stack = [];
            for (const b of blocks) {
              stack.push({ hash: b.hash, size: b.size });
              for (;;) {
                const top = stack[stack.length - 1];
                const prev = stack[stack.length - 2];
                if (top === undefined || prev === undefined || top.size !== prev.size) break;
                const right = stack.pop();
                const left = stack.pop();
                if (right === undefined || left === undefined) break; // unreachable: length >= 2 checked above
                const combined = new Uint8Array(65);
                combined[0] = 0x01;
                combined.set(left.hash, 1);
                combined.set(right.hash, 33);
                stack.push({ hash: hexToBytes(await sha256Hex(combined)), size: left.size * 2 });
              }
            }
            const last = stack[stack.length - 1];
            if (last === undefined) throw new Error("consistency proof fold: empty stack");
            let acc = last.hash;
            for (let i = stack.length - 2; i >= 0; i -= 1) {
              const entry = stack[i];
              if (entry === undefined) throw new Error("consistency proof fold: missing stack entry");
              const combined = new Uint8Array(65);
              combined[0] = 0x01;
              combined.set(entry.hash, 1);
              combined.set(acc, 33);
              acc = hexToBytes(await sha256Hex(combined));
            }
            return acc;
          };
          let cpOk = true;
          let cpReason = "";
          if (!isObj(cp) || !Number.isSafeInteger(cp.first) || !Number.isSafeInteger(cp.second) || cp.first < 1 || cp.first >= cp.second || cp.second !== sth.treeSize) {
            cpOk = false;
            cpReason = "consistency proof sizes are invalid or do not end at this tree head";
          } else if (typeof cp.firstRootHash !== "string" || !/^[0-9a-f]{64}$/.test(cp.firstRootHash) || !Array.isArray(cp.nodes) || cp.nodes.length === 0) {
            cpOk = false;
            cpReason = "consistency proof is malformed";
          } else {
            let expect = 0;
            let boundary = -1;
            for (let i = 0; i < cp.nodes.length; i += 1) {
              const n = cp.nodes[i];
              if (!isObj(n) || n.start !== expect || !Number.isSafeInteger(n.size) || n.size < 1 || (n.size & (n.size - 1)) !== 0 || typeof n.hash !== "string" || !/^[0-9a-f]{64}$/.test(n.hash)) {
                cpOk = false;
                cpReason = "consistency proof nodes do not partition the tree";
                break;
              }
              expect += n.size;
              if (expect === cp.first) boundary = i + 1;
            }
            if (cpOk && (expect !== cp.second || boundary < 1)) {
              cpOk = false;
              cpReason = "consistency proof nodes do not partition the tree";
            }
            if (cpOk) {
              const blocks = cp.nodes.map((n) => ({ hash: hexToBytes(n.hash), size: n.size }));
              const firstRoot = await fold(blocks.slice(0, boundary));
              const secondRoot = await fold(blocks);
              /** @param {Uint8Array} b @returns {string} */
              const toHexLocal = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
              if (toHexLocal(firstRoot) !== cp.firstRootHash || toHexLocal(secondRoot) !== sth.rootHash) {
                cpOk = false;
                cpReason = "consistency proof does not fold to the claimed roots";
              }
            }
          }
          if (!cpOk) {
            r.error("transparency", `consistency proof does not verify: ${cpReason}`);
            tlErrors += 1;
          }
        }
      }
      if (tlErrors === 0) r.pass("transparency", `manifest leaf ${tl.leafIndex} included in signed tree head (size ${sth.treeSize})`);
    } else {
      r.warn("transparency", "v2 package has no transparency log entry");
    }

    // 13a2. F6 anchoring (v23): C2SP checkpoint note + per-record inclusion
    // proofs + witness cosignatures + later published checkpoint.
    // Formats: C2SP signed-note / tlog-checkpoint / tlog-cosignature
    // v1.1.0 (see core/checkpoint-note.js). The log signature is a raw
    // Ed25519 signature over the note text by a trusted checkpoint key;
    // witness cosignatures (type 0x04) verify only against witness vkeys
    // supplied out of band (--witness-vkey). No independent witness
    // operators exist yet: without vkeys the cosignature check warns.
    if (pkg.anchoring !== null && pkg.anchoring !== undefined) {
      const anch = pkg.anchoring;
      let aErrors = 0;
      const stdB64Decode = (/** @type {string} */ t) => {
        if (typeof t !== "string" || t.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(t)) return null;
        try {
          const bin = atob(t);
          const out = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
          return out;
        } catch { return null; }
      };
      const stdB64Encode = (/** @type {Uint8Array} */ bytes) => {
        let bin = "";
        for (const b of bytes) bin += String.fromCharCode(b);
        return btoa(bin);
      };
      const bytesToHex = (/** @type {Uint8Array} */ bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
      const bytesToB64u = (/** @type {Uint8Array} */ bytes) => {
        let bin = "";
        for (const b of bytes) bin += String.fromCharCode(b);
        return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      };
      const parseNote = (/** @type {any} */ note) => {
        if (typeof note !== "string" || !note.endsWith("\n")) return null;
        const sep = note.lastIndexOf("\n\n");
        if (sep < 0) return null;
        const text = note.slice(0, sep + 1);
        const lines = text.slice(0, -1).split("\n");
        if (lines.length < 3 || lines.some((/** @type {string} */ l) => l.length === 0)) return null;
        if (!/^(0|[1-9][0-9]*)$/.test(/** @type {string} */ (lines[1]))) return null;
        const rootBytes = stdB64Decode(/** @type {string} */ (lines[2]));
        if (!rootBytes || rootBytes.length !== 32) return null;
        const signatures = [];
        for (const line of note.slice(sep + 2, -1).split("\n")) {
          if (!line.startsWith("— ")) return null;
          const rest = line.slice(2);
          const sp = rest.lastIndexOf(" ");
          if (sp < 1) return null;
          const decoded = stdB64Decode(rest.slice(sp + 1));
          if (!decoded || decoded.length < 5) return null;
          signatures.push({ name: rest.slice(0, sp), keyId: decoded.slice(0, 4), signature: decoded.slice(4) });
        }
        return { text, origin: /** @type {string} */ (lines[0]), treeSize: Number(lines[1]), rootHash: bytesToHex(rootBytes), signatures };
      };
      const noteKeyIdHex = async (/** @type {string} */ name, /** @type {number} */ type, /** @type {Uint8Array} */ pub) => {
        const nameBytes = new TextEncoder().encode(name);
        const pre = new Uint8Array(nameBytes.length + 2 + pub.length);
        pre.set(nameBytes, 0); pre[nameBytes.length] = 0x0a; pre[nameBytes.length + 1] = type; pre.set(pub, nameBytes.length + 2);
        return (await sha256Hex(pre)).slice(0, 8);
      };
      const foldInclusion = async (/** @type {Uint8Array} */ leafBytes, /** @type {number} */ index, /** @type {number} */ treeSize, /** @type {any} */ proof) => {
        const leafInput = new Uint8Array(leafBytes.length + 1);
        leafInput[0] = 0x00; leafInput.set(leafBytes, 1);
        let fn = index; let sn = treeSize - 1;
        let cur = await sha256Hex(leafInput);
        if (!Array.isArray(proof) || !Number.isSafeInteger(index) || index < 0 || index >= treeSize) return null;
        for (const siblingHex of proof) {
          if (sn === 0 || typeof siblingHex !== "string" || !/^[0-9a-f]{64}$/.test(siblingHex)) return null;
          const sibling = new Uint8Array(32);
          for (let i = 0; i < 32; i += 1) sibling[i] = parseInt(siblingHex.slice(i * 2, i * 2 + 2), 16);
          const curBytes = new Uint8Array(32);
          for (let i = 0; i < 32; i += 1) curBytes[i] = parseInt(cur.slice(i * 2, i * 2 + 2), 16);
          const combined = new Uint8Array(65); combined[0] = 0x01;
          if (fn % 2 === 1 || fn === sn) {
            combined.set(sibling, 1); combined.set(curBytes, 33);
            while (fn % 2 === 0 && fn !== 0) { fn = Math.floor(fn / 2); sn = Math.floor(sn / 2); }
          } else { combined.set(curBytes, 1); combined.set(sibling, 33); }
          cur = await sha256Hex(combined);
          fn = Math.floor(fn / 2); sn = Math.floor(sn / 2);
        }
        return sn === 0 ? cur : null;
      };
      if (!isObj(anch) || typeof anch.checkpointNote !== "string" || !Array.isArray(anch.recordInclusions)) {
        r.error("anchoring", "anchoring block is malformed");
        aErrors += 1;
      } else {
        const cp = parseNote(anch.checkpointNote);
        if (!cp) {
          r.error("anchoring", "checkpoint note does not parse as a C2SP checkpoint");
          aErrors += 1;
        } else {
          // Log signature: raw Ed25519 over the note text, by a trusted key
          // whose C2SP key ID (type 0x01, name = origin) matches the line.
          let logOk = false;
          for (const key of keys.values()) {
            try {
              const pub = base64urlDecode(key.publicKey);
              const idHex = await noteKeyIdHex(cp.origin, 0x01, pub);
              const line = cp.signatures.find((/** @type {any} */ sg) => sg.name === cp.origin && bytesToHex(sg.keyId) === idHex);
              if (line && (await ed25519Verify(key.publicKey, bytesToB64u(line.signature), new TextEncoder().encode(cp.text)))) { logOk = true; break; }
            } catch { /* try next key */ }
          }
          if (!logOk) { r.error("anchoring", "checkpoint log signature does not verify against any trusted key"); aErrors += 1; }
          // Per-record inclusion proofs to this checkpoint.
          const kindToCollection = { gate_evaluation: ["evaluations", "evaluationId"], receipt: ["exportReceipts", "receiptId"], replay_verification: ["replayVerifications", "replayId"], ledger_record: ["ledgerRecords", "ledgerRecordId"] };
          for (const inc of anch.recordInclusions) {
            const mapping = kindToCollection[/** @type {keyof typeof kindToCollection} */ (inc.recordKind)];
            if (!mapping) { r.error("anchoring", `inclusion entry has unknown record kind ${inc.recordKind}`); aErrors += 1; continue; }
            const arr = records[/** @type {string} */ (mapping[0])] ?? [];
            const env = arr.find((/** @type {any} */ e) => e?.payload?.[/** @type {string} */ (mapping[1])] === inc.recordId);
            if (!env) { r.error("anchoring", `inclusion entry refers to a record not in the package: ${inc.recordKind} ${inc.recordId}`); aErrors += 1; continue; }
            if ((await hashOf(env)) !== inc.recordHash) { r.error("anchoring", `inclusion entry record hash does not match the package record: ${inc.recordId}`); aErrors += 1; continue; }
            const leafBytes = new TextEncoder().encode(canonicalize({ recordHash: inc.recordHash, recordId: inc.recordId, recordKind: inc.recordKind }));
            const folded = await foldInclusion(leafBytes, inc.leafIndex, cp.treeSize, inc.inclusionProof);
            if (folded !== cp.rootHash) { r.error("anchoring", `inclusion proof does not establish record ${inc.recordId} in the checkpoint tree`); aErrors += 1; }
          }
          // Checkpoint RFC 3161 timestamps: imprint must be the root hash.
          for (const tok of Array.isArray(anch.checkpointTimestamps) ? anch.checkpointTimestamps : []) {
            if (!isObj(tok) || tok.tstInfo?.messageImprint?.hashedMessage !== cp.rootHash) {
              r.error("anchoring", "checkpoint timestamp imprint does not match the checkpoint root hash");
              aErrors += 1;
            } else if (tok.tokenFormat === "aletheia-json-token/v1") {
              try {
                const msg = new TextEncoder().encode(canonicalize(tok.tstInfo));
                if (!(await ed25519Verify(tok.tsaPublicKeyB64u, tok.signatureB64u, msg))) { r.error("anchoring", "checkpoint timestamp token signature does not verify"); aErrors += 1; }
              } catch { r.error("anchoring", "checkpoint timestamp token signature could not be verified"); aErrors += 1; }
            } else if (tok.tokenFormat === "aletheia-cms-token/v1" && typeof tok.tokenDerB64u === "string") {
              const pin = typeof options.tsaRootFingerprint === "string" && options.tsaRootFingerprint.length > 0 ? options.tsaRootFingerprint : null;
              try {
                const cmsRes = await verifyCmsTimestampToken(base64urlDecode(tok.tokenDerB64u), cp.rootHash, pin === null ? {} : { pinnedRootFingerprint: pin });
                if (!cmsRes.verified) { r.error("anchoring", `checkpoint CMS timestamp failed verification: ${cmsRes.reason}`); aErrors += 1; }
              } catch (e) { r.error("anchoring", `checkpoint CMS timestamp verification could not run: ${e instanceof Error ? e.message : String(e)}`); aErrors += 1; }
            }
          }
          // Witness cosignatures (type 0x04) against out-of-band vkeys.
          const vkeys = Array.isArray(options.witnessVkeys) ? options.witnessVkeys : [];
          if (vkeys.length === 0) {
            r.warn("anchoring", "no witness vkeys supplied (--witness-vkey): checkpoint cosignatures were not checked. No independent witness operators exist yet; the published checkpoint repo is operator-adjacent.");
          }
          for (const vkey of vkeys) {
            const f = typeof vkey === "string" ? vkey.indexOf("+") : -1;
            const material = f > 0 && vkey[f + 9] === "+" ? stdB64Decode(vkey.slice(f + 10)) : null;
            if (!material || material[0] !== 0x04 || material.length !== 33) { r.error("anchoring", "witness vkey is not an Ed25519 cosignature vkey (type 0x04)"); aErrors += 1; continue; }
            const wname = vkey.slice(0, f);
            const pub = material.slice(1);
            const idHex = await noteKeyIdHex(wname, 0x04, pub);
            const line = cp.signatures.find((/** @type {any} */ sg) => sg.name === wname && bytesToHex(sg.keyId) === idHex);
            if (!line) { r.error("anchoring", `checkpoint carries no cosignature from witness ${wname}`); aErrors += 1; continue; }
            if (line.signature.length !== 72) { r.error("anchoring", `witness ${wname} cosignature has a bad format`); aErrors += 1; continue; }
            let ts = 0;
            for (let i = 0; i < 8; i += 1) ts = ts * 256 + /** @type {number} */ (line.signature[i]);
            const msg = new TextEncoder().encode(`cosignature/v1\ntime ${ts}\n${cp.text}`);
            if (!(await ed25519Verify(bytesToB64u(pub), bytesToB64u(line.signature.slice(8)), msg))) { r.error("anchoring", `witness ${wname} cosignature does not verify`); aErrors += 1; }
          }
          // Later published checkpoint: consistency with this package's
          // checkpoint. Accepts anch.publishedCheckpoint or the verifier's
          // --published-checkpoint note; the consistency proof must fold
          // the earlier root (prefix) and the later root (all blocks).
          const pub_ = isObj(anch.publishedCheckpoint) ? anch.publishedCheckpoint : null;
          const laterNoteText = pub_?.note ?? options.publishedCheckpointNote ?? null;
          if (laterNoteText !== null && laterNoteText !== undefined) {
            const later = parseNote(laterNoteText);
            const proof = pub_?.consistencyProof;
            if (!later) { r.error("anchoring", "published checkpoint note does not parse"); aErrors += 1; }
            else if (later.treeSize < cp.treeSize) { r.error("anchoring", "published checkpoint is smaller than the package checkpoint"); aErrors += 1; }
            else if (later.treeSize === cp.treeSize) {
              if (later.rootHash !== cp.rootHash) { r.error("anchoring", "published checkpoint has the same size but a different root: history was rewritten"); aErrors += 1; }
            } else if (!isObj(proof) || proof.first !== cp.treeSize || proof.second !== later.treeSize || proof.firstRootHash !== cp.rootHash || !Array.isArray(proof.nodes)) {
              r.error("anchoring", "no valid consistency proof from the package checkpoint to the published checkpoint"); aErrors += 1;
            } else {
              const hexToBytes = (/** @type {string} */ h) => { const b = new Uint8Array(32); for (let i = 0; i < 32; i += 1) b[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16); return b; };
              const fold = async (/** @type {{hash: Uint8Array, size: number}[]} */ blocks) => {
                const stack = [];
                for (const b of blocks) {
                  stack.push({ hash: b.hash, size: b.size });
                  for (;;) {
                    const top = stack[stack.length - 1]; const prev = stack[stack.length - 2];
                    if (top === undefined || prev === undefined || top.size !== prev.size) break;
                    const right = stack.pop(); const left = stack.pop();
                    if (right === undefined || left === undefined) break;
                    const combined = new Uint8Array(65); combined[0] = 0x01;
                    combined.set(left.hash, 1); combined.set(right.hash, 33);
                    stack.push({ hash: hexToBytes(await sha256Hex(combined)), size: left.size * 2 });
                  }
                }
                const last = stack[stack.length - 1];
                if (last === undefined) throw new Error("empty fold");
                let acc = last.hash;
                for (let i = stack.length - 2; i >= 0; i -= 1) {
                  const entry = stack[i];
                  if (entry === undefined) throw new Error("missing block");
                  const combined = new Uint8Array(65); combined[0] = 0x01;
                  combined.set(entry.hash, 1); combined.set(acc, 33);
                  acc = hexToBytes(await sha256Hex(combined));
                }
                return acc;
              };
              let expect = 0; let boundary = -1; let structOk = true;
              for (let i = 0; i < proof.nodes.length; i += 1) {
                const n = proof.nodes[i];
                if (!isObj(n) || n.start !== expect || !Number.isSafeInteger(n.size) || n.size < 1 || (n.size & (n.size - 1)) !== 0 || typeof n.hash !== "string" || !/^[0-9a-f]{64}$/.test(n.hash)) { structOk = false; break; }
                expect += n.size;
                if (expect === proof.first) boundary = i + 1;
              }
              if (!structOk || expect !== proof.second || boundary < 1) { r.error("anchoring", "consistency proof to the published checkpoint is malformed"); aErrors += 1; }
              else {
                const blocks = proof.nodes.map((/** @type {any} */ n) => ({ hash: hexToBytes(n.hash), size: n.size }));
                const firstRoot = bytesToHex(await fold(blocks.slice(0, boundary)));
                const secondRoot = bytesToHex(await fold(blocks));
                if (firstRoot !== cp.rootHash || secondRoot !== later.rootHash) { r.error("anchoring", "consistency proof does not connect the package checkpoint to the published checkpoint: history was rewritten or the log forked"); aErrors += 1; }
              }
            }
          }
          if (aErrors === 0) r.pass("anchoring", `every record included in C2SP checkpoint (size ${cp.treeSize}); checkpoint anchored`);
        }
      }
    }

    // 13b. RFC 3161 timestamp over the manifest envelope hash (optional; absence must be explicit).
    if (pkg.timestamp !== null && pkg.timestamp !== undefined) {
      const tok = pkg.timestamp;
      let tsErrors = 0;
      if (!isObj(tok) || tok.format !== TIMESTAMP_TOKEN_FORMAT || !isObj(tok.tstInfo)) {
        r.error("timestamp", "timestamp token has an unknown format");
        tsErrors += 1;
      } else {
        if (tok.tstInfo.messageImprint?.hashedMessage !== manifestEnvelopeHash) {
          r.error("timestamp", "timestamp imprint does not match the manifest envelope hash");
          tsErrors += 1;
        }
        if (tok.tstInfo.messageImprint?.hashAlgorithm !== TSA_SHA256_OID) {
          r.error("timestamp", "timestamp uses an unsupported hash algorithm");
          tsErrors += 1;
        }
        if (Number.isNaN(Date.parse(tok.tstInfo.genTime))) {
          r.error("timestamp", "timestamp genTime does not parse");
          tsErrors += 1;
        }
        // genTime is the time the TSA attests the manifest hash existed, so
        // it cannot predate the manifest it timestamps: a token minted
        // before the manifest was generated is impossible for an honest
        // TSA. The 5-minute tolerance covers TSA/server clock skew and
        // matches the future-skew allowance in core/cms.js. The check is
        // skipped if either timestamp does not parse (already an error).
        const genMs = Date.parse(tok.tstInfo.genTime);
        const manifestMs = Date.parse(manifest.generatedAt);
        if (!Number.isNaN(genMs) && !Number.isNaN(manifestMs) && genMs < manifestMs - 300_000) {
          r.error("timestamp", "timestamp genTime predates the manifest it timestamps");
          tsErrors += 1;
        }
        if (tok.tokenFormat === "aletheia-cms-token/v1") {
          // Production CMS SignedData token (v20): verified NATIVELY here,
          // in this offline verifier — CMS signature, X.509 chain to the
          // pinned root, validity at genTime, TSA EKU/key usage, imprint
          // and genTime (core/cms.js). The record's `cmsVerification`
          // value is informational only and is never trusted; the token
          // DER in `tokenDerB64u` is what is checked. The pin comes from
          // options.tsaRootFingerprint (CLI --tsa-root-fingerprint), an
          // out-of-band value: without it the chain is still fully
          // verified, but the result is reported as unpinned and the
          // verifier warns, because the root fingerprint recorded in the
          // package was written by the package's own author.
          if (typeof tok.tsaCertFingerprint !== "string" || !/^[0-9a-f]{64}$/.test(tok.tsaCertFingerprint)) {
            r.error("timestamp", "CMS timestamp token does not name the pinned TSA certificate fingerprint");
            tsErrors += 1;
          } else if (typeof tok.tokenDerB64u !== "string" || tok.tokenDerB64u.length === 0) {
            r.error("timestamp", "CMS timestamp token carries no tokenDerB64u: the CMS signature cannot be verified");
            tsErrors += 1;
          } else {
            const pin = typeof options.tsaRootFingerprint === "string" && options.tsaRootFingerprint.length > 0 ? options.tsaRootFingerprint : null;
            if (pin !== null && tok.tsaCertFingerprint.toLowerCase() !== pin.toLowerCase().replace(/:/g, "")) {
              r.error("timestamp", "CMS timestamp token's recorded TSA fingerprint does not match the pinned TSA root fingerprint supplied out of band");
              tsErrors += 1;
            } else {
              let cmsRes;
              try {
                cmsRes = await verifyCmsTimestampToken(base64urlDecode(tok.tokenDerB64u), manifestEnvelopeHash, pin === null ? {} : { pinnedRootFingerprint: pin });
              } catch (e) {
                r.error("timestamp", `CMS timestamp verification could not run: ${e instanceof Error ? e.message : String(e)}`);
                tsErrors += 1;
                cmsRes = null;
              }
              if (cmsRes !== null) {
                if (!cmsRes.verified || cmsRes.tstInfo === null) {
                  r.error("timestamp", `CMS timestamp token failed verification: ${cmsRes.reason}${cmsRes.detail ? ` (${cmsRes.detail})` : ""}`);
                  tsErrors += 1;
                } else {
                  // The TSTInfo recorded in the package must be the TSTInfo
                  // inside the token: a package that claims a different
                  // policy, serial, nonce or genTime than the token carries
                  // is rejected even though the token itself verifies.
                  const parsed = cmsRes.tstInfo;
                  const recorded = tok.tstInfo;
                  if (
                    parsed.policy !== recorded.policy ||
                    parsed.serialNumber !== String(recorded.serialNumber) ||
                    parsed.genTime !== recorded.genTime ||
                    parsed.nonce !== (recorded.nonce === null || recorded.nonce === undefined ? null : String(recorded.nonce))
                  ) {
                    r.error("timestamp", "CMS timestamp token's TSTInfo does not match the tstInfo recorded in the package");
                    tsErrors += 1;
                  }
                  if (cmsRes.rootFingerprint !== tok.tsaCertFingerprint.toLowerCase()) {
                    r.error("timestamp", "CMS timestamp token's chain root does not match the recorded TSA certificate fingerprint");
                    tsErrors += 1;
                  }
                  if (cmsRes.pinned) {
                    r.pass("timestamp", `CMS timestamp token verified against pinned TSA root ${String(cmsRes.rootFingerprint).slice(0, 16)}… (chain ${cmsRes.chainLength} certs)`);
                  } else {
                    r.warn("timestamp", "CMS timestamp token verified, but the TSA root was NOT pinned out of band: the chain was checked for internal consistency only. Supply --tsa-root-fingerprint to anchor it.");
                  }
                }
              }
            }
          }
        } else {
          if (tok.tokenFormat !== "aletheia-json-token/v1") {
            r.warn("timestamp", "timestamp token is not the aletheia JSON token format; CMS tokens are not verified by this verifier");
          }
          // F9 (v23 Phase 4): a JSON-token TSA key pinned out of band via
          // --pinned-tsa-key counts as pinned; only unpinned keys warn.
          if (!(Array.isArray(/** @type {any} */ (options).pinnedTsaPublicKeys) && /** @type {any} */ (options).pinnedTsaPublicKeys.includes(tok.tsaPublicKeyB64u))) {
            r.warn("timestamp", "The TSA public key comes from the token itself: this check proves the token was signed by that key, not that the key belongs to a TSA you trust. Pin the TSA key out-of-band when timestamp trust matters.");
          }
          // The token names its TSA key twice: tsaKeyId and
          // tsaPublicKeyB64u. They must agree — the server's
          // verifyTimestampToken rejects a mismatch (BAD_TSA_KEY), and an
          // offline verifier must not accept a token that claims (via
          // tsaKeyId) to be from one TSA while carrying another key and a
          // signature valid under that key. A missing tsaKeyId also fails.
          let tsaKeyOk = false;
          try {
            const tsaRaw = base64urlDecode(tok.tsaPublicKeyB64u);
            tsaKeyOk = tsaRaw.length === 32 && tok.tsaKeyId === `ed25519:${(await sha256Hex(tsaRaw)).slice(0, 32)}`;
          } catch {
            tsaKeyOk = false;
          }
          if (!tsaKeyOk) {
            r.error("timestamp", "timestamp token tsaKeyId does not match its TSA public key");
            tsErrors += 1;
          }
          try {
            const msg = new TextEncoder().encode(canonicalize(tok.tstInfo));
            const ok = await ed25519Verify(tok.tsaPublicKeyB64u, tok.signatureB64u, msg);
            if (!ok) {
              r.error("timestamp", "timestamp token signature does not verify against the TSA key");
              tsErrors += 1;
            }
          } catch {
            r.error("timestamp", "timestamp token signature could not be verified");
            tsErrors += 1;
          }
        }
      }
      if (tsErrors === 0 && tok.tokenFormat !== "aletheia-cms-token/v1") {
        // CMS tokens report their own pass/warn above; JSON tokens pass here.
        r.pass("timestamp", `RFC 3161 timestamp verified (genTime ${tok.tstInfo.genTime}, TSA ${tok.tsaKeyId})`);
      }
    } else if (typeof pkg.timestampUnavailableReason === "string" && pkg.timestampUnavailableReason.length > 0) {
      r.warn("timestamp", `no RFC 3161 timestamp: ${pkg.timestampUnavailableReason}`);
    } else {
      r.error("timestamp", "v2 package has no timestamp and no timestampUnavailableReason");
    }

    // 13c. System chain: hash links + signed attestations, same rules as the matter chain.
    if (pkg.systemChain !== null && pkg.systemChain !== undefined) {
      const sc = pkg.systemChain;
      let scErrors = 0;
      if (!Array.isArray(sc.events) || !isObj(sc.attestations)) {
        r.error("system-chain", "systemChain is malformed");
        scErrors += 1;
      } else {
        let prev = null;
        for (let i = 0; i < sc.events.length; i += 1) {
          const e = sc.events[i];
          if (e.seq !== i + 1 || e.prevHash !== prev || e.scope !== "system") {
            r.error("system-chain", `system event ${e.seq}: sequence, scope or previous-hash link broken`);
            scErrors += 1;
          }
          if ((await hashOf(e.payload)) !== e.payloadHash || (await eventHash(e)) !== e.eventHash) {
            r.error("system-chain", `system event ${e.seq}: payload or event hash mismatch`);
            scErrors += 1;
          }
          const att = sc.attestations[String(e.seq)];
          if (!att) {
            r.error("system-chain", `system event ${e.seq}: no signed attestation`);
            scErrors += 1;
          } else {
            const p = att.payload;
            const shapeOk =
              p?.schema === "aletheia.system-event-attestation/v1" && p.scope === "system" && p.seq === e.seq && p.eventId === e.eventId &&
              p.eventHash === e.eventHash && att.signature?.signedAt === e.occurredAt;
            if (!shapeOk) {
              r.error("system-chain", `system event ${e.seq}: attestation does not match its event`);
              scErrors += 1;
            } else {
              const chk = await verifyEnvelope(att, keys, revokedKeyIds);
              if (!chk.ok) {
                r.error("system-chain", `system event ${e.seq}: attestation signature invalid (${chk.reason})`);
                scErrors += 1;
              }
            }
          }
          prev = e.eventHash;
        }
      }
      if (scErrors === 0) r.pass("system-chain", `${sc.events.length} system event(s) linked and attested`);
    } else {
      r.warn("system-chain", "v2 package has no system chain");
    }

    // 13c2. F12 (v23 Phase 5): WebAuthn decision assertions. Registered
    // credentials are taken ONLY from signed system-chain registration
    // events (webauthn.credential_registered). When the package carries
    // any registration, every approval and
    // redaction review MUST carry the reviewer's assertion over its
    // decision digest; an assertion that is present is always verified.
    // An approval inserted straight into the database has no assertion
    // and fails here. See docs/EVIDENCE_FORMAT.md (Phase 5 addendum).
    {
      const credEvents = (pkg.systemChain && Array.isArray(pkg.systemChain.events) ? pkg.systemChain.events : []).filter((/** @type {any} */ e) => e && e.type === "webauthn.credential_registered");
      const creds = new Map();
      for (const e of credEvents) {
        const p = e.payload ?? {};
        if (typeof p.credentialId === "string" && isObj(p.publicKeyJwk)) creds.set(p.credentialId, p);
      }
      const assertionsRequired = creds.size > 0;
      let aErr = 0;
      let checked = 0;
      const verifyDecision = async (/** @type {any} */ rec, /** @type {string} */ kind) => {
        const label = `${kind} ${rec.id}`;
        const a = rec.assertion;
        if (!a) {
          if (assertionsRequired) { r.error("approval.assertions", `${label}: APPROVAL_ASSERTION_MISSING — no WebAuthn assertion by the reviewer; a record without one cannot be attributed to a person`); aErr += 1; }
          return;
        }
        checked += 1;
        const failA = (/** @type {string} */ msg) => { r.error("approval.assertions", `${label}: ${msg}`); aErr += 1; };
        if (!isObj(a) || typeof a.credentialId !== "string" || typeof a.authenticatorData !== "string" || typeof a.clientDataJson !== "string" || typeof a.signature !== "string" || typeof a.rpId !== "string") return failA("APPROVAL_ASSERTION_MALFORMED");
        const cred = creds.get(a.credentialId);
        if (!cred) return failA("APPROVAL_ASSERTION_UNKNOWN_CREDENTIAL — the signing credential is not in the package's signed registration events");
        if (cred.userId !== rec.reviewerId) return failA("APPROVAL_ASSERTION_WRONG_REVIEWER — the credential belongs to a different user than the reviewer");
        const digestBytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalize({ schema: "aletheia.decision-assertion/v1", kind, actionId: rec.actionId, actionRevision: rec.actionRevision, payloadHash: rec.payloadHash, decision: rec.decision, reviewerId: rec.reviewerId })));
        const digest = Buffer.from(digestBytes).toString("base64url");
        let clientData; let authData; let sigBytes;
        try {
          clientData = JSON.parse(Buffer.from(base64urlDecode(a.clientDataJson)).toString("utf8"));
          authData = Buffer.from(base64urlDecode(a.authenticatorData));
          sigBytes = Buffer.from(base64urlDecode(a.signature));
        } catch { return failA("APPROVAL_ASSERTION_MALFORMED — assertion fields are not valid base64url/JSON"); }
        if (!isObj(clientData) || clientData.type !== "webauthn.get") return failA("APPROVAL_ASSERTION_INVALID — clientData type is not webauthn.get");
        if (clientData.challenge !== digest) return failA("APPROVAL_ASSERTION_INVALID — the assertion is not bound to this decision (challenge != decision digest)");
        if (authData.length < 37) return failA("APPROVAL_ASSERTION_INVALID — authenticator data too short");
        const rpHash = Buffer.from(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(a.rpId)));
        if (!authData.subarray(0, 32).equals(rpHash)) return failA("APPROVAL_ASSERTION_INVALID — rpIdHash does not match the assertion rpId");
        if (((authData[32] ?? 0) & 0x01) === 0) return failA("APPROVAL_ASSERTION_INVALID — user-presence flag not set");
        try {
          const key = await globalThis.crypto.subtle.importKey("jwk", cred.publicKeyJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
          const clientHash = await globalThis.crypto.subtle.digest("SHA-256", Buffer.from(base64urlDecode(a.clientDataJson)));
          const signed = Buffer.concat([authData, Buffer.from(clientHash)]);
          const ok = await globalThis.crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sigBytes, signed);
          if (!ok) return failA("APPROVAL_ASSERTION_INVALID — assertion signature does not verify against the registered credential key");
        } catch { return failA("APPROVAL_ASSERTION_INVALID — assertion signature could not be verified"); }
      };
      for (const rec of records.approvals ?? []) await verifyDecision(rec, "approval");
      for (const rec of records.redactionReviews ?? []) await verifyDecision(rec, "redaction-review");
      if (aErr === 0 && (checked > 0 || assertionsRequired)) r.pass("approval.assertions", `${checked} decision assertion(s) verified against registered credentials`);
    }

    // 13d. Migration checkpoint: signature, hash, exact note, and head vs the matter chain.
    if (pkg.migrationCheckpoint !== null && pkg.migrationCheckpoint !== undefined) {
      const cp = pkg.migrationCheckpoint;
      const p = cp?.payload;
      let cpErrors = 0;
      if (!p || p.schema !== CHECKPOINT_SCHEMA) {
        r.error("checkpoint", "migration checkpoint has an unknown schema");
        cpErrors += 1;
      } else {
        if (p.note !== CHECKPOINT_NOTE) {
          r.error("checkpoint", "migration checkpoint note was changed (it must state the history was not re-signed)");
          cpErrors += 1;
        }
        if (p.checkpointHash !== (await sha256Hex(canonicalize({ scope: p.scope, legacyHead: p.legacyHead, legacyEventCount: p.legacyEventCount })))) {
          r.error("checkpoint", "migration checkpoint hash mismatch");
          cpErrors += 1;
        }
        const chk = await verifyEnvelope(cp, keys, revokedKeyIds);
        if (!chk.ok) {
          r.error("checkpoint", `migration checkpoint signature invalid: ${chk.reason}`);
          cpErrors += 1;
        }
        if (typeof p.legacyEventCount === "number" && p.legacyEventCount > 0) {
          const legacyEvent = events[p.legacyEventCount - 1];
          if (!legacyEvent || legacyEvent.seq !== p.legacyHead.seq || legacyEvent.eventHash !== p.legacyHead.eventHash) {
            r.error("checkpoint", "migration checkpoint head does not match the matter chain prefix");
            cpErrors += 1;
          }
        }
      }
      if (cpErrors === 0) r.pass("checkpoint", `legacy checkpoint verified (${p.legacyEventCount} event(s), scope ${p.scope})`);
    }

    // 13e. Salted commitments: structural check only (the value is not in the package by design).
    if (pkg.saltedCommitments !== undefined && pkg.saltedCommitments !== null) {
      if (!Array.isArray(pkg.saltedCommitments)) r.error("commitments", "saltedCommitments is not an array");
      else {
        for (const c of pkg.saltedCommitments) {
          if (
            !isObj(c) || c.alg !== "sha256-salted-v1" || typeof c.salt !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(c.salt) ||
            typeof c.hash !== "string" || !/^[0-9a-f]{64}$/.test(c.hash) || typeof c.length !== "number" || !Number.isSafeInteger(c.length) || c.length < 0
          ) {
            r.error("commitments", "a salted commitment is malformed");
          }
        }
        if (r.errors.filter((e) => e.id === "commitments").length === 0) r.pass("commitments", `${pkg.saltedCommitments.length} salted commitment(s) well-formed`);
      }
    }

    // 13f. Envelope encryption attestation (v20): structural check only.
    // The attestation records that a stored item was envelope-encrypted
    // (AES-256-GCM, per-item DEK wrapped under a KEK — see
    // src/server/crypto/envelope.ts). The KEK is never in the package, so
    // this verifier checks the envelope's shape, not its plaintext:
    // format, kekId, 12-byte IVs, 16-byte GCM tags, and a 32-byte wrapped
    // DEK. Decryption itself is proven by the server-side unit tests, not
    // by this offline verifier. A malformed envelope fails the package.
    if (pkg.envelopeEncryption !== undefined && pkg.envelopeEncryption !== null) {
      const ee = pkg.envelopeEncryption;
      /** @param {unknown} s @param {number} n @returns {boolean} */
      const b64len = (s, n) => {
        if (typeof s !== "string" || !/^[A-Za-z0-9_-]+$/.test(s)) return false;
        try {
          const std = s.replace(/-/g, "+").replace(/_/g, "/");
          return atob(std + "=".repeat((4 - (std.length % 4)) % 4)).length === n;
        } catch {
          return false;
        }
      };
      let eeErrors = 0;
      if (!isObj(ee) || ee.format !== ENVELOPE_ENCRYPTION_FORMAT || typeof ee.kekId !== "string" || !/^kek:[0-9a-f]{16}$/.test(ee.kekId) || ee.alg !== "AES-256-GCM" || !Array.isArray(ee.items)) {
        r.error("envelope-encryption", "envelope encryption attestation is malformed");
        eeErrors += 1;
      } else {
        for (const item of ee.items) {
          const env = isObj(item) ? item.envelope : null;
          if (
            !isObj(item) || typeof item.id !== "string" || item.id.length === 0 || !isObj(env) || env.format !== SECRET_ENVELOPE_FORMAT ||
            env.kekId !== ee.kekId || !b64len(env.dekWrapped, 32) || !b64len(env.wrapIv, 12) || !b64len(env.wrapTag, 16) ||
            !b64len(env.iv, 12) || !b64len(env.tag, 16) || typeof env.ciphertext !== "string" || env.ciphertext.length === 0
          ) {
            r.error("envelope-encryption", "an envelope encryption item is malformed");
            eeErrors += 1;
          }
        }
        if (eeErrors === 0) r.pass("envelope-encryption", `${ee.items.length} envelope-encrypted item(s) well-formed (kek ${ee.kekId})`);
      }
    }
  }

  summary.counts = {
    events: events.length,
    evaluations: records.evaluations.length,
    exportReceipts: records.exportReceipts.length,
    approvals: records.approvals.length,
    consents: records.consents.length,
    replayVerifications: records.replayVerifications.length,
    ledgerRecords: records.ledgerRecords.length,
    documents: present.length,
  };
}
