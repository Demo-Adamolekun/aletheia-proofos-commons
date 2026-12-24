// Outbox dispatcher over PostgreSQL: the dispatch recheck on the
// production gate (v20 cutover, V20-OPS-001).
//
// Async mirror of the dispatch half of src/server/proofspine/dispatcher.ts.
// Same semantics, same guarantee, different store: for each pending Postgres
// outbox message,
//   1. claim it with a lease (one SERIALIZABLE transaction),
//   2. re-evaluate the release gate in the "dispatch" phase
//      (recheckDispatchPg: one SERIALIZABLE transaction that re-reads
//      authorization state from Postgres, decides with the pure function,
//      and persists the signed dispatch evaluation),
//   3. send outside any transaction,
//   4. record the outcome and sign an ExportReceipt (one transaction).
// If authorization no longer holds the release is HALTED with a signed
// receipt and nothing is sent. The residual window in dispatcher.ts (a
// revocation committing between step 2 and the send) applies here unchanged.
//
// The SQLite Dispatcher still owns the SQLite outbox; this module owns the
// Postgres outbox. Dispatcher.runOnce() calls runPgOutbox() (dynamic import,
// so there is no dispatcher <-> dispatcher-pg import cycle) whenever
// app.pgGate is attached. With no gate attached this module is never loaded.

import { decide } from "../../../core/gate-decision.js";
import type { AppContext } from "../context.js";
import type { PgTxClient } from "../db/postgres.js";
import type { KeyStore } from "../crypto/keystore.js";
import { appendEventPg } from "./events-pg.js";
import { buildSnapshotPg, getContentPg, getPolicyVersionPg, setTenantContextPg } from "./snapshot-pg.js";
import { persistEvaluationPg, issueReceiptPg } from "./records-pg.js";
import { replayRecordedDecision, ReplayRefusalError, trustedKeysAsOfSigning } from "./replay.js";
import type { ReleaseGateEvaluation } from "./records.js";
import type { Envelope } from "../crypto/signing.js";
import type { PgGateDeps } from "./execution-pg.js";
import { leaseSeconds, HALT_CODES } from "./dispatcher.js";
import { validateRefusalInput } from "../domain/refused-actions.js";
import { newId } from "../util.js";
import type { Recipient } from "../domain/actions.js";
import type { Delivery, TransportResult } from "../transports/types.js";

interface PgOutboxRow {
  id: string;
  execution_id: string;
  status: string;
  attempts: number;
  lease_expires_at: string | null;
  next_attempt_at: string;
}

interface PgExecutionRow {
  id: string;
  action_id: string;
  matter_id: string;
  evaluation_id: string;
  requested_by: string;
  idempotency_key: string;
  status: string;
  created_at: string;
}

/**
 * Re-evaluate the release gate for one Postgres execution in the "dispatch"
 * phase, inside one SERIALIZABLE transaction. Returns the decision, the
 * signed dispatch evaluation, and the rows the dispatcher needs to send or
 * halt. Never authorizes a send on its own: the caller still has to act on
 * the decision.
 */
