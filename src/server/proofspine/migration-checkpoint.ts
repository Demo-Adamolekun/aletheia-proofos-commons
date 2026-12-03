// Aletheia ProofOS v19 — trusted migration checkpoint for legacy (v17) matters.
//
// Problem: v17 matter events were never signed. A migration must NOT
// retroactively sign them — a signature would imply provenance the migration
// cannot establish (docs/archive/V18_FINAL_REPORT.md; GAP V18-EVID-001).
//
// What a checkpoint IS: an administrator-signed statement, made at migration
// time, that a legacy chain was observed with a given head and length:
//   { schema, scope, legacyEventCount, legacyHead: {seq, eventHash},
//     checkpointHash, note, signature }
// where checkpointHash = SHA-256(canonical({scope, legacyHead, legacyEventCount})).
//
// What it is NOT: it does not re-sign history, it does not attest individual
// legacy events, and it does not make a legacy matter releasable on its own.
// A legacy matter becomes releasable only when its post-migration events are
// signed (v18/v19 attestations) AND a checkpoint covers the pre-migration
// prefix. The gate check (requireAuthenticatedChain, src/server/events.ts)
// accepts a matter whose events 1..N match a verified checkpoint head and
// whose events N+1.. carry valid attestations; without either, it denies.
// The checkpoint's `note` says this in plain language inside the signed
// payload so no reader can mistake it for a re-signature.

import { canonicalize } from "../../../core/canonical.js";
import { sha256Hex } from "../crypto/hash.js";
import { signPayload, verifyEnvelope, type Envelope } from "../crypto/signing.js";
import type { KeyMetadata, KeyStore } from "../crypto/keystore.js";
import type { ChainEvent } from "../events.js";

export const CHECKPOINT_SCHEMA = "aletheia.migration-checkpoint/v1";
export const CHECKPOINT_NOTE =
  "This checkpoint records the observed head of a legacy (pre-signature) event chain at migration time. " +
  "It does NOT re-sign that history and does NOT attest individual legacy events.";

export interface MigrationCheckpoint {
  schema: typeof CHECKPOINT_SCHEMA;
  scope: string;
  legacyEventCount: number;
  legacyHead: { seq: number; eventHash: string | null };
  checkpointHash: string;
  note: string;
  createdAt: string;
  createdBy: string;
}

export type SignedMigrationCheckpoint = Envelope<MigrationCheckpoint>;

export function checkpointHashFor(scope: string, legacyHead: { seq: number; eventHash: string | null }, legacyEventCount: number): string {
  return sha256Hex(canonicalize({ scope, legacyHead, legacyEventCount }));
}

/** Create a checkpoint over the current head of a legacy chain. Caller supplies the observed events. */
export function createMigrationCheckpoint(
  signer: KeyStore,
  input: { scope: string; legacyEvents: readonly ChainEvent[]; createdAt: string; createdBy: string },
): SignedMigrationCheckpoint {
  const last = input.legacyEvents[input.legacyEvents.length - 1];
  const legacyHead = { seq: last ? last.seq : 0, eventHash: last ? last.eventHash : null };
  const payload: MigrationCheckpoint = {
    schema: CHECKPOINT_SCHEMA,
    scope: input.scope,
    legacyEventCount: input.legacyEvents.length,
    legacyHead,
    checkpointHash: checkpointHashFor(input.scope, legacyHead, input.legacyEvents.length),
    note: CHECKPOINT_NOTE,
    createdAt: input.createdAt,
    createdBy: input.createdBy,
  };
  return signPayload(signer, payload, input.createdAt);
}

/**
 * Verify a checkpoint: signature valid, checkpointHash recomputes, note is the
 * exact non-re-signing text, and — when the legacy events are supplied — the
 * supplied prefix really does end at the checkpoint head. Returns the reason
 * for failure; `valid` is true only when every check passes.
 */
export function verifyMigrationCheckpoint(
  checkpoint: SignedMigrationCheckpoint,
  keys: readonly KeyMetadata[],
  legacyEvents?: readonly ChainEvent[],
): { valid: boolean; reason: string } {
  const p = checkpoint?.payload;
  if (!p || p.schema !== CHECKPOINT_SCHEMA) return { valid: false, reason: "BAD_CHECKPOINT_SCHEMA" };
  if (p.note !== CHECKPOINT_NOTE) return { valid: false, reason: "CHECKPOINT_NOTE_CHANGED" };
  if (p.checkpointHash !== checkpointHashFor(p.scope, p.legacyHead, p.legacyEventCount)) {
    return { valid: false, reason: "CHECKPOINT_HASH_MISMATCH" };
  }
  if (!verifyEnvelope(checkpoint, keys).valid) return { valid: false, reason: "BAD_CHECKPOINT_SIGNATURE" };
  if (legacyEvents) {
    if (legacyEvents.length !== p.legacyEventCount) return { valid: false, reason: "CHECKPOINT_EVENT_COUNT_MISMATCH" };
    const last = legacyEvents[legacyEvents.length - 1];
    if (p.legacyHead.seq !== (last ? last.seq : 0) || p.legacyHead.eventHash !== (last ? last.eventHash : null)) {
      return { valid: false, reason: "CHECKPOINT_HEAD_MISMATCH" };
    }
  }
  return { valid: true, reason: "OK" };
}
