// The single protected-execution path, on PostgreSQL.
//
// Async mirror of src/server/proofspine/execution.ts. Same semantics, same
// guarantee, different store: inside ONE SERIALIZABLE transaction
// (PostgresDatabase.runGateTransaction, retrying on 40001/40P01/23505),
//   1. build the gate input from stored Postgres records (snapshot-pg.ts),
//   2. decide (pure function),
//   3. sign and persist the evaluation — PERMIT or DENY — with its reasons,
//   4. if PERMIT: insert the execution, mark the action executed, enqueue
//      the outbox message.
// Because the transaction is SERIALIZABLE and the action row is locked
// first (SELECT ... FOR UPDATE), no approval revocation, consent
// revocation or policy change can commit between evaluation and the state
// change, and concurrent executors serialize: exactly one PERMIT per
// action, the rest re-read the executed state on retry and record DENY.
//
// Idempotency: the same (user, key) replays the recorded response without
// re-executing; the same key for a different action is a 422. The gate
// transaction's first statement locks the action row, so a concurrent
// retry after the winner commits sees the executed state and DENYs
// instead of erroring on the event-chain sequence.
//
// This module is the production gate. The SQLite executeProtectedAction
// remains the dev/test gate until the rest of the application is async
// (see execution.ts).

import { decide, type Check } from "../../../core/gate-decision.js";
import type { PostgresDatabase } from "../db/postgres.js";
import type { KeyStore } from "../crypto/keystore.js";
import type { ContentKek } from "../crypto/envelope.js";
import { recordHash } from "../crypto/hash.js";
import { appendEventPg } from "./events-pg.js";
import { buildSnapshotPg, resolveActionTenantContextPg } from "./snapshot-pg.js";
import { deriveAuthorizationFromGateEvaluation } from "./authorization.js";
import { insertAuthorizationPg, transitionAuthorizationRowPg } from "./authorization-pg.js";
import { persistEvaluationPg, type PgPersistDeps } from "./records-pg.js";
import type { EvaluationOrigin } from "./records.js";
import { newId, AppError } from "../util.js";

export interface PgExecuteRequest {
  actionId: string;
  requesterId: string;
  origin: Exclude<EvaluationOrigin, "dispatcher">;
  requestId: string;
  idempotencyKey: string;
}

export interface PgExecuteResponse {
  decision: "PERMIT" | "DENY";
  evaluationId: string;
  executionId: string | null;
  reasons: string[];
  checks: Check[];
  idempotentReplay: boolean;
}

export interface PgGateDeps {
  /** Connected Postgres database (migrations applied). */
  pg: PostgresDatabase;
  /** Release-signature keystore + event-attestation keystore. */
  keys: PgPersistDeps;
  /** Content KEK (envelope decryption). Null = envelope content unreadable. */
  contentKek: ContentKek | null;
  /** Evaluated-at timestamp supplier. Defaults to the wall clock. */
  now?: () => Date;
  /** Called after a fresh (non-replay) PERMIT commits, e.g. to wake a dispatcher. */
  onPermit?: (response: PgExecuteResponse) => void;
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9:_\-.]{8,200}$/;

/**
 * Execute a protected action through the Postgres release gate.
 * The whole gate — reads, decision, evaluation, execution, outbox,
 * idempotency record — commits or rolls back as one SERIALIZABLE unit.
 */
