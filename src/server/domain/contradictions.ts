// Contradiction records (A1) and their dispositions (A3). A contradiction is a
// sealed record stating that two parts of a matter do not agree — a source
// gap, a chronology conflict, a rule conflict, an overclaiming draft, and so
// on (the taxonomy is the one the Integrated Canon §10 and RFC-007 use). The
// record itself decides nothing: it blocks release at the gate while it is
// material and undisposed, and it leaves the record only through a separate,
// attributable disposition — resolved, preserved as dissent, or overridden
// with the dissent preserved verbatim and a stated rationale (canon §14).
// Silence is not a disposition: there is no update or delete path here.

import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, notFound } from "../util.js";
import { newId } from "../util.js";
import type { SessionUser } from "../auth/users.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getMatterRowAsync } from "./matters.js";

export const CONTRADICTION_KINDS = [
  "source_gap",
  "chronology_conflict",
  "rule_conflict",
  "behavior_contrast",
  "draft_overclaim",
  "redaction_risk",
  "approval_gap",
  "preservation_risk",
  "boundary_violation",
] as const;
export type ContradictionKind = (typeof CONTRADICTION_KINDS)[number];

export type ContradictionMateriality = "material" | "minor";
export type ContradictionDispositionKind = "resolved" | "preserved_as_dissent" | "overridden";

export interface ContradictionReference {
  kind: string;
  id: string;
}

export interface ContradictionRecord {
  schema: "aletheia.contradiction/v1";
  id: string;
  matterId: string;
  actionId: string | null;
  kind: ContradictionKind;
  /** Reviewer judgement recorded on the record. Never computed (M0). */
  materiality: ContradictionMateriality;
  statement: string;
  references: ContradictionReference[];
  raisedBy: string;
  raisedByName: string;
  createdAt: string;
}

export interface ContradictionDispositionRecord {
  schema: "aletheia.contradiction-disposition/v1";
  id: string;
  contradictionId: string;
  matterId: string;
  disposition: ContradictionDispositionKind;
  /** The contradiction's statement, copied verbatim at disposition time: the dissent is preserved, never paraphrased away. */
  dissentText: string;
  rationale: string;
  decidedBy: string;
  decidedByName: string;
  createdAt: string;
}

export interface ContradictionView extends ContradictionRecord {
  recordHash: string;
  status: "open" | ContradictionDispositionKind;
  disposition: (ContradictionDispositionRecord & { recordHash: string }) | null;
}

interface ContradictionRow {
  id: string;
  matter_id: string;
  action_id: string | null;
  record_json: string;
  record_hash: string;
}

interface DispositionRow {
  id: string;
  contradiction_id: string;
  record_json: string;
  record_hash: string;
  created_at: string;
}

function requireText(value: unknown, code: string, message: string, min = 3, max = 5000): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min || text.length > max) throw badRequest(code, message);
  return text;
}

