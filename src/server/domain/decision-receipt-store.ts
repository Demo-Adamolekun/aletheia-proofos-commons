// SPDX-License-Identifier: MPL-2.0
//
// Decision Receipt DR-1 — persistence for decision_receipts
// (migration 040 / pg 047). Append-only: this store exposes insert
// and read only; the table's triggers refuse UPDATE and DELETE.
//
// Every read re-verifies the stored record hash against the
// stored canonical JSON (the policy_drafts pattern): a row whose
// hash does not recompute fails the read rather than being
// served. Issuance is idempotent on (tenant_id, decision_id):
// re-running issuance for a decision returns its existing
// receipt, never a duplicate.
//
// The database handle is the v21 async Store (src/server/db/store.ts),
// the convention of the neighbouring domain stores
// (policy-authoring-store.ts): the same code runs on Postgres in
// production and on the test-only SqliteStore in tests.

import type { Store, TxStore } from "../db/store.js";
import {
  canonicalJson,
  decisionReceiptRecordHash,
  issueDecisionReceiptWithSigner,
  type DecisionReceipt,
  type DecisionReceiptPayload,
  type ReceiptSigner,
} from "./decision-receipt.js";

type Db = Store | TxStore;

interface ReceiptRow {
  id: string;
  tenant_id: string;
  matter_id: string;
  decision_id: string;
  record_json: string;
  record_hash: string;
  signing_key_id: string;
  created_at: string;
}

function rowToReceipt(row: ReceiptRow): DecisionReceipt {
  const receipt = JSON.parse(row.record_json) as DecisionReceipt;
  const { format: _f, recordHash, signature: _s, signingKeyId: _k, ...payload } = receipt;
  const recomputed = decisionReceiptRecordHash(payload as DecisionReceiptPayload);
  if (recomputed !== row.record_hash || recordHash !== row.record_hash) {
    throw new Error(`decision receipt ${row.id}: stored record hash does not recompute; refusing to serve`);
  }
  return receipt;
}

export class DecisionReceiptStore {
  constructor(private readonly db: Db) {}

  /** Insert a receipt, or return the existing one for this decision. */
  async issue(receipt: DecisionReceipt): Promise<DecisionReceipt> {
    const existing = await this.byDecision(receipt.tenantId, receipt.decisionId);
    if (existing) return existing;
    await this.db.run(
      `INSERT INTO decision_receipts
         (id, tenant_id, matter_id, decision_id, record_json, record_hash, signing_key_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      receipt.receiptId,
      receipt.tenantId,
      receipt.matterId,
      receipt.decisionId,
      canonicalJson(receipt),
      receipt.recordHash,
      receipt.signingKeyId,
      receipt.issuedAt,
    );
    const stored = await this.byId(receipt.tenantId, receipt.receiptId);
    if (!stored) throw new Error(`decision receipt ${receipt.receiptId}: insert did not persist`);
    return stored;
  }

  async byId(tenantId: string, receiptId: string): Promise<DecisionReceipt | undefined> {
    const row = await this.db.get<ReceiptRow>(`SELECT * FROM decision_receipts WHERE tenant_id = ? AND id = ?`, tenantId, receiptId);
    return row ? rowToReceipt(row) : undefined;
  }

  async byDecision(tenantId: string, decisionId: string): Promise<DecisionReceipt | undefined> {
    const row = await this.db.get<ReceiptRow>(`SELECT * FROM decision_receipts WHERE tenant_id = ? AND decision_id = ?`, tenantId, decisionId);
    return row ? rowToReceipt(row) : undefined;
  }

  async forMatter(tenantId: string, matterId: string): Promise<DecisionReceipt[]> {
    const rows = await this.db.all<ReceiptRow>(
      `SELECT * FROM decision_receipts WHERE tenant_id = ? AND matter_id = ? ORDER BY created_at ASC`,
      tenantId,
      matterId,
    );
    return rows.map(rowToReceipt);
  }
}

/**
 * Issue the Decision Receipt for one recorded gate evaluation, inside
 * the caller's transaction. Called by the gate-decision recording
 * points (proofspine/records.ts and records-pg.ts) after the
 * evaluation is persisted and its chain event appended, so the
 * chain head the receipt binds is the head at issuance.
 *
 * Fail-closed (SPEC rule 4): a missing matter row, a missing chain
 * head, or an unavailable signer throws, and the caller's
 * transaction — evaluation included — aborts with it. A receipt is
 * never issued over missing bindings, and a decision is never
 * recorded without its receipt.
 */
export async function issueReceiptForEvaluation(
  db: Db,
  signer: ReceiptSigner,
  input: {
    receiptId: string;
    evaluationId: string;
    matterId: string;
    outcome: string;
    evaluationHash: string;
    decidedBy: { actorId: string; role: string };
    policyVersion: string;
    issuedAt: string;
  },
): Promise<DecisionReceipt> {
  const matter = await db.get<{ tenant_id: string | null; reference: string }>(
    "SELECT tenant_id, reference FROM matters WHERE id = ?",
    input.matterId,
  );
  if (!matter) throw new Error(`decision receipt issuance refused: matter ${input.matterId} not found`);
  const head = await db.get<{ event_hash: string }>(
    "SELECT event_hash FROM events WHERE scope = ? ORDER BY seq DESC LIMIT 1",
    `matter:${input.matterId}`,
  );
  if (!head?.event_hash) throw new Error(`decision receipt issuance refused: no chain head for matter ${input.matterId}`);
  const receipt = await issueDecisionReceiptWithSigner(
    {
      receiptId: input.receiptId,
      tenantId: matter.tenant_id ?? "default",
      matterId: input.matterId,
      matterReference: matter.reference,
      decisionId: input.evaluationId,
      outcome: input.outcome,
      issuedAt: input.issuedAt,
      bindings: {
        evaluationHash: input.evaluationHash,
        decidedBy: input.decidedBy,
        policyVersion: input.policyVersion,
        chainHeadHash: head.event_hash,
      },
    },
    signer,
  );
  return new DecisionReceiptStore(db).issue(receipt);
}
