// Two-person administrative approval (V18-ID-002).
//
// Account, role, policy and key changes never take effect on the requester's word
// alone. The requester (an administrator, freshly authenticated — see step-up)
// files a pending change; a SECOND, distinct administrator must approve it, and
// only then is the change applied — inside the same transaction that marks the
// pending row `applied`. The requester can never approve their own change
// (enforced here and by the route), a rejected change never applies, and an
// expired change (7 days) can never be approved.
//
// Payloads are stored as canonical JSON plus a SHA-256 hash, and re-checked at
// apply time: a tampered pending row fails closed instead of applying.
// Passwords are NEVER stored in a payload — not even as a hash (F11, v23):
// an administrator-chosen hash is an administrator-known credential. The
// request step rejects any payload carrying `passwordHash`; the apply step
// for account/create and account/password issues a single-use enrolment
// link instead, and the person sets their own password (or passkey).
//
// Kinds and actions:
//   account/create  payload {email, displayName, roles, authSource}
//   account/update  payload {userId, roles?, status?, displayName?}
//   account/password payload {userId}
//   account/oidc_link payload {userId, issuer, subject, email}
//   role/*          (role changes travel as account/update; kept as a kind alias)
//   policy/create   payload {policyId, definition}
//   policy/activate payload {policyId, version}
//   key/rotate      payload {}            -> KeyStore.rotate
//   key/revoke      payload {keyId, reason} -> KeyStore.revoke
//
// Async-only (v21 full cutover): every function here runs on `app.store`
// (Postgres by default; SqliteStore fallback) with SERIALIZABLE transactions
// and the async event append (appendEventStore). The synchronous SQLite
// variants were deleted in v21; there is no sync path left in this file.
// Step-up is enforced inside request/decide via requireStepUpAsync, which
// reads the session row from the store (sessions live in the store since
// the auth cutover).
//
// Transaction composition: decide + apply must commit together, so the
// apply step runs INSIDE the decide transaction. The account/policy apply
// helpers (createUserAsync, updateUserAsync, linkOidcAccountAsync,
// createPolicyVersionAsync, activatePolicyVersionAsync) each open their own
// `app.store.transaction(...)`; they are called with a Store view over the
// decide transaction (storeForTx below), whose transaction() joins the open
// one (see store.ts), so the pending-row update, the protected effect and
// the audit event are one atomic commit. setPasswordHashTx is natively
// tx-level. Keystore rotate/revoke are NOT transactional, so their results
// are memoized in the decide closure: a SERIALIZABLE retry re-runs the
// callback but must not rotate/revoke twice.

import { canonicalize } from "../../../core/canonical.js";
import type { AppContext } from "../context.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { SYSTEM_SCOPE, type Actor } from "../events.js";
import { sha256Hex } from "../crypto/hash.js";
import { AppError, badRequest, conflict, forbidden, newId, notFound } from "../util.js";
import { nowIso } from "../context.js";
import { createUserAsync, loadUserAsync, updateUserAsync, type PublicUser } from "../auth/users.js";
import { issueEnrolmentTokenTx } from "../auth/enrolment.js";
import { randomToken } from "../util.js";
import { linkOidcAccountAsync } from "../auth/oidc.js";
import { activatePolicyVersionAsync, createPolicyVersionAsync } from "./policies.js";
import { requireStepUpAsync } from "../auth/stepup.js";
import type { SessionUser } from "../auth/users.js";
import type { Role } from "../auth/permissions.js";
import type { KeyStore } from "../crypto/keystore.js";

export const PENDING_CHANGE_TTL_MS = 7 * 24 * 60 * 60_000;
export type PendingKind = "account" | "role" | "policy" | "key";
export type PendingStatus = "pending" | "approved" | "rejected" | "applied" | "expired";

export interface PendingChange {
  id: string;
  kind: PendingKind;
  action: string;
  targetUserId: string | null;
  payload: Record<string, unknown>;
  requestedBy: string;
  requestedAt: string;
  expiresAt: string;
  status: PendingStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  appliedAt: string | null;
}

interface PendingRow {
  id: string;
  kind: string;
  action: string;
  target_user_id: string | null;
  payload_json: string;
  payload_hash: string;
  requested_by: string;
  requested_at: string;
  expires_at: string;
  status: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  applied_at: string | null;
}

function toView(row: PendingRow): PendingChange {
  return {
    id: row.id,
    kind: row.kind as PendingKind,
    action: row.action,
    targetUserId: row.target_user_id,
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    requestedBy: row.requested_by,
    requestedAt: row.requested_at,
    expiresAt: row.expires_at,
    status: row.status as PendingStatus,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    decisionReason: row.decision_reason,
    appliedAt: row.applied_at,
  };
}

