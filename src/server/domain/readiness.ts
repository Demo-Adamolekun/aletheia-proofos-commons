// Per-matter proof-readiness checklist (A10, corpus mining 2026-12-02).
//
// A READ MODEL over the records the release gate will check: for each action
// on a matter it lists, in the gate's own check order, what is satisfied,
// what blocks release, and who must act — the gate's record prerequisites
// translated for the operator. It decides nothing: the release gate
// re-verifies everything (including record integrity, event-chain
// attestation and the executing requester's authority, which a checklist
// cannot speak for) when a release is actually attempted. States and counts
// only — no score is computed or implied (M0 quarantine).

import type { AppContext } from "../context.js";
import type { Store, TxStore } from "../db/store.js";
import { getMatterRowAsync, type MatterRow } from "./matters.js";
import { getActivePolicyAsync } from "./policies.js";
import { listConsentsAsync } from "./consents.js";
import { findingsForActionAsync, listRedactionReviewsAsync } from "./redaction-reviews.js";
import type { ActionRule, PolicyDefinition } from "../../../core/policy.js";

export type ReadinessActor = "proposer" | "reviewer" | "caseworker" | "administrator" | null;

export interface ReadinessItem {
  /** Gate check id, so the console reuses the gate's plain-language labels. */
  id: string;
  status: "satisfied" | "blocking";
  /** Who must act to clear a blocking item; null when satisfied. */
  actor: ReadinessActor;
  detail: Record<string, unknown>;
}

export interface ActionReadiness {
  actionId: string;
  title: string;
  type: string;
  status: string;
  revision: number;
  createdAt: string;
  /** in_progress (records incomplete), records_complete, in_delivery, delivered, closed. */
  state: "in_progress" | "records_complete" | "in_delivery" | "delivered" | "closed";
  items: ReadinessItem[];
}

export interface MatterReadiness {
  matter: { id: string; reference: string; title: string; status: string };
  generatedAt: string;
  /** The checklist reflects recorded state; the gate re-verifies at release. */
  basis: "records";
  items: ReadinessItem[];
  actions: ActionReadiness[];
  summary: { actionsTotal: number; actionsReady: number; blockingItems: number };
}

interface ActionRowFull {
  id: string;
  matter_id: string;
  action_type: string;
  title: string;
  status: string;
  revision: number;
  payload_hash: string;
  recipient_json: string;
  proposed_by: string;
  created_at: string;
}

interface ApprovalRow {
  id: string;
  reviewer_id: string;
  decision: string;
  action_revision: number;
  payload_hash: string;
  policy_id: string;
  policy_version: number;
  expires_at: string;
  created_at: string;
  reviewer_roles: string;
}

async function approvalsForAction(db: Store | TxStore, actionId: string): Promise<ApprovalRow[]> {
  const rows = await db.all<Omit<ApprovalRow, "reviewer_roles">>(
    `SELECT id, reviewer_id, decision, action_revision, payload_hash, policy_id, policy_version, expires_at, created_at
       FROM approvals WHERE action_id = ? ORDER BY created_at, rowid`,
    actionId,
  );
  const reviewerIds = [...new Set(rows.map((r) => r.reviewer_id))];
  const rolesByUser = new Map<string, string[]>();
  if (reviewerIds.length > 0) {
    const roleRows = await db.all<{ user_id: string; role: string }>(
      `SELECT user_id, role FROM user_roles WHERE user_id IN (${reviewerIds.map(() => "?").join(",")})`,
      ...reviewerIds,
    );
    for (const r of roleRows) rolesByUser.set(r.user_id, [...(rolesByUser.get(r.user_id) ?? []), r.role]);
  }
  return rows.map((r) => ({ ...r, reviewer_roles: JSON.stringify(rolesByUser.get(r.reviewer_id) ?? []) }));
}

async function revokedApprovalIds(db: Store | TxStore, actionId: string): Promise<Set<string>> {
  const rows = await db.all<{ approval_id: string }>(
    "SELECT approval_id FROM approval_revocations WHERE approval_id IN (SELECT id FROM approvals WHERE action_id = ?)",
    actionId,
  );
  return new Set(rows.map((r) => r.approval_id));
}