export async function recheckDispatchPg(deps: PgGateDeps, executionId: string, requestId: string) {
  const evaluatedAt = (deps.now ?? (() => new Date()))().toISOString();
  try {
    return await recheckDispatchPgInGate(deps, executionId, requestId, evaluatedAt);
  } catch (error) {
    if (error instanceof ReplayRefusalError) {
      // The refusal is terminal for this execution: the recorded
      // authorization does not reproduce, and no later attempt can change
      // that. Record it on the execution itself (the gate transaction
      // rolled back, so the mark needs its own transaction) — the claim
      // query stops offering a halted execution's message, so the refused
      // release is not re-claimed and re-refused by every worker pass.
      // The action and the outbox row are deliberately untouched here: the
      // caller's post-claim handling re-queues the row with the refusal
      // recorded in last_error. If the mark itself fails the refusal
      // still stands — it is re-detected (and re-marked) by the next
      // recheck that runs into it.
      try {
        await deps.pg.transaction(async (client) => {
          // RFC-080: the replay refusal is written to the cross-cutting
          // Refused Action Record in the same transaction as the halt
          // mark, refusal first. If either write fails both roll back:
          // the execution stays unhalted, so the next recheck re-detects
          // the refusal and retries the record — a refusal is never left
          // marked-halted with its record unwritten.
          const exeRow = (await client.query<{ matter_id: string }>("SELECT matter_id FROM executions WHERE id = $1", [executionId])).rows[0];
          if (exeRow) {
            const matterRow = (await client.query<{ tenant_id: string | null }>("SELECT tenant_id FROM matters WHERE id = $1", [exeRow.matter_id])).rows[0];
            const refusal = validateRefusalInput({
              tenantId: matterRow?.tenant_id ?? "default",
              matterId: exeRow.matter_id,
              actorRef: "dispatcher-pg",
              actorClass: "system",
              attemptedAction: `release dispatch of execution ${executionId}`,
              refusingPolicy: "dispatch replay of the recorded authorization",
              reasons: [...error.failures],
              severity: "authority",
              sourceRef: executionId,
              occurredAt: evaluatedAt,
            });
            await client.query(
              "INSERT INTO refused_action_records (id, tenant_id, matter_id, actor_ref, actor_class, attempted_action, refusing_policy, reasons, severity, source_ref, occurred_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
              [
                newId("refusal"),
                refusal.tenantId,
                refusal.matterId,
                refusal.actorRef,
                refusal.actorClass,
                refusal.attemptedAction,
                refusal.refusingPolicy,
                JSON.stringify(refusal.reasons),
                refusal.severity,
                refusal.sourceRef,
                refusal.occurredAt,
              ],
            );
          }
          await client.query("UPDATE executions SET status = 'halted', updated_at = $1 WHERE id = $2 AND status NOT IN ('delivered', 'failed', 'halted')", [
            evaluatedAt,
            executionId,
          ]);
        });
      } catch {
        // Bookkeeping only; the refusal error below is the outcome.
      }
    }
    throw error;
  }
}

async function recheckDispatchPgInGate(deps: PgGateDeps, executionId: string, requestId: string, evaluatedAt: string) {
  return deps.pg.runGateTransaction(async (client) => {
    const exe = (await client.query<PgExecutionRow>("SELECT * FROM executions WHERE id = $1", [executionId])).rows[0];
    if (!exe) throw new Error(`execution ${executionId} not found in Postgres`);
    const authorizing = (
      await client.query<{ envelope_json: string; envelope_hash: string }>("SELECT envelope_json, envelope_hash FROM gate_evaluations WHERE id = $1", [exe.evaluation_id])
    ).rows[0];
    if (!authorizing) throw new Error(`execution ${exe.id} references a missing evaluation`);
    // Release rule, replay half (mirror of the store dispatcher): the recorded
    // authorizing decision must still reproduce from its recorded inputs before
    // anything is sent. The dispatch-phase re-evaluation below decides on current
    // records; this replay decides whether the authorization itself still stands
    // as recorded. A stored evaluation altered after authorization is refused
    // here — the throw rolls the recheck transaction back, nothing is persisted
    // or sent, and the caller re-queues the message with the refusal recorded.
    // The envelope signature is judged against the trusted keys as they stood
    // when the envelope was signed (trustedKeysAsOfSigning): a signing key
    // revoked only after it signed does not falsify the recorded
    // authorization, while a key already revoked at signing time still fails.
    const authorizingEnvelope = JSON.parse(authorizing.envelope_json) as Envelope<ReleaseGateEvaluation>;
    const recordedPolicy = await getPolicyVersionPg(client, authorizingEnvelope.payload.policyRef.policyId, authorizingEnvelope.payload.policyRef.version);
    const replay = replayRecordedDecision(authorizingEnvelope, recordedPolicy, trustedKeysAsOfSigning(authorizingEnvelope, deps.keys.releaseSigner.list()));
    const replayFailures = [...replay.failures];
    if (replay.recorded.decision !== "PERMIT") replayFailures.push(`the recorded decision is ${replay.recorded.decision}, not PERMIT`);
    if (replayFailures.length > 0) {
      throw new ReplayRefusalError(replayFailures);
    }
    const { snapshot, policy } = await buildSnapshotPg(
      client,
      // Verification trust set (live keys + event-key history) for chain
      // authentication, as in execution-pg; signing stays on the live
      // deps.keys.eventKeys signer.
      { eventKeys: deps.keys.eventTrust ?? deps.keys.eventKeys, contentKek: deps.contentKek, evaluatedAt },
      { actionId: exe.action_id, phase: "dispatch", requesterId: exe.requested_by },
    );
    void policy;
    const result = decide(snapshot, policy.definition);
    const evaluation = await persistEvaluationPg(client, deps.keys, { snapshot, result, origin: "dispatcher", requestId });
    const action = (
      await client.query<{
        id: string;
        matter_id: string;
        action_type: string;
        title: string;
        status: string;
        revision: number;
        payload_hash: string;
        recipient_json: string;
      }>("SELECT * FROM actions WHERE id = $1", [exe.action_id])
    ).rows[0];
    if (!action) throw new Error(`execution ${exe.id} references a missing action`);
    return {
      decision: result.decision,
      reasons: result.reasons,
      evaluation,
      snapshot,
      execution: exe,
      action,
      authorizingEnvelopeHash: authorizing.envelope_hash,
    };
  });
}

