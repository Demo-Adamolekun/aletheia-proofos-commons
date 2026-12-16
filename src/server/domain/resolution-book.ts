// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Resolution Book record layer (RFC-001 ResolutionPath Ledger,
// Slice 3 of the compliance-engine build directed 2026-12-15).
//
// The book is the institution's ledger of decisions about findings:
// a resolution states what was decided, why (the rationale), and
// under what authority — and, when it answers a contradiction recorded
// in the Integrity Graph (domain/integrity-graph.ts), closing it
// disposes of that finding through AOCA's disposition flow
// (domain/aoca.ts), so the finding's new version and the resolution's
// closure version are two records of one decision.
//
// The record idiom is the one Slices 1–2 established, not a second
// integrity machinery: one row per version, supersession with a
// lineage parent, a recordHash seal over the version's own fields,
// append-only enforced in the database (migrations 029 / pg 036), and
// the stored hash re-verified before any version is built on — a
// record that does not verify is refused, never trusted. Approvals
// and dissent follow RFC-001's invariants in this idiom: they are
// appended by operations that write a new version carrying the full
// prior arrays forward (built server-side from the current version,
// never from caller-supplied lists, so no entry can be dropped by a
// later write); a dissent can be answered by a further entry naming
// the entry it answers, and no entry is ever edited or deleted.
//
// Where RFC-001 and the built pattern disagree, the build spec
// (docs/build-specs/resolution-book-build-spec.md) records the
// choice: Ed25519 signed chain events, RFC 3161 anchoring, the
// acceptance-test closure gate against signed snapshots, and the
// offline-verifier resolution_path checks are deferred to the
// evidence-format layer; this layer records closure decisions, it
// does not evaluate tests. The book authorises nothing — recording a
// resolution does not release, export, or alter any matter record,
// the release gate does not read these tables, and nothing here
// computes a score.

import type { Store } from "../db/store.js";
import { recordHash } from "../crypto/hash.js";
import { newId } from "../util.js";
import { getNode, type GraphNode } from "./integrity-graph.js";
import { AocaError, disposeGraphContradiction } from "./aoca.js";

export class ResolutionBookError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ResolutionBookError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Closed vocabularies and record shapes
// ---------------------------------------------------------------------------

export const RESOLUTION_STATES = ["open", "closed", "closed_with_exceptions", "withdrawn"] as const;
export type ResolutionState = (typeof RESOLUTION_STATES)[number];

export const RESOLUTION_CLOSE_OUTCOMES = ["closed", "closed_with_exceptions"] as const;
export type ResolutionCloseOutcome = (typeof RESOLUTION_CLOSE_OUTCOMES)[number];

export type ResolutionAction = "approve" | "dissent" | "amend" | "close" | "withdraw";

export interface ResolutionApproval {
  recordedBy: string;
  role: string;
  recordedAt: string;
}

export interface ResolutionDissent {
  statement: string;
  recordedBy: string;
  role: string | null;
  recordedAt: string;
  /** Index of the dissent entry this entry answers, or null for a free-standing dissent. */
  answersIndex: number | null;
}

export interface ResolutionOperation {
  kind: "opened" | "amended" | "approval" | "dissent" | "closed" | "withdrawn";
  /** The rationale for this version's own change; required for amend/close/withdraw. */
  note: string | null;
  decidedBy: string;
  decidedAt: string;
  /** Closure only: the outcome recorded ("closed" | "closed_with_exceptions"). */
  outcome?: string;
  /** Closure only, when the resolution is bound to a contradiction. */
  findingVersionAtClose?: number | null;
  findingRecordHashAtClose?: string | null;
  findingDisposition?: "disposed" | "already_disposed" | "not_applicable";
}

export interface ResolutionPath {
  schema: "aletheia.resolution-path/v1";
  id: string;
  tenantId: string;
  resolutionKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  decisionStatement: string;
  rationale: string;
  authority: string;
  state: ResolutionState;
  contradictionNodeKey: string | null;
  contradictionVersion: number | null;
  contradictionRecordHash: string | null;
  proofNodeKeys: string[];
  expectedOutcome: string | null;
  approvals: ResolutionApproval[];
  dissents: ResolutionDissent[];
  operation: ResolutionOperation;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Validation (pure — the same checks run for every writer)
// ---------------------------------------------------------------------------

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:._-]*$/;
const MAX_KEY = 200;
const MAX_TITLE = 300;
const MAX_STATEMENT = 5000;
const MAX_RATIONALE = 5000;
const MIN_RATIONALE = 3;
const MAX_AUTHORITY = 500;
const MAX_ROLE = 200;
const MAX_PROOF_KEYS = 50;

