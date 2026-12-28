// Builds the release gate's input from Postgres stored records — and only
// from Postgres stored records.
//
// Async mirror of src/server/proofspine/snapshot.ts. Same guarantee, same
// checks: approvals, consents and redaction reviews are re-hashed and
// checked against their stored hashes, their indexed columns, and their
// attestation event in the matter's hash chain; reviewer and requester roles
// and account status are read as they are *now*; revocations are looked up
// now; the document's redaction findings are recomputed from the stored
// payload now. Nothing here reads the HTTP request, and every read goes
// through the transaction client the caller passes in, so the reads and the
// protected effect share one SERIALIZABLE transaction.
//
// Differences from the SQLite original, all mechanical:
//   * `?` placeholders become Postgres `$n` placeholders.
//   * `ORDER BY created_at, rowid` becomes `ORDER BY created_at, id`
//     (Postgres has no rowid; see migrations/pg/001_initial.sql).
//   * Content is read envelope-first: in production-shaped config the
//     plaintext `contents` row does not exist and the body comes from
//     `content_envelopes` decrypted under the KEK. A legacy plaintext row
//     is still accepted when no envelope exists (read path only).

import { scanForEvidence } from "../../../core/redaction-scan.js";
import { GATE_INPUT_SCHEMA, type GateSnapshot } from "../../../core/gate-decision.js";
import { hasAttestationPg, requireAuthenticatedChainsPg } from "./events-pg.js";
import {
  buildContradictionEntries,
  buildManualPathBlock,
  type ContradictionSnapshotRow,
  type DispositionSnapshotRow,
  type ManualPathSnapshotRow,
} from "./snapshot-proof-objects.js";
import type { PgTxClient } from "../db/postgres.js";
import type { EventKeyList } from "../events.js";
import { openRecord, recordHash } from "../crypto/hash.js";
import { decryptContent, type ContentEnvelope, type ContentKek } from "../crypto/envelope.js";
import { sha256Hex } from "../crypto/hash.js";
import { ServiceUnavailableError, notFound } from "../util.js";
import { defaultPolicyDefinition, type PolicyDefinition } from "../../../core/policy.js";
import { grievanceShadowReviewField } from "../domain/grievance-review.js";
import type { Recipient } from "../domain/actions.js";

export interface PgGateDeps {
  /** Event-attestation trust set: the file event keystore, an async signer
   * (key service) when KEY_SERVICE_URL is set, or the gate's verification
   * trust union (live keys + persisted event-key history). Only list() is
   * used here (chain verification); signing happens in events-pg.ts. */
  eventKeys: EventKeyList;
  /** Content KEK for envelope decryption. Null = envelope content unreadable (fail closed). */
  contentKek: ContentKek | null;
  /** Evaluated-at timestamp (ISO). The caller owns the clock. */
  evaluatedAt: string;
}

export interface PgActivePolicy {
  policyId: string;
  version: number;
  definition: PolicyDefinition;
  definitionHash: string;
  recordHash: string;
  integrityVerified: boolean;
  activatedAt: string;
}

const ROLES = new Set(["admin", "caseworker", "reviewer", "auditor"]);

async function person(client: PgTxClient, userId: string): Promise<{ active: boolean; roles: string[]; tenantIds: string[] }> {
  const row = (await client.query<{ status: string }>("SELECT status FROM users WHERE id = $1", [userId])).rows[0];
  if (!row) return { active: false, roles: [], tenantIds: [] };
  const roles = (await client.query<{ role: string }>("SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role", [userId])).rows
    .map((r) => r.role)
    .filter((r) => ROLES.has(r));
  // Tenant membership (migration 011). A database that predates the table
  // has no memberships: the caller treats that as the single default
  // tenant, never as membership everywhere.
  let tenantIds: string[] = [];
  try {
    tenantIds = (await client.query<{ tenant_id: string }>("SELECT tenant_id FROM user_tenants WHERE user_id = $1 ORDER BY tenant_id", [userId])).rows.map(
      (r) => r.tenant_id,
    );
  } catch {
    tenantIds = [];
  }
  return { active: row.status === "active", roles, tenantIds };
}

