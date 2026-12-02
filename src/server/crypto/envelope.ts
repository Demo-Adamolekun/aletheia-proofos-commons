// Envelope encryption for stored content (V18-OPS-003, partial — see below).
//
// Design (AES-256-GCM throughout, Node built-ins only):
//   * One key-encryption key (KEK), 32 bytes, supplied by the operator through
//     ALETHEIA_CONTENT_KEK_BASE64 or ALETHEIA_CONTENT_KEK_FILE. It is never written
//     to the database and never logged. Without it, encryption is off.
//   * One fresh random data-encryption key (DEK) per content item. The DEK is
//     wrapped (encrypted) under the KEK with AES-256-GCM and AAD
//     "aletheia-dek-wrap/v1", so a wrapped DEK is useless without the KEK.
//   * The body is encrypted under its DEK with AES-256-GCM and AAD
//     "aletheia-content/v1:sha256:<hex of the plaintext>", which binds the
//     ciphertext to the content-addressed hash the release gate already verifies.
//   * Envelope format "aletheia.content-envelope/v1" (JSON). Decryption verifies
//     the GCM tag and re-checks SHA-256(plaintext) against the expected hash;
//     any mismatch fails closed.
//
// Scope honesty: this module plus the content_envelopes table (migration 004)
// encrypts a stored copy of a content body. The plaintext contents row is still
// written, because the release gate addresses payloads by SHA-256 of the
// plaintext and verifies that hash at execution. Removing the plaintext row is
// a separate cutover that changes payload addressing; it is NOT done here.
// Treat this as at-rest defence in depth for the envelope copy, not as proof
// that no plaintext copy exists on the host.

import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { sha256Hex } from "./hash.js";

export const ENVELOPE_FORMAT = "aletheia.content-envelope/v1";
const DEK_WRAP_AAD = "aletheia-dek-wrap/v1";
const CONTENT_AAD_PREFIX = "aletheia-content/v1:sha256:";

export interface ContentKek {
  /** "kek:" + first 16 hex chars of SHA-256(KEK bytes). Identifies, never reveals. */
  id: string;
  key: Buffer;
}

export interface ContentEnvelope {
  format: typeof ENVELOPE_FORMAT;
  kekId: string;
  /** Base64: DEK wrapped under the KEK (AES-256-GCM, 12-byte IV prepended in wrapIv). */
  dekWrapped: string;
  wrapIv: string;
  wrapTag: string;
  iv: string;
  ciphertext: string;
  tag: string;
}

/** Load the KEK from config. Returns null when encryption is not configured (off). */
export function loadContentKek(opts: { kekBase64?: string | null; kekFile?: string | null }): ContentKek | null {
  let raw: Buffer | null = null;
  if (opts.kekBase64) {
    raw = Buffer.from(opts.kekBase64, "base64");
  } else if (opts.kekFile) {
    raw = Buffer.from(readFileSync(opts.kekFile, "utf8").trim(), "base64");
  }
  if (raw === null) return null;
  if (raw.length !== 32) throw new Error("Content KEK must be exactly 32 bytes (base64 of 32 random bytes).");
  return { id: `kek:${sha256Hex(raw).slice(0, 16)}`, key: raw };
}

function seal(key: Buffer, plaintext: Buffer, aad: string): { iv: string; ciphertext: string; tag: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { iv: iv.toString("base64"), ciphertext: ciphertext.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

function open(key: Buffer, sealed: { iv: string; ciphertext: string; tag: string }, aad: string): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, "base64")), decipher.final()]);
}

/** Encrypt a plaintext body. The caller stores the envelope and verifies the hash on read. */
export function encryptContent(plaintext: string, kek: ContentKek): ContentEnvelope {
  const body = Buffer.from(plaintext, "utf8");
  const hash = sha256Hex(body);
  const dek = randomBytes(32);
  const wrapped = seal(kek.key, dek, DEK_WRAP_AAD);
  const sealed = seal(dek, body, `${CONTENT_AAD_PREFIX}${hash}`);
  return {
    format: ENVELOPE_FORMAT,
    kekId: kek.id,
    dekWrapped: wrapped.ciphertext,
    wrapIv: wrapped.iv,
    wrapTag: wrapped.tag,
    iv: sealed.iv,
    ciphertext: sealed.ciphertext,
    tag: sealed.tag,
  };
}

/**
 * Encrypt a plaintext body under a raw data-encryption key (DEK) directly.
 * F13 (v23 Phase 6): per-matter content copies are sealed under the
 * MATTER's data key, not under a fresh per-item DEK wrapped by the KEK —
 * so destroying the matter's key crypto-shreds every copy at once.
 * Same AAD binding as encryptContent: the ciphertext is bound to the
 * content-addressed hash the release gate verifies.
 */
