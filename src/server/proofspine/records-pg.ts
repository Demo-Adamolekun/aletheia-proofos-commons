// Signed Proof Spine records over a Postgres transaction client.
//
// Async mirror of the evaluation half of src/server/proofspine/records.ts.
// The signed payload, envelope and hash are identical (same signPayload,
// same schema); only storage is async Postgres. Call inside a transaction.

import { ENGINE, type GateDecision, type GateSnapshot } from "../../../core/gate-decision.js";
import type { PgTxClient } from "../db/postgres.js";
import type { KeyStore } from "../crypto/keystore.js";
import type { AsyncSigner, EventKeyList } from "../events.js";
import { appendEventPg } from "./events-pg.js";
import { recordHash } from "../crypto/hash.js";
import { envelopeHash, signPayloadForPurposeAsync, type Envelope } from "../crypto/signing.js";
import type { AsyncSigner as ReleaseSigner } from "../crypto/signer.js";
import { newId } from "../util.js";
import type { ReleaseGateEvaluation, EvaluationOrigin, ExportReceipt } from "./records.js";
import { severityForGateReasons, validateRefusalInput } from "../domain/refused-actions.js";
import { issueReceiptForEvaluation } from "../domain/decision-receipt-store.js";
import type { Store } from "../db/store.js";

/** Minimal Store-shaped adapter over the raw PG transaction client, for
 *  domain helpers (DR-1 issuance) that speak the Store's `?` placeholders. */
function pgClientDb(client: PgTxClient): Store {
  const translate = (sql: string): string => {
    let i = 0;
    return sql.replace(/\?/g, () => `$${++i}`);
  };
  return {
    get: async (sql: string, ...params: unknown[]) => (await client.query(translate(sql), params)).rows[0],
    all: async (sql: string, ...params: unknown[]) => (await client.query(translate(sql), params)).rows,
    run: async (sql: string, ...params: unknown[]) => ({ changes: (await client.query(translate(sql), params)).rowCount ?? 0 }),
  } as unknown as Store;
}

export interface PgPersistDeps {
  /** WP2: release signer (signs the evaluation/receipt envelopes) — the key service in production, never a file keystore. */
  releaseSigner: ReleaseSigner;
  /** Event-attestation signer (signs the gate.evaluated chain event): the file
   * event keystore, or an async signer (key service) when KEY_SERVICE_URL is set. */
  eventKeys: KeyStore | AsyncSigner;
  /** Verification-only trust set for chain authentication: the union of the
   * live event signer's keys and the persisted event-key history
   * (crypto/keystore.ts), built by attachPostgresGate. Chain verification
   * prefers this over `eventKeys` so events signed by a since-replaced key
   * service key still authenticate against its recorded public metadata.
   * NEVER used for signing — signing is the live `eventKeys` signer alone. */
  eventTrust?: EventKeyList;
}

