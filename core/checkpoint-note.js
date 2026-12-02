// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v23 (F6) — C2SP signed-note / tlog-checkpoint /
// tlog-cosignature primitives (dependency-free, crypto-agnostic).
//
// Formats implemented from the current C2SP texts (read 2026-12-01):
//   * signed-note v1.1.0 (c2sp.org/signed-note): note = text ending in "\n",
//     a blank line, then signature lines "— <name> <base64(keyID||sig)>\n".
//     keyID = SHA-256(name || 0x0A || type || publicKey)[:4].
//   * tlog-checkpoint v1.1.0: note text = origin \n treeSize \n
//     base64(rootHash) \n [extension lines]. Ed25519 log signatures use
//     type 0x01 and sign the note text; they carry no timestamp.
//   * tlog-cosignature v1.1.0 (Ed25519, type 0x04): the signature value is
//     8-byte big-endian timestamp || Ed25519 over
//     "cosignature/v1\ntime <ts>\n" || checkpointText (origin, size,
//     base64 root, extension lines — i.e. the note text).
//   * tlog-witness v1.1.0: witnesses return such cosignature lines after
//     checking consistency with their last cosigned checkpoint.
//
// This module takes a synchronous sha256 (like core/merkle-log.js) and
// returns message bytes / parsed structures; Ed25519 verification itself
// is left to the caller (Node crypto on the server, WebCrypto in
// core/verify-core.js, the pure-Python implementation in the Python
// verifier), so all three implementations share the byte formats and the
// conformance vectors in tests/fixtures or docs/spec exercise them alike.

export const NOTE_SIG_TYPE_ED25519 = 0x01;
export const NOTE_SIG_TYPE_COSIGNATURE = 0x04;
export const EM_DASH = "—";

/** Standard base64 (RFC 4648, padded) of bytes.
 * @param {Uint8Array} bytes @returns {string} */
export function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  // btoa exists in Node 22 and browsers; fall back to Buffer when present.
  if (typeof btoa === "function") return btoa(s);
  return Buffer.from(bytes).toString("base64");
}

/** Decode standard padded base64; returns null on non-canonical input.
 * @param {string} text @returns {Uint8Array | null} */
