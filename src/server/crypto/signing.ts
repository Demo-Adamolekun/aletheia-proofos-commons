// Signed envelopes for Proof Spine records.
//
// signing input = UTF-8("aletheia-proofos/v1/signature\n") || UTF-8(canonical({alg, keyId, payload, signedAt}))
//
// The domain prefix keeps these signatures from being valid for any other protocol. Binding alg,
// keyId and signedAt into the signed bytes means none of them can be altered without breaking the
// signature. Every payload carries a `schema` field, so a signature on one record type cannot be
// presented as another. Full specification: docs/EVIDENCE_FORMAT.md §4.

import { verify as edVerify } from "node:crypto";
import { canonicalize } from "../../../core/canonical.js";
import { sha256Hex } from "./hash.js";
import { publicKeyFromRaw, type KeyMetadata, type KeyStore } from "./keystore.js";

export const SIGNATURE_DOMAIN = "aletheia-proofos/v1/signature\n";
// F5 (v23 Phase 1): purpose-separated domains. v1/v2 packages use the legacy
// domain above and are grandfathered. New purpose-bound signatures carry
// signature.purpose and are signed under the per-purpose domain.
export type KeyPurpose = "release" | "checkpoint" | "keyset";
export const PURPOSE_DOMAINS: Record<KeyPurpose, string> = {
  release: "aletheia-proofos/v1/release\n",
  checkpoint: "aletheia-proofos/v1/checkpoint\n",
  keyset: "aletheia-proofos/v1/keyset\n",
};
export function purposeForSchema(schema: string): KeyPurpose {
  if (schema.includes("keyset") || schema.includes("revocation")) return "keyset";
  if (schema.includes("transparency-sth") || schema.includes("checkpoint")) return "checkpoint";
  return "release";
}
export function domainForPurpose(purpose: KeyPurpose): string { return PURPOSE_DOMAINS[purpose]; }

export interface Signature {
  alg: "Ed25519";
  keyId: string;
  signedAt: string;
  value: string; // base64url
  purpose?: KeyPurpose;
}

export interface Envelope<T> {
  payload: T;
  signature: Signature;
}

export function signingInput(payload: unknown, alg: string, keyId: string, signedAt: string): Uint8Array {
  return new TextEncoder().encode(SIGNATURE_DOMAIN + canonicalize({ alg, keyId, payload, signedAt }));
}
export function signingInputForPurpose(payload: unknown, alg: string, keyId: string, signedAt: string, purpose: KeyPurpose): Uint8Array {
  return new TextEncoder().encode(domainForPurpose(purpose) + canonicalize({ alg, keyId, payload, purpose, signedAt }));
}
export interface SignerLike { sign(message: Uint8Array): { keyId: string; signature: Buffer }; readonly activeKeyId: string; }
export function signPayloadForPurpose<T extends { schema: string }>(signer: SignerLike, payload: T, signedAt: string, purpose: KeyPurpose = purposeForSchema(payload.schema)): Envelope<T> {
  const keyId = signer.activeKeyId;
  const { keyId: usedKeyId, signature } = signer.sign(signingInputForPurpose(payload, "Ed25519", keyId, signedAt, purpose));
  if (usedKeyId !== keyId) throw new Error("signing key changed during signing; retry");
  return { payload, signature: { alg: "Ed25519", keyId, signedAt, value: signature.toString("base64url"), purpose } };
}

/**
 * WP2: asynchronous signPayloadForPurpose — the release-record signing
 * path. Mirrors signPayloadForPurpose but signs through an AsyncSigner
 * (key service in production; the file adapter outside it), so no
 * release record is ever produced by a synchronous file-keystore sign.
 * New records are signed under their purpose domain (release records
 * pass purpose "release" explicitly); verification of old records is
 * unchanged (verifyEnvelope branches on signature.purpose presence).
 */
export async function signPayloadForPurposeAsync<T extends { schema: string }>(
  signer: { signAsync(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }>; readonly activeKeyId: string },
  payload: T,
  signedAt: string,
  purpose: KeyPurpose = purposeForSchema(payload.schema),
): Promise<Envelope<T>> {
  const keyId = signer.activeKeyId;
  const { keyId: usedKeyId, signature } = await signer.signAsync(signingInputForPurpose(payload, "Ed25519", keyId, signedAt, purpose));
  if (usedKeyId !== keyId) throw new Error("signing key changed during signing; retry");
  return { payload, signature: { alg: "Ed25519", keyId, signedAt, value: signature.toString("base64url"), purpose } };
}

