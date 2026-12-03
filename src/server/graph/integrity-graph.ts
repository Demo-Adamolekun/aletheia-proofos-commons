// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Clause Integrity Graph (RFC-014) — the graph store. One shared map for
// cases, clauses, people, rules and proof: nineteen node types sharing one
// envelope, relationships stored as first-class edge objects that must list
// the Proof Packets behind them, changes saved as new versions rather than
// edits, and private fields labelled and redacted before any model sees
// them.
//
// The graph is a derived, rebuildable store over the signed record, not a
// second source of truth, and it authorises nothing: creating a node or an
// edge records a claim about state; only the release gate changes
// releasable state, and lifecycle transitions occur only through the
// packets that record them. This module writes only to its own tables.
//
// Packet-binding rule (RFC-014), enforced here at write time: every edge
// must cite at least one Proof Packet ID, and every cited ID must resolve
// to a proof_packet node in the same tenant. An unbacked relationship is
// refused, never flagged after the fact.

import type { Store, TxStore } from "../db/store.js";
import { newId } from "../util.js";

export class IntegrityGraphError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "IntegrityGraphError";
    this.code = code;
  }
}

function refuse(code: string, message: string): never {
  throw new IntegrityGraphError(code, message);
}

/** The nineteen node types of RFC-014's taxonomy — a closed set. */
export const GRAPH_NODE_TYPES = [
  "case",
  "clause",
  "actor",
  "role",
  "department",
  "policy_document",
  "behavior_event",
  "resolution_path",
  "witness",
  "approval",
  "proof_packet",
  "metric_snapshot",
  "shadow_flag",
  "risk_entropy_bucket",
  "narrative_element",
  "ritual",
  "system_connector",
  "integration_health",
  "console_card",
] as const;
export type GraphNodeType = (typeof GRAPH_NODE_TYPES)[number];

/** The named edge taxonomy of RFC-014 — a closed set. */
export const GRAPH_EDGE_TYPES = [
  "case_has_clause",
  "case_has_event",
  "case_has_path",
  "case_has_packet",
  "clause_refines_clause",
  "clause_conflicts_clause",
  "clause_supersedes_clause",
  "clause_applies_to_case",
  "actor_belongs_department",
  "actor_has_role",
  "actor_witnessed_packet",
  "actor_approved_path",
  "path_selected_for_case",
  "path_executes_against_clause",
  "event_caused_flag",
  "packet_updates_metrics",
  "packet_confirms_action",
  "packet_links_document",
  "narrative_embeds_ritual",
  "ritual_applies_department",
  "connector_feeds_event",
  "health_reports_connector",
] as const;
export type GraphEdgeType = (typeof GRAPH_EDGE_TYPES)[number];

/** Field sensitivity levels, weakest to strongest (RFC-014). */
export const SENSITIVITY_LEVELS = ["public", "internal", "confidential", "restricted"] as const;
export type SensitivityLevel = (typeof SENSITIVITY_LEVELS)[number];

export const REDACTION_MARKER = "[redacted]";

