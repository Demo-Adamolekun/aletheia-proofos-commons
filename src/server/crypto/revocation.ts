// Aletheia ProofOS v19 — signed key revocation list.
//
// A revocation list is a signed, dated statement of which keys are revoked:
//   { format: "aletheia.key-revocation-list/v1", issuer, issuedAt, entries: [...],
//     signature: { alg, keyId, signedAt, value } }
// The signature is Ed25519 over the v1 signature domain prefix + canonical
// { alg, keyId, payload: { schema, format, issuer, issuedAt, entries }, signedAt },
// i.e. the same envelope scheme as every other signed record (docs/EVIDENCE_FORMAT.md §4),
// with payload schema "aletheia.key-revocation-list/v1".
//
// Semantics (same as the trusted-keys file, docs/CRYPTOGRAPHY.md §4):
// revocation applies to EVERY signature the key ever made, because signedAt is
// asserted by the signer and a compromised key can backdate. A verifier that
// has a current revocation list must reject a revoked key even if the
// trusted-keys file it was given still lists the key as active; the list is
// the fresher statement. An empty list (no entries) is valid and means
// "no revocations as of issuedAt".
//
// The list itself must be signed by a key the verifier trusts (normally the
// institution's current active key, or a dedicated revocation key). A list
// whose signature does not verify, or is signed by an unknown/revoked key,
// is ignored AND reported as an error by the verifiers — a bad list must not
// silently downgrade to "no revocations".

import { canonicalize } from "../../../core/canonical.js";
import { recordHash } from "./hash.js";
import { SIGNATURE_DOMAIN, type Envelope, type Signature } from "./signing.js";
import type { KeyMetadata, KeyStore } from "./keystore.js";
import type { AsyncSigner } from "./signer.js";
import { signPayload, verifyEnvelope } from "./signing.js";

export const REVOCATION_LIST_FORMAT = "aletheia.key-revocation-list/v1";
export const REVOCATION_LIST_SCHEMA = "aletheia.key-revocation-list/v1";

export interface RevocationEntry {
  keyId: string;
  revokedAt: string; // ISO-8601 UTC ms
  reason: string;
}

export interface RevocationListPayload {
  schema: typeof REVOCATION_LIST_SCHEMA;
  format: typeof REVOCATION_LIST_FORMAT;
  issuer: string;
  issuedAt: string;
  entries: RevocationEntry[];
}

export interface RevocationList {
  format: typeof REVOCATION_LIST_FORMAT;
  issuer: string;
  issuedAt: string;
  entries: RevocationEntry[];
  signature: Signature;
}

export function revocationListPayload(list: Pick<RevocationList, "issuer" | "issuedAt" | "entries">): RevocationListPayload {
  return { schema: REVOCATION_LIST_SCHEMA, format: REVOCATION_LIST_FORMAT, issuer: list.issuer, issuedAt: list.issuedAt, entries: list.entries };
}

/** Sign a revocation list with a KeyStore (or any Signer-shaped store with sign/activeKeyId). */
export function signRevocationList(
  signer: Pick<KeyStore, "sign" | "activeKeyId">,
  input: { issuer: string; issuedAt: string; entries: RevocationEntry[] },
): RevocationList {
  const payload = revocationListPayload(input);
  const envelope: Envelope<RevocationListPayload> = signPayload(
    signer as KeyStore,
    payload,
    input.issuedAt,
  );
  return { format: REVOCATION_LIST_FORMAT, issuer: input.issuer, issuedAt: input.issuedAt, entries: input.entries, signature: envelope.signature };
}

/**
 * The institution's CURRENT signed revocation list, built from the keystore
 * that signs evidence: every key whose metadata status is "revoked" (the
 * state the CLI and the two-person key/revoke flow write via
 * KeyStore.revoke) becomes an entry, and the list is signed by the current
 * active key — the same construction the key service uses for its list
 * (key-service.ts signList) and the tests use via signRevocationList.
 * An empty list is a valid signed statement that nothing is revoked.
 * This is the list the v2 evidence export embeds and binds into its
 * manifest (export-v2.ts, revocationListHash): building it at export time
 * means a revocation recorded after startup is reflected in the next
 * export, not a stale snapshot.
 */