export function signPayload<T extends { schema: string }>(keystore: KeyStore, payload: T, signedAt: string): Envelope<T> {
  const keyId = keystore.activeKeyId;
  const { keyId: usedKeyId, signature } = keystore.sign(signingInput(payload, "Ed25519", keyId, signedAt));
  if (usedKeyId !== keyId) throw new Error("signing key changed during signing; retry");
  return { payload, signature: { alg: "Ed25519", keyId, signedAt, value: signature.toString("base64url") } };
}

/**
 * Asynchronous signPayload for remote signers (v21, V18-EVID-003): the
 * key service and cloud KMS sign over HTTP and expose signAsync() instead
 * of the synchronous sign(). Same envelope, same domain prefix, same
 * binding of alg/keyId/signedAt — only the transport differs. This is the
 * seam an async appendEvent() refactor (src/server/events.ts) uses to sign
 * matter-event attestations without loading a file key: the synchronous
 * signPayload() above cannot await an HTTP call inside a SQLite
 * transaction, so the call site must sign before opening the transaction.
 */
export async function signPayloadAsync<T extends { schema: string }>(
  signer: { signAsync(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }>; activeKeyId: string },
  payload: T,
  signedAt: string,
): Promise<Envelope<T>> {
  const keyId = signer.activeKeyId;
  const { keyId: usedKeyId, signature } = await signer.signAsync(signingInput(payload, "Ed25519", keyId, signedAt));
  if (usedKeyId !== keyId) throw new Error("signing key changed during signing; retry");
  return { payload, signature: { alg: "Ed25519", keyId, signedAt, value: signature.toString("base64url") } };
}

export function envelopeHash(envelope: Envelope<unknown>): string {
  return sha256Hex(canonicalize(envelope));
}

/** Server-side verification against the local keyset (the offline verifiers re-implement this).
 * Fail-closed shape checks (v22): the payload must be an object with a
 * non-empty string `schema` — a signature on a schemaless payload must not
 * be accepted as a record of any type — and a signature dated in the future
 * (beyond 5 minutes of clock skew) is rejected as SIGNED_IN_FUTURE, so a
 * compromised key cannot pre-date signatures into a validity window that
 * has not started yet. The future check applies by default against the
 * wall clock; pass `{ nowIso }` to verify a historical record as of a
 * different time (chain verification passes the event's own occurredAt).
 * Existing revocation/validity/unknown-key checks are unchanged. Callers
 * that verify historical records should pass the verification time
 * explicitly instead of relying on the wall clock. */
export function verifyEnvelope(
  envelope: Envelope<unknown>,
  keys: readonly KeyMetadata[],
  opts: { nowIso?: string; maxFutureSkewMs?: number } = {},
): { valid: boolean; reason: string } {
  const sig = envelope.signature;
  if (sig.alg !== "Ed25519") return { valid: false, reason: "UNSUPPORTED_ALGORITHM" };
  const payload = envelope.payload as { schema?: unknown } | null;
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.schema !== "string" || payload.schema.length === 0) {
    return { valid: false, reason: "MALFORMED_ENVELOPE" };
  }
  const nowMs = opts.nowIso ? Date.parse(opts.nowIso) : Date.now();
  if (!Number.isNaN(nowMs) && Date.parse(sig.signedAt) > nowMs + (opts.maxFutureSkewMs ?? 5 * 60 * 1000)) {
    return { valid: false, reason: "SIGNED_IN_FUTURE" };
  }
  const key = keys.find((k) => k.keyId === sig.keyId);
  if (!key) return { valid: false, reason: "UNKNOWN_KEY" };
  const expectedPurpose = purposeForSchema(payload.schema);
  if (sig.purpose && sig.purpose !== expectedPurpose) return { valid: false, reason: "KEY_PURPOSE_VIOLATION" };
  const keyPurpose = (key as unknown as { purpose?: string }).purpose;
  if (keyPurpose && keyPurpose !== expectedPurpose) return { valid: false, reason: "KEY_PURPOSE_VIOLATION" };
  if (key.status === "revoked") return { valid: false, reason: "KEY_REVOKED" };
  if (sig.signedAt < key.validFrom || (key.validUntil !== null && sig.signedAt > key.validUntil)) {
    return { valid: false, reason: "SIGNED_OUTSIDE_KEY_VALIDITY" };
  }
  const ok = edVerify(
    null,
    sig.purpose ? signingInputForPurpose(envelope.payload, sig.alg, sig.keyId, sig.signedAt, sig.purpose) : signingInput(envelope.payload, sig.alg, sig.keyId, sig.signedAt),
    publicKeyFromRaw(key.publicKey),
    Buffer.from(sig.value, "base64url"),
  );
  return ok ? { valid: true, reason: "OK" } : { valid: false, reason: "BAD_SIGNATURE" };
}