async function activeUserIds(db: Store | TxStore, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.all<{ id: string }>(`SELECT id FROM users WHERE status = 'active' AND id IN (${ids.map(() => "?").join(",")})`, ...ids);
  return new Set(rows.map((r) => r.id));
}

/** Approvals that would count at the gate, on the record evidence available to a read model. */
function validApproverIds(
  rows: ApprovalRow[],
  revoked: Set<string>,
  active: Set<string>,
  action: ActionRowFull,
  policy: { policyId: string; version: number; activatedAt: string },
  rule: ActionRule,
  now: string,
): string[] {
  const out = new Set<string>();
  for (const a of rows) {
    if (a.decision !== "approve" || revoked.has(a.id)) continue;
    if (Number(a.action_revision) !== action.revision || a.payload_hash !== action.payload_hash) continue;
    if (a.policy_id !== policy.policyId || Number(a.policy_version) !== policy.version) continue;
    if (a.created_at < policy.activatedAt || a.created_at > now || now >= a.expires_at) continue;
    if (!active.has(a.reviewer_id)) continue;
    const roles: string[] = JSON.parse(a.reviewer_roles || "[]");
    if (!roles.some((r) => (rule.approverRoles as string[]).includes(r))) continue;
    if (a.reviewer_id === action.proposed_by) continue;
    out.add(a.reviewer_id);
  }
  return [...out];
}

function currentRejection(rows: ApprovalRow[], revoked: Set<string>, action: ActionRowFull): boolean {
  return rows.some(
    (a) => a.decision !== "approve" && !revoked.has(a.id) && Number(a.action_revision) === action.revision && a.payload_hash === action.payload_hash,
  );
}

async function actionReadiness(
  app: AppContext,
  action: ActionRowFull,
  policy: { policyId: string; version: number; activatedAt: string; definition: PolicyDefinition } | null,
  now: string,
): Promise<ActionReadiness> {
  const base: ActionReadiness = {
    actionId: action.id,
    title: action.title,
    type: action.action_type,
    status: action.status,
    revision: Number(action.revision),
    createdAt: action.created_at,
    state: "in_progress",
    items: [],
  };
  if (action.status === "executed") return { ...base, state: "in_delivery" };
  if (action.status === "delivered") return { ...base, state: "delivered" };
  if (action.status === "halted" || action.status === "failed" || action.status === "cancelled") return { ...base, state: "closed" };

  const items: ReadinessItem[] = [];
  // action.state — the proposer must submit a draft before anything else can release it.
  items.push(
    action.status === "submitted"
      ? { id: "action.state", status: "satisfied", actor: null, detail: { status: action.status } }
      : { id: "action.state", status: "blocking", actor: "proposer", detail: { status: action.status } },
  );

  const rule = policy?.definition.actionRules[action.action_type];
  if (!policy || !rule) {
    items.push({ id: "policy.rule", status: "blocking", actor: "administrator", detail: { actionType: action.action_type } });
    return { ...base, items };
  }

  const db = app.store;
  // approvals
  const rows = await approvalsForAction(db, action.id);
  const revoked = await revokedApprovalIds(db, action.id);
  const active = await activeUserIds(db, [...new Set(rows.map((r) => r.reviewer_id))]);
  const valid = validApproverIds(rows, revoked, active, action, policy, rule, now);
  const rejected = currentRejection(rows, revoked, action);
  items.push(
    rejected
      ? { id: "approvals", status: "blocking", actor: "reviewer", detail: { required: rule.requiredApprovals, valid: valid.length, rejected: true } }
      : valid.length >= rule.requiredApprovals
        ? { id: "approvals", status: "satisfied", actor: null, detail: { required: rule.requiredApprovals, valid: valid.length } }
        : { id: "approvals", status: "blocking", actor: "reviewer", detail: { required: rule.requiredApprovals, valid: valid.length } },
  );

  // consent
  if (!rule.consent.required) {
    items.push({ id: "consent", status: "satisfied", actor: null, detail: { required: false } });
  } else {
    const consents = await listConsentsAsync(app, action.matter_id);
    const recipient = JSON.parse(action.recipient_json) as { kind: string; address: string };
    const covering = consents.some(
      (c) =>
        c.status === "active" &&
        c.scope.includes(action.action_type) &&
        (!rule.consent.mustCoverRecipient || (c.recipient !== null && c.recipient.kind === recipient.kind && c.recipient.address === recipient.address)),
    );
    items.push(
      covering
        ? { id: "consent", status: "satisfied", actor: null, detail: { required: true } }
        : { id: "consent", status: "blocking", actor: "caseworker", detail: { required: true, mustCoverRecipient: rule.consent.mustCoverRecipient } },
    );
  }

  // redaction
  if (!rule.redaction.reviewRequired) {
    items.push({ id: "redaction", status: "satisfied", actor: null, detail: { required: false } });
  } else {
    const findings = await findingsForActionAsync(app, action.id);
    const blockingFindings = findings.filter((f) => f.blocking);
    if (blockingFindings.length > 0) {
      items.push({
        id: "redaction",
        status: "blocking",
        actor: "proposer",
        detail: { findings: findings.length, blockingFindings: blockingFindings.length },
      });
    } else {
      const reviews = await listRedactionReviewsAsync(db, action.id);
      const current = reviews.filter((r) => r.actionRevision === Number(action.revision) && r.payloadHash === action.payload_hash);
      const cleared = current.some(
        (r) => r.decision === "cleared" && r.reviewerId !== action.proposed_by && findings.every((f) => r.acknowledgedFingerprints.includes(f.fingerprint)),
      );
      const changesRequired = current.some((r) => r.decision === "changes_required");
      items.push(
        cleared
          ? { id: "redaction", status: "satisfied", actor: null, detail: { findings: findings.length } }
          : changesRequired
            ? { id: "redaction", status: "blocking", actor: "proposer", detail: { findings: findings.length, changesRequired: true } }
            : { id: "redaction", status: "blocking", actor: "reviewer", detail: { findings: findings.length } },
      );
    }
  }

  // recipient
  const recipient = JSON.parse(action.recipient_json) as { kind: string };
  items.push(
    (rule.allowedRecipientKinds as string[]).includes(recipient.kind)
      ? { id: "recipient", status: "satisfied", actor: null, detail: { kind: recipient.kind } }
      : { id: "recipient", status: "blocking", actor: "proposer", detail: { kind: recipient.kind, permittedKinds: rule.allowedRecipientKinds } },
  );

  const ready = items.every((i) => i.status === "satisfied");
  return { ...base, state: ready ? "records_complete" : "in_progress", items };
}

