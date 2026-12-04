/**
 * Proof Spine records.
 *
 * Supporting records (policy, protected action, approvals, consents, redaction
 * reviews, revocations, documents) are canonical JSON, unsigned, and bound into
 * the signed records by hash. The five signed Proof Spine records are:
 *
 *   ReleaseGateEvaluation  the gate's decision, with the exact inputs it saw (by hash)
 *   ReplayVerification     the decision function re-run on those inputs reproduced it
 *   MatterLedgerRecord     the head of the hash-chained matter ledger
 *   VerificationManifest   every entry of an evidence package, its Merkle root, and
 *                          the revocation list the package is bound to
 *   ExportReceipt          who exported which package, to whom, when
 *
 * plus the RevocationList, signed by a separate revocations key.
 * schemas.json defines each format exactly.
 */
import { canonicalBytes, type Hash } from './canonical.ts';
import type { AuthorizationState } from './authorization.ts';
import type { KeyPurpose, KeyService, Signature } from './keys.ts';

/** UTC, millisecond precision, e.g. 2026-12-03T09:00:00.000Z (sorts lexicographically). */
export type Timestamp = string;

// ── Supporting records ──────────────────────────────────────────────────────

export interface Rule {
  readonly actionKind: string;
  readonly minApprovals: number;
  readonly requireConsent: boolean;
  readonly requireRedactionReview: boolean;
}

export interface Policy {
  readonly type: 'Policy';
  readonly version: 1;
  readonly policyId: string;
  readonly revision: number;
  readonly status: 'draft' | 'active' | 'retired';
  readonly rules: readonly Rule[];
}

export interface DocumentRef {
  readonly name: string;
  /** Salted commitment: the hash of the Document record. Reveals nothing about the content. */
  readonly commitment: Hash;
}

/** Provenance of an action that started as an advisor's recommendation. */
export interface Adoption {
  readonly recommendationId: string;
  readonly advisor: string;
  readonly advisoryOnly: true;
}

export interface ProtectedAction {
  readonly type: 'ProtectedAction';
  readonly version: 1;
  readonly actionId: string;
  readonly matterId: string;
  readonly kind: string;
  readonly proposerId: string;
  readonly summary: string;
  readonly recipient: string;
  readonly documents: readonly DocumentRef[];
  readonly adoptedFrom: Adoption | null;
}

export interface Approval {
  readonly type: 'Approval';
  readonly version: 1;
  readonly approvalId: string;
  readonly actionId: string;
  /** The exact version approved. */
  readonly actionHash: Hash;
  readonly approverId: string;
  readonly approvedAt: Timestamp;
}

export interface Consent {
  readonly type: 'Consent';
  readonly version: 1;
  readonly consentId: string;
  readonly matterId: string;
  readonly subjectId: string;
  /** The action kind consented to. */
  readonly purpose: string;
  readonly grantedAt: Timestamp;
  readonly expiresAt: Timestamp;
}

export interface RedactionReview {
  readonly type: 'RedactionReview';
  readonly version: 1;
  readonly reviewId: string;
  readonly actionId: string;
  readonly actionHash: Hash;
  readonly reviewerId: string;
  readonly outcome: 'approved' | 'changes_required';
  readonly reviewedAt: Timestamp;
}

export interface Revocation {
  readonly type: 'Revocation';
  readonly version: 1;
  readonly revocationId: string;
  readonly targetHash: Hash;
  readonly reason: string;
  readonly revokedBy: string;
  readonly revokedAt: Timestamp;
}

export interface DocumentRecord {
  readonly type: 'Document';
  readonly version: 1;
  readonly name: string;
  /** 32 random bytes, hex: makes the commitment impossible to guess from likely content. */
  readonly salt: string;
  readonly content: string;
}

export interface MatterSnapshot {
  readonly matterId: string;
  readonly status: string;
}

// ── Signed records ──────────────────────────────────────────────────────────