/**
 * Dispatch freshness recheck (v22): re-read the authorization state inside
 * the transaction that marks the execution `dispatching`, immediately
 * before the send. The dispatch-phase gate (recheckDispatchPg) already
 * re-evaluated the release; this closes the window between that recheck
 * and the send for the changes that would invalidate it:
 *   * the execution must still be `pending_dispatch`;
 *   * the action must still be `executed` with the same payload hash;
 *   * the active policy activation must be unchanged (same version AND
 *     same activated_at — a re-activation resets approval validity);
 *   * no approval or consent revocation for this matter may have been
 *     recorded since the recheck;
 *   * when the execute-phase authorization row exists (post-011
 *     executions), it must still be `executed` — a revoked/failed row
 *     means the authorization no longer stands. A missing row is a
 *     pre-011 execution and is skipped, not failed (documented).
 * Returns fresh:false with a reason on the first failed check; the caller
 * HALTs with a signed receipt citing DISPATCH_AUTHORIZATION_CHANGED and
 * sends nothing. Residual TOCTOU: a change committing between this
 * transaction's commit and transport.send() is not caught — narrowed,
 * not closed. (A redaction review arriving in that same window is caught
 * only by the next dispatch attempt's recheck, not here.)
 */
export interface DispatchFreshnessInput {
  executionId: string;
  actionId: string;
  matterId: string;
  /** The execute-phase evaluation that authorized this execution. */
  evaluationId: string;
  policyId: string;
  policyVersion: number;
  policyActivatedAt: string;
  payloadHash: string;
  /** ISO time just after the dispatch recheck completed. */
  recheckedAt: string;
}

export async function verifyDispatchFreshnessPg(
  client: PgTxClient,
  input: DispatchFreshnessInput,
): Promise<{ fresh: true } | { fresh: false; reason: string }> {
  const exe = (
    await client.query<{ status: string }>("SELECT status FROM executions WHERE id = $1", [input.executionId])
  ).rows[0];
  if (!exe) return { fresh: false, reason: `execution ${input.executionId} no longer exists` };
  if (exe.status !== "pending_dispatch") {
    return { fresh: false, reason: `execution ${input.executionId} is ${exe.status}, not pending_dispatch` };
  }
  const action = (
    await client.query<{ status: string; payload_hash: string }>("SELECT status, payload_hash FROM actions WHERE id = $1", [input.actionId])
  ).rows[0];
  if (!action) return { fresh: false, reason: `action ${input.actionId} no longer exists` };
  if (action.status !== "executed") {
    return { fresh: false, reason: `action ${input.actionId} is ${action.status}, not executed` };
  }
  if (action.payload_hash !== input.payloadHash) {
    return { fresh: false, reason: `action ${input.actionId} payload hash changed since the dispatch recheck` };
  }
  const activation = (
    await client.query<{ version: number; activated_at: string }>(
      "SELECT version, activated_at FROM policy_activations WHERE policy_id = $1 ORDER BY seq DESC LIMIT 1",
      [input.policyId],
    )
  ).rows[0];
  if (!activation) return { fresh: false, reason: `no active policy activation for ${input.policyId}` };
  if (Number(activation.version) !== input.policyVersion || activation.activated_at !== input.policyActivatedAt) {
    return { fresh: false, reason: `policy ${input.policyId} activation changed since the dispatch recheck` };
  }
  const revokedApproval = (
    await client.query("SELECT 1 FROM approval_revocations WHERE matter_id = $1 AND created_at > $2 LIMIT 1", [input.matterId, input.recheckedAt])
  ).rows.length > 0;
  if (revokedApproval) {
    return { fresh: false, reason: "an approval was revoked after the dispatch recheck" };
  }
  const revokedConsent = (
    await client.query("SELECT 1 FROM consent_revocations WHERE matter_id = $1 AND created_at > $2 LIMIT 1", [input.matterId, input.recheckedAt])
  ).rows.length > 0;
  if (revokedConsent) {
    return { fresh: false, reason: "a consent was revoked after the dispatch recheck" };
  }
  const authorization = (
    await client.query<{ state: string }>("SELECT state FROM release_authorizations WHERE evaluation_id = $1", [input.evaluationId])
  ).rows[0];
  if (authorization && authorization.state !== "executed") {
    return { fresh: false, reason: `authorizing authorization is ${authorization.state}, not executed` };
  }
  return { fresh: true };
}

