// Builds the release gate's input from the database — and only from the database.
//
// Async Postgres cutover (v21, full): the synchronous buildSnapshot (SQLite,
// app.db) is deleted. This module now runs on the v21 store (Postgres by
// default; SqliteStore fallback) with the async event append. Same guarantee
// as before:
//   * approvals, consents and redaction reviews are re-hashed and checked against their stored
//     hashes, their indexed columns, and their attestation event in the matter's hash chain;
//   * reviewer and requester roles and account status are read as they are *now*, not as they were;
//   * revocations are looked up now;
//   * the document's redaction findings are recomputed from the stored payload now.
// Nothing here reads the HTTP request.
//
// Differences from the deleted SQLite original, all mechanical:
//   * every read goes through the store/tx the caller passes in (pass a TxStore
//     to share the caller's SERIALIZABLE transaction, as the gate does);
//   * chain authentication is requireAuthenticatedChainsAsync (events.ts);
//   * roles come from a direct user_roles read (getRoles has no Async variant;
//     the auth slice owns it — the query below is the same data, not a sync call);
//   * content comes from the plaintext contents row (getContentAsync). An
//     envelope-only payload (production-shaped config) reads as not intact and
//     fails closed here; the production gate (execution-pg.ts, buildSnapshotPg)
//     is the envelope-aware path and is unchanged.

import { scanForEvidence } from "../../../core/redaction-scan.js";
import { GATE_INPUT_SCHEMA, type GateSnapshot } from "../../../core/gate-decision.js";
import type { AppContext } from "../context.js";
import type { Store, TxStore } from "../db/store.js";
import { hasAttestationAsync, matterScope, requireAuthenticatedChainsAsync } from "../events.js";
import { openRecord } from "../crypto/hash.js";
import { getActionRowAsync, type Recipient } from "../domain/actions.js";
import { getMatterRowAsync } from "../domain/matters.js";
import { getContentAsync } from "../domain/contents.js";
import { getActivePolicyAsync, type ActivePolicy } from "../domain/policies.js";
import {
  buildContradictionEntries,
  buildManualPathBlock,
  type ContradictionSnapshotRow,
  type DispositionSnapshotRow,
  type ManualPathSnapshotRow,
} from "./snapshot-proof-objects.js";
import { grievanceShadowReviewField } from "../domain/grievance-review.js";
import type { ApprovalRecord } from "../domain/approvals.js";
import type { ConsentRecord } from "../domain/consents.js";
import type { RedactionReviewRecord } from "../domain/redaction-reviews.js";

const ROLES = new Set(["admin", "caseworker", "reviewer", "auditor"]);

async function person(db: Store | TxStore, userId: string): Promise<{ active: boolean; roles: string[]; tenantIds: string[] }> {
  const row = await db.get<{ status: string }>("SELECT status FROM users WHERE id = ?", userId);
  if (!row) return { active: false, roles: [], tenantIds: [] };
  const roles = (await db.all<{ role: string }>("SELECT role FROM user_roles WHERE user_id = ? ORDER BY role", userId))
    .map((r) => r.role)
    .filter((r) => ROLES.has(r));
  // v22 tenant binding (migration 011): memberships from user_tenants.
  // A missing table (pre-011 database) degrades to no memberships.
  let tenantIds: string[] = [];
  try {
    tenantIds = (await db.all<{ tenant_id: string }>("SELECT tenant_id FROM user_tenants WHERE user_id = ? ORDER BY tenant_id", userId)).map(
      (r) => r.tenant_id,
    );
  } catch {
    tenantIds = [];
  }
  return { active: row.status === "active", roles, tenantIds };
}

export interface BuiltSnapshot {
  snapshot: GateSnapshot;
  policy: ActivePolicy;
}

/**
 * Build the gate input from the store. `tx`, when given, is the caller's
 * transaction (the gate's SERIALIZABLE transaction); otherwise reads go
 * through app.store directly. Fail closed for unsigned, altered or legacy
 * v17 event histories: the gate checks BOTH chains — the matter chain and
 * the system chain. A missing system attestation denies the release just
 * like a missing matter attestation. Legacy prefixes are covered only by a
 * verified migration checkpoint (see events.requireAuthenticatedChainAsync).
 */