export async function raiseContradictionAsync(
  app: AppContext,
  matterId: string,
  input: { actionId?: string | null; kind: string; materiality: string; statement: string; references?: ContradictionReference[] },
  user: SessionUser,
): Promise<ContradictionRecord & { recordHash: string }> {
  const db = app.store;
  if (!(CONTRADICTION_KINDS as readonly string[]).includes(input.kind)) {
    throw badRequest("CONTRADICTION_KIND_INVALID", `Kind must be one of: ${CONTRADICTION_KINDS.join(", ")}.`);
  }
  if (input.materiality !== "material" && input.materiality !== "minor") {
    throw badRequest("CONTRADICTION_MATERIALITY_INVALID", "Materiality must be \"material\" or \"minor\".");
  }
  const statement = requireText(input.statement, "CONTRADICTION_STATEMENT_REQUIRED", "State the contradiction (3 to 5000 characters).");
  const references = (input.references ?? []).map((r) => ({
    kind: requireText(r?.kind, "CONTRADICTION_REFERENCE_INVALID", "Each reference needs a kind and an id.", 1, 100),
    id: requireText(r?.id, "CONTRADICTION_REFERENCE_INVALID", "Each reference needs a kind and an id.", 1, 200),
  }));
  const now = nowIso(app);
  const actor: Actor = { kind: "user", userId: user.id };
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; contradictions can no longer be raised on it.");
    if (input.actionId) {
      const action = await tx.get<{ matter_id: string }>("SELECT matter_id FROM actions WHERE id = ?", input.actionId);
      if (!action || action.matter_id !== matterId) throw badRequest("CONTRADICTION_ACTION_MISMATCH", "The named action does not belong to this matter.");
    }
    const record: ContradictionRecord = {
      schema: "aletheia.contradiction/v1",
      id: newId("con"),
      matterId,
      actionId: input.actionId ?? null,
      kind: input.kind as ContradictionKind,
      materiality: input.materiality as ContradictionMateriality,
      statement,
      references,
      raisedBy: user.id,
      raisedByName: user.displayName,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run(
      `INSERT INTO contradiction_records (id, matter_id, action_id, kind, materiality, raised_by, record_json, record_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      record.id,
      record.matterId,
      record.actionId,
      record.kind,
      record.materiality,
      record.raisedBy,
      sealed.json,
      sealed.hash,
      record.createdAt,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "contradiction.raised",
      actor,
      occurredAt: record.createdAt,
      subjectHash: sealed.hash,
      payload: { contradictionId: record.id, kind: record.kind, materiality: record.materiality, recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}

export async function disposeContradictionAsync(
  app: AppContext,
  contradictionId: string,
  input: { disposition: string; rationale: string },
  user: SessionUser,
): Promise<ContradictionDispositionRecord & { recordHash: string }> {
  const db = app.store;
  if (input.disposition !== "resolved" && input.disposition !== "preserved_as_dissent" && input.disposition !== "overridden") {
    throw badRequest("DISPOSITION_INVALID", "Disposition must be \"resolved\", \"preserved_as_dissent\" or \"overridden\".");
  }
  // The rationale is mandatory for every disposition, and doubly so for an
  // override: it is the record of who accepted the risk and why (A3).
  const rationale = requireText(input.rationale, "DISPOSITION_RATIONALE_REQUIRED", "State why this disposition was chosen (3 to 5000 characters).");
  const now = nowIso(app);
  const actor: Actor = { kind: "user", userId: user.id };
  return await db.transaction(async (tx) => {
    const row = await tx.get<ContradictionRow>("SELECT * FROM contradiction_records WHERE id = ?", contradictionId);
    if (!row) throw notFound("Contradiction");
    if ((await getMatterRowAsync(tx, row.matter_id)).status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; its contradictions can no longer be disposed.");
    if (await tx.get("SELECT 1 FROM contradiction_dispositions WHERE contradiction_id = ?", contradictionId)) {
      throw conflict("ALREADY_DISPOSED", "This contradiction already has a disposition. Dispositions are append-only and are not replaced.");
    }
    const opened = openRecord<ContradictionRecord>(row.record_json, row.record_hash);
    if (!opened.valid) throw conflict("CONTRADICTION_INTEGRITY_FAILURE", "The contradiction record does not verify against its stored hash; it cannot be disposed until that is resolved.");
    const contradiction = opened.record;
    const record: ContradictionDispositionRecord = {
      schema: "aletheia.contradiction-disposition/v1",
      id: newId("cdp"),
      contradictionId,
      matterId: row.matter_id,
      disposition: input.disposition as ContradictionDispositionKind,
      // Copied from the stored record, never from the request: the dissent is
      // preserved verbatim by construction.
      dissentText: contradiction.statement,
      rationale,
      decidedBy: user.id,
      decidedByName: user.displayName,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run(
      `INSERT INTO contradiction_dispositions (id, contradiction_id, matter_id, disposition, decided_by, record_json, record_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      record.id,
      record.contradictionId,
      record.matterId,
      record.disposition,
      record.decidedBy,
      sealed.json,
      sealed.hash,
      record.createdAt,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(row.matter_id),
      type: "contradiction.disposed",
      actor,
      occurredAt: record.createdAt,
      subjectHash: sealed.hash,
      payload: { contradictionId, dispositionId: record.id, disposition: record.disposition, recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}

export async function listContradictionsAsync(db: Store | TxStore, matterId: string): Promise<ContradictionView[]> {
  const rows = await db.all<ContradictionRow>("SELECT * FROM contradiction_records WHERE matter_id = ? ORDER BY created_at, id", matterId);
  const views: ContradictionView[] = [];
  for (const row of rows) {
    const record = openRecord<ContradictionRecord>(row.record_json, row.record_hash).record;
    const dRow = await db.get<DispositionRow>(
      "SELECT * FROM contradiction_dispositions WHERE contradiction_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      row.id,
    );
    const disposition = dRow ? { ...openRecord<ContradictionDispositionRecord>(dRow.record_json, dRow.record_hash).record, recordHash: dRow.record_hash } : null;
    views.push({
      ...record,
      recordHash: row.record_hash,
      status: disposition ? disposition.disposition : "open",
      disposition,
    });
  }
  return views;
}