/** Claim one due Postgres outbox message, or null. Expired leases (a crashed worker) are reclaimed. */
async function claimNextPg(deps: PgGateDeps, workerId: string, nowIso: string, webhookTimeoutMs: number): Promise<PgOutboxRow | null> {
  return deps.pg.transaction(async (client) => {
    const row = (
      await client.query<PgOutboxRow>(
        `SELECT * FROM outbox
         WHERE ((status = 'pending' AND next_attempt_at <= $1) OR (status = 'claimed' AND lease_expires_at < $1))
           AND NOT EXISTS (SELECT 1 FROM executions WHERE executions.id = outbox.execution_id AND executions.status = 'halted')
         ORDER BY created_at, id LIMIT 1`,
        [nowIso],
      )
    ).rows[0];
    if (!row) return null;
    if (row.status === "claimed") {
      await client.query("UPDATE executions SET status = 'pending_dispatch', updated_at = $1 WHERE id = $2 AND status = 'dispatching'", [
        nowIso,
        row.execution_id,
      ]);
    }
    const lease = new Date(new Date(nowIso).getTime() + leaseSeconds(webhookTimeoutMs) * 1000).toISOString();
    await client.query(
      "UPDATE outbox SET status = 'claimed', lease_owner = $1, lease_expires_at = $2, attempts = attempts + 1, updated_at = $3 WHERE id = $4",
      [workerId, lease, nowIso, row.id],
    );
    return { ...row, attempts: Number(row.attempts) + 1 };
  });
}

/** If another worker already recorded the outcome, close this message without a second receipt. Call inside a transaction. */
async function settleIfAlreadyReceiptedPg(client: PgTxClient, outboxId: string, executionId: string, nowIso: string): Promise<boolean> {
  const existing = (await client.query("SELECT 1 FROM export_receipts WHERE execution_id = $1", [executionId])).rows.length > 0;
  if (!existing) return false;
  await client.query("UPDATE outbox SET status = 'done', lease_owner = NULL, updated_at = $1 WHERE id = $2", [nowIso, outboxId]);
  return true;
}

