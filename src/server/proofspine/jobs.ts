// Scheduled executions. A scheduled job is only a *request* to execute later; when it runs, it goes
// through executeProtectedActionAsync() exactly like an interactive request, with the scheduling user
// as requester (their roles and account status are re-checked at run time).
//
// Async-only (v21 full cutover): every function here runs on `app.store`
// (Postgres by default; SqliteStore fallback) with SERIALIZABLE transactions
// and the async event append (appendEventStore). The synchronous SQLite
// variants were deleted in v21; there is no sync path left in this file.
// The scheduled_jobs rows live in the store, so scheduling a Postgres
// action works: the old SQLite insert FK-failed because the action existed
// only in Postgres (ADR 016).

import type { AppContext } from "../context.js";
import { appendEventStore } from "../db/store.js";
import { matterScope } from "../events.js";
import { canonicalize } from "../../../core/canonical.js";
import { AppError, badRequest, conflict, forbidden, newId, notFound } from "../util.js";
import { getActionRowAsync } from "../domain/actions.js";
import { canAccessMatterAsync, getMatterRowAsync } from "../domain/matters.js";
import { tenantOfMatterAsync } from "../tenancy.js";
import { executeProtectedActionAsync } from "./execution.js";
import type { SessionUser } from "../auth/users.js";
import type { Store } from "../db/store.js";