export interface SignedRecord<B> {
  readonly body: B;
  readonly signature: Signature;
}

export interface CheckResult {
  readonly id: string;
  readonly pass: boolean;
  readonly reason: string;
}

/** The gate's inputs as stored: scalars inline, records by hash. */
export interface GateInputRefs {
  readonly now: Timestamp;
  readonly registeredPolicyHash: Hash;
  readonly policy: Hash;
  readonly matter: MatterSnapshot;
  readonly action: Hash;
  readonly approvals: readonly Hash[];
  readonly consents: readonly Hash[];
  readonly redactionReviews: readonly Hash[];
  readonly revocations: readonly Hash[];
  readonly executionCount: number;
}

export interface ReleaseGateEvaluation {
  readonly type: 'ReleaseGateEvaluation';
  readonly version: 1;
  readonly evaluationId: string;
  readonly decisionFunction: 'release-gate/1';
  readonly matterId: string;
  readonly actionId: string;
  readonly inputs: GateInputRefs;
  readonly decision: 'PERMIT' | 'DENY';
  readonly checks: readonly CheckResult[];
}

export interface ReplayVerification {
  readonly type: 'ReplayVerification';
  readonly version: 1;
  /** Hash of the signed ReleaseGateEvaluation that was replayed. */
  readonly evaluation: Hash;
  readonly decisionFunction: 'release-gate/1';
  readonly replayedAt: Timestamp;
  readonly reproduced: boolean;
  readonly decision: 'PERMIT' | 'DENY';
}

export interface MatterLedgerRecord {
  readonly type: 'MatterLedgerRecord';
  readonly version: 1;
  readonly matterId: string;
  readonly actionId: string;
  readonly head: Hash;
  readonly eventCount: number;
  readonly state: AuthorizationState;
  readonly recordedAt: Timestamp;
}

export interface ManifestEntry {
  readonly path: string;
  readonly hash: Hash;
}

export interface VerificationManifest {
  readonly type: 'VerificationManifest';
  readonly version: 1;
  readonly packageId: string;
  readonly matterId: string;
  readonly actionId: string;
  readonly createdAt: Timestamp;
  readonly disclosure: 'full' | 'hashes-only';
  readonly revocationList: { readonly hash: Hash; readonly sequence: number };
  readonly entries: readonly ManifestEntry[];
  readonly merkleRoot: Hash;
}

export interface ExportReceipt {
  readonly type: 'ExportReceipt';
  readonly version: 1;
  readonly packageId: string;
  /** Hash of the signed VerificationManifest. */
  readonly manifest: Hash;
  readonly merkleRoot: Hash;
  readonly entryCount: number;
  readonly revocationList: Hash;
  readonly exportedBy: string;
  readonly recipient: string;
  readonly exportedAt: Timestamp;
}

export interface RevocationList {
  readonly type: 'RevocationList';
  readonly version: 1;
  readonly sequence: number;
  readonly issuedAt: Timestamp;
  readonly revokedKeys: readonly { readonly keyId: string; readonly revokedAt: Timestamp; readonly reason: string }[];
  readonly revokedRecords: readonly { readonly hash: Hash; readonly revokedAt: Timestamp; readonly reason: string }[];
}

/** Sign the canonical JSON of a record body. The body's `type` field separates record kinds. */
export function signRecord<B extends { readonly type: string; readonly version: 1 }>(
  keys: KeyService,
  purpose: KeyPurpose,
  body: B,
): SignedRecord<B> {
  return Object.freeze({ body, signature: keys.sign(purpose, canonicalBytes(body)) });
}

export function documentRecord(name: string, content: string, salt: string): DocumentRecord {
  if (!/^[0-9a-f]{64}$/.test(salt)) throw new Error('a document salt is 32 random bytes, lowercase hex');
  return Object.freeze({ type: 'Document', version: 1, name, salt, content });
}