async function processPgOutbox(
  app: AppContext,
  deps: PgGateDeps,
  outbox: PgOutboxRow,
  hooks: { beforeSend?: (delivery: Delivery) => Promise<void> | void } = {},
): Promise<void> {
  const now = (deps.now ?? (() => new Date()))();
  const recheck = await recheckDispatchPg(deps, outbox.execution_id, `outbox:${outbox.id}:attempt:${outbox.attempts}`);
  const exe = recheck.execution;
  const action = recheck.action;
  // P1-1: the recheck transaction's tenant context was transaction-local
  // and is gone; every later transaction/pooled read that touches
  // matters/actions/release_authorizations must re-set it from the
  // recheck snapshot's matter tenant, or a non-default tenant's rows are
  // invisible to the app role here too.
  const tenantId = recheck.snapshot.matter.tenantId ?? "default";
  const matter = await deps.pg.transaction(async (client) => {
    await setTenantContextPg(client, tenantId);
    return (await client.query<{ reference: string }>("SELECT reference FROM matters WHERE id = $1", [exe.matter_id])).rows[0] ?? null;
  });
  if (!matter) throw new Error(`execution ${exe.id} references a missing matter`);
  const base = {
    matterId: exe.matter_id,
    actionId: exe.action_id,
    executionId: exe.id,
    actionRevision: Number(action.revision),
    payloadHash: action.payload_hash,
    recipient: JSON.parse(action.recipient_json) as Recipient,
    authorization: { evaluationId: exe.evaluation_id, envelopeHash: recheck.authorizingEnvelopeHash },
    transport: { kind: app.transport.kind, target: app.transport.target },
    idempotencyKey: exe.idempotency_key,
    executedAt: exe.created_at,
  };

  if (recheck.decision === "DENY") {
    await deps.pg.transaction(async (client) => {
      await setTenantContextPg(client, tenantId);
      if (await settleIfAlreadyReceiptedPg(client, outbox.id, exe.id, recheck.snapshot.evaluatedAt)) return;
      await issueReceiptPg(client, deps.keys, {
        ...base,
        dispatchAuthorization: { evaluationId: recheck.evaluation.evaluationId, envelopeHash: recheck.evaluation.envelopeHash, decision: "DENY" },
        outcome: "HALTED",
        outcomeDetail: {
          code: outbox.attempts > 1 ? HALT_CODES.afterUnconfirmedAttempts : HALT_CODES.nothingSent,
          attempts: outbox.attempts,
          reasons: recheck.reasons,
          httpStatus: null,
          responseSha256: null,
        },
        completedAt: recheck.snapshot.evaluatedAt,
      });
      await client.query("UPDATE executions SET status = 'halted', updated_at = $1 WHERE id = $2", [recheck.snapshot.evaluatedAt, exe.id]);
      await client.query("UPDATE outbox SET status = 'cancelled', lease_owner = NULL, last_error = $1, updated_at = $2 WHERE id = $3", [
        recheck.reasons.join(","),
        recheck.snapshot.evaluatedAt,
        outbox.id,
      ]);
      await client.query("UPDATE actions SET status = 'halted', updated_at = $1 WHERE id = $2", [recheck.snapshot.evaluatedAt, exe.action_id]);
      await appendEventPg(client, deps.keys.eventKeys, {
        scope: `matter:${exe.matter_id}`,
        type: "dispatch.halted",
        actor: { kind: "system", userId: null },
        occurredAt: recheck.snapshot.evaluatedAt,
        payload: { executionId: exe.id, evaluationId: recheck.evaluation.evaluationId, reasons: recheck.reasons },
      });
    });
    return;
  }

  // PERMIT at dispatch: re-verify freshness inside the transaction that
  // marks the execution `dispatching`, then read the payload
  // (envelope-decrypted) and send outside any transaction. A stale
  // authorization HALTs with a signed receipt citing
  // DISPATCH_AUTHORIZATION_CHANGED and nothing is sent.
  const contentOrStale = await deps.pg.transaction(async (client) => {
    await setTenantContextPg(client, tenantId);
    if (await settleIfAlreadyReceiptedPg(client, outbox.id, exe.id, recheck.snapshot.evaluatedAt)) return null;
    const freshness = await verifyDispatchFreshnessPg(client, {
      executionId: exe.id,
      actionId: exe.action_id,
      matterId: exe.matter_id,
      evaluationId: exe.evaluation_id,
      policyId: recheck.snapshot.policy.policyId,
      policyVersion: recheck.snapshot.policy.version,
      policyActivatedAt: recheck.snapshot.policy.activatedAt,
      payloadHash: action.payload_hash,
      recheckedAt: recheck.snapshot.evaluatedAt,
    });
    if (!freshness.fresh) return { stale: freshness.reason };
    const got = await getContentPg(client, action.payload_hash, deps.contentKek);
    if (!got || !got.intact) throw new Error("payload integrity failure after a PERMIT; refusing to send");
    await client.query("UPDATE executions SET status = 'dispatching', updated_at = $1 WHERE id = $2 AND status = 'pending_dispatch'", [
      recheck.snapshot.evaluatedAt,
      exe.id,
    ]);
    return { content: got };
  });
  if (!contentOrStale) return; // another worker already receipted this execution
  if ("stale" in contentOrStale) {
    await deps.pg.transaction(async (client) => {
      await setTenantContextPg(client, tenantId);
      if (await settleIfAlreadyReceiptedPg(client, outbox.id, exe.id, recheck.snapshot.evaluatedAt)) return;
      await issueReceiptPg(client, deps.keys, {
        ...base,
        dispatchAuthorization: { evaluationId: recheck.evaluation.evaluationId, envelopeHash: recheck.evaluation.envelopeHash, decision: "DENY" },
        outcome: "HALTED",
        outcomeDetail: {
          code: "DISPATCH_AUTHORIZATION_CHANGED",
          attempts: outbox.attempts,
          reasons: [contentOrStale.stale ?? "DISPATCH_AUTHORIZATION_CHANGED"],
          httpStatus: null,
          responseSha256: null,
        },
        completedAt: recheck.snapshot.evaluatedAt,
      });
      await client.query("UPDATE executions SET status = 'halted', updated_at = $1 WHERE id = $2", [recheck.snapshot.evaluatedAt, exe.id]);
      await client.query("UPDATE outbox SET status = 'cancelled', lease_owner = NULL, last_error = $1, updated_at = $2 WHERE id = $3", [
        contentOrStale.stale,
        recheck.snapshot.evaluatedAt,
        outbox.id,
      ]);
      await client.query("UPDATE actions SET status = 'halted', updated_at = $1 WHERE id = $2", [recheck.snapshot.evaluatedAt, exe.action_id]);
      await appendEventPg(client, deps.keys.eventKeys, {
        scope: `matter:${exe.matter_id}`,
        type: "dispatch.halted",
        actor: { kind: "system", userId: null },
        occurredAt: recheck.snapshot.evaluatedAt,
        payload: { executionId: exe.id, evaluationId: recheck.evaluation.evaluationId, reasons: [contentOrStale.stale] },
      });
    });
    return;
  }
  const content = contentOrStale.content;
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
  let result: TransportResult;
  try {
    // Same test seam as the SQLite Dispatcher: beforeSend runs after the
    // dispatch gate and before the transport, so a simulated crash here
    // leaves the attempt unconfirmed (TRANSPORT_EXCEPTION, retried later).
    await hooks.beforeSend?.(delivery);
    result = await app.transport.send(delivery);
  } catch (error) {
    result = { ok: false, code: "TRANSPORT_EXCEPTION", httpStatus: null, responseSha256: null, message: (error as Error).message };
  }

  await deps.pg.transaction(async (client) => {
    await setTenantContextPg(client, tenantId);
    const completedAt = (deps.now ?? (() => new Date()))().toISOString();
    if (await settleIfAlreadyReceiptedPg(client, outbox.id, exe.id, completedAt)) return;
    const dispatchAuthorization = {
      evaluationId: recheck.evaluation.evaluationId,
      envelopeHash: recheck.evaluation.envelopeHash,
      decision: "PERMIT" as const,
    };
    if (result.ok) {
      await issueReceiptPg(client, deps.keys, {
        ...base,
        dispatchAuthorization,
        outcome: "DELIVERED",
        outcomeDetail: { code: result.code, attempts: outbox.attempts, reasons: [], httpStatus: result.httpStatus, responseSha256: result.responseSha256 },
        completedAt,
      });
      await client.query("UPDATE executions SET status = 'delivered', updated_at = $1 WHERE id = $2", [completedAt, exe.id]);
      await client.query("UPDATE outbox SET status = 'done', lease_owner = NULL, updated_at = $1 WHERE id = $2", [completedAt, outbox.id]);
      await client.query("UPDATE actions SET status = 'delivered', updated_at = $1 WHERE id = $2", [completedAt, exe.action_id]);
      await appendEventPg(client, deps.keys.eventKeys, {
        scope: `matter:${exe.matter_id}`,
        type: "dispatch.delivered",
        actor: { kind: "system", userId: null },
        occurredAt: completedAt,
        payload: { executionId: exe.id, transport: app.transport.kind, attempts: outbox.attempts },
      });
    } else if (outbox.attempts < app.config.dispatchMaxAttempts) {
      const backoffSeconds = Math.min(300, 2 ** outbox.attempts);
      const next = new Date(now.getTime() + backoffSeconds * 1000).toISOString();
      await client.query("UPDATE executions SET status = 'pending_dispatch', updated_at = $1 WHERE id = $2", [completedAt, exe.id]);
      await client.query("UPDATE outbox SET status = 'pending', lease_owner = NULL, next_attempt_at = $1, last_error = $2, updated_at = $3 WHERE id = $4", [
        next,
        result.code,
        completedAt,
        outbox.id,
      ]);
      await appendEventPg(client, deps.keys.eventKeys, {
        scope: `matter:${exe.matter_id}`,
        type: "dispatch.attempt_failed",
        actor: { kind: "system", userId: null },
        occurredAt: completedAt,
        payload: { executionId: exe.id, attempt: outbox.attempts, code: result.code, nextAttemptAt: next },
      });
    } else {
      await issueReceiptPg(client, deps.keys, {
        ...base,
        dispatchAuthorization,
        outcome: "FAILED",
        outcomeDetail: { code: result.code, attempts: outbox.attempts, reasons: [], httpStatus: result.httpStatus, responseSha256: result.responseSha256 },
        completedAt,
      });
      await client.query("UPDATE executions SET status = 'failed', updated_at = $1 WHERE id = $2", [completedAt, exe.id]);
      await client.query("UPDATE outbox SET status = 'done', lease_owner = NULL, last_error = $1, updated_at = $2 WHERE id = $3", [
        result.code,
        completedAt,
        outbox.id,
      ]);
      await client.query("UPDATE actions SET status = 'failed', updated_at = $1 WHERE id = $2", [completedAt, exe.action_id]);
      await appendEventPg(client, deps.keys.eventKeys, {
        scope: `matter:${exe.matter_id}`,
        type: "dispatch.failed",
        actor: { kind: "system", userId: null },
        occurredAt: completedAt,
        payload: { executionId: exe.id, attempts: outbox.attempts, code: result.code },
      });
    }
  });
}