export async function getPendingChangeAsync(db: Store | TxStore, id: string): Promise<PendingChange> {
  const row = await db.get<PendingRow>("SELECT * FROM pending_changes WHERE id = ?", id);
  if (!row) throw notFound("Pending change");
  return toView(row);
}

export async function listPendingChangesAsync(db: Store | TxStore, status?: PendingStatus): Promise<PendingChange[]> {
  const rows = status
    ? await db.all<PendingRow>("SELECT * FROM pending_changes WHERE status = ? ORDER BY requested_at DESC, rowid DESC", status)
    : await db.all<PendingRow>("SELECT * FROM pending_changes ORDER BY requested_at DESC, rowid DESC");
  return rows.map(toView);
}

/**
 * File a pending change. The requester must be an administrator (checked by the
 * route's permission) and freshly authenticated (checked here — defense in depth
 * so a direct caller of this module cannot skip step-up either).
 */
export async function requestPendingChangeAsync(
  app: AppContext,
  session: SessionUser,
  input: { kind: PendingKind; action: string; targetUserId?: string | null; payload: Record<string, unknown> },
): Promise<PendingChange> {
  await requireStepUpAsync(app, session);
  // F11: no pending change may carry a credential, in any form.
  if ("passwordHash" in input.payload || "password" in input.payload) {
    throw badRequest("CREDENTIAL_IN_PENDING_CHANGE", "Pending changes never carry a password or password hash (F11). Account creation and resets issue a single-use enrolment link; the person sets their own credential.");
  }
  if (input.targetUserId && input.targetUserId === session.id && input.action === "account/update") {
    // An administrator's own roles/status can only be changed by another
    // administrator — and even then the apply step refuses a self-change, so
    // fail fast here. (Changing one's own display name is allowed.)
    const payload = input.payload;
    if ("roles" in payload || "status" in payload) throw forbidden("Another administrator must change your roles or status.");
  }
  const now = app.clock.now();
  const id = newId("pch");
  const payloadJson = canonicalize(input.payload);
  const payloadHash = sha256Hex(payloadJson);
  const expiresAt = new Date(now.getTime() + PENDING_CHANGE_TTL_MS).toISOString();
  await app.store.transaction(async (tx) => {
    await tx.run(
      "INSERT INTO pending_changes (id, kind, action, target_user_id, payload_json, payload_hash, requested_by, requested_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')",
      id,
      input.kind,
      input.action,
      input.targetUserId ?? null,
      payloadJson,
      payloadHash,
      session.id,
      now.toISOString(),
      expiresAt,
    );
    await appendEventStore(tx, app.store.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "pending_change.requested",
      actor: { kind: "user", userId: session.id },
      occurredAt: now.toISOString(),
      payload: { pendingChangeId: id, kind: input.kind, action: input.action, targetUserId: input.targetUserId ?? null },
    });
  });
  return getPendingChangeAsync(app.store, id);
}

/** A pending row whose payload no longer hashes to its stored hash is never applied. */
function checkPayload(row: PendingRow): Record<string, unknown> {
  if (sha256Hex(row.payload_json) !== row.payload_hash) throw new AppError(500, "PENDING_CHANGE_TAMPERED", "The pending change failed its integrity check and cannot be applied.");
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(row.payload_json) as Record<string, unknown>;
  } catch {
    throw new AppError(500, "PENDING_CHANGE_TAMPERED", "The pending change payload is unreadable.");
  }
  if (canonicalize(payload) !== row.payload_json) throw new AppError(500, "PENDING_CHANGE_TAMPERED", "The pending change payload is not in canonical form.");
  return payload;
}

async function loadPendingRowAsync(db: Store | TxStore, id: string): Promise<PendingRow> {
  const row = await db.get<PendingRow>("SELECT * FROM pending_changes WHERE id = ?", id);
  if (!row) throw notFound("Pending change");
  return row;
}