export async function scheduleExecutionAsync(app: AppContext, actionId: string, runAtInput: string, user: SessionUser) {
  const now = app.clock.now();
  const runAt = new Date(runAtInput);
  if (Number.isNaN(runAt.getTime())) throw badRequest("INVALID_DATE", "runAt is not a valid date.");
  if (runAt.getTime() < now.getTime() - 60_000 || runAt.getTime() > now.getTime() + 30 * 24 * 3600_000) {
    throw badRequest("INVALID_DATE", "runAt must be between now and 30 days from now.");
  }
  return app.store.transaction(async (tx) => {
    const action = await getActionRowAsync(tx, actionId);
    if ((await getMatterRowAsync(tx, action.matter_id)).status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
    if (action.status !== "draft" && action.status !== "submitted") throw conflict("ACTION_NOT_SCHEDULABLE", "Only draft or submitted actions can be scheduled.");
    const id = newId("job");
    const iso = now.toISOString();
    await tx.run(
      "INSERT INTO scheduled_jobs (id, kind, matter_id, action_id, requested_by, run_at, status, created_at, updated_at, tenant_id) VALUES (?, 'execute_action', ?, ?, ?, ?, 'scheduled', ?, ?, ?)",
      id,
      action.matter_id,
      actionId,
      user.id,
      runAt.toISOString(),
      iso,
      iso,
      await tenantOfMatterAsync(tx, action.matter_id),
    );
    await appendEventStore(tx, app.store.eventKeys, {
      scope: matterScope(action.matter_id),
      type: "job.scheduled",
      actor: { kind: "user", userId: user.id },
      occurredAt: iso,
      payload: { jobId: id, actionId, runAt: runAt.toISOString() },
    });
    return { id, actionId, runAt: runAt.toISOString(), status: "scheduled" as const };
  });
}

export async function cancelJobAsync(app: AppContext, jobId: string, user: SessionUser) {
  return app.store.transaction(async (tx) => {
    const job = await tx.get<{ requested_by: string; status: string; matter_id: string }>("SELECT requested_by, status, matter_id FROM scheduled_jobs WHERE id = ?", jobId);
    if (!job) throw notFound("Job");
    // F13: the job's matter must be in one of the caller's tenants —
    // not even an administrator may cancel another tenant's job.
    if (!await canAccessMatterAsync(tx, user.id, user.roles, job.matter_id, user.tenantIds)) throw notFound("Job");
    if (job.requested_by !== user.id && !user.roles.includes("admin")) throw forbidden("Only the person who scheduled this job or an administrator can cancel it.");
    if (job.status !== "scheduled") throw conflict("JOB_NOT_CANCELLABLE", "Only scheduled jobs can be cancelled.");
    const now = app.clock.now().toISOString();
    await tx.run("UPDATE scheduled_jobs SET status = 'cancelled', updated_at = ? WHERE id = ?", now, jobId);
    await appendEventStore(tx, app.store.eventKeys, { scope: matterScope(job.matter_id), type: "job.cancelled", actor: { kind: "user", userId: user.id }, occurredAt: now, payload: { jobId } });
    return { id: jobId, status: "cancelled" as const };
  });
}

/**
 * Run every job whose time has come. Each runs through the Postgres
 * production gate (executeProtectedActionAsync requires app.pgGate and
 * fails closed with 503 when none is attached — there is no SQLite gate
 * any more, so a due job with no gate aborts the run instead of executing
 * against the wrong database). The job rows themselves live in the store.
 *
 * Residual window, stated plainly: the gate commits before the job row is
 * updated, so a crash between the two leaves the job 'scheduled'. The
 * re-run is safe: the job's idempotency key is `job:<id>`, so the gate
 * replays the recorded response instead of executing twice.
 */
export async function runDueJobsAsync(app: AppContext): Promise<{ ran: number; permitted: number; denied: number }> {
  const due = await app.store.all<{ id: string }>("SELECT id FROM scheduled_jobs WHERE status = 'scheduled' AND run_at <= ? ORDER BY run_at, id", app.clock.now().toISOString());
  const totals = { ran: 0, permitted: 0, denied: 0 };
  for (const { id } of due) {
    try {
      const job = await app.store.get<{ action_id: string; requested_by: string; matter_id: string }>(
        "SELECT action_id, requested_by, matter_id FROM scheduled_jobs WHERE id = ? AND status = 'scheduled'",
        id,
      );
      if (!job) continue;
      const res = await executeProtectedActionAsync(
        app,
        {
          actionId: job.action_id,
          requesterId: job.requested_by,
          origin: "scheduled-job",
          requestId: `job:${id}`,
          idempotencyKey: `job:${id}`,
        },
        app.pgGate,
      );
      const now = app.clock.now().toISOString();
      await app.store.transaction(async (tx) => {
        await tx.run(
          "UPDATE scheduled_jobs SET status = ?, result_json = ?, updated_at = ? WHERE id = ?",
          res.decision === "PERMIT" ? "completed" : "denied",
          canonicalize({ decision: res.decision, evaluationId: res.evaluationId, executionId: res.executionId, reasons: res.reasons }),
          now,
          id,
        );
        await appendEventStore(tx, app.store.eventKeys, {
          scope: matterScope(job.matter_id),
          type: "job.completed",
          actor: { kind: "system", userId: null },
          occurredAt: now,
          payload: { jobId: id, decision: res.decision, evaluationId: res.evaluationId },
        });
      });
      totals.ran += 1;
      if (res.decision === "PERMIT") totals.permitted += 1;
      else totals.denied += 1;
    } catch (error) {
      if (error instanceof AppError && error.status === 503) throw error; // infrastructure down: stop, retry next tick
      app.log.error("scheduled job failed", { jobId: id, error: error instanceof Error ? error.message : String(error) });
      await app.store.run("UPDATE scheduled_jobs SET status = 'failed', result_json = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'", canonicalize({ error: "JOB_ERROR" }), app.clock.now().toISOString(), id);
    }
  }
  return totals;
}

// ---------------------------------------------------------------------------------------------
// Delivery leases with SKIP LOCKED (v21 prodops, V18-OPS-002 / V18-OPS-010).
//
// This is deliberately different from claimNextPg() in dispatcher-pg.ts, which
// SELECTs a due row and then UPDATEs it inside a SERIALIZABLE transaction: two
// workers racing the same outbox row both read it, one commits and the other
// aborts with 40001 and must retry (the gate retry budget absorbs it, but the
// claim itself is not contention-free). claimDeliveryLeasesPg() is one atomic
// UPDATE whose subquery takes row locks with FOR UPDATE SKIP LOCKED, so two
// workers racing the same set each take a DISJOINT subset: no serialization
// abort, no retry, and — the property the lease drill proves — no row is ever
// claimed by two workers. The claim runs at READ COMMITTED, the isolation
// SKIP LOCKED is designed for; SERIALIZABLE would add nothing here because
// the UPDATE itself is the atomic claim (a row is claimed exactly when its
// status flips to 'claimed' with this worker's lease_owner).
//
// Scope: this function claims leases only. It does NOT change gate logic, does
// NOT re-evaluate the release gate, and does NOT send anything — the worker
// that holds a lease still goes through the normal dispatch recheck
// (recheckDispatchPg) before sending, and settleIfAlreadyReceiptedPg still
// closes a message whose outcome another worker already recorded. Expired
// leases (lease_expires_at in the past, e.g. a crashed worker) are reclaimable
// by any worker, exactly as in the SQLite/PG dispatchers.
// ---------------------------------------------------------------------------------------------

export interface DeliveryLeaseClaim {
  id: string;
  executionId: string;
  attempts: number;
}

/**
 * Atomically claim up to `limit` due outbox messages for `workerId`.
 * Due means pending and next_attempt_at reached, or claimed with an expired
 * lease. Returns the claimed rows (with the incremented attempt count).
 * A worker that finds nothing gets an empty array; it must NOT treat that
 * as an error. Runs against the Postgres store only — there is no SQLite
 * equivalent because the SQLite dispatcher is single-host by construction.
 */
export async function claimDeliveryLeasesPg(
  store: Store,
  workerId: string,
  opts: { limit?: number; nowIso?: string; leaseSeconds?: number } = {},
): Promise<DeliveryLeaseClaim[]> {
  if (!workerId.trim()) throw new Error("claimDeliveryLeasesPg needs a workerId.");
  const limit = opts.limit ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("claimDeliveryLeasesPg limit must be an integer from 1 to 100.");
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const leaseSeconds = opts.leaseSeconds ?? 300;
  const leaseExpiresAt = new Date(new Date(nowIso).getTime() + leaseSeconds * 1000).toISOString();
  const rows = await store.transaction(
    async (tx) =>
      tx.all<{ id: string; execution_id: string; attempts: number }>(
        `UPDATE outbox SET status = 'claimed', lease_owner = ?, lease_expires_at = ?, attempts = attempts + 1, updated_at = ?
         WHERE id IN (
           SELECT id FROM outbox
           WHERE (status = 'pending' AND next_attempt_at <= ?) OR (status = 'claimed' AND lease_expires_at < ?)
           ORDER BY created_at, id LIMIT ? FOR UPDATE SKIP LOCKED
         )
         RETURNING id, execution_id, attempts`,
        workerId,
        leaseExpiresAt,
        nowIso,
        nowIso,
        nowIso,
        limit,
      ),
    { isolation: "READ COMMITTED" },
  );
  return rows.map((r) => ({ id: r.id, executionId: r.execution_id, attempts: Number(r.attempts) }));
}

/** Release one lease back to pending (worker giving up before sending). Returns true when a row was released. */
export async function releaseDeliveryLeasePg(store: Store, outboxId: string, workerId: string, nowIso?: string): Promise<boolean> {
  const now = nowIso ?? new Date().toISOString();
  const res = await store.run(
    "UPDATE outbox SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ? AND status = 'claimed' AND lease_owner = ?",
    now,
    outboxId,
    workerId,
  );
  return res.changes === 1;
}

export async function listJobsAsync(app: AppContext) {
  const rows = await app.store.all<Record<string, unknown>>("SELECT id, kind, matter_id, action_id, requested_by, run_at, status, result_json, created_at, updated_at FROM scheduled_jobs ORDER BY created_at DESC, rowid DESC LIMIT 200");
  return rows.map((r) => ({ ...r, result: r["result_json"] ? JSON.parse(String(r["result_json"])) : null }));
}

export async function listOutboxAsync(app: AppContext) {
  return app.store.all<Record<string, unknown>>(
    `SELECT o.id, o.status, o.attempts, o.next_attempt_at, o.last_error, o.created_at, o.updated_at, e.id AS execution_id, e.status AS execution_status, e.action_id, e.matter_id
     FROM outbox o JOIN executions e ON e.id = o.execution_id ORDER BY o.created_at DESC, o.rowid DESC LIMIT 200`,
  );
}
