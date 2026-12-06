// Outbox dispatcher: delivers executed actions to the outside world.
//
// Async Postgres cutover (v21, full): the synchronous SQLite dispatcher is deleted. The
// Dispatcher now runs on the v21 store (app.store — Postgres by default, SqliteStore
// fallback) with the async snapshot/records/event helpers. When the production gate is
// attached (app.pgGate) runOnce() delegates ENTIRELY to the Postgres dispatcher
// (dispatcher-pg.ts, runPgOutbox — envelope-aware, SERIALIZABLE gate transactions);
// the store loop below is the dev/test path only. There is no dual-write: exactly one
// of the two paths processes a message.
//
// For each pending outbox message:
//   1. Claim it with a lease (one transaction). Safe with several worker processes.
//   2. Re-evaluate the release gate in the "dispatch" phase (one transaction). If authorization no
//      longer holds — consent revoked, approval revoked, reviewer disabled, policy changed, matter
//      closed — the release is HALTED with a signed receipt and nothing is sent. Before that
//      re-evaluation, the recorded authorizing evaluation is replayed on its recorded inputs:
//      if the recorded decision no longer reproduces, the release is refused outright (the
//      attempt is re-queued with the refusal recorded; no receipt is issued, because a HALTED
//      receipt must cite a genuine dispatch-phase DENY). The refusal is terminal: the
//      execution is marked halted and the claim step stops offering its message, so a
//      falsified authorization is refused once, not re-refused by every worker pass.
//   3. Send (outside any transaction: a network call cannot be part of a database transaction).
//   4. Record the outcome and sign an ExportReceipt (one transaction).
//
// Residual window, stated plainly: a revocation that commits after step 2 commits and before the
// recipient has the message cannot stop that message. Its length is the duration of the send.
// The receipt records the dispatch-time evaluation so the order of events is always provable.
//
// Unconfirmed attempts: when a send fails without confirmation (a timeout, a crash after sending),
// the recipient may nevertheless have the message. If authorization is then withdrawn before the
// retry, the release is halted, but the receipt must not claim that nothing was sent: its code is
// DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS and `attempts` counts the earlier tries. A HALTED
// receipt with code DISPATCH_GATE_DENIED and attempts = 1 means nothing was ever sent. Both verifiers
// check that the code matches the attempt count.
//
// Leases: a claim is held for longer than the longest possible send (twice the webhook timeout plus
// a margin), so a second worker cannot reclaim a message while it is still being sent. If two
// workers ever do finish the same message, the first receipt wins and the second records nothing.

import { decide } from "../../../core/gate-decision.js";
import type { AppContext } from "../context.js";
import type { TxStore } from "../db/store.js";
import { appendEventAsync, matterScope } from "../events.js";
import { getContentAsync } from "../domain/contents.js";
import { getMatterRowAsync } from "../domain/matters.js";
import { getActionRowAsync, type Recipient } from "../domain/actions.js";
import { buildSnapshotAsync } from "./snapshot.js";
import { issueReceiptAsync, persistEvaluationAsync, type ReleaseGateEvaluation } from "./records.js";
import { replayRecordedDecision, ReplayRefusalError, trustedKeysAsOfSigning } from "./replay.js";
import { getPolicyVersionAsync } from "../domain/policies.js";
import { recordRefusal } from "../domain/refused-actions.js";
import type { Envelope } from "../crypto/signing.js";
import type { Delivery, TransportResult } from "../transports/types.js";

interface OutboxRow {
  id: string;
  execution_id: string;
  status: string;
  attempts: number;
  lease_expires_at: string | null;
}

interface ExecutionRow {
  id: string;
  action_id: string;
  matter_id: string;
  evaluation_id: string;
  requested_by: string;
  idempotency_key: string;
  status: string;
  created_at: string;
}

/** Long enough that a lease never expires during a send. */
export function leaseSeconds(webhookTimeoutMs: number): number {
  return Math.max(120, Math.ceil(webhookTimeoutMs / 1000) * 2 + 30);
}

export const HALT_CODES = Object.freeze({ nothingSent: "DISPATCH_GATE_DENIED", afterUnconfirmedAttempts: "DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS" });

export class Dispatcher {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private stopped = true;

  constructor(
    private readonly app: AppContext,
    private readonly workerId: string,
    private readonly hooks: { beforeSend?: (delivery: Delivery) => Promise<void> | void } = {},
  ) {}

