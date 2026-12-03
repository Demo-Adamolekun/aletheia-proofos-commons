// Signed Proof Spine records over a Postgres transaction client.
//
// Async mirror of the evaluation half of src/server/proofspine/records.ts.
// The signed payload, envelope and hash are identical (same signPayload,
// same schema); only storage is async Postgres. Call inside a transaction.

import { ENGINE, type GateDecision, type GateSnapshot } from "../../../core/gate-decision.js";
import type { PgTxClient } from "../db/postgres.js";
import type { KeyStore } from "../crypto/keystore.js";
import type { AsyncSigner } from "../events.js";
import { appendEventPg } from "./events-pg.js";
import { recordHash } from "../crypto/hash.js";
import { envelopeHash, signPayloadForPurposeAsync, type Envelope } from "../crypto/signing.js";
import type { AsyncSigner as ReleaseSigner } from "../crypto/signer.js";
import { newId } from "../util.js";
import { appendRecordToLogPg } from "./transparency-log-pg.js";
import type { ReleaseGateEvaluation, EvaluationOrigin, ExportReceipt } from "./records.js";

export interface PgPersistDeps {
  /** WP2: release signer (signs the evaluation/receipt envelopes) — the key service in production, never a file keystore. */
  releaseSigner: ReleaseSigner;
  /** Event-attestation signer (signs the gate.evaluated chain event): the file
   * event keystore, or an async signer (key service) when KEY_SERVICE_URL is set. */
  eventKeys: KeyStore | AsyncSigner;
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
    "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at, tenant_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    [payload.evaluationId, payload.matterId, payload.actionId, payload.phase, payload.origin, payload.decision, JSON.stringify(envelope), hash, payload.evaluatedAt, (await client.query<{ tenant_id?: string }>("SELECT tenant_id FROM matters WHERE id = $1", [payload.matterId])).rows[0]?.tenant_id ?? "default"],
  );
  // F6: the record's hash enters the transparency log in the SAME transaction.
  await appendRecordToLogPg(client, { recordKind: "gate_evaluation", recordId: payload.evaluationId, recordHash: hash, nowIso: payload.evaluatedAt });
  await appendEventPg(client, deps.eventKeys, {
    scope: `matter:${payload.matterId}`,
    type: "gate.evaluated",
    actor: { kind: input.origin === "api" || input.origin === "admin" ? "user" : "system", userId: s.requester.userId },
    occurredAt: payload.evaluatedAt,
    subjectHash: hash,
    payload: { evaluationId: payload.evaluationId, actionId: payload.actionId, phase: payload.phase, origin: payload.origin, decision: payload.decision, reasons: payload.reasons, envelopeHash: hash },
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
    "INSERT INTO export_receipts (id, execution_id, matter_id, action_id, outcome, envelope_json, envelope_hash, created_at, tenant_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    [payload.receiptId, payload.executionId, payload.matterId, payload.actionId, payload.outcome, JSON.stringify(envelope), hash, payload.completedAt, (await client.query<{ tenant_id?: string }>("SELECT tenant_id FROM matters WHERE id = $1", [payload.matterId])).rows[0]?.tenant_id ?? "default"],
  );
  await appendRecordToLogPg(client, { recordKind: "receipt", recordId: payload.receiptId, recordHash: hash, nowIso: payload.completedAt });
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