export async function getMatterReadinessAsync(app: AppContext, matterId: string): Promise<MatterReadiness> {
  const db = app.store;
  const matter: MatterRow = await getMatterRowAsync(db, matterId);
  const now = app.clock.now().toISOString();

  const items: ReadinessItem[] = [
    matter.status === "open"
      ? { id: "matter.state", status: "satisfied", actor: null, detail: { status: matter.status } }
      : { id: "matter.state", status: "blocking", actor: "caseworker", detail: { status: matter.status } },
  ];
  let policy: { policyId: string; version: number; activatedAt: string; definition: PolicyDefinition } | null = null;
  try {
    const active = await getActivePolicyAsync(db);
    policy = { policyId: active.policyId, version: active.version, activatedAt: active.activatedAt, definition: active.definition };
    items.push({ id: "policy.active", status: "satisfied", actor: null, detail: { policyId: active.policyId, version: active.version } });
  } catch {
    items.push({ id: "policy.active", status: "blocking", actor: "administrator", detail: {} });
  }

  const rows = await db.all<ActionRowFull>("SELECT * FROM actions WHERE matter_id = ? ORDER BY created_at, rowid", matterId);
  const actions: ActionReadiness[] = [];
  for (const row of rows) actions.push(await actionReadiness(app, { ...row, revision: Number(row.revision) }, policy, now));

  const blockingItems =
    items.filter((i) => i.status === "blocking").length +
    actions.reduce((n, a) => n + a.items.filter((i) => i.status === "blocking").length, 0);
  return {
    matter: { id: matter.id, reference: matter.reference, title: matter.title, status: matter.status },
    generatedAt: now,
    basis: "records",
    items,
    actions,
    summary: {
      actionsTotal: actions.length,
      actionsReady: actions.filter((a) => a.state === "records_complete").length,
      blockingItems,
    },
  };
}
