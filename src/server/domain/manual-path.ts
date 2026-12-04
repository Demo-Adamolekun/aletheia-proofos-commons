// Manual path selections (A2). When a matter proceeds without the advisor —
// because the advisor is unavailable, declined, or not configured — the human
// choice to take the manual path is itself a proof object: a sealed record
// naming who chose it, why, the advisor's state at the time, and the source
// references the human work rests on. A manual path without source references
// must fail (Integrated Canon §26, Appendix C #16; Pilot 001 test T15): the
// write path refuses to record such a selection at all, and the gate
// re-checks every recorded selection so a legacy or tampered row cannot slip
// through. The selection proves a human chose the path; it grants nothing —
// the ordinary approvals, redaction review and gate still decide release.

import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, newId } from "../util.js";
import type { SessionUser } from "../auth/users.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getMatterRowAsync } from "./matters.js";

export const MANUAL_PATH_ADVISOR_STATES = ["unavailable", "declined", "not_configured"] as const;
export type ManualPathAdvisorState = (typeof MANUAL_PATH_ADVISOR_STATES)[number];

export interface ManualPathSourceReference {
  kind: string;
  ref: string;
}

export interface ManualPathSelectionRecord {
  schema: "aletheia.manual-path-selection/v1";
  id: string;
  matterId: string;
  selectedBy: string;
  selectedByName: string;
  rationale: string;
  sourceReferences: ManualPathSourceReference[];
  advisorState: ManualPathAdvisorState;
  createdAt: string;
}

interface ManualPathRow {
  id: string;
  matter_id: string;
  record_json: string;
  record_hash: string;
}

export async function recordManualPathSelectionAsync(
  app: AppContext,
  matterId: string,
  input: { rationale: string; sourceReferences: ManualPathSourceReference[]; advisorState: string },
  user: SessionUser,
): Promise<ManualPathSelectionRecord & { recordHash: string }> {
  const db = app.store;
  const rationale = typeof input.rationale === "string" ? input.rationale.trim() : "";
  if (rationale.length < 3 || rationale.length > 5000) throw badRequest("MANUAL_PATH_RATIONALE_REQUIRED", "State why the manual path was chosen (3 to 5000 characters).");
  if (!(MANUAL_PATH_ADVISOR_STATES as readonly string[]).includes(input.advisorState)) {
    throw badRequest("MANUAL_PATH_ADVISOR_STATE_INVALID", `Advisor state must be one of: ${MANUAL_PATH_ADVISOR_STATES.join(", ")}.`);
  }
  const sourceReferences = (input.sourceReferences ?? []).map((r) => ({
    kind: typeof r?.kind === "string" ? r.kind.trim() : "",
    ref: typeof r?.ref === "string" ? r.ref.trim() : "",
  }));
  // Appendix C #16 / T15: a manual path without source references must fail.
  if (sourceReferences.length === 0 || sourceReferences.some((r) => r.kind.length === 0 || r.ref.length === 0)) {
    throw badRequest("MANUAL_PATH_SOURCES_REQUIRED", "A manual path must name the source references the human work rests on; a selection without them is not recorded.");
  }
  const now = nowIso(app);
  const actor: Actor = { kind: "user", userId: user.id };
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; a manual path can no longer be selected for it.");
    const record: ManualPathSelectionRecord = {
      schema: "aletheia.manual-path-selection/v1",
      id: newId("mps"),
      matterId,
      selectedBy: user.id,
      selectedByName: user.displayName,
      rationale,
      sourceReferences,
      advisorState: input.advisorState as ManualPathAdvisorState,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run(
      `INSERT INTO manual_path_selections (id, matter_id, selected_by, record_json, record_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      record.id,
      record.matterId,
      record.selectedBy,
      sealed.json,
      sealed.hash,
      record.createdAt,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "manual_path.selected",
      actor,
      occurredAt: record.createdAt,
      subjectHash: sealed.hash,
      payload: { selectionId: record.id, advisorState: record.advisorState, recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}

export async function listManualPathSelectionsAsync(db: Store | TxStore, matterId: string): Promise<(ManualPathSelectionRecord & { recordHash: string })[]> {
  const rows = await db.all<ManualPathRow>("SELECT * FROM manual_path_selections WHERE matter_id = ? ORDER BY created_at, id", matterId);
  return rows.map((row) => ({ ...openRecord<ManualPathSelectionRecord>(row.record_json, row.record_hash).record, recordHash: row.record_hash }));
}
