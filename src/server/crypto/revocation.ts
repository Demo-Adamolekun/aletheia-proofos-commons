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
  /** F7 (v23 Phase 3): earliest moment the key may have been exposed.
   * Optional for v1-list compatibility: an entry WITHOUT it has no time
   * dimension and revokes every signature the key ever made, as before.
   * An entry WITH it lets a signature survive when the verifier has
   * independent proof the record existed before this moment (a pinned
   * TSA token, or inclusion in a checkpoint from before that time) —
   * the signature's own self-asserted signedAt is never such proof. */
  compromisedAfter?: string | null;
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
    .map((k) => ({ keyId: k.keyId, revokedAt: k.revokedAt ?? k.validUntil ?? issuedAt, reason: k.revocationReason ?? "revoked", compromisedAfter: k.compromisedAfter ?? null }));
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

// ---------------------------------------------------------------------------
// F7 (v23 Phase 3): ROOT-SIGNED revocation statements.
//
// A revocation statement is signed by the offline institution root (the
// Phase 1 root/keyset machinery: same keyset purpose domain, same
// envelope shape as a keyset statement), NOT by a working key — a
// compromised working key must not be able to author its own
// compromisedAfter. Each entry carries compromisedAfter (the earliest
// moment the key may have been exposed) plus a reason. Verifiers report
// three outcomes for a signature from a revoked key: valid (not
// revoked); "valid before compromise" — only with independent proof the
// record existed before compromisedAfter (a pinned TSA token, or
// inclusion in a checkpoint from before that time), naming the proof;
// invalid (revoked, no such proof). A self-asserted signedAt is NOT
// proof. No real root key exists yet: the OWNER hardware-token ceremony
// is pending; test roots are generated at test time, labelled test-only.

import { verify as edVerify } from "node:crypto";
import { rootFingerprintFor, type RootSignerLike } from "./keyset.js";
import { domainForPurpose, type Signature as Sig } from "./signing.js";
import { publicKeyFromRaw } from "./keystore.js";

export const REVOCATION_STATEMENT_FORMAT = "aletheia.revocation-statement/v1";
export const REVOCATION_STATEMENT_SCHEMA = "aletheia.revocation-statement/v1";

export interface RootRevocationEntry {
  keyId: string;
  compromisedAfter: string | null; // ISO-8601 UTC ms, or null = no time dimension
  revokedAt: string;
  reason: string;
}
export interface RevocationStatementPayload {
  schema: typeof REVOCATION_STATEMENT_SCHEMA;
  format: typeof REVOCATION_STATEMENT_FORMAT;
  issuer: string;
  issuedAt: string;
  rootPublicKey: string;
  entries: RootRevocationEntry[];
}
export interface RevocationStatement {
  format: typeof REVOCATION_STATEMENT_FORMAT;
  issuer: string;
  issuedAt: string;
  rootFingerprint: string;
  rootPublicKey: string;
  entries: RootRevocationEntry[];
  signature: Sig;
}

export function signRootRevocationStatement(
  root: RootSignerLike,
  input: { issuer: string; issuedAt: string; entries: RootRevocationEntry[] },
): RevocationStatement {
  const rootMeta = root.activeKeyMetadata();
  const payload: RevocationStatementPayload = {
    schema: REVOCATION_STATEMENT_SCHEMA, format: REVOCATION_STATEMENT_FORMAT,
    issuer: input.issuer, issuedAt: input.issuedAt, rootPublicKey: rootMeta.publicKey, entries: input.entries,
  };
  const message = new TextEncoder().encode(
    domainForPurpose("keyset") + canonicalize({ alg: "Ed25519", keyId: rootMeta.keyId, payload, purpose: "keyset", signedAt: input.issuedAt }),
  );
  const { signature } = root.sign(message);
  return {
    format: REVOCATION_STATEMENT_FORMAT, issuer: input.issuer, issuedAt: input.issuedAt,
    rootFingerprint: rootFingerprintFor(rootMeta.publicKey), rootPublicKey: rootMeta.publicKey,
    entries: input.entries,
    signature: { alg: "Ed25519", keyId: rootMeta.keyId, signedAt: input.issuedAt, value: signature.toString("base64url"), purpose: "keyset" },
  };
}

export function verifyRootRevocationStatement(
  stmt: RevocationStatement,
  pinnedRootFingerprint?: string,
): { valid: boolean; reason: string } {
  if (!stmt || stmt.format !== REVOCATION_STATEMENT_FORMAT || !Array.isArray(stmt.entries)) {
    return { valid: false, reason: "MALFORMED_REVOCATION_STATEMENT" };
  }
  const fp = rootFingerprintFor(stmt.rootPublicKey);
  if (fp !== stmt.rootFingerprint) return { valid: false, reason: "ROOT_FINGERPRINT_MISMATCH" };
  if (pinnedRootFingerprint && pinnedRootFingerprint.toLowerCase() !== fp.toLowerCase()) {
    return { valid: false, reason: "ROOT_FINGERPRINT_MISMATCH" };
  }
  for (const e of stmt.entries) {
    if (typeof e.keyId !== "string" || typeof e.reason !== "string" || (e.compromisedAfter !== null && typeof e.compromisedAfter !== "string")) {
      return { valid: false, reason: "MALFORMED_REVOCATION_STATEMENT" };
    }
  }
  const payload: RevocationStatementPayload = {
    schema: REVOCATION_STATEMENT_SCHEMA, format: REVOCATION_STATEMENT_FORMAT,
    issuer: stmt.issuer, issuedAt: stmt.issuedAt, rootPublicKey: stmt.rootPublicKey, entries: stmt.entries,
  };
  const message = new TextEncoder().encode(
    domainForPurpose("keyset") + canonicalize({ alg: "Ed25519", keyId: stmt.signature.keyId, payload, purpose: "keyset", signedAt: stmt.signature.signedAt }),
  );
  const ok = edVerify(null, message, publicKeyFromRaw(stmt.rootPublicKey), Buffer.from(stmt.signature.value, "base64url"));
  return ok ? { valid: true, reason: "OK" } : { valid: false, reason: "BAD_REVOCATION_STATEMENT_SIGNATURE" };
}