export function encryptContentWithDek(plaintext: string, dek: Buffer): { iv: string; ciphertext: string; tag: string } {
  const body = Buffer.from(plaintext, "utf8");
  const hash = sha256Hex(body);
  return seal(dek, body, `${CONTENT_AAD_PREFIX}${hash}`);
}

/** Decrypt a body sealed by encryptContentWithDek; verifies the content hash. Throws on tampering or a destroyed/wrong key. */
export function decryptContentWithDek(sealed: { iv: string; ciphertext: string; tag: string }, dek: Buffer, expectedSha256: string): string {
  const plain = open(dek, sealed, `${CONTENT_AAD_PREFIX}${expectedSha256}`);
  const actual = sha256Hex(plain);
  if (actual.length !== expectedSha256.length || !timingSafeEqual(Buffer.from(actual), Buffer.from(expectedSha256))) {
    throw new Error("Decrypted content does not match its expected hash.");
  }
  return plain.toString("utf8");
}

// ---------------------------------------------------------------------------------------------
// Per-matter data keys (F13, v23 Phase 6). Each matter gets ONE random
// 32-byte data key, wrapped under the operator KEK with AES-256-GCM and
// AAD "aletheia-matter-key/v1:<matterId>", so a wrapped key copied into
// another matter's row cannot be unwrapped there. The KEK itself is held
// through the Phase 1 backend machinery's configuration surface
// (ALETHEIA_CONTENT_KEK_* today; the same ContentKek abstraction the
// key-service/KMS backends feed). Crypto-shredding a matter = overwriting
// the wrapped key material: every content copy sealed under that matter
// key becomes permanently undecryptable, while the hashes and signed
// commitments (which never depended on the key) keep verifying.
// ---------------------------------------------------------------------------------------------

export const MATTER_KEY_FORMAT = "aletheia.matter-data-key/v1";
const MATTER_KEY_AAD_PREFIX = "aletheia-matter-key/v1:";

export interface WrappedMatterKey {
  format: typeof MATTER_KEY_FORMAT;
  kekId: string;
  wrapIv: string;
  dekWrapped: string;
  wrapTag: string;
}

/** Wrap a matter's raw data key under the KEK, bound to the matter id. */
export function wrapMatterKey(dek: Buffer, kek: ContentKek, matterId: string): WrappedMatterKey {
  if (dek.length !== 32) throw new Error("Matter data key must be exactly 32 bytes.");
  const wrapped = seal(kek.key, dek, `${MATTER_KEY_AAD_PREFIX}${matterId}`);
  return { format: MATTER_KEY_FORMAT, kekId: kek.id, wrapIv: wrapped.iv, dekWrapped: wrapped.ciphertext, wrapTag: wrapped.tag };
}

/** Unwrap a matter's data key. Throws on a wrong KEK, wrong matter, or tampering. */
export function unwrapMatterKey(wrapped: WrappedMatterKey, kek: ContentKek, matterId: string): Buffer {
  if (wrapped.format !== MATTER_KEY_FORMAT) throw new Error("Unknown matter key format.");
  if (wrapped.kekId !== kek.id) throw new Error("Matter key was wrapped under a different KEK.");
  const dek = open(kek.key, { iv: wrapped.wrapIv, ciphertext: wrapped.dekWrapped, tag: wrapped.wrapTag }, `${MATTER_KEY_AAD_PREFIX}${matterId}`);
  if (dek.length !== 32) throw new Error("Unwrapped matter key has the wrong length.");
  return dek;
}

/**
 * Decrypt an envelope and verify the plaintext hashes to `expectedSha256`.
 * Throws on any tampering, wrong KEK, wrong envelope, or hash mismatch.
 */
export function decryptContent(envelope: ContentEnvelope, kek: ContentKek, expectedSha256: string): string {
  if (envelope.format !== ENVELOPE_FORMAT) throw new Error("Unknown content envelope format.");
  if (envelope.kekId !== kek.id) throw new Error("Content envelope was sealed under a different KEK.");
  const dek = open(kek.key, { iv: envelope.wrapIv, ciphertext: envelope.dekWrapped, tag: envelope.wrapTag }, DEK_WRAP_AAD);
  if (dek.length !== 32) throw new Error("Unwrapped DEK has the wrong length.");
  const plain = open(dek, { iv: envelope.iv, ciphertext: envelope.ciphertext, tag: envelope.tag }, `${CONTENT_AAD_PREFIX}${expectedSha256}`);
  const actual = sha256Hex(plain);
  if (actual.length !== expectedSha256.length || !timingSafeEqual(Buffer.from(actual), Buffer.from(expectedSha256))) {
    throw new Error("Decrypted content does not match its expected hash.");
  }
  return plain.toString("utf8");
}