  /** Claim one due message, or null. Expired leases (a crashed worker) are reclaimed. */
  private async claimNext(): Promise<OutboxRow | null> {
    const app = this.app;
    return app.store.transaction(async (tx) => {
      const now = app.clock.now();
      const nowIso = now.toISOString();
      const row = await tx.get<OutboxRow>(
        `SELECT * FROM outbox
         WHERE ((status = 'pending' AND next_attempt_at <= ?) OR (status = 'claimed' AND lease_expires_at < ?))
           AND NOT EXISTS (SELECT 1 FROM executions WHERE executions.id = outbox.execution_id AND executions.status = 'halted')
         ORDER BY created_at, rowid LIMIT 1`,
        nowIso,
        nowIso,
      );
      if (!row) return null;
      if (row.status === "claimed") {
        // The previous worker may have crashed mid-send. Retry is safe for the file transport
        // (it dedupes by idempotency key) and for webhook receivers that honour the stable
        // Idempotency-Key; a webhook receiver that ignores the header can process a retry twice.
        await tx.run("UPDATE executions SET status = 'pending_dispatch', updated_at = ? WHERE id = ? AND status = 'dispatching'", nowIso, row.execution_id);
      }
      const lease = new Date(now.getTime() + leaseSeconds(app.config.webhookTimeoutMs) * 1000).toISOString();
      await tx.run(
        "UPDATE outbox SET status = 'claimed', lease_owner = ?, lease_expires_at = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?",
        this.workerId,
        lease,
        nowIso,
        row.id,
      );
      return { ...row, attempts: Number(row.attempts) + 1 };
    });
  }

  /**
   * If another worker already recorded the outcome of this execution (possible only if a lease
   * expired during a send), close this outbox message without a second receipt. Call inside a transaction.
   */
  private async settleIfAlreadyReceipted(tx: TxStore, outboxId: string, executionId: string): Promise<boolean> {
    const app = this.app;
    if (!(await tx.get("SELECT 1 FROM export_receipts WHERE execution_id = ?", executionId))) return false;
    await tx.run("UPDATE outbox SET status = 'done', lease_owner = NULL, updated_at = ? WHERE id = ?", app.clock.now().toISOString(), outboxId);
    return true;
  }

