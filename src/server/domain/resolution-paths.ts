// RFC-068 — Resolution Paths and the Smallest Lawful Test.
//
// The advisor contract's single-recommendation form tells a supervisor what
// one adviser suggests. This module records the extended form: a small set
// of candidate Resolution Paths for one advisory run, each with a
// hypothesis, the smallest lawful test that would confirm or falsify it, a
// risk budget, predicted effects (forecasts, never scores), and a critique —
// framed against the run's RFC-067 retrieval snapshot, which is required:
// no paths without a recorded reading list. A human's Path Selection is a
// separate attributable record that changes nothing by itself; acting on it
// goes through the ordinary services and gates. The release gate never
// reads path sets or selections.

import { openRecord, recordHash, sealRecord } from "../crypto/hash.js";
import { newId } from "../util.js";
import type { Store, TxStore } from "../db/store.js";
import type { ResolutionPathDraft, ResolutionPathsDraft } from "../advisor/types.js";

export type { ResolutionPathDraft };

export interface ResolutionPath extends ResolutionPathDraft {
  pathId: string;
}

export interface ResolutionPathSet {
  schema: "aletheia.resolution-path-set/v1";
  type: "resolution_path_set";
  id: string;
  pathSetId: string;
  tenantId: string | null;
  matterId: string;
  recommendationId: string;
  /** RFC-067 snapshot id — required. No snapshot, no path set. */
  snapshotRef: string;
  /** RFC-064 trace id — null until a deliberation trace is produced for the run. */
  traceRef: string | null;
  framing: {
    materialUncertainty: string;
    affectedRefs: string[];
    constraints: string[];
  };
  paths: ResolutionPath[];
  escalation: { requiredRole: string | null };
  pathSetHash: string;
  createdAt: string;
}

export interface PathSelection {
  schema: "aletheia.path-selection/v1";
  type: "path_selection";
  id: string;
  selectionId: string;
  tenantId: string | null;
  matterId: string;
  pathSetRef: string;
  /** The set's hash at selection time, so a later edit to the set cannot hide behind a selection. */
  pathSetHash: string;
  /** A path id from the set, or null: the selector chose none of them, or records a path of their own in the rationale. */
  selectedPathRef: string | null;
  selectedBy: string;
  rationale: string;
  createdAt: string;
}

export interface ResolutionPathSetInput {
  pathSetId: string;
  tenantId: string | null;
  matterId: string;
  recommendationId: string;
  snapshotRef: string;
  framing: { materialUncertainty: string; affectedRefs: string[]; constraints: string[] };
  paths: ResolutionPathDraft[];
  escalation: { requiredRole: string | null };
  createdAt: string;
}

export interface ResolutionPathSetView extends ResolutionPathSet {
  recordHash: string;
  integrityVerified: boolean;
}

export interface PathSelectionView extends PathSelection {
  recordHash: string;
  integrityVerified: boolean;
}

const HEX64 = /^[0-9a-f]{64}$/;

export function computePathSetHash(set: Omit<ResolutionPathSet, "pathSetHash"> | ResolutionPathSet): string {
  const { pathSetHash: _ignored, ...rest } = set as ResolutionPathSet;
  return recordHash(rest);
}

function checkPathSetInvariants(s: { snapshotRef: string; paths: ResolutionPathDraft[] }): string[] {
  const errors: string[] = [];
  if (!s.snapshotRef) errors.push("path set has no snapshot reference (RFC-067): no paths without a recorded reading list");
  if (!Array.isArray(s.paths) || s.paths.length < 1 || s.paths.length > 5) errors.push("a path set holds one to five paths");
  for (const p of s.paths ?? []) {
    if (!p.smallestLawfulTest || !p.smallestLawfulTest.step || !p.smallestLawfulTest.lawfulBasis || !p.smallestLawfulTest.expectedEvidence) {
      errors.push("a path with no smallest lawful test is non-conformant");
      continue;
    }
    if (!p.riskBudget || typeof p.riskBudget.reversible !== "boolean") {
      errors.push("a risk budget must state reversibility; silence reads as a claim of reversibility and is a conformance fault");
      continue;
    }
    if (p.riskBudget.reversible === false && !p.riskBudget.irreversibilityStatement) {
      errors.push("a path whose test is not reversible must say so explicitly in its risk budget");
    }
  }
  return errors;
}

/** Build a path set record, assigning path ids and the hash. Throws on any conformance violation. */
export function buildResolutionPathSet(input: ResolutionPathSetInput): ResolutionPathSet {
  const errors = checkPathSetInvariants(input);
  if (errors.length > 0) throw new Error(`resolution path set is non-conformant: ${errors.join("; ")}`);
  const body: Omit<ResolutionPathSet, "pathSetHash"> = {
    schema: "aletheia.resolution-path-set/v1",
    type: "resolution_path_set",
    id: input.pathSetId,
    pathSetId: input.pathSetId,
    tenantId: input.tenantId,
    matterId: input.matterId,
    recommendationId: input.recommendationId,
    snapshotRef: input.snapshotRef,
    traceRef: null,
    framing: input.framing,
    paths: input.paths.map((p) => ({ ...p, pathId: newId("path") })),
    escalation: input.escalation,
    createdAt: input.createdAt,
  };
  return { ...body, pathSetHash: computePathSetHash(body) };
}