/** The second administrator's decision. Self-approval is refused (403). */
export async function decidePendingChangeAsync(
  app: AppContext,
  session: SessionUser,
  id: string,
  decision: "approve" | "reject",
  reason?: string,
): Promise<PendingChange & { enrolment?: { token: string; userId: string; purpose: "invite" | "reset"; expiresAt: string } }> {
  await requireStepUpAsync(app, session);
  const now = app.clock.now().toISOString();
  // Memoized keystore outcomes: rotate/revoke are not transactional, so a
  // SERIALIZABLE retry (which re-runs this callback) must not run them
  // twice. See the module header.
  const keyMemo: { current?: Record<string, unknown> } = {};
  // F11: an enrolment token minted by the apply step is carried OUT of the
  // transaction in this holder only — it is returned once in the decider's
  // response and never lands in the applied summary, the audit event, or
  // the pending-change row.
  const enrolmentHolder: { current?: { token: string; userId: string; purpose: "invite" | "reset"; expiresAt: string } } = {};
  // Expire first, in its own transaction that COMMITS: marking the row
  // expired and then throwing in the same transaction would roll the
  // marking back (Store.transaction rolls back on any throw), leaving the
  // row 'pending' after a refused late decision. The marking is
  // idempotent, so a SERIALIZABLE retry of this transaction is safe.
  await app.store.transaction(async (tx) => {
    const row = await loadPendingRowAsync(tx, id);
    if (row.status === "pending" && row.expires_at <= now) {
      await tx.run("UPDATE pending_changes SET status = 'expired' WHERE id = ?", id);
    }
  });
  return app.store.transaction(async (tx) => {
    const row = await loadPendingRowAsync(tx, id);
    if (row.status === "expired" || row.expires_at <= now) {
      throw conflict("PENDING_CHANGE_EXPIRED", "This change request expired before it was decided.");
    }
    if (row.status !== "pending") throw conflict("PENDING_CHANGE_DECIDED", `This change request is already ${row.status}.`);
    if (row.requested_by === session.id) {
      throw new AppError(403, "SELF_APPROVAL_NOT_PERMITTED", "The administrator who requested a change cannot approve it. A second, distinct administrator must decide.");
    }
    const payload = checkPayload(row);
    if (decision === "reject") {
      await tx.run("UPDATE pending_changes SET status = 'rejected', decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ?", session.id, now, reason ?? null, id);
      await appendEventStore(tx, app.store.eventKeys, {
        scope: SYSTEM_SCOPE,
        type: "pending_change.rejected",
        actor: { kind: "user", userId: session.id },
        occurredAt: now,
        payload: { pendingChangeId: id, kind: row.kind, action: row.action, requestedBy: row.requested_by, reason: reason ?? null },
      });
      return getPendingChangeAsync(tx, id);
    }
    // Approve AND apply in the same transaction: the status change and the
    // protected effect commit together, or neither does.
    const applied = await applyPendingChangeAsync(app, tx, row, payload, { kind: "user", userId: session.id }, keyMemo, enrolmentHolder);
    await tx.run("UPDATE pending_changes SET status = 'applied', decided_by = ?, decided_at = ?, decision_reason = ?, applied_at = ?, applied_detail = ? WHERE id = ?", session.id, now, reason ?? null, now, JSON.stringify(applied), id);
    await appendEventStore(tx, app.store.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "pending_change.applied",
      actor: { kind: "user", userId: session.id },
      occurredAt: now,
      payload: { pendingChangeId: id, kind: row.kind, action: row.action, requestedBy: row.requested_by, applied },
    });
    const view = await getPendingChangeAsync(tx, id);
    return enrolmentHolder.current ? { ...view, enrolment: enrolmentHolder.current } : view;
  });
}

/**
 * A Store view over an open transaction, so app-level Async variants that
 * open their own `app.store.transaction(...)` can run INSIDE the decide
 * transaction instead of starting a separate one: TxStore.transaction
 * joins the open transaction (see store.ts), so the pending-row update,
 * the protected effect and the audit event commit together or not at all.
 * eventKeys comes from the outer store — a bare TxStore has none, and
 * appendEventStore fails closed for system events without a signer.
 * close() is a no-op: the outer store owns the connection.
 */
function storeForTx(tx: TxStore, eventKeys: KeyStore | null): Store {
  return {
    kind: tx.kind,
    inTransaction: true,
    get: (sql, ...params) => tx.get(sql, ...params),
    all: (sql, ...params) => tx.all(sql, ...params),
    run: (sql, ...params) => tx.run(sql, ...params),
    exec: (sql) => tx.exec(sql),
    transaction: (fn) => tx.transaction(fn),
    runGateTransaction: (fn) => tx.transaction(fn),
    close: async () => undefined,
    get isClosed() {
      return false;
    },
    eventKeys,
    bindMatterEventSigner: () => {
      throw new Error("cannot bind an event signer inside a transaction");
    },
  };
}

/**
 * Apply an approved pending change. Runs inside the caller's transaction (the
 * decide step). Returns a small summary for the audit event — never a secret.
 */