export async function buildSnapshotAsync(
  app: AppContext,
  input: { actionId: string; phase: "execute" | "dispatch"; requesterId: string },
  tx?: TxStore,
): Promise<BuiltSnapshot> {
  const db: Store | TxStore = tx ?? app.store;
  const evaluatedAt = app.clock.now().toISOString();
  const action = await getActionRowAsync(db, input.actionId);
  const matter = await getMatterRowAsync(db, action.matter_id);
  // v22 tenant binding (mirrors snapshot-pg.ts). A matter without a tenant
  // column value (pre-011 database) belongs to the single default tenant.
  const matterTenantId = matter.tenant_id ?? "default";
  const scope = matterScope(matter.id);
  const eventKeys = app.store.eventKeys;
  if (!eventKeys) throw new Error("matter event signing key service not bound");
  await requireAuthenticatedChainsAsync(db, eventKeys, scope);
  const policy = await getActivePolicyAsync(db); // throws 503 if no policy is active: fail closed
  const content = await getContentAsync(db, action.payload_hash);
  const requester = await person(db, input.requesterId);
  // The requester executes in the matter's tenant when a member of it;
  // otherwise in their first membership (a mismatch then DENYs in the
  // gate); with no memberships at all, the single default tenant. A
  // mismatch can only DENY, never PERMIT.
  const requesterTenantId = requester.tenantIds.includes(matterTenantId)
    ? matterTenantId
    : (requester.tenantIds[0] ?? "default");
  // RLS context for this transaction (migration 011, defence-in-depth),
  // best effort — the gate check is the enforcement that must hold even
  // where RLS is not enabled. Only attempted inside a transaction: SET
  // LOCAL outside one is an error on Postgres.
  if (tx) {
    try {
      await tx.run("SELECT set_config('aletheia.tenant_id', ?, true)", requesterTenantId);
    } catch {
      // RLS context unavailable; tenant binding in decide() still applies.
    }
  }

  const approvals = await Promise.all(
    (
      await db.all<{
        id: string;
        matter_id: string;
        action_id: string;
        action_revision: number;
        payload_hash: string;
        policy_id: string;
        policy_version: number;
        reviewer_id: string;
        decision: string;
        record_json: string;
        record_hash: string;
        expires_at: string;
        created_at: string;
      }>("SELECT * FROM approvals WHERE action_id = ? ORDER BY created_at, rowid", action.id)
    ).map(async (row) => {
      const { record, valid } = openRecord<Partial<ApprovalRecord>>(row.record_json, row.record_hash);
      const columnsMatch =
        record.id === row.id &&
        record.matterId === row.matter_id &&
        record.actionId === row.action_id &&
        record.actionRevision === Number(row.action_revision) &&
        record.payloadHash === row.payload_hash &&
        record.policyId === row.policy_id &&
        record.policyVersion === Number(row.policy_version) &&
        record.reviewerId === row.reviewer_id &&
        record.decision === row.decision &&
        record.expiresAt === row.expires_at;
      const reviewer = await person(db, row.reviewer_id);
      return {
        id: row.id,
        recordHash: row.record_hash,
        integrity: { recordHashValid: valid && columnsMatch, chainEventPresent: await hasAttestationAsync(db, scope, "approval.recorded", row.record_hash) },
        actionId: row.action_id,
        actionRevision: Number(row.action_revision),
        payloadHash: row.payload_hash,
        policyId: row.policy_id,
        policyVersion: Number(row.policy_version),
        reviewerId: row.reviewer_id,
        reviewerActive: reviewer.active,
        reviewerRoles: reviewer.roles,
        decision: row.decision === "reject" ? ("reject" as const) : ("approve" as const),
        createdAt: record.createdAt ?? row.created_at,
        expiresAt: row.expires_at,
        // Any revocation row counts, even one whose own integrity check would fail (fail safe).
        revoked: !!(await db.get("SELECT 1 FROM approval_revocations WHERE approval_id = ?", row.id)),
      };
    }),
  );

  const consents = await Promise.all(
    (
      await db.all<{ id: string; matter_id: string; record_json: string; record_hash: string }>("SELECT * FROM consents WHERE matter_id = ? ORDER BY created_at, rowid", matter.id)
    ).map(async (row) => {
      const { record, valid } = openRecord<Partial<ConsentRecord>>(row.record_json, row.record_hash);
      const usable = valid && record.id === row.id && record.matterId === row.matter_id;
      return {
        id: row.id,
        recordHash: row.record_hash,
        integrity: { recordHashValid: usable, chainEventPresent: await hasAttestationAsync(db, scope, "consent.recorded", row.record_hash) },
        matterId: row.matter_id,
        scope: usable && Array.isArray(record.scope) ? record.scope : [],
        recipient: usable ? ((record.recipient ?? null) as Recipient | null) : null,
        grantedAt: usable && typeof record.grantedAt === "string" ? record.grantedAt : evaluatedAt,
        expiresAt: usable ? (record.expiresAt ?? null) : null,
        revoked: !!(await db.get("SELECT 1 FROM consent_revocations WHERE consent_id = ?", row.id)),
      };
    }),
  );

  const reviews = await Promise.all(
    (
      await db.all<{
        id: string;
        action_id: string;
        action_revision: number;
        payload_hash: string;
        reviewer_id: string;
        decision: string;
        record_json: string;
        record_hash: string;
        created_at: string;
      }>("SELECT * FROM redaction_reviews WHERE action_id = ? ORDER BY created_at, rowid", action.id)
    ).map(async (row) => {
      const { record, valid } = openRecord<Partial<RedactionReviewRecord>>(row.record_json, row.record_hash);
      const columnsMatch =
        record.id === row.id &&
        record.actionId === row.action_id &&
        record.actionRevision === Number(row.action_revision) &&
        record.payloadHash === row.payload_hash &&
        record.reviewerId === row.reviewer_id &&
        record.decision === row.decision;
      const reviewer = await person(db, row.reviewer_id);
      return {
        id: row.id,
        recordHash: row.record_hash,
        integrity: { recordHashValid: valid && columnsMatch, chainEventPresent: await hasAttestationAsync(db, scope, "redaction_review.recorded", row.record_hash) },
        actionId: row.action_id,
        actionRevision: Number(row.action_revision),
        payloadHash: row.payload_hash,
        reviewerId: row.reviewer_id,
        reviewerActive: reviewer.active,
        reviewerRoles: reviewer.roles,
        decision: row.decision === "cleared" ? ("cleared" as const) : ("changes_required" as const),
        acknowledgedFingerprints: valid && Array.isArray(record.acknowledgedFingerprints) ? record.acknowledgedFingerprints : [],
        createdAt: row.created_at,
      };
    }),
  );

  const execution = await db.get<{ id: string; status: string }>("SELECT id, status FROM executions WHERE action_id = ?", action.id);
  const payloadIntact = !!content && content.intact;

  // WP1 proof objects: contradiction records (A1/A3) and manual path
  // selections (A2) for this matter, re-verified from their stored rows.
  // Both fields are always present on snapshots built from now on; snapshots
  // recorded before these objects existed carry neither and replay exactly.
  const attested = (type: string, recordHash: string) => hasAttestationAsync(db, scope, type, recordHash);
  const contradictionRows = await db.all<ContradictionSnapshotRow>(
    "SELECT id, matter_id, action_id, kind, materiality, record_json, record_hash FROM contradiction_records WHERE matter_id = ? ORDER BY created_at, rowid",
    matter.id,
  );
  const dispositionRows = await db.all<DispositionSnapshotRow>(
    "SELECT id, contradiction_id, record_json, record_hash, created_at FROM contradiction_dispositions WHERE matter_id = ? ORDER BY created_at, rowid",
    matter.id,
  );
  const contradictions = await buildContradictionEntries(contradictionRows, dispositionRows, attested);
  const manualPathRows = await db.all<ManualPathSnapshotRow>(
    "SELECT id, matter_id, record_json, record_hash FROM manual_path_selections WHERE matter_id = ? ORDER BY created_at, rowid",
    matter.id,
  );
  const manualPath = await buildManualPathBlock(manualPathRows, attested);

  // GS-1 (GOLDEN-SCENARIO-SPEC §4.3): the Golden Scenario's review
  // record is a declared requirement attached to the scenario
  // matter. When a grievance review request exists for this matter,
  // the RFC-016 shadow.review gate field is attached from that
  // record — requested → incomplete (the gate denies until the
  // review completes); completed → clear, bound to the action
  // revision the review recorded, so a later amendment of the action
  // mismatches and denies again. Absent a review request the field
  // is absent and the snapshot is exactly what it was before GS-1.
  // The deployment-wide RFC-016 mode flag continues to govern the
  // general ResolutionPath machinery; this scenario-scoped wiring
  // is the spec's §4.3 instance, and the general declared-requirement
  // form remains Constitution Engine scope (GS-2).
  const shadowReview = await grievanceShadowReviewField(
    (sql, ...params) => db.get(sql, ...(params as (string | number | null)[])),
    matterTenantId,
    matter.id,
    action.revision,
    "?",
  );

  const snapshot: GateSnapshot = {
    schema: GATE_INPUT_SCHEMA,
    phase: input.phase,
    evaluatedAt,
    requester: { userId: input.requesterId, active: requester.active, roles: requester.roles, tenantId: requesterTenantId },
    matter: { id: matter.id, status: matter.status, tenantId: matterTenantId },
    action: {
      id: action.id,
      type: action.action_type,
      status: action.status,
      revision: action.revision,
      payloadHash: action.payload_hash,
      payloadIntact,
      recipient: JSON.parse(action.recipient_json) as Recipient,
      proposedBy: action.proposed_by,
    },
    policy: {
      policyId: policy.policyId,
      version: policy.version,
      definitionHash: policy.definitionHash,
      active: true,
      integrityVerified: policy.integrityVerified,
      activatedAt: policy.activatedAt,
    },
    approvals,
    consents,
    redaction: { findings: payloadIntact && content ? scanForEvidence(content.body) : [], reviews },
    execution: { executionId: execution?.id ?? null, status: execution?.status ?? null },
    contradictions,
    manualPath,
    ...(shadowReview ? { shadowReview } : {}),
  };
  return { snapshot, policy };
}