  /** Process every due message once. Returns how many were processed. */
  async runOnce(): Promise<number> {
    // Postgres production gate attached: the dispatch recheck for Postgres
    // executions runs on Postgres (dispatcher-pg.ts) and ONLY there — the
    // store loop below must not also claim those messages (no dual-write).
    // Dynamic import so dispatcher.ts and dispatcher-pg.ts do not import
    // each other statically.
    if (this.app.pgGate) {
      const { runPgOutbox } = await import("./dispatcher-pg.js");
      return runPgOutbox(this.app, this.workerId, this.hooks);
    }
    let processed = 0;
    for (;;) {
      const claimed = await this.claimNext();
      if (!claimed) break;
      // A throw after the claim (the dispatch recheck, the payload
      // integrity check, or the receipt transaction failing — e.g. the
      // signing key becoming unavailable mid-attempt) must NOT strand the
      // row behind its lease: re-queue it with the same bounded backoff as
      // a failed send and restore the execution to pending_dispatch, so
      // the next attempt's dispatch recheck can run. This mirrors the
      // Postgres dispatcher's post-claim handling (runPgOutbox in
      // dispatcher-pg.ts, the run #32 fix); only the process call is
      // wrapped — a claim-transaction throw rolls back with no lease
      // held, so there is nothing to release. A retry after an
      // unconfirmed send carries the same idempotency key, which is what
      // the file transport dedupes on.
      try {
        await this.process(claimed);
      } catch (error) {
        const failedAt = this.app.clock.now().toISOString();
        const message = error instanceof Error ? error.message : String(error);
        const backoffSeconds = Math.min(300, 2 ** claimed.attempts);
        const next = new Date(new Date(failedAt).getTime() + backoffSeconds * 1000).toISOString();
        try {
          await this.app.store.transaction(async (tx) => {
            if (error instanceof ReplayRefusalError) {
              // Terminal refusal (mirror of recheckDispatchPg): the recorded
              // authorization does not reproduce and no retry can change
              // that. Mark the execution halted — the claim query stops
              // offering a halted execution's message, so the refused
              // release is not re-claimed and re-refused by every pass.
              // The row itself is still re-queued below with the refusal
              // recorded in last_error.
              await tx.run(
                "UPDATE executions SET status = 'halted', updated_at = ? WHERE id = ? AND status NOT IN ('delivered', 'failed', 'halted')",
                failedAt,
                claimed.execution_id,
              );
              // RFC-080: the replay refusal is written to the cross-cutting
              // Refused Action Record in the same transaction. (The PG
              // dispatcher writes its mirror record in recheckDispatchPg,
              // where the refusal is first detected.)
              const exeRow = await tx.get<{ matter_id: string }>("SELECT matter_id FROM executions WHERE id = ?", claimed.execution_id);
              if (exeRow) {
                const matterRow = await tx.get<{ tenant_id: string | null }>("SELECT tenant_id FROM matters WHERE id = ?", exeRow.matter_id);
                await recordRefusal(tx, {
                  tenantId: matterRow?.tenant_id ?? "default",
                  matterId: exeRow.matter_id,
                  actorRef: this.workerId,
                  actorClass: "system",
                  attemptedAction: `release dispatch of execution ${claimed.execution_id}`,
                  refusingPolicy: "dispatch replay of the recorded authorization",
                  reasons: [...error.failures],
                  severity: "authority",
                  sourceRef: claimed.execution_id,
                  occurredAt: failedAt,
                });
              }
            }
            await tx.run(
              "UPDATE executions SET status = 'pending_dispatch', updated_at = ? WHERE id = ? AND status = 'dispatching'",
              failedAt,
              claimed.execution_id,
            );
            await tx.run(
              "UPDATE outbox SET status = 'pending', lease_owner = NULL, next_attempt_at = ?, last_error = ?, updated_at = ? WHERE id = ?",
              next,
              message,
              failedAt,
              claimed.id,
            );
          });
        } catch (releaseError) {
          this.app.log.error("sqlite outbox release failed; message stuck until lease expiry", {
            outboxId: claimed.id,
            error: releaseError instanceof Error ? releaseError.message : String(releaseError),
          });
        }
        this.app.log.error("sqlite outbox attempt failed; message re-queued", {
          outboxId: claimed.id,
          executionId: claimed.execution_id,
          attempt: claimed.attempts,
          error: message,
        });
      }
      processed += 1;
    }
    return processed;
  }