async function getActivePolicyPg(client: PgTxClient): Promise<PgActivePolicy> {
  const activation = (await client.query<{ version: number; activated_at: string }>(
    "SELECT version, activated_at FROM policy_activations WHERE policy_id = $1 ORDER BY seq DESC LIMIT 1",
    ["release-policy"],
  )).rows[0];
  if (!activation) throw new ServiceUnavailableError("POLICY_UNAVAILABLE", "No release policy is active, so no protected action can be authorized.");
  const row = (await client.query<{ policy_id: string; version: number; definition_hash: string; record_json: string; record_hash: string; created_at: string }>(
    "SELECT * FROM policy_versions WHERE policy_id = $1 AND version = $2",
    ["release-policy", activation.version],
  )).rows[0];
  if (!row) throw new ServiceUnavailableError("POLICY_UNAVAILABLE", "The active policy version is missing.");
  const { record, valid } = openRecord<{ policyId: string; version: number; definition: PolicyDefinition; definitionHash: string }>(row.record_json, row.record_hash);
  let defOk = false;
  try {
    defOk = recordHash(record.definition) === record.definitionHash && record.definitionHash === row.definition_hash;
  } catch {
    defOk = false;
  }
  const columnsOk = record.policyId === row.policy_id && record.version === Number(row.version);
  return {
    policyId: "release-policy",
    version: Number(row.version),
    definition: record.definition ?? defaultPolicyDefinition(),
    definitionHash: row.definition_hash,
    recordHash: row.record_hash,
    integrityVerified: valid && defOk && columnsOk,
    activatedAt: activation.activated_at,
  };
}

/**
 * Load one recorded policy version by id and version (not the active one), with the same
 * integrity computation getActivePolicyPg applies. Used by the dispatch replay, which must
 * re-run the gate under the exact policy version a recorded evaluation names. Returns null
 * when the version row no longer exists.
 */
export async function getPolicyVersionPg(
  client: PgTxClient,
  policyId: string,
  version: number,
): Promise<{ definition: PolicyDefinition; definitionHash: string; integrityVerified: boolean } | null> {
  const row = (await client.query<{ policy_id: string; version: number; definition_hash: string; record_json: string; record_hash: string; created_at: string }>(
    "SELECT * FROM policy_versions WHERE policy_id = $1 AND version = $2",
    [policyId, version],
  )).rows[0];
  if (!row) return null;
  const { record, valid } = openRecord<{ policyId: string; version: number; definition: PolicyDefinition; definitionHash: string }>(row.record_json, row.record_hash);
  let defOk = false;
  try {
    defOk = recordHash(record.definition) === record.definitionHash && record.definitionHash === row.definition_hash;
  } catch {
    defOk = false;
  }
  const columnsOk = record.policyId === row.policy_id && record.version === Number(row.version);
  return {
    definition: record.definition ?? defaultPolicyDefinition(),
    definitionHash: row.definition_hash,
    integrityVerified: valid && defOk && columnsOk,
  };
}

export async function getContentPg(client: PgTxClient, hash: string, kek: ContentKek | null): Promise<{ body: string; intact: boolean } | null> {
  const envRow = (await client.query<{ envelope_json: string }>("SELECT envelope_json FROM content_envelopes WHERE sha256 = $1", [hash])).rows[0];
  if (envRow) {
    if (!kek) throw new ServiceUnavailableError("CONTENT_KEY_UNAVAILABLE", "Content is envelope-encrypted and no KEK is configured. Release denied.");
    const envelope = JSON.parse(envRow.envelope_json) as ContentEnvelope;
    const body = decryptContent(envelope, kek, hash);
    return { body, intact: sha256Hex(body) === hash };
  }
  const row = (await client.query<{ body: string }>("SELECT body FROM contents WHERE sha256 = $1", [hash])).rows[0];
  if (!row) return null;
  return { body: row.body, intact: sha256Hex(row.body) === hash };
}

export interface BuiltSnapshotPg {
  snapshot: GateSnapshot;
  policy: PgActivePolicy;
}

/** Set the transaction-local RLS tenant context (migration 011/012). Best effort. */
export async function setTenantContextPg(client: PgTxClient, tenantId: string): Promise<void> {
  try {
    await client.query("SELECT set_config('aletheia.tenant_id', $1, true)", [tenantId]);
  } catch {
    // RLS context unavailable; tenant binding in decide() still applies.
  }
}

/**
 * P1-1: resolve an action's tenant and set the RLS context BEFORE the
 * first RLS-filtered read of that action/matter. The requester's
 * memberships come from user_tenants (not RLS-filtered); 'default' is
 * always a candidate (users with no memberships act in the default
 * tenant). Each candidate is set as context in turn and the action is
 * probed: under RLS only the matter's own tenant makes the row visible.
 * Where RLS is not enforced (migrator/superuser), the first probe finds
 * the row and the context is corrected to the matter's actual tenant.
 * Returns the matter's tenant, or null when no candidate can see the
 * action (fail closed: the caller reports not-found).
 */
