// Persistence for release authorizations over PostgreSQL (v22).
//
// Every gate decision persists its authorization row in the SAME
// SERIALIZABLE transaction as the signed evaluation (see execution-pg.ts):
// a PERMIT mints an `authorized` row that is consumed (authorized ->
// executing -> executed) in that same transaction alongside the execution
// row; a DENY persists a terminal `denied` row and no execution. The
// `evaluation_id` UNIQUE constraint means one evaluation can never mint
// two authorizations, and the `execution_id` UNIQUE constraint means one
// authorization can never be consumed by two executions.
//
// State changes go through the transition table in authorization.ts AND
// the DB trigger in migrations/pg/011 (which also forbids any change to
// the binding columns and any DELETE). The UPDATE below is additionally
// guarded by `state = $from`: a concurrent transition attempt updates 0
// rows and the transaction fails instead of silently overwriting state.

import type { PgTxClient } from "../db/postgres.js";
import {
  transitionAuthorization,
  type AuthorizationRecord,
  type AuthorizationState,
} from "./authorization.js";

export interface AuthorizationRow {
  id: string;
  evaluation_id: string;
  matter_id: string;
  tenant_id: string;
  action_id: string;
  actor_id: string;
  operation: string;
  resource_revision: number;
  policy_id: string;
  policy_version: number;
  policy_definition_hash: string;
  evidence_digest: string;
  action_digest: string;
  state: string;
  issued_at: string;
  expires_at: string;
  execution_id: string | null;
  consumed_at: string | null;
  executions_used: number;
  created_at: string;
  updated_at: string;
}

/** Insert a fresh authorization row. Call inside the gate transaction. */
export async function insertAuthorizationPg(client: PgTxClient, auth: AuthorizationRecord): Promise<void> {
  if (!auth.evaluationId) {
    // Draft authorizations (no evaluation yet) are in-memory only: only an
    // evaluated decision mints a persisted row, so a row without an
    // evaluation can never authorize anything.
    throw new Error("refusing to persist an authorization without an evaluation id");
  }
  await client.query(
    `INSERT INTO release_authorizations
       (id, evaluation_id, matter_id, tenant_id, action_id, actor_id, operation,
        resource_revision, policy_id, policy_version, policy_definition_hash,
        evidence_digest, action_digest, state, issued_at, expires_at,
        execution_id, consumed_at, executions_used, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
    [
      auth.authorizationId,
      auth.evaluationId,
      auth.matterId,
      auth.tenantId,
      auth.resourceId,
      auth.actorId,
      auth.operation,
      auth.resourceRevision,
      auth.policyId,
      auth.policyVersion,
      auth.policyDefinitionHash,
      auth.evidenceDigest,
      auth.actionDigest,
      auth.state,
      auth.issuedAt,
      auth.expiresAt,
      auth.executionId,
      auth.consumedAt,
      auth.executionsUsed,
      auth.createdAt,
      auth.updatedAt,
    ],
  );
}

/**
 * Move a persisted authorization row along a legal edge. The in-memory
 * transition table is checked first (fail fast, clear error); the UPDATE
 * then requires the row to still be in `from` — if another transaction
 * moved it, 0 rows update and this throws instead of overwriting.
 * `patch` carries the consumption bookkeeping for the executed edge
 * (execution_id / consumed_at / executions_used); it is only applied when
 * moving to `executed`.
 */
export async function transitionAuthorizationRowPg(
  client: PgTxClient,
  auth: AuthorizationRecord,
  to: AuthorizationState,
  nowIso: string,
  patch: { executionId?: string; consumedAt?: string; executionsUsed?: number } = {},
): Promise<AuthorizationRecord> {
  const next = transitionAuthorization(auth, to, nowIso);
  const final: AuthorizationRecord = {
    ...next,
    executionId: patch.executionId ?? next.executionId,
    consumedAt: patch.consumedAt ?? next.consumedAt,
    executionsUsed: patch.executionsUsed ?? next.executionsUsed,
  };
  if (to === "executed" && (final.executionId === null || final.consumedAt === null || final.executionsUsed !== 1)) {
    throw new Error("transition to executed requires executionId, consumedAt and executionsUsed = 1");
  }
  const updated = await client.query(
    `UPDATE release_authorizations
        SET state = $1, execution_id = $2, consumed_at = $3, executions_used = $4, updated_at = $5
      WHERE id = $6 AND state = $7`,
    [final.state, final.executionId, final.consumedAt, final.executionsUsed, nowIso, auth.authorizationId, auth.state],
  );
  if ((updated.rowCount ?? 0) !== 1) {
    throw new Error(
      `authorization ${auth.authorizationId} could not transition ${auth.state} -> ${to}: state changed concurrently`,
    );
  }
  return final;
}

/** Load an authorization row by id (read-only; callers must re-validate the binding before acting on it). */
export async function loadAuthorizationPg(client: PgTxClient, authorizationId: string): Promise<AuthorizationRow | null> {
  const rows = (
    await client.query<AuthorizationRow>("SELECT * FROM release_authorizations WHERE id = $1", [authorizationId])
  ).rows;
  return rows[0] ?? null;
}