  private async process(outbox: OutboxRow): Promise<void> {
    const app = this.app;
    const prepared = await app.store.transaction(async (tx) => {
      const exe = await tx.get<ExecutionRow>("SELECT * FROM executions WHERE id = ?", outbox.execution_id);
      if (!exe) throw new Error(`outbox ${outbox.id} references a missing execution`);
      if (await this.settleIfAlreadyReceipted(tx, outbox.id, exe.id)) return null;
      const authorizing = await tx.get<{ envelope_json: string; envelope_hash: string }>("SELECT envelope_json, envelope_hash FROM gate_evaluations WHERE id = ?", exe.evaluation_id);
      if (!authorizing) throw new Error(`execution ${exe.id} references a missing evaluation`);
      // Release rule, replay half: the recorded authorizing decision must still reproduce
      // from its recorded inputs before anything is sent. The dispatch-phase re-evaluation
      // below decides on current records; this replay decides whether the authorization
      // itself still stands as recorded. A stored evaluation altered after authorization
      // (signature, snapshot, policy binding, decision, checks or reasons no longer
      // reproducing) is refused here — the throw rolls this transaction back, nothing is
      // persisted or sent, and runOnce re-queues the message with the refusal recorded
      // and the execution marked terminally refused. The envelope signature is judged
      // against the trusted keys as they stood when the envelope was signed
      // (trustedKeysAsOfSigning): a signing key revoked only after it signed does not
      // falsify the recorded authorization, while a key already revoked at signing
      // time still fails.
      const authorizingEnvelope = JSON.parse(authorizing.envelope_json) as Envelope<ReleaseGateEvaluation>;
      const recordedPolicy = await getPolicyVersionAsync(tx, authorizingEnvelope.payload.policyRef.policyId, authorizingEnvelope.payload.policyRef.version);
      const replay = replayRecordedDecision(
        authorizingEnvelope,
        recordedPolicy
          ? { definition: recordedPolicy.record.definition, definitionHash: recordedPolicy.record.definitionHash, integrityVerified: recordedPolicy.integrityVerified }
          : null,
        trustedKeysAsOfSigning(authorizingEnvelope, app.keystore.list()),
      );
      const replayFailures = [...replay.failures];
      if (replay.recorded.decision !== "PERMIT") replayFailures.push(`the recorded decision is ${replay.recorded.decision}, not PERMIT`);
      if (replayFailures.length > 0) {
        throw new ReplayRefusalError(replayFailures);
      }
      const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: exe.action_id, phase: "dispatch", requesterId: exe.requested_by }, tx);
      const result = decide(snapshot, policy.definition);
      const evaluation = await persistEvaluationAsync(tx, app.releaseSigner, app.store.eventKeys, { snapshot, result, origin: "dispatcher", requestId: `outbox:${outbox.id}:attempt:${outbox.attempts}` });
      const action = await getActionRowAsync(tx, exe.action_id);
      const base = {
        matterId: exe.matter_id,
        actionId: exe.action_id,
        executionId: exe.id,
        actionRevision: action.revision,
        payloadHash: action.payload_hash,
        recipient: JSON.parse(action.recipient_json) as Recipient,
        authorization: { evaluationId: exe.evaluation_id, envelopeHash: authorizing.envelope_hash },
        transport: { kind: app.transport.kind, target: app.transport.target },
        idempotencyKey: exe.idempotency_key,
        executedAt: exe.created_at,
      };
      if (result.decision === "DENY") {
        const now = snapshot.evaluatedAt;
        await issueReceiptAsync(tx, app.releaseSigner, app.store.eventKeys, {
          ...base,
          dispatchAuthorization: { evaluationId: evaluation.evaluationId, envelopeHash: evaluation.envelopeHash, decision: "DENY" },
          outcome: "HALTED",
          outcomeDetail: {
            // attempts counts this try too; earlier tries reached the send step and were not confirmed.
            code: outbox.attempts > 1 ? HALT_CODES.afterUnconfirmedAttempts : HALT_CODES.nothingSent,
            attempts: outbox.attempts,
            reasons: result.reasons,
            httpStatus: null,
            responseSha256: null,
          },
          completedAt: now,
        });
        await tx.run("UPDATE executions SET status = 'halted', updated_at = ? WHERE id = ?", now, exe.id);
        await tx.run("UPDATE outbox SET status = 'cancelled', lease_owner = NULL, last_error = ?, updated_at = ? WHERE id = ?", result.reasons.join(","), now, outbox.id);
        await tx.run("UPDATE actions SET status = 'halted', updated_at = ? WHERE id = ?", now, exe.action_id);
        await appendEventAsync(tx, {
          scope: matterScope(exe.matter_id),
          type: "dispatch.halted",
          actor: { kind: "system", userId: null },
          occurredAt: now,
          payload: { executionId: exe.id, evaluationId: evaluation.evaluationId, reasons: result.reasons },
        }, { eventKeys: app.store.eventKeys });
        return null;
      }
      const content = await getContentAsync(tx, action.payload_hash);
      if (!content || !content.intact) throw new Error("payload integrity failure after a PERMIT; refusing to send");
      await tx.run("UPDATE executions SET status = 'dispatching', updated_at = ? WHERE id = ? AND status = 'pending_dispatch'", snapshot.evaluatedAt, exe.id);
      const matter = await getMatterRowAsync(tx, exe.matter_id);
      const delivery: Delivery = {
        idempotencyKey: exe.idempotency_key,
        executionId: exe.id,
        institution: app.config.institutionName,
        matterReference: matter.reference,
        actionType: action.action_type,
        title: action.title,
        recipient: base.recipient,
        body: content.body,
        payloadHash: action.payload_hash,
      };
      return { base, delivery, dispatchEvaluation: evaluation };
    });
    if (!prepared) return;

    let result: TransportResult;
    try {
      await this.hooks.beforeSend?.(prepared.delivery);
      result = await app.transport.send(prepared.delivery);
    } catch (error) {
      result = { ok: false, code: "TRANSPORT_EXCEPTION", httpStatus: null, responseSha256: null, message: (error as Error).message };
    }

    await app.store.transaction(async (tx) => {
      const now = app.clock.now().toISOString();
      const exe = prepared.base;
      if (await this.settleIfAlreadyReceipted(tx, outbox.id, exe.executionId)) return;
      const dispatchAuthorization = { evaluationId: prepared.dispatchEvaluation.evaluationId, envelopeHash: prepared.dispatchEvaluation.envelopeHash, decision: "PERMIT" as const };
      if (result.ok) {
        await issueReceiptAsync(tx, app.releaseSigner, app.store.eventKeys, {
          ...exe,
          dispatchAuthorization,
          outcome: "DELIVERED",
          outcomeDetail: { code: result.code, attempts: outbox.attempts, reasons: [], httpStatus: result.httpStatus, responseSha256: result.responseSha256 },
          completedAt: now,
        });
        await tx.run("UPDATE executions SET status = 'delivered', updated_at = ? WHERE id = ?", now, exe.executionId);
        await tx.run("UPDATE outbox SET status = 'done', lease_owner = NULL, updated_at = ? WHERE id = ?", now, outbox.id);
        await tx.run("UPDATE actions SET status = 'delivered', updated_at = ? WHERE id = ?", now, exe.actionId);
        await appendEventAsync(tx, {
          scope: matterScope(exe.matterId),
          type: "dispatch.delivered",
          actor: { kind: "system", userId: null },
          occurredAt: now,
          payload: { executionId: exe.executionId, transport: app.transport.kind, attempts: outbox.attempts },
        }, { eventKeys: app.store.eventKeys });
      } else if (outbox.attempts < app.config.dispatchMaxAttempts) {
        const backoffSeconds = Math.min(300, 2 ** outbox.attempts);
        const next = new Date(app.clock.now().getTime() + backoffSeconds * 1000).toISOString();
        await tx.run("UPDATE executions SET status = 'pending_dispatch', updated_at = ? WHERE id = ?", now, exe.executionId);
        await tx.run("UPDATE outbox SET status = 'pending', lease_owner = NULL, next_attempt_at = ?, last_error = ?, updated_at = ? WHERE id = ?", next, result.code, now, outbox.id);
        await appendEventAsync(tx, {
          scope: matterScope(exe.matterId),
          type: "dispatch.attempt_failed",
          actor: { kind: "system", userId: null },
          occurredAt: now,
          payload: { executionId: exe.executionId, attempt: outbox.attempts, code: result.code, nextAttemptAt: next },
        }, { eventKeys: app.store.eventKeys });
      } else {
        await issueReceiptAsync(tx, app.releaseSigner, app.store.eventKeys, {
          ...exe,
          dispatchAuthorization,
          outcome: "FAILED",
          outcomeDetail: { code: result.code, attempts: outbox.attempts, reasons: [], httpStatus: result.httpStatus, responseSha256: result.responseSha256 },
          completedAt: now,
        });
        await tx.run("UPDATE executions SET status = 'failed', updated_at = ? WHERE id = ?", now, exe.executionId);
        await tx.run("UPDATE outbox SET status = 'done', lease_owner = NULL, last_error = ?, updated_at = ? WHERE id = ?", result.code, now, outbox.id);
        await tx.run("UPDATE actions SET status = 'failed', updated_at = ? WHERE id = ?", now, exe.actionId);
        await appendEventAsync(tx, {
          scope: matterScope(exe.matterId),
          type: "dispatch.failed",
          actor: { kind: "system", userId: null },
          occurredAt: now,
          payload: { executionId: exe.executionId, attempts: outbox.attempts, code: result.code },
        }, { eventKeys: app.store.eventKeys });
      }
    });
  }

  /** Start periodic processing. `tick` also runs due scheduled jobs. */
  start(tick: () => Promise<void>): void {
    this.stopped = false;
    const loop = async () => {
      if (this.stopped) return;
      if (!this.busy) {
        this.busy = true;
        try {
          await tick();
        } catch (error) {
          this.app.log.error("worker tick failed", { error: error instanceof Error ? error.message : String(error) });
        } finally {
          this.busy = false;
        }
      }
      if (!this.stopped) this.timer = setTimeout(loop, this.app.config.workerIntervalMs);
    };
    this.timer = setTimeout(loop, 0);
  }

  wake(tick: () => Promise<void>): void {
    if (this.stopped || this.busy) return;
    setImmediate(() => {
      if (this.stopped || this.busy) return;
      this.busy = true;
      tick()
        .catch((error: unknown) => this.app.log.error("worker wake failed", { error: error instanceof Error ? error.message : String(error) }))
        .finally(() => {
          this.busy = false;
        });
    });
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  get isBusy(): boolean {
    return this.busy;
  }
}
