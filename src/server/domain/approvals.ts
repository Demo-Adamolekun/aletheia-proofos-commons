// Human approvals. The reviewer's identity always comes from the authenticated session; the request
// body cannot name a reviewer. Each approval is bound to one action revision, one payload hash and
// one policy version, and expires after the policy's TTL. Revocation is a separate append-only record.

import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, forbidden, newId, notFound } from "../util.js";
import { getActivePolicyAsync } from "./policies.js";
import type { SessionUser } from "../auth/users.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { appendRecordToLogStore } from "../proofspine/transparency-log-pg.js";
import { getActionRowAsync } from "./actions.js";
import { getMatterRowAsync } from "./matters.js";
import { tenantOfMatterAsync } from "../tenancy.js";
import { assertionRequiredAsync, verifyDecisionAssertionAsync, type DecisionAssertion } from "../auth/approval-assertion.js";
import { stepUpStateAsync } from "../auth/stepup.js";
import { AppError } from "../util.js";

export interface ApprovalRecord {
  schema: "aletheia.approval/v1";
  id: string;
  matterId: string;
  actionId: string;
  actionRevision: number;
  payloadHash: string;
  policyId: string;
  policyVersion: number;
  reviewerId: string;
  reviewerName: string;
  reviewerRolesAtDecision: string[];
  decision: "approve" | "reject";
  rationale: string;
  createdAt: string;
  expiresAt: string;
  /** Authentication methods the reviewer's session had used (F10). */
  authMethods?: string[];
  /** The reviewer's own WebAuthn assertion over this decision (F12). */
  assertion?: DecisionAssertion;
}

export interface ApprovalRevocationRecord {
  schema: "aletheia.approval-revocation/v1";
  id: string;
  approvalId: string;
  matterId: string;
  revokedBy: string;
  reason: string;
  revokedAt: string;
}