export async function executeProtectedActionPg(deps: PgGateDeps, req: PgExecuteRequest): Promise<PgExecuteResponse> {
  if (!IDEMPOTENCY_KEY.test(req.idempotencyKey)) {
    throw new AppError(400, "IDEMPOTENCY_KEY_INVALID", "An Idempotency-Key of 8-200 characters [A-Za-z0-9:_-.] is required.");
  }
  const evaluatedAt = (deps.now ?? (() => new Date()))().toISOString();
  const response = await deps.pg.runGateTransaction(async (client) => {
    const prior = (await client.query<{ action_id: string; response_json: string }>(
      "SELECT action_id, response_json FROM idempotency_records WHERE user_id = $1 AND idem_key = $2",
      [req.requesterId, req.idempotencyKey],
    )).rows[0];
    if (prior) {
      if (prior.action_id !== req.actionId) {
        throw new AppError(422, "IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different action.");
      }
      return { ...(JSON.parse(prior.response_json) as PgExecuteResponse), idempotentReplay: true };
    }

    // P1-1: resolve the action's tenant from the requester's memberships
    // and set the RLS context BEFORE this lock query — actions/matters
    // are RLS-filtered, so under the app role a non-default tenant's row
    // is invisible (and this 404s) until the context names its tenant.
    await resolveActionTenantContextPg(client, req.requesterId, req.actionId);

    // Serialize contenders on the action row first. Under SERIALIZABLE a
    // contender that loses the race gets 40001 here and retries through
    // runGateTransaction, re-reading the action as executed and DENYing —
    // instead of racing the event-chain sequence or the status update.
    const locked = (await client.query<{ id: string }>("SELECT id FROM actions WHERE id = $1 FOR UPDATE", [req.actionId])).rows[0];
    if (!locked) throw new AppError(404, "NOT_FOUND", "Action not found.");

    const { snapshot, policy } = await buildSnapshotPg(
      client,
      // Chain authentication inside the snapshot uses the verification
      // trust set (live keys + persisted event-key history) when the gate
      // supplied one; signing elsewhere in this flow still uses
      // deps.keys.eventKeys, the live signer alone.
      { eventKeys: deps.keys.eventTrust ?? deps.keys.eventKeys, contentKek: deps.contentKek, evaluatedAt },
      { actionId: req.actionId, phase: "execute", requesterId: req.requesterId },
    );
    void policy;
    const result = decide(snapshot, policy.definition);
    const evaluation = await persistEvaluationPg(client, deps.keys, { snapshot, result, origin: req.origin, requestId: req.requestId });

    // v22 authorization row, minted in the SAME transaction as the
    // evaluation (invariant A): a PERMIT mints an `authorized` row that
    // is consumed below alongside the execution; a DENY persists a
    // terminal `denied` row and no execution. The binding commits the
    // matter, tenant, actor, operation, action + revision, policy
    // id+version+definition hash, evidence digest (recordHash of the
    // input snapshot — the same hash the evaluation persists as
    // inputSnapshotHash), action digest, issuance and expiry. Expiry is
    // the earliest-expiring approval the PERMIT rests on, failing closed
    // to issuance when no approval carries an expiry.
    const approvalExpiries = snapshot.approvals
      .filter((a) => a.decision === "approve")
      .map((a) => a.expiresAt)
      .sort();
    const authorization = deriveAuthorizationFromGateEvaluation(
      {
        evaluationId: evaluation.evaluationId,
        matterId: snapshot.matter.id,
        tenantId: snapshot.matter.tenantId ?? "default",
        actorId: req.requesterId,
        operation: "execute",
        actionId: snapshot.action.id,
        actionRevision: snapshot.action.revision,
        policyId: snapshot.policy.policyId,
        policyVersion: snapshot.policy.version,
        policyDefinitionHash: policy.definitionHash,
        evidenceDigest: recordHash(snapshot),
        actionDigest: snapshot.action.payloadHash,
        issuedAt: evaluatedAt,
        expiresAt: approvalExpiries[0] ?? evaluatedAt,
        allowedOrigins: [req.origin],
      },
      newId("aut"),
    );
    if (result.decision === "DENY") authorization.state = "denied";
    await insertAuthorizationPg(client, authorization);

    let executionId: string | null = null;
    if (result.decision === "PERMIT") {
      executionId = newId("exe");
      const now = evaluatedAt;
      await client.query(
        `INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending_dispatch', $8, $9)`,
        [executionId, snapshot.action.id, snapshot.matter.id, evaluation.evaluationId, req.requesterId, req.origin, `aletheia-${executionId}`, now, now],
      );
      const updated = await client.query("UPDATE actions SET status = 'executed', updated_at = $1 WHERE id = $2 AND status = 'submitted'", [now, snapshot.action.id]);
      if ((updated.rowCount ?? 0) !== 1) throw new Error("action state changed during execution");
      await client.query(
        "INSERT INTO outbox (id, execution_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES ($1, $2, 'pending', 0, $3, $4, $5)",
        [newId("obx"), executionId, now, now, now],
      );
      // Consume the authorization in the same transaction: authorized ->
      // executing -> executed, single-use (executionsUsed = 1). The
      // transition is guarded by state, so a concurrent consumer fails
      // instead of double-executing.
      const executing = await transitionAuthorizationRowPg(client, authorization, "executing", now);
      await transitionAuthorizationRowPg(client, executing, "executed", now, { executionId, consumedAt: now, executionsUsed: 1 });
      await appendEventPg(client, deps.keys.eventKeys, {
        scope: `matter:${snapshot.matter.id}`,
        type: "action.executed",
        actor: { kind: req.origin === "scheduled-job" ? "system" : "user", userId: req.requesterId },
        occurredAt: now,
        payload: { actionId: snapshot.action.id, executionId, evaluationId: evaluation.evaluationId, origin: req.origin },
      });
    }

    const out: PgExecuteResponse = {
      decision: result.decision,
      evaluationId: evaluation.evaluationId,
      executionId,
      reasons: result.reasons,
      checks: result.checks,
      idempotentReplay: false,
    };
    await client.query(
      "INSERT INTO idempotency_records (user_id, idem_key, action_id, response_json, created_at) VALUES ($1, $2, $3, $4, $5)",
      [req.requesterId, req.idempotencyKey, req.actionId, JSON.stringify(out), snapshot.evaluatedAt],
    );
    return out;
  });
  if (response.decision === "PERMIT" && !response.idempotentReplay) deps.onPermit?.(response);
  return response;
}

/** Evaluate without recording or acting: used to show users what is still missing. Never authorizes anything. */
export async function previewGatePg(
  deps: PgGateDeps,
  actionId: string,
  requesterId: string,
): Promise<{ preview: true; notAnAuthorization: true; evaluatedAt: string; policy: { policyId: string; version: number }; decision: "PERMIT" | "DENY"; reasons: string[]; checks: Check[] }> {
  const evaluatedAt = (deps.now ?? (() => new Date()))().toISOString();
  return deps.pg.transaction(async (client) => {
    const { snapshot, policy } = await buildSnapshotPg(
      client,
      // Chain authentication uses the SAME verification trust set as
      // executeProtectedActionPg (live keys + persisted event-key
      // history): a preview must never fail a chain that execution
      // would accept for a key-trust reason (Defect 2 follow-up,
      // 2026-12-24 — preview previously judged against the live signer
      // alone and 503'd on retired-key chains).
      { eventKeys: deps.keys.eventTrust ?? deps.keys.eventKeys, contentKek: deps.contentKek, evaluatedAt },
      { actionId, phase: "execute", requesterId },
    );
    const result = decide(snapshot, policy.definition);
    return {
      preview: true as const,
      notAnAuthorization: true as const,
      evaluatedAt: snapshot.evaluatedAt,
      policy: { policyId: policy.policyId, version: policy.version },
      decision: result.decision,
      reasons: result.reasons,
      checks: result.checks,
    };
  }, { isolation: "SERIALIZABLE", retries: 3 });
}