function requireText(value: unknown, code: string, field: string, max: number, min = 1): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min) throw new ResolutionBookError(code, `${field} is required (at least ${min} characters).`);
  if (text.length > max) throw new ResolutionBookError(code, `${field} exceeds ${max} characters.`);
  return text;
}

function optionalText(value: unknown, code: string, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  return requireText(value, code, field, max);
}

function requireKey(value: unknown, code: string, field: string): string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value) || value.length > MAX_KEY) {
    throw new ResolutionBookError(code, `${field} must be at most ${MAX_KEY} characters of letters, digits and :._- and must not start with a separator.`);
  }
  return value;
}

export interface OpenResolutionInput {
  tenantId: string;
  resolutionKey: string;
  matterId?: string | null;
  title: string;
  decisionStatement: string;
  rationale: string;
  authority: string;
  expectedOutcome?: string | null;
  contradictionNodeKey?: string | null;
  proofNodeKeys: string[];
  createdBy: string;
  nowIso: string;
}

export interface ValidatedOpenInput {
  tenantId: string;
  resolutionKey: string;
  matterId: string | null;
  title: string;
  decisionStatement: string;
  rationale: string;
  authority: string;
  expectedOutcome: string | null;
  contradictionNodeKey: string | null;
  proofNodeKeys: string[];
  createdBy: string;
  nowIso: string;
}

export function validateOpenInput(input: OpenResolutionInput): ValidatedOpenInput {
  if (!Array.isArray(input.proofNodeKeys) || input.proofNodeKeys.length === 0) {
    throw new ResolutionBookError(
      "RESOLUTION_PROOF_REQUIRED",
      "A resolution must cite at least one proof node recorded in this institution (the packet-binding rule applied to decisions): a decision with no proof behind it is not recorded.",
    );
  }
  if (input.proofNodeKeys.length > MAX_PROOF_KEYS) {
    throw new ResolutionBookError("RESOLUTION_PROOF_TOO_MANY", `A resolution cites at most ${MAX_PROOF_KEYS} proof nodes.`);
  }
  const proofNodeKeys = [...new Set(input.proofNodeKeys)];
  for (const key of proofNodeKeys) requireKey(key, "RESOLUTION_PROOF_INVALID", "proofNodeKeys entry");
  return {
    tenantId: requireText(input.tenantId, "RESOLUTION_TENANT_REQUIRED", "tenantId", 200),
    resolutionKey: requireKey(input.resolutionKey, "RESOLUTION_KEY_INVALID", "resolutionKey"),
    matterId: optionalText(input.matterId, "RESOLUTION_MATTER_INVALID", "matterId", 200),
    title: requireText(input.title, "RESOLUTION_TITLE_REQUIRED", "title", MAX_TITLE),
    decisionStatement: requireText(input.decisionStatement, "RESOLUTION_DECISION_REQUIRED", "decisionStatement", MAX_STATEMENT),
    rationale: requireText(input.rationale, "RESOLUTION_RATIONALE_REQUIRED", "rationale", MAX_RATIONALE, MIN_RATIONALE),
    authority: requireText(input.authority, "RESOLUTION_AUTHORITY_REQUIRED", "authority", MAX_AUTHORITY),
    expectedOutcome: optionalText(input.expectedOutcome, "RESOLUTION_EXPECTED_OUTCOME_INVALID", "expectedOutcome", MAX_STATEMENT),
    contradictionNodeKey:
      input.contradictionNodeKey === null || input.contradictionNodeKey === undefined
        ? null
        : requireKey(input.contradictionNodeKey, "RESOLUTION_CONTRADICTION_KEY_INVALID", "contradictionNodeKey"),
    proofNodeKeys,
    createdBy: requireText(input.createdBy, "RESOLUTION_ACTOR_REQUIRED", "createdBy", 200),
    nowIso: input.nowIso,
  };
}