export interface GraphNodeRecord {
  tenantId: string;
  nodeId: string;
  versionId: number;
  nodeType: GraphNodeType;
  lineageParent: string | null;
  sensitivity: SensitivityLevel;
  tags: string[];
  fields: Record<string, unknown>;
  fieldSensitivity: Partial<Record<string, SensitivityLevel>>;
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface GraphEdgeRecord {
  tenantId: string;
  edgeId: string;
  fromId: string;
  toId: string;
  edgeType: GraphEdgeType;
  evidence: string[];
  confidence: number | null;
  inferred: boolean;
  recordedBy: string;
  createdAt: string;
}

interface NodeRow {
  tenantId: string;
  nodeId: string;
  versionId: number;
  nodeType: string;
  lineageParent: string | null;
  sensitivity: string;
  tagsJson: string;
  fieldsJson: string;
  fieldSensitivityJson: string;
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
}

interface EdgeRow {
  tenantId: string;
  edgeId: string;
  fromId: string;
  toId: string;
  edgeType: string;
  evidenceJson: string;
  confidence: number | null;
  inferred: number;
  recordedBy: string;
  createdAt: string;
}

const NODE_COLUMNS =
  "tenant_id AS tenantId, node_id AS nodeId, version_id AS versionId, node_type AS nodeType, lineage_parent AS lineageParent, sensitivity, tags_json AS tagsJson, fields_json AS fieldsJson, field_sensitivity_json AS fieldSensitivityJson, recorded_by AS recordedBy, created_at AS createdAt, updated_at AS updatedAt";
const EDGE_COLUMNS =
  "tenant_id AS tenantId, edge_id AS edgeId, from_id AS fromId, to_id AS toId, edge_type AS edgeType, evidence_json AS evidenceJson, confidence, inferred, recorded_by AS recordedBy, created_at AS createdAt";

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toNode(row: NodeRow): GraphNodeRecord {
  return {
    tenantId: row.tenantId,
    nodeId: row.nodeId,
    versionId: Number(row.versionId),
    nodeType: row.nodeType as GraphNodeType,
    lineageParent: row.lineageParent,
    sensitivity: row.sensitivity as SensitivityLevel,
    tags: parseJson<string[]>(row.tagsJson, []),
    fields: parseJson<Record<string, unknown>>(row.fieldsJson, {}),
    fieldSensitivity: parseJson<Partial<Record<string, SensitivityLevel>>>(row.fieldSensitivityJson, {}),
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toEdge(row: EdgeRow): GraphEdgeRecord {
  return {
    tenantId: row.tenantId,
    edgeId: row.edgeId,
    fromId: row.fromId,
    toId: row.toId,
    edgeType: row.edgeType as GraphEdgeType,
    evidence: parseJson<string[]>(row.evidenceJson, []),
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    inferred: Number(row.inferred) === 1,
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Chain resolution — pure functions over node rows. A node's versions form a
// chain through lineage_parent (which names the prior version's node_id).
// Resolution is deterministic: latest is the greatest version by
// (version_id, created_at, node_id); a time-bound read is the greatest
// version created at or before the bound. Two readers given the same rows
// resolve the same version.
// ---------------------------------------------------------------------------

function compareVersions(a: GraphNodeRecord, b: GraphNodeRecord): number {
  if (a.versionId !== b.versionId) return a.versionId - b.versionId;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0;
}

/** Every version in the lineage chain that contains `nodeId`, oldest first. */
export function chainOf(nodes: readonly GraphNodeRecord[], nodeId: string): GraphNodeRecord[] {
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const start = byId.get(nodeId);
  if (!start) return [];
  let root = start;
  const seen = new Set<string>([root.nodeId]);
  while (root.lineageParent && byId.has(root.lineageParent) && !seen.has(root.lineageParent)) {
    root = byId.get(root.lineageParent)!;
    seen.add(root.nodeId);
  }
  const children = new Map<string, GraphNodeRecord[]>();
  for (const n of nodes) {
    if (n.lineageParent) {
      const list = children.get(n.lineageParent) ?? [];
      list.push(n);
      children.set(n.lineageParent, list);
    }
  }
  const chain: GraphNodeRecord[] = [];
  const queue: GraphNodeRecord[] = [root];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (visited.has(next.nodeId)) continue;
    visited.add(next.nodeId);
    chain.push(next);
    for (const child of children.get(next.nodeId) ?? []) queue.push(child);
  }
  return chain.sort(compareVersions);
}

/** The latest version in the chain containing `nodeId`, or null. */
export function resolveLatest(nodes: readonly GraphNodeRecord[], nodeId: string): GraphNodeRecord | null {
  const chain = chainOf(nodes, nodeId);
  return chain.length > 0 ? chain[chain.length - 1]! : null;
}

/** The version current at `at` in the chain containing `nodeId`, or null. */
export function resolveAt(nodes: readonly GraphNodeRecord[], nodeId: string, at: string): GraphNodeRecord | null {
  const chain = chainOf(nodes, nodeId).filter((n) => n.createdAt <= at);
  return chain.length > 0 ? chain[chain.length - 1]! : null;
}

/** Group rows into chains and return the latest version of each chain. */
export function latestPerChain(nodes: readonly GraphNodeRecord[]): GraphNodeRecord[] {
  const assigned = new Set<string>();
  const latest: GraphNodeRecord[] = [];
  for (const node of nodes) {
    if (assigned.has(node.nodeId)) continue;
    const chain = chainOf(nodes, node.nodeId);
    for (const member of chain) assigned.add(member.nodeId);
    if (chain.length > 0) latest.push(chain[chain.length - 1]!);
  }
  return latest.sort(compareVersions);
}

// ---------------------------------------------------------------------------
// Redaction — pure. A field's effective label is the stricter of the node's
// ceiling and the field's own label; fields whose effective label is
// confidential or restricted are redacted before any model sees them.
// ---------------------------------------------------------------------------

export function stricterSensitivity(a: SensitivityLevel, b: SensitivityLevel): SensitivityLevel {
  return SENSITIVITY_LEVELS.indexOf(a) >= SENSITIVITY_LEVELS.indexOf(b) ? a : b;
}

export function redactNodeFields(node: Pick<GraphNodeRecord, "fields" | "fieldSensitivity" | "sensitivity">): {
  fields: Record<string, unknown>;
  redactedFields: string[];
} {
  const fields: Record<string, unknown> = {};
  const redactedFields: string[] = [];
  for (const [key, value] of Object.entries(node.fields)) {
    const effective = stricterSensitivity(node.sensitivity, node.fieldSensitivity[key] ?? node.sensitivity);
    if (effective === "confidential" || effective === "restricted") {
      fields[key] = REDACTION_MARKER;
      redactedFields.push(key);
    } else {
      fields[key] = value;
    }
  }
  return { fields, redactedFields: redactedFields.sort() };
}

// ---------------------------------------------------------------------------
// Store operations.
// ---------------------------------------------------------------------------

type Db = Store | TxStore;

async function allNodes(db: Db, tenantId: string): Promise<GraphNodeRecord[]> {
  const rows = await db.all<NodeRow>(`SELECT ${NODE_COLUMNS} FROM graph_nodes WHERE tenant_id = ?`, tenantId);
  return rows.map(toNode);
}

/** Every node version recorded for a tenant (shared with RFC-055's
 *  impact walk, which resolves chains over the same rows). */
export async function loadGraphNodes(db: Db, tenantId: string): Promise<GraphNodeRecord[]> {
  return allNodes(db, tenantId);
}

/** Every edge recorded for a tenant. */
export async function loadGraphEdges(db: Db, tenantId: string): Promise<GraphEdgeRecord[]> {
  const rows = await db.all<EdgeRow>(`SELECT ${EDGE_COLUMNS} FROM graph_edges WHERE tenant_id = ? ORDER BY created_at, edge_id`, tenantId);
  return rows.map(toEdge);
}

function assertSensitivity(value: string, what: string): SensitivityLevel {
  if (!(SENSITIVITY_LEVELS as readonly string[]).includes(value)) {
    refuse("GRAPH_SENSITIVITY_UNKNOWN", `${what} has an unknown sensitivity level: ${value}. Levels are ${SENSITIVITY_LEVELS.join(", ")}.`);
  }
  return value as SensitivityLevel;
}

export interface CreateGraphNodeInput {
  tenantId: string;
  nodeId: string;
  nodeType: string;
  versionId?: number;
  lineageParent?: string | null;
  sensitivity?: string;
  tags?: string[];
  fields?: Record<string, unknown>;
  fieldSensitivity?: Record<string, string>;
  recordedBy: string;
  nowIso: string;
}

export async function createGraphNode(db: Db, input: CreateGraphNodeInput): Promise<GraphNodeRecord> {
  if (!(GRAPH_NODE_TYPES as readonly string[]).includes(input.nodeType)) {
    refuse("GRAPH_NODE_TYPE_UNKNOWN", `Unknown graph node type: ${input.nodeType}. The taxonomy is a closed set of ${GRAPH_NODE_TYPES.length} types.`);
  }
  const sensitivity = assertSensitivity(input.sensitivity ?? "internal", "Node");
  const fieldSensitivity: Partial<Record<string, SensitivityLevel>> = {};
  for (const [key, value] of Object.entries(input.fieldSensitivity ?? {})) {
    fieldSensitivity[key] = assertSensitivity(value, `Field ${key}`);
  }
  const nodes = await allNodes(db, input.tenantId);
  if (nodes.some((n) => n.nodeId === input.nodeId)) {
    refuse("GRAPH_NODE_EXISTS", `A graph node with id ${input.nodeId} already exists in this tenant; a change is a new version with its own id, never an edit.`);
  }
  const lineageParent = input.lineageParent ?? null;
  let versionId: number;
  if (lineageParent === null) {
    versionId = input.versionId ?? 1;
    if (versionId !== 1) refuse("GRAPH_VERSION_CONFLICT", "A node with no lineage parent is the first version of its chain; its version_id must be 1.");
  } else {
    const parent = nodes.find((n) => n.nodeId === lineageParent);
    if (!parent) {
      refuse("GRAPH_LINEAGE_PARENT_MISSING", `The lineage parent ${lineageParent} does not exist in this tenant; a superseding version must point at a real prior version in the same tenant.`);
    }
    versionId = input.versionId ?? parent.versionId + 1;
    if (versionId <= parent.versionId) {
      refuse("GRAPH_VERSION_CONFLICT", `A superseding version's version_id (${versionId}) must be strictly greater than its parent's (${parent.versionId}).`);
    }
  }
  const record: GraphNodeRecord = {
    tenantId: input.tenantId,
    nodeId: input.nodeId,
    versionId,
    nodeType: input.nodeType as GraphNodeType,
    lineageParent,
    sensitivity,
    tags: input.tags ?? [],
    fields: input.fields ?? {},
    fieldSensitivity,
    recordedBy: input.recordedBy,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };
  await db.run(
    "INSERT INTO graph_nodes (tenant_id, node_id, version_id, node_type, lineage_parent, sensitivity, tags_json, fields_json, field_sensitivity_json, recorded_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    record.tenantId,
    record.nodeId,
    record.versionId,
    record.nodeType,
    record.lineageParent,
    record.sensitivity,
    JSON.stringify(record.tags),
    JSON.stringify(record.fields),
    JSON.stringify(record.fieldSensitivity),
    record.recordedBy,
    record.createdAt,
    record.updatedAt,
  );
  return record;
}

export async function getGraphNode(db: Db, tenantId: string, nodeId: string): Promise<GraphNodeRecord | null> {
  return resolveLatest(await allNodes(db, tenantId), nodeId);
}

export async function getGraphNodeAt(db: Db, tenantId: string, nodeId: string, at: string): Promise<GraphNodeRecord | null> {
  return resolveAt(await allNodes(db, tenantId), nodeId, at);
}

export async function listGraphNodeVersions(db: Db, tenantId: string, nodeId: string): Promise<GraphNodeRecord[]> {
  return chainOf(await allNodes(db, tenantId), nodeId);
}

export async function listGraphNodes(db: Db, tenantId: string, nodeType?: string): Promise<GraphNodeRecord[]> {
  const latest = latestPerChain(await allNodes(db, tenantId));
  return nodeType ? latest.filter((n) => n.nodeType === nodeType) : latest;
}

export interface CreateGraphEdgeInput {
  tenantId: string;
  edgeId?: string;
  fromId: string;
  toId: string;
  edgeType: string;
  evidence: string[];
  confidence?: number | null;
  inferred?: boolean;
  recordedBy: string;
  nowIso: string;
}

export async function createGraphEdge(db: Db, input: CreateGraphEdgeInput): Promise<GraphEdgeRecord> {
  if (!(GRAPH_EDGE_TYPES as readonly string[]).includes(input.edgeType)) {
    refuse("GRAPH_EDGE_TYPE_UNKNOWN", `Unknown graph edge type: ${input.edgeType}. Relationships use the named taxonomy only.`);
  }
  const nodes = await allNodes(db, input.tenantId);
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  if (!byId.has(input.fromId)) refuse("GRAPH_NODE_NOT_FOUND", `The edge's source node ${input.fromId} does not exist in this tenant.`);
  if (!byId.has(input.toId)) refuse("GRAPH_NODE_NOT_FOUND", `The edge's target node ${input.toId} does not exist in this tenant.`);
  // Packet-binding rule: an edge must cite at least one Proof Packet, and
  // every cited packet must resolve inside the same tenant.
  if (!Array.isArray(input.evidence) || input.evidence.length === 0) {
    refuse("GRAPH_EVIDENCE_REQUIRED", "An edge must cite at least one Proof Packet in its evidence list; a relationship with no packet behind it cannot be recorded.");
  }
  for (const packetId of input.evidence) {
    const packet = byId.get(packetId);
    if (!packet || packet.nodeType !== "proof_packet") {
      refuse("GRAPH_EVIDENCE_UNRESOLVED", `The cited evidence ${packetId} does not resolve to a Proof Packet node in this tenant.`);
    }
  }
  const inferred = input.inferred ?? false;
  const confidence = input.confidence ?? null;
  if (inferred && confidence === null) {
    refuse("GRAPH_CONFIDENCE_REQUIRED", "An inferred edge must carry a confidence value; inferred relationships are never presented as unattributed fact.");
  }
  if (confidence !== null && (typeof confidence !== "number" || Number.isNaN(confidence) || confidence < 0 || confidence > 1)) {
    refuse("GRAPH_CONFIDENCE_INVALID", "Confidence must be a number between 0 and 1.");
  }
  const record: GraphEdgeRecord = {
    tenantId: input.tenantId,
    edgeId: input.edgeId ?? newId("edge"),
    fromId: input.fromId,
    toId: input.toId,
    edgeType: input.edgeType as GraphEdgeType,
    evidence: [...input.evidence],
    confidence,
    inferred,
    recordedBy: input.recordedBy,
    createdAt: input.nowIso,
  };
  await db.run(
    "INSERT INTO graph_edges (tenant_id, edge_id, from_id, to_id, edge_type, evidence_json, confidence, inferred, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    record.tenantId,
    record.edgeId,
    record.fromId,
    record.toId,
    record.edgeType,
    JSON.stringify(record.evidence),
    record.confidence,
    record.inferred ? 1 : 0,
    record.recordedBy,
    record.createdAt,
  );
  return record;
}

export async function listGraphEdgesForNode(db: Db, tenantId: string, nodeId: string, edgeType?: string): Promise<GraphEdgeRecord[]> {
  const chain = chainOf(await allNodes(db, tenantId), nodeId);
  if (chain.length === 0) return [];
  const ids = new Set(chain.map((n) => n.nodeId));
  const rows = await db.all<EdgeRow>(`SELECT ${EDGE_COLUMNS} FROM graph_edges WHERE tenant_id = ? ORDER BY created_at, edge_id`, tenantId);
  return rows.map(toEdge).filter((e) => (ids.has(e.fromId) || ids.has(e.toId)) && (!edgeType || e.edgeType === edgeType));
}

export async function listGraphEdges(db: Db, tenantId: string): Promise<GraphEdgeRecord[]> {
  return loadGraphEdges(db, tenantId);
}

/** The tenant's graph version: node versions plus edges. Deterministic and
 *  monotonically increasing with every recorded write; RFC-055 simulations
 *  cite it to prove they ran against current state. */
export async function getGraphVersion(db: Db, tenantId: string): Promise<number> {
  const nodes = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM graph_nodes WHERE tenant_id = ?", tenantId);
  const edges = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM graph_edges WHERE tenant_id = ?", tenantId);
  return Number(nodes?.n ?? 0) + Number(edges?.n ?? 0);
}

export interface ModelViewResult {
  node: GraphNodeRecord;
  redactedFields: string[];
  receiptId: string;
}

/** A model-context read of a node's latest version: confidential and
 *  restricted fields are redacted, and the redaction leaves a receipt. */
export async function getGraphNodeModelView(
  db: Db,
  input: { tenantId: string; nodeId: string; purpose: string; recordedBy: string; nowIso: string },
): Promise<ModelViewResult | null> {
  const node = await getGraphNode(db, input.tenantId, input.nodeId);
  if (!node) return null;
  const { fields, redactedFields } = redactNodeFields(node);
  const receiptId = newId("rcpt");
  await db.run(
    "INSERT INTO graph_redaction_receipts (id, tenant_id, node_id, version_id, fields_json, purpose, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    receiptId,
    input.tenantId,
    node.nodeId,
    node.versionId,
    JSON.stringify(redactedFields),
    input.purpose,
    input.recordedBy,
    input.nowIso,
  );
  return { node: { ...node, fields }, redactedFields, receiptId };
}