export async function resolveActionTenantContextPg(client: PgTxClient, requesterId: string, actionId: string): Promise<string | null> {
  let tenantIds: string[] = [];
  try {
    tenantIds = (await client.query<{ tenant_id: string }>("SELECT tenant_id FROM user_tenants WHERE user_id = $1 ORDER BY tenant_id", [requesterId])).rows.map(
      (r) => r.tenant_id,
    );
  } catch {
    tenantIds = [];
  }
  const candidates = [...new Set([...tenantIds, "default"])];
  for (const candidate of candidates) {
    await setTenantContextPg(client, candidate);
    const probe = (await client.query<{ matter_id: string }>("SELECT matter_id FROM actions WHERE id = $1", [actionId])).rows[0];
    if (!probe) continue;
    const matter = (await client.query<{ tenant_id?: string }>("SELECT * FROM matters WHERE id = $1", [probe.matter_id])).rows[0];
    if (!matter) continue;
    const matterTenantId = matter.tenant_id ?? "default";
    if (matterTenantId !== candidate) await setTenantContextPg(client, matterTenantId);
    return matterTenantId;
  }
  return null;
}

export async function buildSnapshotPg(
  client: PgTxClient,
  deps: PgGateDeps,
  input: { actionId: string; phase: "execute" | "dispatch"; requesterId: string },
): Promise<BuiltSnapshotPg> {
  const evaluatedAt = deps.evaluatedAt;
  // P1-1: set the RLS context from the requester's memberships before
  // the first RLS-filtered read; without this a non-default tenant's
  // action is invisible to the app role and the read 404s.
  await resolveActionTenantContextPg(client, input.requesterId, input.actionId);
  const action = (await client.query<{
    id: string; matter_id: string; action_type: string; status: string; revision: number;
    payload_hash: string; recipient_json: string; proposed_by: string;
  }>("SELECT * FROM actions WHERE id = $1", [input.actionId])).rows[0];
  if (!action) throw notFound("Action");
  const matter = (await client.query<{ id: string; status: string; tenant_id?: string }>("SELECT * FROM matters WHERE id = $1", [action.matter_id])).rows[0];
  if (!matter) throw notFound("Matter");
  // v22 tenant binding. A matter without a tenant column value (pre-011
  // database) belongs to the single default tenant.
  const matterTenantId = matter.tenant_id ?? "default";
  const scope = `matter:${matter.id}`;
  await requireAuthenticatedChainsPg(client, deps.eventKeys, scope);
  const policy = await getActivePolicyPg(client);
  const content = await getContentPg(client, action.payload_hash, deps.contentKek);
  const requester = await person(client, input.requesterId);
  // The requester executes in the matter's tenant when a member of it;
  // otherwise in their first membership (a mismatch then DENYs in the
  // gate); with no memberships at all, the single default tenant. A
  // mismatch can only DENY, never PERMIT.
  const requesterTenantId = requester.tenantIds.includes(matterTenantId)
    ? matterTenantId
    : (requester.tenantIds[0] ?? "default");
  // RLS context for this transaction (migration 011, defence-in-depth):
  // it must name the MATTER's tenant — the tenant whose rows this
  // transaction reads and (in execution-pg) writes authorization rows
  // for — not the requester's tenant. The two coincide for a member; on
  // a mismatch the requester binding above still DENYs in decide(), but
  // resetting the context to the requester's (different) tenant would
  // make the matter's rows vanish mid-transaction and the DENY's
  // authorization insert fail its WITH CHECK. Best effort — the gate
  // check is the enforcement that must hold even where RLS is off.
  await setTenantContextPg(client, matterTenantId);

  const approvals = await Promise.all(
    (await client.query<{
      id: string; matter_id: string; action_id: string; action_revision: number; payload_hash: string;
      policy_id: string; policy_version: number; reviewer_id: string; decision: string;
      record_json: string; record_hash: string; expires_at: string; created_at: string;
    }>("SELECT * FROM approvals WHERE action_id = $1 ORDER BY created_at, id", [action.id])).rows.map(async (row) => {
      const { record, valid } = openRecord<{
        id: string; matterId: string; actionId: string; actionRevision: number; payloadHash: string;
        policyId: string; policyVersion: number; reviewerId: string; decision: string; expiresAt: string; createdAt: string;
      }>(row.record_json, row.record_hash);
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
      const reviewer = await person(client, row.reviewer_id);
      return {
        id: row.id,
        recordHash: row.record_hash,
        integrity: { recordHashValid: valid && columnsMatch, chainEventPresent: await hasAttestationPg(client, scope, "approval.recorded", row.record_hash) },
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
        revoked: (await client.query("SELECT 1 FROM approval_revocations WHERE approval_id = $1", [row.id])).rows.length > 0,
      };
    }),
  );

  const consents = await Promise.all(
    (await client.query<{ id: string; matter_id: string; record_json: string; record_hash: string }>(
      "SELECT * FROM consents WHERE matter_id = $1 ORDER BY created_at, id", [matter.id],
    )).rows.map(async (row) => {
      const { record, valid } = openRecord<{
        id: string; matterId: string; scope: string[]; recipient: Recipient | null; grantedAt: string; expiresAt: string | null;
      }>(row.record_json, row.record_hash);
      const usable = valid && record.id === row.id && record.matterId === row.matter_id;
      return {
        id: row.id,
        recordHash: row.record_hash,
        integrity: { recordHashValid: usable, chainEventPresent: await hasAttestationPg(client, scope, "consent.recorded", row.record_hash) },
        matterId: row.matter_id,
        scope: usable && Array.isArray(record.scope) ? record.scope : [],
        recipient: usable ? ((record.recipient ?? null) as Recipient | null) : null,
        grantedAt: usable && typeof record.grantedAt === "string" ? record.grantedAt : evaluatedAt,
        expiresAt: usable ? (record.expiresAt ?? null) : null,
        revoked: (await client.query("SELECT 1 FROM consent_revocations WHERE consent_id = $1", [row.id])).rows.length > 0,
      };
    }),
  );

  const reviews = await Promise.all(
    (await client.query<{
      id: string; action_id: string; action_revision: number; payload_hash: string; reviewer_id: string;
      decision: string; record_json: string; record_hash: string; created_at: string;
    }>("SELECT * FROM redaction_reviews WHERE action_id = $1 ORDER BY created_at, id", [action.id])).rows.map(async (row) => {
      const { record, valid } = openRecord<{
        id: string; actionId: string; actionRevision: number; payloadHash: string; reviewerId: string;
        decision: string; acknowledgedFingerprints: string[];
      }>(row.record_json, row.record_hash);
      const columnsMatch =
        record.id === row.id &&
        record.actionId === row.action_id &&
        record.actionRevision === Number(row.action_revision) &&
        record.payloadHash === row.payload_hash &&
        record.reviewerId === row.reviewer_id &&
        record.decision === row.decision;
      const reviewer = await person(client, row.reviewer_id);
      return {
        id: row.id,
        recordHash: row.record_hash,
        integrity: { recordHashValid: valid && columnsMatch, chainEventPresent: await hasAttestationPg(client, scope, "redaction_review.recorded", row.record_hash) },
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

  const execution = (await client.query<{ id: string; status: string }>("SELECT id, status FROM executions WHERE action_id = $1", [action.id])).rows[0];
  const payloadIntact = !!content && content.intact;

  // WP1 proof objects: contradiction records (A1/A3) and manual path
  // selections (A2) for this matter, re-verified from their stored rows —
  // the Postgres mirror of the block in snapshot.ts, sharing the entry
  // builders so the two cannot drift. Snapshots recorded before these
  // objects existed carry neither field and replay exactly.
  const attested = (type: string, recordHash: string) => hasAttestationPg(client, scope, type, recordHash);
  const contradictionRows = (
    await client.query<ContradictionSnapshotRow>(
      "SELECT id, matter_id, action_id, kind, materiality, record_json, record_hash FROM contradiction_records WHERE matter_id = $1 ORDER BY created_at, id",
      [matter.id],
    )
  ).rows;
  const dispositionRows = (
    await client.query<DispositionSnapshotRow>(
      "SELECT id, contradiction_id, record_json, record_hash, created_at FROM contradiction_dispositions WHERE matter_id = $1 ORDER BY created_at, id",
      [matter.id],
    )
  ).rows;
  const contradictions = await buildContradictionEntries(contradictionRows, dispositionRows, attested);
  const manualPathRows = (
    await client.query<ManualPathSnapshotRow>(
      "SELECT id, matter_id, record_json, record_hash FROM manual_path_selections WHERE matter_id = $1 ORDER BY created_at, id",
      [matter.id],
    )
  ).rows;
  const manualPath = await buildManualPathBlock(manualPathRows, attested);

  // GS-1 (GOLDEN-SCENARIO-SPEC §4.3): the Postgres mirror of the
  // block in snapshot.ts — when a grievance review request exists
  // for this matter, the RFC-016 shadow.review gate field is
  // attached from that record; absent one, the field stays absent
  // and the snapshot is exactly what it was before GS-1. See
  // snapshot.ts for the full rationale.
  const shadowReview = await grievanceShadowReviewField(
    async (sql, ...params) => (await client.query<{ status: string; reviewed_revision: number | null }>(sql, params as unknown[])).rows[0],
    matterTenantId,
    matter.id,
    action.revision,
    "$n",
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