export function validateResolutionPathSet(value: unknown): { ok: boolean; errors: string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, errors: ["path set is not an object"] };
  const s = value as ResolutionPathSet;
  const errors: string[] = [];
  if (s.type !== "resolution_path_set") errors.push("record type is not resolution_path_set");
  if (!s.pathSetId) errors.push("path set has no pathSetId");
  errors.push(...checkPathSetInvariants(s));
  if (!HEX64.test(s.pathSetHash ?? "")) errors.push("path set hash is malformed");
  else if (computePathSetHash(s) !== s.pathSetHash) errors.push("path set hash does not recompute over the recorded paths");
  return { ok: errors.length === 0, errors };
}

/** Assemble a path set from an advisor's draft and persist it, inside the caller's transaction. */
export async function storePathSetForRunAsync(
  tx: TxStore,
  args: { tenantId: string | null; matterId: string; recommendationId: string; snapshotRef: string; affectedRefs: string[]; draft: ResolutionPathsDraft; now: string },
): Promise<ResolutionPathSet> {
  const set = buildResolutionPathSet({
    pathSetId: newId("pathset"),
    tenantId: args.tenantId,
    matterId: args.matterId,
    recommendationId: args.recommendationId,
    snapshotRef: args.snapshotRef,
    framing: { materialUncertainty: args.draft.materialUncertainty, affectedRefs: args.affectedRefs, constraints: args.draft.constraints },
    paths: args.draft.paths,
    escalation: { requiredRole: args.draft.escalationRequiredRole },
    createdAt: args.now,
  });
  const sealed = sealRecord(set);
  await tx.run(
    "INSERT INTO resolution_path_sets (id, matter_id, recommendation_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    set.pathSetId,
    args.matterId,
    args.recommendationId,
    sealed.json,
    sealed.hash,
    args.now,
  );
  return set;
}

export function buildPathSelection(input: {
  selectionId: string;
  tenantId: string | null;
  matterId: string;
  pathSet: ResolutionPathSet;
  selectedPathRef: string | null;
  selectedBy: string;
  rationale: string;
  createdAt: string;
}): PathSelection {
  if (input.selectedPathRef !== null && !input.pathSet.paths.some((p) => p.pathId === input.selectedPathRef)) {
    throw new Error("selection names a path that is not a path in the set");
  }
  if (!input.rationale || input.rationale.trim().length === 0) throw new Error("a selection requires a rationale");
  return {
    schema: "aletheia.path-selection/v1",
    type: "path_selection",
    id: input.selectionId,
    selectionId: input.selectionId,
    tenantId: input.tenantId,
    matterId: input.matterId,
    pathSetRef: input.pathSet.pathSetId,
    pathSetHash: input.pathSet.pathSetHash,
    selectedPathRef: input.selectedPathRef,
    selectedBy: input.selectedBy,
    rationale: input.rationale,
    createdAt: input.createdAt,
  };
}

export function validatePathSelection(value: unknown): { ok: boolean; errors: string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, errors: ["selection is not an object"] };
  const s = value as PathSelection;
  const errors: string[] = [];
  if (s.type !== "path_selection") errors.push("record type is not path_selection");
  if (!s.selectionId) errors.push("selection has no selectionId");
  if (!s.pathSetRef) errors.push("selection has no path set reference");
  if (!HEX64.test(s.pathSetHash ?? "")) errors.push("selection does not bind the path set hash");
  if (!s.selectedBy) errors.push("selection has no named selector");
  if (!s.rationale) errors.push("selection has no rationale");
  return { ok: errors.length === 0, errors };
}

function setView(row: { record_json: string; record_hash: string }): ResolutionPathSetView {
  const { record, valid } = openRecord<ResolutionPathSet>(row.record_json, row.record_hash);
  return { ...record, recordHash: row.record_hash, integrityVerified: valid };
}

function selectionView(row: { record_json: string; record_hash: string }): PathSelectionView {
  const { record, valid } = openRecord<PathSelection>(row.record_json, row.record_hash);
  return { ...record, recordHash: row.record_hash, integrityVerified: valid };
}

export async function getPathSetByIdAsync(store: Store, pathSetId: string): Promise<ResolutionPathSetView | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM resolution_path_sets WHERE id = ?", pathSetId);
  return row ? setView(row) : null;
}

export async function getPathSetForRecommendationAsync(store: Store, recommendationId: string): Promise<ResolutionPathSetView | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM resolution_path_sets WHERE recommendation_id = ? ORDER BY created_at DESC, rowid DESC",
    recommendationId,
  );
  return row ? setView(row) : null;
}

export async function listSelectionsForPathSetAsync(store: Store, pathSetId: string): Promise<PathSelectionView[]> {
  const rows = await store.all<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM path_selections WHERE path_set_id = ? ORDER BY created_at, rowid", pathSetId);
  return rows.map(selectionView);
}

export async function storeSelectionAsync(store: Store, selection: PathSelection): Promise<void> {
  const sealed = sealRecord(selection);
  await store.run(
    "INSERT INTO path_selections (id, matter_id, path_set_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    selection.selectionId,
    selection.matterId,
    selection.pathSetRef,
    sealed.json,
    sealed.hash,
    selection.createdAt,
  );
}
