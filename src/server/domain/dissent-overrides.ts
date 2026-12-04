// Dissent and override records (A3). An advisor recommendation is advisory
// only — it never decides anything. When a human proceeds against a
// recommendation (or records that a contradiction's warning was accepted and
// overridden outside the disposition flow), the override exists only as this
// attributable record: it names who accepted the risk, states why, and
// preserves the dissented-from text verbatim. The dissent text is derived
// server-side from the stored subject record — a caller cannot submit a
// softened paraphrase and call it the dissent (canon §14; Pilot 001 test
// T14). This record grants nothing by itself; the gate, approvals and
// dispositions still decide release.

import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, newId, notFound } from "../util.js";
import type { SessionUser } from "../auth/users.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getMatterRowAsync } from "./matters.js";
import type { RecommendationRecord } from "./recommendations.js";
import type { ContradictionRecord } from "./contradictions.js";

export type DissentSubjectKind = "recommendation" | "contradiction";

export interface DissentOverrideRecord {
  schema: "aletheia.dissent-override/v1";
  id: string;
  matterId: string;
  subjectKind: DissentSubjectKind;
  subjectId: string;
  /** Hash of the stored subject record the dissent was taken from. */
  subjectHash: string;
  /** The dissented-from text, copied verbatim from the stored subject record. */
  dissentText: string;
  rationale: string;
  overriddenBy: string;
  overriddenByName: string;
  createdAt: string;
}

interface SubjectRow {
  matter_id: string;
  record_json: string;
  record_hash: string;
}

/** The text that stands as the dissent for a subject: what the advisor said, or what the contradiction states. */
function dissentTextFor(kind: DissentSubjectKind, row: SubjectRow): string {
  if (kind === "recommendation") {
    const opened = openRecord<RecommendationRecord>(row.record_json, row.record_hash);
    if (!opened.valid) throw conflict("RECOMMENDATION_INTEGRITY_FAILURE", "The recommendation record does not verify against its stored hash; its dissent cannot be taken from it.");
    const rec = opened.record;
    return [rec.summary, rec.rationale, ...(rec.risks.length > 0 ? [`Risks: ${rec.risks.join("; ")}`] : [])].join("\n");
  }
  const opened = openRecord<ContradictionRecord>(row.record_json, row.record_hash);
  if (!opened.valid) throw conflict("CONTRADICTION_INTEGRITY_FAILURE", "The contradiction record does not verify against its stored hash; its dissent cannot be taken from it.");
  return opened.record.statement;
}

export async function recordDissentOverrideAsync(
  app: AppContext,
  matterId: string,
  input: { subjectKind: string; subjectId: string; rationale: string },
  user: SessionUser,
): Promise<DissentOverrideRecord & { recordHash: string }> {
  const db = app.store;
  if (input.subjectKind !== "recommendation" && input.subjectKind !== "contradiction") {
    throw badRequest("DISSENT_SUBJECT_INVALID", "Subject kind must be \"recommendation\" or \"contradiction\".");
  }
  const kind = input.subjectKind as DissentSubjectKind;
  const rationale = typeof input.rationale === "string" ? input.rationale.trim() : "";
  if (rationale.length < 3 || rationale.length > 5000) {
    throw badRequest("OVERRIDE_RATIONALE_REQUIRED", "State who is accepting the risk and why (3 to 5000 characters).");
  }
  const now = nowIso(app);
  const actor: Actor = { kind: "user", userId: user.id };
  return await db.transaction(async (tx) => {
    if ((await getMatterRowAsync(tx, matterId)).status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; dissent overrides can no longer be recorded on it.");
    const table = kind === "recommendation" ? "recommendations" : "contradiction_records";
    const row = await tx.get<SubjectRow>(`SELECT matter_id, record_json, record_hash FROM ${table} WHERE id = ?`, input.subjectId);
    if (!row || row.matter_id !== matterId) throw notFound(kind === "recommendation" ? "Recommendation" : "Contradiction");
    const record: DissentOverrideRecord = {
      schema: "aletheia.dissent-override/v1",
      id: newId("dov"),
      matterId,
      subjectKind: kind,
      subjectId: input.subjectId,
      subjectHash: row.record_hash,
      dissentText: dissentTextFor(kind, row),
      rationale,
      overriddenBy: user.id,
      overriddenByName: user.displayName,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run(
      `INSERT INTO dissent_overrides (id, matter_id, subject_kind, subject_id, overridden_by, record_json, record_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      record.id,
      record.matterId,
      record.subjectKind,
      record.subjectId,
      record.overriddenBy,
      sealed.json,
      sealed.hash,
      record.createdAt,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "dissent.overridden",
      actor,
      occurredAt: record.createdAt,
      subjectHash: sealed.hash,
      payload: { overrideId: record.id, subjectKind: kind, subjectId: input.subjectId, subjectHash: row.record_hash, recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}

export async function listDissentOverridesAsync(db: Store | TxStore, matterId: string): Promise<(DissentOverrideRecord & { recordHash: string })[]> {
  const rows = await db.all<SubjectRow & { id: string }>("SELECT * FROM dissent_overrides WHERE matter_id = ? ORDER BY created_at, id", matterId);
  return rows.map((row) => ({ ...openRecord<DissentOverrideRecord>(row.record_json, row.record_hash).record, recordHash: row.record_hash }));
}