async function applyPendingChangeAsync(
  app: AppContext,
  tx: TxStore,
  row: PendingRow,
  payload: Record<string, unknown>,
  actor: Actor,
  keyMemo: { current?: Record<string, unknown> },
  enrolmentHolder: { current?: { token: string; userId: string; purpose: "invite" | "reset"; expiresAt: string } } = {},
): Promise<Record<string, unknown>> {
  const kind = row.kind as PendingKind;
  const action = row.action;
  // The apply helpers open their own store transaction; run them on the
  // tx-backed view so they join the decide transaction (see storeForTx).
  const txApp: AppContext = { ...app, store: storeForTx(tx, app.store.eventKeys) };
  if (kind === "account" && action === "account/create") {
    // F11: the account is created with an unusable random password; the
    // person enrols through a single-use link and sets their own.
    const user = await createUserAsync(
      txApp,
      {
        email: String(payload["email"]),
        displayName: String(payload["displayName"]),
        roles: (payload["roles"] as Role[]) ?? [],
        password: randomToken(32),
        passwordChangeRequired: true,
        authSource: (payload["authSource"] as "local" | "oidc") ?? "local",
      },
      actor,
    );
    if (!enrolmentHolder.current) {
      const issued = await issueEnrolmentTokenTx(tx, user.id, "invite", app.clock.now());
      enrolmentHolder.current = { token: issued.token, userId: user.id, purpose: "invite", expiresAt: issued.expiresAt };
    }
    return { userId: user.id, email: user.email, enrolmentIssued: true };
  }
  if (kind === "account" && action === "account/update") {
    const userId = String(payload["userId"]);
    const changes: { roles?: Role[]; status?: "active" | "disabled"; displayName?: string } = {};
    if (Array.isArray(payload["roles"])) changes.roles = payload["roles"] as Role[];
    if (typeof payload["status"] === "string") changes.status = payload["status"] as "active" | "disabled";
    if (typeof payload["displayName"] === "string") changes.displayName = payload["displayName"];
    const before = await loadUserAsync(txApp, userId);
    const after = await updateUserAsync(txApp, userId, changes, actor);
    return { userId, from: { roles: before?.roles ?? [], status: before?.status ?? null }, to: { roles: after.roles, status: after.status } };
  }
  if (kind === "account" && action === "account/password") {
    // F11: an admin reset never installs an admin-chosen credential; it
    // issues a single-use enrolment (reset) link for the person.
    const userId = String(payload["userId"]);
    if (!(await tx.get("SELECT 1 FROM users WHERE id = ?", userId))) throw notFound("User");
    if (!enrolmentHolder.current) {
      const issued = await issueEnrolmentTokenTx(tx, userId, "reset", app.clock.now());
      enrolmentHolder.current = { token: issued.token, userId, purpose: "reset", expiresAt: issued.expiresAt };
    }
    return { userId, enrolmentIssued: true };
  }
  if (kind === "account" && action === "account/oidc_link") {
    await linkOidcAccountAsync(txApp, String(payload["userId"]), String(payload["issuer"]), String(payload["subject"]), (payload["email"] as string) ?? null, actor);
    return { userId: String(payload["userId"]), issuer: String(payload["issuer"]) };
  }
  if (kind === "policy" && action === "policy/create") {
    const record = await createPolicyVersionAsync(txApp, String(payload["policyId"]), payload["definition"], actor);
    return { policyId: record.policyId, version: record.version };
  }
  if (kind === "policy" && action === "policy/activate") {
    const active = await activatePolicyVersionAsync(txApp, String(payload["policyId"]), Number(payload["version"]), actor);
    return { policyId: active.policyId, version: active.version };
  }
  if (kind === "key" && action === "key/rotate") {
    if (!keyMemo.current) {
      const result = app.keystore.rotate(nowIso(app));
      keyMemo.current = { newKeyId: result.newKeyId, retiredKeyId: result.retiredKeyId };
    }
    return keyMemo.current;
  }
  if (kind === "key" && action === "key/revoke") {
    if (!keyMemo.current) {
      const meta = app.keystore.revoke(String(payload["keyId"]), String(payload["reason"] ?? "revoked by two-person approval"), nowIso(app));
      keyMemo.current = { keyId: meta.keyId, status: meta.status };
    }
    return keyMemo.current;
  }
  throw badRequest("PENDING_CHANGE_UNKNOWN", `No apply step exists for ${kind}/${action}.`);
}

export function pendingChangeView(change: PendingChange): PendingChange {
  return change;
}

export type { PublicUser };