/**
 * Process every due Postgres outbox message once. Returns how many were
 * processed. No-op (0) when no Postgres gate is attached. The caller owns
 * the worker identity; the app passes `worker-<pid>` like the SQLite path.
 * `hooks` is the Dispatcher's test seam (beforeSend); the app passes it
 * through so crash simulation works on the Postgres path too.
 */
export async function runPgOutbox(
  app: AppContext,
  workerId = `worker-${process.pid}`,
  hooks: { beforeSend?: (delivery: Delivery) => Promise<void> | void } = {},
): Promise<number> {
  const deps = app.pgGate;
  if (!deps) return 0;
  let processed = 0;
  for (;;) {
    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    const claimed = await claimNextPg(deps, workerId, nowIso, app.config.webhookTimeoutMs);
    if (!claimed) return processed;
    // A throw after the claim (recheck / freshness / receipt transaction
    // exhausting its SERIALIZABLE retries, or a send-side failure outside
    // the transport try/catch) must NOT strand the row behind its 120s
    // lease: re-queue it with the same bounded backoff as a failed send
    // and restore the execution to pending_dispatch, so the next attempt's
    // freshness check can run. What a re-send after an unconfirmed send
    // guarantees depends on the transport. FileTransport guarantees
    // exactly-once: it dedupes by idempotency key and reports
    // ALREADY_DELIVERED for the same payload under the same key.
    // Webhook delivery is at-least-once: every attempt carries the same
    // stable Idempotency-Key (the execution's stored key, reused across
    // retries), so a receiver that honours the header can dedupe — but a
    // receiver that ignores the header will process a retry twice.
    // Only the processPgOutbox
    // call is wrapped — a claim-transaction throw rolls back with no lease
    // held, so there is nothing to release. The claim transaction keeps
    // its SERIALIZABLE isolation: it is load-bearing.
    try {
      await processPgOutbox(app, deps, claimed, hooks);
    } catch (error) {
      const failedAt = (deps.now ?? (() => new Date()))().toISOString();
      const message = error instanceof Error ? error.message : String(error);
      const backoffSeconds = Math.min(300, 2 ** claimed.attempts);
      const next = new Date(new Date(failedAt).getTime() + backoffSeconds * 1000).toISOString();
      try {
        await deps.pg.transaction(async (client) => {
          await client.query(
            "UPDATE executions SET status = 'pending_dispatch', updated_at = $1 WHERE id = $2 AND status = 'dispatching'",
            [failedAt, claimed.execution_id],
          );
          await client.query(
            "UPDATE outbox SET status = 'pending', lease_owner = NULL, next_attempt_at = $1, last_error = $2, updated_at = $3 WHERE id = $4",
            [next, message, failedAt, claimed.id],
          );
        });
      } catch (releaseError) {
        app.log.error("pg outbox release failed; message stuck until lease expiry", {
          outboxId: claimed.id,
          error: releaseError instanceof Error ? releaseError.message : String(releaseError),
        });
      }
      app.log.error("pg outbox attempt failed; message re-queued", {
        outboxId: claimed.id,
        executionId: claimed.execution_id,
        attempt: claimed.attempts,
        error: message,
      });
    }
    processed += 1;
  }
}