/**
 * The state machine, as one pure check every operation passes
 * through: in this record layer every operation on a resolution —
 * approval, dissent, amendment, closure, withdrawal — is an act on
 * an open decision. A closed or withdrawn resolution is terminal:
 * its history stands, and a new decision is a new resolution.
 */
export function assertResolutionTransition(state: string, action: ResolutionAction): void {
  if (!(RESOLUTION_STATES as readonly string[]).includes(state)) {
    throw new ResolutionBookError("RESOLUTION_STATE_INVALID", `Unknown resolution state "${state}".`);
  }
  if (state !== "open") {
    throw new ResolutionBookError(
      "RESOLUTION_NOT_OPEN",
      `This resolution is ${state}; ${action} is only possible while a resolution is open. Its history stands — a new decision is a new resolution.`,
    );
  }
}

/**
 * Append a dissent entry under RFC-001's rules: entries are only
 * ever appended, and an answer must name an entry that exists.
 * Pure — the caller writes the returned array into the new version.
 */
export function appendDissentEntry(dissents: readonly ResolutionDissent[], entry: ResolutionDissent): ResolutionDissent[] {
  if (entry.answersIndex !== null) {
    if (!Number.isSafeInteger(entry.answersIndex) || entry.answersIndex < 0 || entry.answersIndex >= dissents.length) {
      throw new ResolutionBookError("RESOLUTION_DISSENT_NOT_FOUND", `answersIndex ${entry.answersIndex} does not name a recorded dissent entry.`);
    }
  }
  return [...dissents, entry];
}

// ---------------------------------------------------------------------------
// Hash seal (the graph idiom: recordHash over the version's own fields)
// ---------------------------------------------------------------------------

export interface ResolutionHashFields {
  tenantId: string;
  resolutionKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  decisionStatement: string;
  rationale: string;
  authority: string;
  state: string;
  contradictionNodeKey: string | null;
  contradictionVersion: number | null;
  contradictionRecordHash: string | null;
  proofNodeKeys: string[];
  expectedOutcome: string | null;
  approvals: ResolutionApproval[];
  dissents: ResolutionDissent[];
  operation: ResolutionOperation;
}

/** The seal over one version's fields — deterministic, and sensitive to every field. */
export function resolutionVersionHash(fields: ResolutionHashFields): string {
  return recordHash({
    tenantId: fields.tenantId,
    resolutionKey: fields.resolutionKey,
    version: fields.version,
    lineageParentId: fields.lineageParentId,
    matterId: fields.matterId,
    title: fields.title,
    decisionStatement: fields.decisionStatement,
    rationale: fields.rationale,
    authority: fields.authority,
    state: fields.state,
    contradictionNodeKey: fields.contradictionNodeKey,
    contradictionVersion: fields.contradictionVersion,
    contradictionRecordHash: fields.contradictionRecordHash,
    proofNodeKeys: fields.proofNodeKeys,
    expectedOutcome: fields.expectedOutcome,
    approvals: fields.approvals,
    dissents: fields.dissents,
    operation: fields.operation,
  });
}

function verifyVersionHash(record: ResolutionPath): void {
  let recomputed: string;
  try {
    recomputed = resolutionVersionHash(record);
  } catch {
    throw new ResolutionBookError("RESOLUTION_INTEGRITY_FAILURE", `Resolution "${record.resolutionKey}" (version ${record.version}) cannot be re-hashed from its stored fields; the book refuses to build on an unverifiable record.`);
  }
  if (recomputed !== record.recordHash) {
    throw new ResolutionBookError("RESOLUTION_INTEGRITY_FAILURE", `Resolution "${record.resolutionKey}" (version ${record.version}) does not verify against its stored record hash; the book refuses to build on an unverifiable record.`);
  }
}