export function unb64(text) {
  if (typeof text !== "string" || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  try {
    const bin = typeof atob === "function" ? atob(text) : Buffer.from(text, "base64").toString("binary");
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    if (b64(out) !== text) return null; // canonical encoding only (C2SP)
    return out;
  } catch { return null; }
}

/**
 * C2SP key ID: first 4 bytes of SHA-256(name || 0x0A || type || pubkey).
 * @param {string} name @param {number} type @param {Uint8Array} pub
 * @param {(d: Uint8Array) => Uint8Array} sha256
 * @returns {Uint8Array} 4 bytes
 */
export function noteKeyId(name, type, pub, sha256) {
  const nameBytes = new TextEncoder().encode(name);
  const pre = new Uint8Array(nameBytes.length + 2 + pub.length);
  pre.set(nameBytes, 0); pre[nameBytes.length] = 0x0a; pre[nameBytes.length + 1] = type;
  pre.set(pub, nameBytes.length + 2);
  return sha256(pre).slice(0, 4);
}

/** Verifier key (vkey): "<name>+<hex keyID>+<base64(type||pubkey)>".
 * @param {string} name @param {number} type @param {Uint8Array} pub @param {(d: Uint8Array) => Uint8Array} sha256 @returns {string} */
export function formatVkey(name, type, pub, sha256) {
  const id = noteKeyId(name, type, pub, sha256);
  const hex = [...id].map((b) => b.toString(16).padStart(2, "0")).join("");
  const material = new Uint8Array(1 + pub.length); material[0] = type; material.set(pub, 1);
  return `${name}+${hex}+${b64(material)}`;
}

/** Parse a vkey. Returns {name, keyIdHex, type, publicKey} or null.
 * @param {string} vkey */
export function parseVkey(vkey) {
  if (typeof vkey !== "string") return null;
  // Split as name / 8-hex key ID / material: the material is standard
  // base64 and may itself contain "+", so never split on the last "+".
  const first = vkey.indexOf("+");
  if (first < 1 || vkey[first + 9] !== "+") return null;
  const name = vkey.slice(0, first); const keyIdHex = vkey.slice(first + 1, first + 9);
  if (!/^[0-9a-f]{8}$/.test(keyIdHex)) return null;
  const material = unb64(vkey.slice(first + 10));
  if (!material || material.length < 2) return null;
  return { name, keyIdHex, type: material[0], publicKey: material.slice(1) };
}

/** Checkpoint note text (tlog-checkpoint): origin, size, base64 root, extensions. Ends with "\n".
 * @param {string} origin @param {number} treeSize @param {Uint8Array} rootBytes @param {string[]} [extensions] @returns {string} */
export function checkpointText(origin, treeSize, rootBytes, extensions = []) {
  if (!origin || origin.includes("\n") || origin.includes(" ")) throw new Error("checkpoint: bad origin");
  if (!Number.isSafeInteger(treeSize) || treeSize < 0) throw new Error("checkpoint: bad tree size");
  if (rootBytes.length !== 32) throw new Error("checkpoint: root must be 32 bytes");
  for (const e of extensions) if (!e || e.includes("\n")) throw new Error("checkpoint: bad extension line");
  return [origin, String(treeSize), b64(rootBytes), ...extensions].join("\n") + "\n";
}

/** Parse checkpoint text. Returns {origin, treeSize, rootBytes, extensions} or null.
 * @param {string} text */
export function parseCheckpointText(text) {
  if (typeof text !== "string" || !text.endsWith("\n")) return null;
  const lines = text.slice(0, -1).split("\n");
  if (lines.length < 3 || lines.some((l) => l.length === 0)) return null;
  const origin = /** @type {string} */ (lines[0]);
  const sizeText = /** @type {string} */ (lines[1]);
  const rootText = /** @type {string} */ (lines[2]);
  const extensions = lines.slice(3);
  if (!/^(0|[1-9][0-9]*)$/.test(sizeText)) return null;
  const rootBytes = unb64(rootText);
  if (!rootBytes || rootBytes.length !== 32) return null;
  return { origin, treeSize: Number(sizeText), rootBytes, extensions };
}

/**
 * Parse a signed note. Returns {text, signatures:[{name, keyId, signature}]}
 * where `text` includes its trailing newline and `signature` is the raw
 * signature bytes after the 4-byte key ID. Returns null when malformed.
 * @param {string} note
 */
export function parseSignedNote(note) {
  if (typeof note !== "string" || !note.endsWith("\n")) return null;
  const sep = note.lastIndexOf("\n\n");
  if (sep < 0) return null;
  const text = note.slice(0, sep + 1);
  const sigBlock = note.slice(sep + 2);
  const lines = sigBlock.slice(0, -1).split("\n");
  if (lines.length === 0) return null;
  const signatures = [];
  for (const line of lines) {
    if (!line.startsWith(`${EM_DASH} `)) return null;
    const rest = line.slice(2);
    const sp = rest.lastIndexOf(" ");
    if (sp < 1) return null;
    const name = rest.slice(0, sp);
    const decoded = unb64(rest.slice(sp + 1));
    if (!decoded || decoded.length < 5) return null;
    signatures.push({ name, keyId: decoded.slice(0, 4), signature: decoded.slice(4) });
  }
  return { text, signatures };
}

/** One signature line for `signatureBytes` (keyID prepended per signed-note).
 * @param {string} name @param {Uint8Array} keyId @param {Uint8Array} signatureBytes @returns {string} */
export function signatureLine(name, keyId, signatureBytes) {
  const payload = new Uint8Array(4 + signatureBytes.length);
  payload.set(keyId, 0); payload.set(signatureBytes, 4);
  return `${EM_DASH} ${name} ${b64(payload)}\n`;
}

/** The exact message an Ed25519 checkpoint cosignature (type 0x04) signs.
 * @param {string} checkpointTextValue @param {number} timestampSeconds @returns {Uint8Array} */
export function cosignatureMessage(checkpointTextValue, timestampSeconds) {
  return new TextEncoder().encode(`cosignature/v1\ntime ${timestampSeconds}\n${checkpointTextValue}`);
}

/** Split a type-0x04 cosignature value into {timestampSeconds, signature}.
 * @param {Uint8Array} value */
export function splitCosignature(value) {
  if (!value || value.length !== 8 + 64) return null;
  let ts = 0;
  for (let i = 0; i < 8; i += 1) ts = ts * 256 + /** @type {number} */ (value[i]);
  return { timestampSeconds: ts, signature: value.slice(8) };
}

/** Build a type-0x04 cosignature value from timestamp + 64-byte signature.
 * @param {number} timestampSeconds @param {Uint8Array} signature @returns {Uint8Array} */
export function joinCosignature(timestampSeconds, signature) {
  const out = new Uint8Array(8 + signature.length);
  let n = timestampSeconds;
  for (let i = 7; i >= 0; i -= 1) { out[i] = n % 256; n = Math.floor(n / 256); }
  out.set(signature, 8);
  return out;
}