/** Sign and persist a gate evaluation (PERMIT or DENY) and attest it in the matter's hash chain. Call inside a transaction. */
export async function persistEvaluationPg(
  client: PgTxClient,
  deps: PgPersistDeps,
  input: { snapshot: GateSnapshot; result: GateDecision; origin: EvaluationOrigin; requestId: string },
): Promise<{ evaluationId: string; envelope: Envelope<ReleaseGateEvaluation>; envelopeHash: string }> {
  const s = input.snapshot;
  const payload: ReleaseGateEvaluation = {
    schema: "aletheia.release-gate-evaluation/v1",
    evaluationId: newId("gev"),
    matterId: s.matter.id,
    actionId: s.action.id,
    phase: s.phase,
    origin: input.origin,
    requestIdentity: { userId: s.requester.userId, requestId: input.requestId },
    approvalRefs: s.approvals.map((a) => ({ id: a.id, recordHash: a.recordHash })),
    consentRefs: s.consents.map((c) => ({ id: c.id, recordHash: c.recordHash })),
    redactionReviewRefs: s.redaction.reviews.map((r) => ({ id: r.id, recordHash: r.recordHash })),
    policyRef: { policyId: s.policy.policyId, version: s.policy.version, definitionHash: s.policy.definitionHash },
    inputSnapshot: s,
    inputSnapshotHash: recordHash(s),
    decision: input.result.decision,
    checks: input.result.checks,
    reasons: input.result.reasons,
    engine: { ...ENGINE },
    evaluatedAt: s.evaluatedAt,
  };
  const envelope = await signPayloadForPurposeAsync(deps.releaseSigner, payload, s.evaluatedAt, "release");
  const hash = envelopeHash(envelope);
  await client.query(
    "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    [payload.evaluationId, payload.matterId, payload.actionId, payload.phase, payload.origin, payload.decision, JSON.stringify(envelope), hash, payload.evaluatedAt],
  );
  if (payload.decision === "DENY") {
    // RFC-080: the Postgres mirror of the refusal write in records.ts — a
    // persisted gate denial is written to the cross-cutting Refused Action
    // Record in the same transaction; a failed write aborts the evaluation
    // write with it. (Raw client SQL here: this module does not use the
    // Store abstraction, but the record is validated by the same pure
    // validator the Store path uses.)
    const matterRow = await client.query<{ tenant_id: string | null }>("SELECT tenant_id FROM matters WHERE id = $1", [payload.matterId]);
    const refusal = validateRefusalInput({
      tenantId: matterRow.rows[0]?.tenant_id ?? "default",
      matterId: payload.matterId,
      actorRef: payload.requestIdentity.userId,
      actorClass: payload.origin === "api" || payload.origin === "admin" ? "human" : "system",
      attemptedAction: `release of action ${payload.actionId} at the ${payload.phase} phase`,
      refusingPolicy: `release gate policy ${payload.policyRef.policyId} v${payload.policyRef.version}`,
      reasons: payload.reasons.length > 0 ? payload.reasons : ["GATE_DENIED"],
      severity: severityForGateReasons(payload.reasons),
      sourceRef: payload.evaluationId,
      occurredAt: payload.evaluatedAt,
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
  await appendEventPg(client, deps.eventKeys, {
    scope: `matter:${payload.matterId}`,
    type: "gate.evaluated",
    actor: { kind: input.origin === "api" || input.origin === "admin" ? "user" : "system", userId: s.requester.userId },
    occurredAt: payload.evaluatedAt,
    subjectHash: hash,
    payload: { evaluationId: payload.evaluationId, actionId: payload.actionId, phase: payload.phase, origin: payload.origin, decision: payload.decision, reasons: payload.reasons, envelopeHash: hash },
  });
  // DR-1: the Postgres mirror of the Decision Receipt issuance in
  // records.ts — exactly one receipt per recorded gate decision,
  // fail-closed inside this transaction.
  const receiptSigner =
    "signAsync" in deps.eventKeys
      ? { sign: (m: Uint8Array) => (deps.eventKeys as AsyncSigner).signAsync(m) }
      : { sign: (m: Uint8Array) => (deps.eventKeys as KeyStore).sign(m) };
  const approving = s.approvals.find((a) => a.decision === "approve");
  await issueReceiptForEvaluation(pgClientDb(client), receiptSigner, {
    receiptId: newId("drc"),
    evaluationId: payload.evaluationId,
    matterId: payload.matterId,
    outcome: payload.decision,
    evaluationHash: hash,
    decidedBy: approving
      ? { actorId: approving.reviewerId, role: approving.reviewerRoles[0] ?? "reviewer" }
      : { actorId: s.requester.userId, role: s.requester.roles[0] ?? "requester" },
    policyVersion: `${s.policy.policyId}/${s.policy.version}`,
    issuedAt: payload.evaluatedAt,
  });
  return { evaluationId: payload.evaluationId, envelope, envelopeHash: hash };
}

/** Sign and persist the receipt for a protected release, whatever its outcome. Call inside a transaction. */
export async function issueReceiptPg(
  client: PgTxClient,
  deps: PgPersistDeps,
  receipt: Omit<ExportReceipt, "schema" | "receiptId">,
): Promise<{ envelope: Envelope<ExportReceipt>; envelopeHash: string }> {
  const payload: ExportReceipt = { schema: "aletheia.export-receipt/v1", receiptId: newId("rcp"), ...receipt };
  const envelope = await signPayloadForPurposeAsync(deps.releaseSigner, payload, payload.completedAt, "release");
  const hash = envelopeHash(envelope);
  await client.query(
    "INSERT INTO export_receipts (id, execution_id, matter_id, action_id, outcome, envelope_json, envelope_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    [payload.receiptId, payload.executionId, payload.matterId, payload.actionId, payload.outcome, JSON.stringify(envelope), hash, payload.completedAt],
  );
  await appendEventPg(client, deps.eventKeys, {
    scope: `matter:${payload.matterId}`,
    type: "receipt.issued",
    actor: { kind: "system", userId: null },
    occurredAt: payload.completedAt,
    subjectHash: hash,
    payload: { receiptId: payload.receiptId, executionId: payload.executionId, actionId: payload.actionId, outcome: payload.outcome, envelopeHash: hash },
  });
  return { envelope, envelopeHash: hash };
}