/** Recompute a graph node's seal (the exact hash inputs of createNode in the graph module). */
function verifyGraphNodeHash(node: GraphNode): void {
  let recomputed: string;
  try {
    recomputed = recordHash({
      tenantId: node.tenantId,
      nodeKey: node.nodeKey,
      kind: node.kind,
      version: node.version,
      lineageParentId: node.lineageParentId,
      matterId: node.matterId,
      title: node.title,
      summary: node.summary,
      attributes: node.attributes,
      sensitivity: node.sensitivity,
      sourceRef: node.sourceRef,
    });
  } catch {
    throw new ResolutionBookError("RESOLUTION_INTEGRITY_FAILURE", `Graph node "${node.nodeKey}" (version ${node.version}) cannot be re-hashed from its stored fields; the book refuses to rely on an unverifiable record.`);
  }
  if (recomputed !== node.recordHash) {
    throw new ResolutionBookError("RESOLUTION_INTEGRITY_FAILURE", `Graph node "${node.nodeKey}" (version ${node.version}) does not verify against its stored record hash; the book refuses to rely on an unverifiable record.`);
  }
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const RESOLUTION_COLUMNS =
  "id, tenant_id AS \"tenantId\", resolution_key AS \"resolutionKey\", version, lineage_parent_id AS \"lineageParentId\", matter_id AS \"matterId\", title, decision_statement AS \"decisionStatement\", rationale, authority, state, contradiction_node_key AS \"contradictionNodeKey\", contradiction_version AS \"contradictionVersion\", contradiction_record_hash AS \"contradictionRecordHash\", proof_node_keys AS \"proofNodeKeys\", expected_outcome AS \"expectedOutcome\", approvals, dissents, operation, record_hash AS \"recordHash\", created_by AS \"createdBy\", created_at AS \"createdAt\"";

interface ResolutionRow {
  id: string;
  tenantId: string;
  resolutionKey: string;
  version: number | string;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  decisionStatement: string;
  rationale: string;
  authority: string;
  state: string;
  contradictionNodeKey: string | null;
  contradictionVersion: number | string | null;
  contradictionRecordHash: string | null;
  proofNodeKeys: string;
  expectedOutcome: string | null;
  approvals: string;
  dissents: string;
  operation: string;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

function parseJsonColumn<T>(raw: string, rowId: string, column: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ResolutionBookError("RESOLUTION_RECORD_CORRUPT", `Stored resolution ${rowId} has unparseable ${column}.`);
  }
}

function parseResolution(row: ResolutionRow): ResolutionPath {
  const proofNodeKeys = parseJsonColumn<unknown>(row.proofNodeKeys, row.id, "proof_node_keys");
  const approvals = parseJsonColumn<unknown>(row.approvals, row.id, "approvals");
  const dissents = parseJsonColumn<unknown>(row.dissents, row.id, "dissents");
  const operation = parseJsonColumn<unknown>(row.operation, row.id, "operation");
  if (!Array.isArray(proofNodeKeys) || proofNodeKeys.some((k) => typeof k !== "string")) {
    throw new ResolutionBookError("RESOLUTION_RECORD_CORRUPT", `Stored resolution ${row.id} has malformed proof_node_keys.`);
  }
  if (!Array.isArray(approvals) || !Array.isArray(dissents)) {
    throw new ResolutionBookError("RESOLUTION_RECORD_CORRUPT", `Stored resolution ${row.id} has malformed approvals/dissents.`);
  }
  if (typeof operation !== "object" || operation === null || Array.isArray(operation)) {
    throw new ResolutionBookError("RESOLUTION_RECORD_CORRUPT", `Stored resolution ${row.id} has a malformed operation.`);
  }
  return {
    schema: "aletheia.resolution-path/v1",
    id: row.id,
    tenantId: row.tenantId,
    resolutionKey: row.resolutionKey,
    version: Number(row.version),
    lineageParentId: row.lineageParentId,
    matterId: row.matterId,
    title: row.title,
    decisionStatement: row.decisionStatement,
    rationale: row.rationale,
    authority: row.authority,
    state: row.state as ResolutionState,
    contradictionNodeKey: row.contradictionNodeKey,
    contradictionVersion: row.contradictionVersion === null ? null : Number(row.contradictionVersion),
    contradictionRecordHash: row.contradictionRecordHash,
    proofNodeKeys: proofNodeKeys as string[],
    expectedOutcome: row.expectedOutcome,
    approvals: approvals as ResolutionApproval[],
    dissents: dissents as ResolutionDissent[],
    operation: operation as ResolutionOperation,
    recordHash: row.recordHash,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

async function latestRow(store: Store, tenantId: string, resolutionKey: string): Promise<ResolutionRow | undefined> {
  return store.get<ResolutionRow>(
    `SELECT ${RESOLUTION_COLUMNS} FROM resolution_paths WHERE tenant_id = ? AND resolution_key = ? ORDER BY version DESC LIMIT 1`,
    tenantId,
    resolutionKey,
  );
}

async function writeVersion(store: Store, fields: ResolutionHashFields & { createdBy: string; nowIso: string }): Promise<ResolutionPath> {
  const id = newId("rpb");
  const hash = resolutionVersionHash(fields);
  await store.run(
    "INSERT INTO resolution_paths (id, tenant_id, resolution_key, version, lineage_parent_id, matter_id, title, decision_statement, rationale, authority, state, contradiction_node_key, contradiction_version, contradiction_record_hash, proof_node_keys, expected_outcome, approvals, dissents, operation, record_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    fields.tenantId,
    fields.resolutionKey,
    fields.version,
    fields.lineageParentId,
    fields.matterId,
    fields.title,
    fields.decisionStatement,
    fields.rationale,
    fields.authority,
    fields.state,
    fields.contradictionNodeKey,
    fields.contradictionVersion,
    fields.contradictionRecordHash,
    JSON.stringify(fields.proofNodeKeys),
    fields.expectedOutcome,
    JSON.stringify(fields.approvals),
    JSON.stringify(fields.dissents),
    JSON.stringify(fields.operation),
    hash,
    fields.createdBy,
    fields.nowIso,
  );
  const row = await store.get<ResolutionRow>(`SELECT ${RESOLUTION_COLUMNS} FROM resolution_paths WHERE id = ?`, id);
  if (!row) throw new ResolutionBookError("RESOLUTION_RECORD_CORRUPT", "The resolution version was written but could not be read back.");
  return parseResolution(row);
}

/** Load the current version of a resolution and verify its seal before anything builds on it. */
async function loadCurrentVerified(store: Store, tenantId: string, resolutionKey: string): Promise<ResolutionPath> {
  requireKey(resolutionKey, "RESOLUTION_KEY_INVALID", "resolutionKey");
  const row = await latestRow(store, tenantId, resolutionKey);
  if (!row) throw new ResolutionBookError("RESOLUTION_NOT_FOUND", `No resolution "${resolutionKey}" exists in this institution.`);
  const record = parseResolution(row);
  verifyVersionHash(record);
  return record;
}

/** The fields every successor version carries forward from the current one. */
function carriedFields(current: ResolutionPath): ResolutionHashFields {
  return {
    tenantId: current.tenantId,
    resolutionKey: current.resolutionKey,
    version: current.version + 1,
    lineageParentId: current.id,
    matterId: current.matterId,
    title: current.title,
    decisionStatement: current.decisionStatement,
    rationale: current.rationale,
    authority: current.authority,
    state: current.state,
    contradictionNodeKey: current.contradictionNodeKey,
    contradictionVersion: current.contradictionVersion,
    contradictionRecordHash: current.contradictionRecordHash,
    proofNodeKeys: current.proofNodeKeys,
    expectedOutcome: current.expectedOutcome,
    approvals: current.approvals,
    dissents: current.dissents,
    operation: current.operation,
  };
}

// ---------------------------------------------------------------------------
// Opening a resolution
// ---------------------------------------------------------------------------

/**
 * Open a resolution: version 1 of a new key. When the resolution
 * answers a contradiction, the finding is bound by the version and
 * hash it stands at now, and the resolution inherits the finding's
 * matter unless one is named. Every cited proof key must resolve to
 * a proof-kind node in the same tenant, and every record relied on
 * is hash-verified before it is relied on.
 */
export async function openResolution(store: Store, rawInput: OpenResolutionInput): Promise<ResolutionPath> {
  const input = validateOpenInput(rawInput);
  const existing = await latestRow(store, input.tenantId, input.resolutionKey);
  if (existing) {
    throw new ResolutionBookError(
      "RESOLUTION_KEY_EXISTS",
      `Resolution "${input.resolutionKey}" already exists in this institution (version ${Number(existing.version)}). Opening is once per key; later change goes through the resolution's own operations, never a fresh open.`,
    );
  }

  let contradictionVersion: number | null = null;
  let contradictionRecordHash: string | null = null;
  let matterId = input.matterId;
  if (input.contradictionNodeKey !== null) {
    const finding = await getNode(store, input.tenantId, input.contradictionNodeKey);
    if (!finding) {
      throw new ResolutionBookError("RESOLUTION_CONTRADICTION_NOT_FOUND", `No graph node "${input.contradictionNodeKey}" exists in this institution; a resolution can only answer a recorded contradiction.`);
    }
    if (finding.kind !== "contradiction") {
      throw new ResolutionBookError("RESOLUTION_NOT_A_CONTRADICTION", `Node "${input.contradictionNodeKey}" is a ${finding.kind} node; a resolution's link must name a contradiction.`);
    }
    verifyGraphNodeHash(finding);
    contradictionVersion = finding.version;
    contradictionRecordHash = finding.recordHash;
    if (matterId === null) matterId = finding.matterId;
  }

  for (const key of input.proofNodeKeys) {
    const proof = await getNode(store, input.tenantId, key);
    if (!proof) {
      throw new ResolutionBookError("RESOLUTION_PROOF_UNRESOLVED", `Proof entry "${key}" does not resolve to a node in this institution; a resolution may only cite proof recorded here.`);
    }
    if (proof.kind !== "proof") {
      throw new ResolutionBookError("RESOLUTION_PROOF_NOT_PROOF", `Proof entry "${key}" is a ${proof.kind} node; a resolution's proof list may only cite proof nodes.`);
    }
    verifyGraphNodeHash(proof);
  }

  return writeVersion(store, {
    tenantId: input.tenantId,
    resolutionKey: input.resolutionKey,
    version: 1,
    lineageParentId: null,
    matterId,
    title: input.title,
    decisionStatement: input.decisionStatement,
    rationale: input.rationale,
    authority: input.authority,
    state: "open",
    contradictionNodeKey: input.contradictionNodeKey,
    contradictionVersion,
    contradictionRecordHash,
    proofNodeKeys: input.proofNodeKeys,
    expectedOutcome: input.expectedOutcome,
    approvals: [],
    dissents: [],
    operation: { kind: "opened", note: null, decidedBy: input.createdBy, decidedAt: input.nowIso },
    createdBy: input.createdBy,
    nowIso: input.nowIso,
  });
}

// ---------------------------------------------------------------------------
// Operations on an open resolution (each writes the next version)
// ---------------------------------------------------------------------------

export async function recordResolutionApproval(
  store: Store,
  input: { tenantId: string; resolutionKey: string; role: string; decidedBy: string; nowIso: string },
): Promise<ResolutionPath> {
  const role = requireText(input.role, "RESOLUTION_ROLE_REQUIRED", "role", MAX_ROLE);
  const current = await loadCurrentVerified(store, input.tenantId, input.resolutionKey);
  assertResolutionTransition(current.state, "approve");
  const fields = carriedFields(current);
  fields.approvals = [...current.approvals, { recordedBy: input.decidedBy, role, recordedAt: input.nowIso }];
  fields.operation = { kind: "approval", note: null, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

export async function recordResolutionDissent(
  store: Store,
  input: { tenantId: string; resolutionKey: string; statement: string; role?: string | null; answersIndex?: number | null; decidedBy: string; nowIso: string },
): Promise<ResolutionPath> {
  const statement = requireText(input.statement, "RESOLUTION_STATEMENT_REQUIRED", "statement", MAX_STATEMENT, MIN_RATIONALE);
  const role = optionalText(input.role, "RESOLUTION_ROLE_INVALID", "role", MAX_ROLE);
  const current = await loadCurrentVerified(store, input.tenantId, input.resolutionKey);
  assertResolutionTransition(current.state, "dissent");
  const fields = carriedFields(current);
  fields.dissents = appendDissentEntry(current.dissents, {
    statement,
    recordedBy: input.decidedBy,
    role,
    recordedAt: input.nowIso,
    answersIndex: input.answersIndex ?? null,
  });
  fields.operation = { kind: "dissent", note: null, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

export interface ResolutionAmendment {
  title?: string;
  decisionStatement?: string;
  rationale?: string;
  expectedOutcome?: string | null;
}

/**
 * Correct an open resolution by supersession: the supplied fields
 * replace the current ones in a new version; the binding, the proof
 * keys, and the full approval/dissent history carry forward
 * untouched. The amendment's own rationale is recorded in the
 * version's operation note.
 */
export async function amendResolution(
  store: Store,
  input: { tenantId: string; resolutionKey: string; changes: ResolutionAmendment; note: string; decidedBy: string; nowIso: string },
): Promise<ResolutionPath> {
  const note = requireText(input.note, "RESOLUTION_NOTE_REQUIRED", "note", MAX_RATIONALE, MIN_RATIONALE);
  const changes = input.changes ?? {};
  const hasChange =
    changes.title !== undefined || changes.decisionStatement !== undefined || changes.rationale !== undefined || changes.expectedOutcome !== undefined;
  if (!hasChange) {
    throw new ResolutionBookError("RESOLUTION_AMENDMENT_EMPTY", "An amendment must change at least one of: title, decisionStatement, rationale, expectedOutcome.");
  }
  const current = await loadCurrentVerified(store, input.tenantId, input.resolutionKey);
  assertResolutionTransition(current.state, "amend");
  const fields = carriedFields(current);
  if (changes.title !== undefined) fields.title = requireText(changes.title, "RESOLUTION_TITLE_REQUIRED", "title", MAX_TITLE);
  if (changes.decisionStatement !== undefined) {
    fields.decisionStatement = requireText(changes.decisionStatement, "RESOLUTION_DECISION_REQUIRED", "decisionStatement", MAX_STATEMENT);
  }
  if (changes.rationale !== undefined) fields.rationale = requireText(changes.rationale, "RESOLUTION_RATIONALE_REQUIRED", "rationale", MAX_RATIONALE, MIN_RATIONALE);
  if (changes.expectedOutcome !== undefined) {
    fields.expectedOutcome = optionalText(changes.expectedOutcome, "RESOLUTION_EXPECTED_OUTCOME_INVALID", "expectedOutcome", MAX_STATEMENT);
  }
  fields.operation = { kind: "amended", note, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

/**
 * Close an open resolution, recording the outcome and its rationale.
 * When the resolution answers an AOCA finding that still stands open,
 * the finding is disposed first — through Slice 2's disposition
 * flow, with a rationale naming this resolution — so the finding's
 * new version and this closure version are two records of one
 * decision. A finding already disposed by a person is left exactly
 * as it stands (the closure records `already_disposed`); a linked
 * contradiction that is not an AOCA detection is not this flow's to
 * dispose (`not_applicable`). If the finding does not verify, the
 * closure refuses and nothing is written on either side.
 */
export async function closeResolution(
  store: Store,
  input: { tenantId: string; resolutionKey: string; outcome: string; rationale: string; decidedBy: string; nowIso: string },
): Promise<ResolutionPath> {
  if (!(RESOLUTION_CLOSE_OUTCOMES as readonly string[]).includes(input.outcome)) {
    throw new ResolutionBookError("RESOLUTION_OUTCOME_INVALID", `Closure outcome must be one of: ${RESOLUTION_CLOSE_OUTCOMES.join(", ")}.`);
  }
  const note = requireText(input.rationale, "RESOLUTION_RATIONALE_REQUIRED", "rationale", MAX_RATIONALE, MIN_RATIONALE);
  const current = await loadCurrentVerified(store, input.tenantId, input.resolutionKey);
  assertResolutionTransition(current.state, "close");

  let findingVersionAtClose: number | null = null;
  let findingRecordHashAtClose: string | null = null;
  let findingDisposition: ResolutionOperation["findingDisposition"] = "not_applicable";
  if (current.contradictionNodeKey !== null) {
    const finding = await getNode(store, input.tenantId, current.contradictionNodeKey);
    if (!finding) {
      throw new ResolutionBookError("RESOLUTION_CONTRADICTION_NOT_FOUND", `The linked contradiction "${current.contradictionNodeKey}" no longer resolves in this institution; the closure cannot be recorded against a finding that is not there.`);
    }
    verifyGraphNodeHash(finding);
    findingVersionAtClose = finding.version;
    findingRecordHashAtClose = finding.recordHash;
    if (finding.attributes["detection"] === "aoca") {
      if (finding.attributes["status"] === "open") {
        try {
          await disposeGraphContradiction(store, {
            tenantId: input.tenantId,
            nodeKey: finding.nodeKey,
            disposition: "resolved",
            rationale: `Resolved through Resolution Book record "${current.resolutionKey}" (closure of version ${current.version}): ${note}`,
            decidedBy: input.decidedBy,
            nowIso: input.nowIso,
          });
          findingDisposition = "disposed";
        } catch (error) {
          if (error instanceof AocaError && error.code === "AOCA_ALREADY_DISPOSED") {
            findingDisposition = "already_disposed";
          } else if (error instanceof AocaError && error.code === "AOCA_INTEGRITY_FAILURE") {
            throw new ResolutionBookError("RESOLUTION_INTEGRITY_FAILURE", "The linked finding does not verify against its stored record hash; the closure refuses and nothing was written on either side.");
          } else {
            throw error;
          }
        }
      } else {
        findingDisposition = "already_disposed";
      }
    }
  }

  const fields = carriedFields(current);
  fields.state = input.outcome as ResolutionState;
  fields.operation = {
    kind: "closed",
    note,
    decidedBy: input.decidedBy,
    decidedAt: input.nowIso,
    outcome: input.outcome,
    findingVersionAtClose,
    findingRecordHashAtClose,
    findingDisposition,
  };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

/**
 * Withdraw an open resolution, with the reason recorded (RFC-001's
 * open question, answered yes for this record layer: a withdrawal
 * without a stated reason is not recorded). A linked finding is NOT
 * disposed by a withdrawal — the decision was retracted, not taken.
 */
export async function withdrawResolution(
  store: Store,
  input: { tenantId: string; resolutionKey: string; rationale: string; decidedBy: string; nowIso: string },
): Promise<ResolutionPath> {
  const note = requireText(input.rationale, "RESOLUTION_RATIONALE_REQUIRED", "rationale", MAX_RATIONALE, MIN_RATIONALE);
  const current = await loadCurrentVerified(store, input.tenantId, input.resolutionKey);
  assertResolutionTransition(current.state, "withdraw");
  const fields = carriedFields(current);
  fields.state = "withdrawn";
  fields.operation = { kind: "withdrawn", note, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The latest version of a resolution, or null when the tenant holds no such key. */
export async function getResolution(store: Store, tenantId: string, resolutionKey: string): Promise<ResolutionPath | null> {
  const row = await latestRow(store, tenantId, resolutionKey);
  return row ? parseResolution(row) : null;
}

/** Every recorded version of a resolution, oldest first — the full lineage. */
export async function listResolutionVersions(store: Store, tenantId: string, resolutionKey: string): Promise<ResolutionPath[]> {
  const rows = await store.all<ResolutionRow>(
    `SELECT ${RESOLUTION_COLUMNS} FROM resolution_paths WHERE tenant_id = ? AND resolution_key = ? ORDER BY version`,
    tenantId,
    resolutionKey,
  );
  return rows.map(parseResolution);
}

/** Latest version of every resolution in the tenant, optionally filtered by state, matter, or linked contradiction. */
export async function listResolutions(
  store: Store,
  tenantId: string,
  filters: { state?: string; matterId?: string; contradictionNodeKey?: string } = {},
): Promise<ResolutionPath[]> {
  if (filters.state !== undefined && !(RESOLUTION_STATES as readonly string[]).includes(filters.state)) {
    throw new ResolutionBookError("RESOLUTION_STATE_INVALID", `state must be one of: ${RESOLUTION_STATES.join(", ")}.`);
  }
  let sql = `SELECT ${RESOLUTION_COLUMNS} FROM resolution_paths AS r WHERE r.tenant_id = ? AND r.version = (SELECT MAX(version) FROM resolution_paths WHERE tenant_id = r.tenant_id AND resolution_key = r.resolution_key)`;
  const params: string[] = [tenantId];
  if (filters.state !== undefined) {
    sql += " AND r.state = ?";
    params.push(filters.state);
  }
  if (filters.matterId !== undefined) {
    sql += " AND r.matter_id = ?";
    params.push(filters.matterId);
  }
  if (filters.contradictionNodeKey !== undefined) {
    sql += " AND r.contradiction_node_key = ?";
    params.push(filters.contradictionNodeKey);
  }
  sql += " ORDER BY r.resolution_key";
  const rows = await store.all<ResolutionRow>(sql, ...params);
  return rows.map(parseResolution);
}
