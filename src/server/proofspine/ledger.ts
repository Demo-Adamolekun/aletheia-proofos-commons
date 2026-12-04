// MatterLedgerRecord: the signed, final record of a matter. Finalizing seals the head of the matter's
// hash chain under an Ed25519 signature and closes the matter (database triggers then make it
// read-only). Later evidence exports and replays may still append events after the sealed head;
// the sealed prefix cannot change without breaking the signature.
//
// Async Postgres cutover (v21, full): the synchronous finalizeMatter (SQLite, app.db) is
// deleted. Finalization now runs on the v21 store (Postgres by default; SqliteStore fallback)
// inside one SERIALIZABLE transaction, with the async event append.

import type { AppContext } from "../context.js";
import { appendEventAsync, chainHeadAsync, matterScope } from "../events.js";
import { envelopeHash, signPayloadForPurposeAsync, type Envelope } from "../crypto/signing.js";
import { conflict, newId } from "../util.js";
import { getMatterRowAsync } from "../domain/matters.js";

export interface MatterLedgerRecord {
  schema: "aletheia.matter-ledger-record/v1";
  ledgerRecordId: string;
  matterId: string;
  matterReference: string;
  finalStatus: "closed";
  chainHead: { scope: string; seq: number; eventHash: string };
  evaluations: { id: string; envelopeHash: string; decision: string; phase: string }[];
  exportReceipts: { id: string; envelopeHash: string; outcome: string }[];
  closingNote: string;
  finalizedBy: string;
  finalizedAt: string;
}

/**
 * Decision latency, recorded raw, in hours: the elapsed time from matter
 * intake (matters.created_at) to the finalized draft (the signed ledger
 * record's finalizedAt). This is the one operational measure Pilot 001
 * adopted (canon §23): a raw interval, never averaged into an index, never
 * scored, never blended. Returns null when either endpoint is missing or
 * unparseable, and never a negative value.
 */
export function decisionLatencyHours(createdAtIso: string, finalizedAtIso: string): number | null {
  const start = Date.parse(createdAtIso);
  const end = Date.parse(finalizedAtIso);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const hours = (end - start) / 3_600_000;
  return hours >= 0 ? hours : null;
}

export async function finalizeMatterAsync(app: AppContext, matterId: string, closingNote: string, userId: string): Promise<{ envelope: Envelope<MatterLedgerRecord>; envelopeHash: string }> {
  return app.store.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is already closed.");
    const open = await tx.get<{ n: number }>("SELECT COUNT(*) AS n FROM actions WHERE matter_id = ? AND status IN ('draft', 'submitted', 'executed')", matterId);
    if (Number(open?.n ?? 0) > 0) {
      throw conflict("OPEN_ACTIONS", "Cancel, complete or wait for delivery of every action before closing the matter.");
    }
    const pendingJobs = await tx.get<{ n: number }>("SELECT COUNT(*) AS n FROM scheduled_jobs WHERE matter_id = ? AND status IN ('scheduled', 'running')", matterId);
    if (Number(pendingJobs?.n ?? 0) > 0) throw conflict("PENDING_JOBS", "Cancel scheduled jobs before closing the matter.");
    const scope = matterScope(matterId);
    const head = await chainHeadAsync(tx, scope);
    if (!head.eventHash) throw conflict("EMPTY_CHAIN", "This matter has no recorded events.");
    const now = app.clock.now().toISOString();
    const payload: MatterLedgerRecord = {
      schema: "aletheia.matter-ledger-record/v1",
      ledgerRecordId: newId("led"),
      matterId,
      matterReference: matter.reference,
      finalStatus: "closed",
      chainHead: { scope, seq: head.seq, eventHash: head.eventHash },
      evaluations: (
        await tx.all<{ id: string; envelope_hash: string; decision: string; phase: string }>("SELECT id, envelope_hash, decision, phase FROM gate_evaluations WHERE matter_id = ? ORDER BY evaluated_at, rowid", matterId)
      ).map((r) => ({ id: r.id, envelopeHash: r.envelope_hash, decision: r.decision, phase: r.phase })),
      exportReceipts: (
        await tx.all<{ id: string; envelope_hash: string; outcome: string }>("SELECT id, envelope_hash, outcome FROM export_receipts WHERE matter_id = ? ORDER BY created_at, rowid", matterId)
      ).map((r) => ({ id: r.id, envelopeHash: r.envelope_hash, outcome: r.outcome })),
      closingNote: closingNote.trim().slice(0, 2000),
      finalizedBy: userId,
      finalizedAt: now,
    };
    const envelope = await signPayloadForPurposeAsync(app.releaseSigner, payload, now, "release");
    const hash = envelopeHash(envelope);
    await tx.run("INSERT INTO ledger_records (id, matter_id, envelope_json, envelope_hash, created_at) VALUES (?, ?, ?, ?, ?)", payload.ledgerRecordId, matterId, JSON.stringify(envelope), hash, now);
    await appendEventAsync(tx, {
      scope,
      type: "matter.finalized",
      actor: { kind: "user", userId },
      occurredAt: now,
      subjectHash: hash,
      payload: { ledgerRecordId: payload.ledgerRecordId, sealedSeq: head.seq, envelopeHash: hash },
    }, { eventKeys: app.store.eventKeys });
    await tx.run("UPDATE matters SET status = 'closed', updated_at = ?, row_version = row_version + 1 WHERE id = ?", now, matterId);
    return { envelope, envelopeHash: hash };
  });
}