// ---------------------------------------------------------------------------------------------
// Small secrets (TOTP) — same envelope construction, different AAD and format.
// A TOTP secret is short and has no content hash to bind to, so the envelope
// is bound to its owner by AAD "aletheia-secret/v1:totp:<userId>" (v22, D4):
// an envelope copied into another user's row cannot be decrypted under that
// user's load path. Decryption tries the owner-bound AAD first, then the
// legacy constant AAD, so envelopes sealed before v22 keep working until
// the user re-enrolls — legacy envelopes remain unbound by design (they are
// never silently rewritten) and loadTotpSecretAsync reports them via
// `ownerBound: false` so the UI can prompt re-enrollment. New enrollments
// are always owner-bound. See src/server/auth/totp-store.ts for storage.
// ---------------------------------------------------------------------------------------------

export const SECRET_ENVELOPE_FORMAT = "aletheia.totp-secret-envelope/v1";
const SECRET_AAD = "aletheia-secret/v1:totp";
const SECRET_AAD_PREFIX = "aletheia-secret/v1:totp:";

/** The AAD for a secret envelope: owner-bound when an owner id is given, legacy constant otherwise. */
export function secretAadForOwner(ownerId?: string | null): string {
  return ownerId ? `${SECRET_AAD_PREFIX}${ownerId}` : SECRET_AAD;
}

export interface SecretEnvelope {
  format: typeof SECRET_ENVELOPE_FORMAT;
  kekId: string;
  dekWrapped: string;
  wrapIv: string;
  wrapTag: string;
  iv: string;
  ciphertext: string;
  tag: string;
}

/** Envelope-wrap a short secret (TOTP base32 secret) under the KEK, bound to its owner when given. */
export function encryptSecret(secret: string, kek: ContentKek, ownerId?: string | null): SecretEnvelope {
  const dek = randomBytes(32);
  const wrapped = seal(kek.key, dek, DEK_WRAP_AAD);
  const sealed = seal(dek, Buffer.from(secret, "utf8"), secretAadForOwner(ownerId));
  return {
    format: SECRET_ENVELOPE_FORMAT,
    kekId: kek.id,
    dekWrapped: wrapped.ciphertext,
    wrapIv: wrapped.iv,
    wrapTag: wrapped.tag,
    iv: sealed.iv,
    ciphertext: sealed.ciphertext,
    tag: sealed.tag,
  };
}

function openSecretEnvelope(envelope: SecretEnvelope, kek: ContentKek, aad: string): string {
  const dek = open(kek.key, { iv: envelope.wrapIv, ciphertext: envelope.dekWrapped, tag: envelope.wrapTag }, DEK_WRAP_AAD);
  if (dek.length !== 32) throw new Error("Unwrapped DEK has the wrong length.");
  return open(dek, { iv: envelope.iv, ciphertext: envelope.ciphertext, tag: envelope.tag }, aad).toString("utf8");
}

/**
 * Unwrap a secret envelope, with owner binding. Throws on any tampering or
 * wrong KEK. When `ownerId` is given, the owner-bound AAD is tried first;
 * a legacy (pre-v22, constant-AAD) envelope is still accepted as a
 * migration path — see decryptSecretDetailed() to tell the two apart.
 */
export function decryptSecret(envelope: SecretEnvelope, kek: ContentKek, ownerId?: string | null): string {
  return decryptSecretDetailed(envelope, kek, ownerId).secret;
}

/**
 * Unwrap a secret envelope and report whether it was owner-bound.
 * `ownerBound` is true only when the owner-bound AAD verified. A legacy
 * envelope returns ownerBound: false. Throws when neither AAD verifies
 * (tampered envelope, wrong KEK, or an envelope bound to another owner).
 */
export function decryptSecretDetailed(
  envelope: SecretEnvelope,
  kek: ContentKek,
  ownerId?: string | null,
): { secret: string; ownerBound: boolean } {
  if (envelope.format !== SECRET_ENVELOPE_FORMAT) throw new Error("Unknown secret envelope format.");
  if (envelope.kekId !== kek.id) throw new Error("Secret envelope was sealed under a different KEK.");
  if (ownerId) {
    try {
      return { secret: openSecretEnvelope(envelope, kek, secretAadForOwner(ownerId)), ownerBound: true };
    } catch {
      // Fall through to the legacy AAD (pre-v22 envelope, migration path).
    }
  }
  return { secret: openSecretEnvelope(envelope, kek, SECRET_AAD), ownerBound: false };
}