// ---------------------------------------------------------------------------
// Async-only (v21 Postgres cutover, V18-OPS-001, ADR 010): every function
// here runs on `app.store` (Postgres by default; SqliteStore fallback)
// with SERIALIZABLE transactions and the async event append
// (appendEventStore). The sync SQLite variants were deleted in v21; there
// is no sync path left in this file.
// ---------------------------------------------------------------------------
export async function recordApprovalAsync(
  app: AppContext,
  actionId: string,
  input: { expectedRevision: number; decision: "approve" | "reject"; rationale: string; assertion?: DecisionAssertion },
  user: SessionUser,
): Promise<ApprovalRecord & { recordHash: string }> {
  const db = app.store;
  const rationale = input.rationale.trim();
  if (rationale.length < 3 || rationale.length > 5000) throw badRequest("RATIONALE_REQUIRED", "Explain the decision (3 to 5000 characters).");
  const now = app.clock.now();
  // F12: the assertion is verified BEFORE the record is written, against
  // the decision digest of the action's current state (checked again
  // inside the transaction via the expected revision).
  const sessionMethods = (await stepUpStateAsync(app, user.sessionId)).authMethods;
  // F10+F12: the record's auth methods are the session's methods PLUS the
  // decision's own assertion when one was carried — the assertion IS a
  // webauthn authentication for this decision.
  const authMethods = input.assertion ? [...new Set([...sessionMethods, "webauthn"])] : sessionMethods;
  const actor: Actor = { kind: "user", userId: user.id };
  return await db.transaction(async (tx) => {
    const action = await getActionRowAsync(tx, actionId);
    if (action.status !== "submitted") throw conflict("ACTION_NOT_SUBMITTED", "Only submitted actions can be approved or rejected.");
    if (action.revision !== input.expectedRevision) {
      throw conflict("STALE_REVISION", `This action is now at revision ${action.revision}. Review the current version before deciding.`);
    }
    if (action.proposed_by === user.id) throw conflict("SELF_APPROVAL_NOT_PERMITTED", "You proposed this action, so you cannot approve or reject it.");
    const policy = await getActivePolicyAsync(tx);
    const rule = policy.definition.actionRules[action.action_type];
    if (!rule) throw conflict("ACTION_TYPE_NOT_PERMITTED", "The active policy does not permit this action type.");
    if (!rule.approverRoles.some((r) => user.roles.includes(r as never))) {
      throw forbidden(`Under the active policy, approvals for this action require one of these roles: ${rule.approverRoles.join(", ")}.`);
    }
    const inEffect = await tx.get(
      `SELECT 1 FROM approvals a WHERE a.action_id = ? AND a.action_revision = ? AND a.reviewer_id = ?
         AND NOT EXISTS (SELECT 1 FROM approval_revocations r WHERE r.approval_id = a.id)`,
      actionId,
      action.revision,
      user.id,
    );
    if (inEffect) throw conflict("ALREADY_DECIDED", "You already have a decision on this revision. Withdraw it first to record a new one.");
    // F12: verify (or require) the reviewer's assertion over THIS decision.
    const binding = { kind: "approval" as const, actionId, actionRevision: action.revision, payloadHash: action.payload_hash, decision: input.decision, reviewerId: user.id };
    if (input.assertion) {
      await verifyDecisionAssertionAsync(app, binding, input.assertion);
    } else if (await assertionRequiredAsync(app, user.id)) {
      throw new AppError(400, "APPROVER_ASSERTION_REQUIRED", "This reviewer has a passkey (or policy requires one): the decision must carry the reviewer's WebAuthn assertion over the decision digest.");
    }
    const record: ApprovalRecord = {
      schema: "aletheia.approval/v1",
      id: newId("apr"),
      matterId: action.matter_id,
      actionId,
      actionRevision: action.revision,
      payloadHash: action.payload_hash,
      policyId: policy.policyId,
      policyVersion: policy.version,
      reviewerId: user.id,
      reviewerName: user.displayName,
      reviewerRolesAtDecision: [...user.roles].sort(),
      decision: input.decision,
      rationale,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + rule.approvalTtlSeconds * 1000).toISOString(),
      authMethods: [...authMethods].sort(),
      ...(input.assertion ? { assertion: input.assertion } : {}),
    };
    const sealed = sealRecord(record);
    await tx.run(
      `INSERT INTO approvals (id, matter_id, action_id, action_revision, payload_hash, policy_id, policy_version, reviewer_id, decision, record_json, record_hash, created_at, expires_at, tenant_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      record.id,
      record.matterId,
      record.actionId,
      record.actionRevision,
      record.payloadHash,
      record.policyId,
      record.policyVersion,
      record.reviewerId,
      record.decision,
      sealed.json,
      sealed.hash,
      record.createdAt,
      record.expiresAt,
      await tenantOfMatterAsync(tx, record.matterId),
    );
    await appendRecordToLogStore(tx, { recordKind: "approval", recordId: record.id, recordHash: sealed.hash, nowIso: record.createdAt });
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(action.matter_id),
      type: "approval.recorded",
      actor,
      occurredAt: record.createdAt,
      subjectHash: sealed.hash,
      payload: { approvalId: record.id, actionId, revision: action.revision, decision: record.decision, recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}
export async function revokeApprovalAsync(app: AppContext, approvalId: string, reason: string, user: SessionUser): Promise<ApprovalRevocationRecord & { recordHash: string }> {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const row = await tx.get<{ record_json: string; matter_id: string; reviewer_id: string }>("SELECT record_json, matter_id, reviewer_id FROM approvals WHERE id = ?", approvalId);
    if (!row) throw notFound("Approval");
    if (row.reviewer_id !== user.id) throw forbidden("Only the reviewer who recorded a decision can revoke it.");
    if ((await getMatterRowAsync(tx, row.matter_id)).status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; its decisions can no longer change.");
    if (await tx.get("SELECT 1 FROM approval_revocations WHERE approval_id = ?", approvalId)) throw conflict("ALREADY_REVOKED", "This decision has already been revoked.");
    const record: ApprovalRevocationRecord = {
      schema: "aletheia.approval-revocation/v1",
      id: newId("arv"),
      approvalId,
      matterId: row.matter_id,
      revokedBy: user.id,
      reason: reason.trim().slice(0, 1000),
      revokedAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run(
      "INSERT INTO approval_revocations (id, approval_id, matter_id, record_json, record_hash, created_at, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      record.id,
      approvalId,
      row.matter_id,
      sealed.json,
      sealed.hash,
      now,
      await tenantOfMatterAsync(tx, row.matter_id),
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(row.matter_id),
      type: "approval.revoked",
      actor: { kind: "user", userId: user.id },
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { approvalId, revocationId: record.id, recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}
export async function listApprovalsAsync(db: Store | TxStore, actionId: string) {
  const rows = await db.all<{ id: string; record_json: string; record_hash: string }>("SELECT id, record_json, record_hash FROM approvals WHERE action_id = ? ORDER BY created_at, rowid", actionId);
  const out = [];
  for (const row of rows) {
    const { record, valid } = openRecord<ApprovalRecord>(row.record_json, row.record_hash);
    const revocation = await db.get<{ record_json: string }>("SELECT record_json FROM approval_revocations WHERE approval_id = ?", row.id);
    out.push({
      ...record,
      recordHash: row.record_hash,
      integrityVerified: valid,
      revocation: revocation ? (JSON.parse(revocation.record_json) as ApprovalRevocationRecord) : null,
    });
  }
  return out;
}