export function currentRevocationList(
  keystore: Pick<KeyStore, "sign" | "activeKeyId" | "list">,
  issuer: string,
  issuedAt: string,
): RevocationList {
  const entries: RevocationEntry[] = keystore
    .list()
    .filter((k) => k.status === "revoked")
    .map((k) => ({ keyId: k.keyId, revokedAt: k.revokedAt ?? k.validUntil ?? issuedAt, reason: k.revocationReason ?? "revoked" }));
  return signRevocationList(keystore, { issuer, issuedAt, entries });
}

/**
 * WP2 (Build 5): the revocation list the app serves and embeds — NEVER
 * file-signed in production. In production the list comes from the key
 * service: KeyServiceSigner.revocationList() returns the service's own
 * signed list (key-service.ts signList; the service signs its list with
 * its active key — in WP2 that is the same key that signs release
 * records; a dedicated keyset-purpose key is the recorded follow-up,
 * ADR 039). A production release signer that cannot supply the service
 * list fails closed here rather than falling back to a file signature.
 * Outside production the file-keystore behaviour is unchanged.
 */
export async function resolveRevocationList(
  app: {
    keystore: Pick<KeyStore, "sign" | "activeKeyId" | "list">;
    releaseSigner: AsyncSigner;
    config: { institutionName: string };
    clock: { now(): Date };
  },
  env: NodeJS.ProcessEnv = process.env,
): Promise<RevocationList> {
  if (env["NODE_ENV"] === "production") {
    const svc = app.releaseSigner as AsyncSigner & { revocationList?: () => Promise<RevocationList> };
    if (typeof svc.revocationList !== "function") {
      throw new Error("production revocation list must come from the key service: the release signer cannot supply one — refusing to file-sign a revocation list in production");
    }
    return svc.revocationList();
  }
  return currentRevocationList(app.keystore, app.config.institutionName, app.clock.now().toISOString());
}

/** Verify a revocation list's own signature against trusted keys. */
export function verifyRevocationListSignature(
  list: RevocationList,
  keys: readonly KeyMetadata[],
): { valid: boolean; reason: string } {
  if (!list || list.format !== REVOCATION_LIST_FORMAT || !Array.isArray(list.entries)) {
    return { valid: false, reason: "MALFORMED_REVOCATION_LIST" };
  }
  const envelope: Envelope<RevocationListPayload> = {
    payload: revocationListPayload(list),
    signature: list.signature,
  };
  return verifyEnvelope(envelope, keys);
}

/** Key IDs revoked by a (signature-verified) list. */
export function revokedKeyIds(list: RevocationList): Set<string> {
  return new Set(list.entries.map((e) => e.keyId));
}

/**
 * The manifest's commitment to the embedded revocation list (v22, D1):
 * SHA-256 of the canonical JSON of the full list object as embedded,
 * including its signature. The v2 manifest carries this digest as
 * `revocationListHash`; a verifier that finds the embedded list does not
 * match the digest rejects the package instead of trusting the list — so a
 * stale (or tampered) list cannot be swapped into an export that committed
 * to a different list. The independent verifiers (core/verify-core.js,
 * verifier/python/aletheia_verify.py) compute the same digest from the
 * embedded object; the digest is of the list itself, not of any signature
 * envelope, so no key material is needed to check it.
 */
export function revocationListDigest(list: RevocationList): string {
  return recordHash(list);
}

/** True if the key is revoked by the list (list signature must already be verified). */
export function isKeyRevoked(list: RevocationList | null, keyId: string): boolean {
  if (!list) return false;
  return list.entries.some((e) => e.keyId === keyId);
}

/** Canonical bytes the revocation-list signature covers (for independent verifiers). */
export function revocationSigningInput(list: RevocationList): Uint8Array {
  return new TextEncoder().encode(
    SIGNATURE_DOMAIN +
      canonicalize({
        alg: list.signature.alg,
        keyId: list.signature.keyId,
        payload: revocationListPayload(list),
        signedAt: list.signature.signedAt,
      }),
  );
}
