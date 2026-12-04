// Snapshot entries for the WP1 proof objects (A1 contradictions, A2 manual
// path selections), shared by both snapshot builders (SQLite store and
// Postgres). The builders supply the rows and their dialect's attestation
// check; everything else — re-hashing each sealed record, cross-checking its
// indexed columns, resolving its disposition, and computing whether the
// dissent survived verbatim — happens here once, so the two builders cannot
// drift. Fail-closed throughout: a record that cannot be opened is reported
// with an invalid integrity flag and fail-safe field values, and the gate
// turns that into a denial.

import { openRecord } from "../crypto/hash.js";
import type { SnapshotContradiction, SnapshotManualPathSelection } from "../../../core/gate-decision.js";
import type { ContradictionDispositionRecord, ContradictionRecord } from "../domain/contradictions.js";
import type { ManualPathSelectionRecord } from "../domain/manual-path.js";

export interface ContradictionSnapshotRow {
  id: string;
  matter_id: string;
  action_id: string | null;
  kind: string;
  materiality: string;
  record_json: string;
  record_hash: string;
}

export interface DispositionSnapshotRow {
  id: string;
  contradiction_id: string;
  record_json: string;
  record_hash: string;
  created_at: string;
}

export interface ManualPathSnapshotRow {
  id: string;
  matter_id: string;
  record_json: string;
  record_hash: string;
}

type Attested = (type: string, recordHash: string) => Promise<boolean>;

/**
 * Build the gate's contradiction entries for one matter. `dispositions` must
 * contain every disposition row for the matter's contradictions (any order);
 * the latest per contradiction (by created_at, then id) is the live one,
 * matching the append-only write path, which permits exactly one.
 */
export async function buildContradictionEntries(
  rows: ContradictionSnapshotRow[],
  dispositions: DispositionSnapshotRow[],
  attested: Attested,
): Promise<SnapshotContradiction[]> {
  const latest = new Map<string, DispositionSnapshotRow>();
  for (const d of [...dispositions].sort((a, b) => (a.created_at === b.created_at ? (a.id < b.id ? -1 : 1) : a.created_at < b.created_at ? -1 : 1))) {
    latest.set(d.contradiction_id, d);
  }
  const entries: SnapshotContradiction[] = [];
  for (const row of rows) {
    const { record, valid } = openRecord<Partial<ContradictionRecord>>(row.record_json, row.record_hash);
    const columnsMatch = record.id === row.id && record.matterId === row.matter_id && record.actionId === (row.action_id ?? null);
    const usable = valid && columnsMatch;
    const dRow = latest.get(row.id) ?? null;
    let disposition: SnapshotContradiction["disposition"] = null;
    let status: SnapshotContradiction["status"] = "open";
    if (dRow) {
      const dOpened = openRecord<Partial<ContradictionDispositionRecord>>(dRow.record_json, dRow.record_hash);
      const dUsable = dOpened.valid && dOpened.record.contradictionId === row.id && dOpened.record.matterId === row.matter_id;
      const d = dOpened.record;
      status =
        d.disposition === "resolved" || d.disposition === "preserved_as_dissent" || d.disposition === "overridden" ? d.disposition : "resolved";
      disposition = {
        recordHash: dRow.record_hash,
        integrity: { recordHashValid: dUsable, chainEventPresent: await attested("contradiction.disposed", dRow.record_hash) },
        decidedBy: typeof d.decidedBy === "string" ? d.decidedBy : "",
        rationale: typeof d.rationale === "string" ? d.rationale : "",
        // The dissent is preserved only if the disposition carries the
        // contradiction's statement word for word.
        dissentPreserved: usable && dUsable && typeof d.dissentText === "string" && d.dissentText === record.statement,
      };
    }
    entries.push({
      id: row.id,
      recordHash: row.record_hash,
      integrity: { recordHashValid: usable, chainEventPresent: await attested("contradiction.raised", row.record_hash) },
      matterId: row.matter_id,
      actionId: row.action_id ?? null,
      kind: usable && typeof record.kind === "string" ? record.kind : row.kind,
      materiality: record.materiality === "minor" ? "minor" : "material",
      status,
      disposition,
    });
  }
  return entries;
}

/** Build the gate's manual-path block for one matter. */
export async function buildManualPathBlock(rows: ManualPathSnapshotRow[], attested: Attested): Promise<{ selections: SnapshotManualPathSelection[] }> {
  const selections: SnapshotManualPathSelection[] = [];
  for (const row of rows) {
    const { record, valid } = openRecord<Partial<ManualPathSelectionRecord>>(row.record_json, row.record_hash);
    const usable = valid && record.id === row.id && record.matterId === row.matter_id;
    selections.push({
      id: row.id,
      recordHash: row.record_hash,
      integrity: { recordHashValid: usable, chainEventPresent: await attested("manual_path.selected", row.record_hash) },
      matterId: row.matter_id,
      rationale: usable && typeof record.rationale === "string" ? record.rationale : "",
      sourceReferences: usable && Array.isArray(record.sourceReferences) ? record.sourceReferences : [],
    });
  }
  return { selections };
}
