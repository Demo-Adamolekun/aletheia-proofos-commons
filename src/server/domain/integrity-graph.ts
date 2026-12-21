// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Integrity Graph record layer (RFC-014, Slice 1 of the compliance-engine
// build directed 2026-12-15).
//
// One shared map for institutional state: typed nodes — organization,
// department, actor, role, regulation, policy, control, evidence,
// contradiction, hypothesis, decision, approval, execution, outcome,
// proof — and the links between them kept as records that must list
// their proof. RFC-014 supplies the model rules this module enforces:
//
//   - Versioning by supersession. A change to a node is a new version
//     row whose lineage_parent_id points at the version it replaces.
//     In-place edits are prohibited in this module and in the database
//     (migrations 028 / pg 035 install append-only triggers).
//   - Edges are first-class records, never bare foreign keys. An edge's
//     evidence list must be non-empty, and every entry must resolve to a
//     proof-kind node in the same tenant (the packet-binding rule): a
//     state change with no proof behind it is not representable.
//   - Tenant is part of primary identity. No read or write crosses
//     tenants; there is no tenant-less path through this module.
//   - Historical reconstruction. Reads default to the latest version;
//     a time bound returns the version in effect at that moment, and a
//     trace walks the recorded links between nodes.
//
// The graph records claims about what happened; it authorises nothing
// by itself. The release gate does not read these tables in this slice,
// and nothing here computes a score over the graph.
//
// The contradiction projection reuses the existing substrate
// (domain/contradictions.ts): a sealed contradiction record is mirrored
// into a contradiction node carrying the record's own hash. The mirror
// is verified against the stored hash before it is written — a record
// that does not verify is refused, never projected on trust.

import type { Store } from "../db/store.js";
import { openRecord, recordHash } from "../crypto/hash.js";
import { newId } from "../util.js";

// ---------------------------------------------------------------------------
// Closed vocabularies
// ---------------------------------------------------------------------------

export const NODE_KINDS = [
  "organization",
  "department",
  "actor",
  "role",
  "regulation",
  "policy",
  "control",
  "evidence",
  "contradiction",
  "hypothesis",
  "decision",
  "approval",
  "execution",
  "outcome",
  "proof",
] as const;
export type GraphNodeKind = (typeof NODE_KINDS)[number];

export const EDGE_TYPES = [
  "part_of",
  "governs",
  "implements",
  "assigned_to",
  "evidences",
  "supports",
  "contradicts",
  "cites",
  "derived_from",
  "decided_by",
  "approved_by",
  "executed_by",
  "resulted_in",
  "verified_by",
  "supersedes",
  "records",
] as const;
export type GraphEdgeType = (typeof EDGE_TYPES)[number];

export const SENSITIVITIES = ["public", "internal", "confidential", "restricted"] as const;
export type GraphSensitivity = (typeof SENSITIVITIES)[number];

/**
 * Kind-pair rules for the edge types whose meaning fixes an endpoint.
 * Types not listed here accept any endpoint kinds in this slice (record
 * layer); detection rules layered on the graph belong to later slices.
 */
export const EDGE_KIND_RULES: Readonly<Partial<Record<GraphEdgeType, { from?: readonly GraphNodeKind[]; to?: readonly GraphNodeKind[] }>>> = Object.freeze({
  approved_by: { to: ["actor", "role"] },
  executed_by: { to: ["actor", "role"] },
  verified_by: { to: ["proof"] },
  resulted_in: { to: ["outcome"] },
  part_of: { from: ["department", "actor"], to: ["organization", "department"] },
});

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

export interface GraphNode {
  schema: "aletheia.integrity-graph-node/v1";
  id: string;
  tenantId: string;
  nodeKey: string;
  kind: GraphNodeKind;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  summary: string | null;
  attributes: Record<string, unknown>;
  sensitivity: GraphSensitivity;
  sourceRef: string | null;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

export interface GraphEdge {
  schema: "aletheia.integrity-graph-edge/v1";
  id: string;
  tenantId: string;
  edgeType: GraphEdgeType;
  fromNodeKey: string;
  fromVersion: number;
  toNodeKey: string;
  toVersion: number;
  evidence: string[];
  inferred: boolean;
  confidence: number | null;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

export interface GraphTrace {
  rootNodeKey: string;
  tenantId: string;
  /** The reconstruction bound the node versions were read at; null means latest. */
  at: string | null;
  depth: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export class IntegrityGraphError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "IntegrityGraphError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Validation (pure — the same checks run for every writer)
// ---------------------------------------------------------------------------

const NODE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:._-]*$/;
const MAX_NODE_KEY = 200;
const MAX_TITLE = 300;
const MAX_SUMMARY = 5000;
const MAX_ATTRIBUTES_CHARS = 20000;
const MAX_EVIDENCE_PER_EDGE = 50;

function requireText(value: unknown, code: string, field: string, max: number): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length === 0) throw new IntegrityGraphError(code, `${field} is required.`);
  if (text.length > max) throw new IntegrityGraphError(code, `${field} exceeds ${max} characters.`);
  return text;
}

function optionalText(value: unknown, code: string, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  return requireText(value, code, field, max);
}

export interface CreateNodeInput {
  tenantId: string;
  nodeKey: string;
  kind: string;
  matterId?: string | null;
  title: string;
  summary?: string | null;
  attributes?: Record<string, unknown>;
  sensitivity?: string;
  sourceRef?: string | null;
  createdBy: string;
  nowIso: string;
}

export interface ValidatedNodeInput {
  tenantId: string;
  nodeKey: string;
  kind: GraphNodeKind;
  matterId: string | null;
  title: string;
  summary: string | null;
  attributes: Record<string, unknown>;
  sensitivity: GraphSensitivity;
  sourceRef: string | null;
  createdBy: string;
  nowIso: string;
}

export function validateNodeInput(input: CreateNodeInput): ValidatedNodeInput {
  if (typeof input.nodeKey !== "string" || !NODE_KEY_PATTERN.test(input.nodeKey) || input.nodeKey.length > MAX_NODE_KEY) {
    throw new IntegrityGraphError("GRAPH_NODE_KEY_INVALID", `nodeKey must be at most ${MAX_NODE_KEY} characters of letters, digits and :._- and must not start with a separator.`);
  }
  if (!(NODE_KINDS as readonly string[]).includes(input.kind)) {
    throw new IntegrityGraphError("GRAPH_NODE_KIND_INVALID", `kind must be one of: ${NODE_KINDS.join(", ")}.`);
  }
  const sensitivity = input.sensitivity ?? "internal";
  if (!(SENSITIVITIES as readonly string[]).includes(sensitivity)) {
    throw new IntegrityGraphError("GRAPH_SENSITIVITY_INVALID", `sensitivity must be one of: ${SENSITIVITIES.join(", ")}.`);
  }
  const attributes = input.attributes ?? {};
  if (typeof attributes !== "object" || attributes === null || Array.isArray(attributes)) {
    throw new IntegrityGraphError("GRAPH_ATTRIBUTES_INVALID", "attributes must be a JSON object.");
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(attributes);
  } catch {
    throw new IntegrityGraphError("GRAPH_ATTRIBUTES_INVALID", "attributes must be JSON-serializable.");
  }
  if (serialized.length > MAX_ATTRIBUTES_CHARS) {
    throw new IntegrityGraphError("GRAPH_ATTRIBUTES_TOO_LARGE", `attributes exceed ${MAX_ATTRIBUTES_CHARS} characters serialized.`);
  }
  return {
    tenantId: requireText(input.tenantId, "GRAPH_TENANT_REQUIRED", "tenantId", 200),
    nodeKey: input.nodeKey,
    kind: input.kind as GraphNodeKind,
    matterId: optionalText(input.matterId, "GRAPH_MATTER_INVALID", "matterId", 200),
    title: requireText(input.title, "GRAPH_TITLE_REQUIRED", "title", MAX_TITLE),
    summary: optionalText(input.summary, "GRAPH_SUMMARY_INVALID", "summary", MAX_SUMMARY),
    attributes,
    sensitivity: sensitivity as GraphSensitivity,
    sourceRef: optionalText(input.sourceRef, "GRAPH_SOURCE_REF_INVALID", "sourceRef", 500),
    createdBy: requireText(input.createdBy, "GRAPH_ACTOR_REQUIRED", "createdBy", 200),
    nowIso: input.nowIso,
  };
}

export interface CreateEdgeInput {
  tenantId: string;
  edgeType: string;
  fromNodeKey: string;
  toNodeKey: string;
  evidence: string[];
  inferred?: boolean;
  confidence?: number | null;
  createdBy: string;
  nowIso: string;
}

export interface ValidatedEdgeInput {
  tenantId: string;
  edgeType: GraphEdgeType;
  fromNodeKey: string;
  toNodeKey: string;
  evidence: string[];
  inferred: boolean;
  confidence: number | null;
  createdBy: string;
  nowIso: string;
}

export function validateEdgeInput(input: CreateEdgeInput): ValidatedEdgeInput {
  if (!(EDGE_TYPES as readonly string[]).includes(input.edgeType)) {
    throw new IntegrityGraphError("GRAPH_EDGE_TYPE_INVALID", `edgeType must be one of: ${EDGE_TYPES.join(", ")}.`);
  }
  for (const [field, key] of [["fromNodeKey", input.fromNodeKey], ["toNodeKey", input.toNodeKey]] as const) {
    if (typeof key !== "string" || !NODE_KEY_PATTERN.test(key) || key.length > MAX_NODE_KEY) {
      throw new IntegrityGraphError("GRAPH_NODE_KEY_INVALID", `${field} must be a valid node key of at most ${MAX_NODE_KEY} characters.`);
    }
  }
  if (!Array.isArray(input.evidence) || input.evidence.length === 0) {
    throw new IntegrityGraphError(
      "GRAPH_EVIDENCE_REQUIRED",
      "An edge must cite at least one proof node in its evidence list (RFC-014 packet-binding rule): a link with no proof behind it cannot be recorded.",
    );
  }
  if (input.evidence.length > MAX_EVIDENCE_PER_EDGE) {
    throw new IntegrityGraphError("GRAPH_EVIDENCE_TOO_MANY", `An edge cites at most ${MAX_EVIDENCE_PER_EDGE} proof nodes.`);
  }
  const evidence = [...new Set(input.evidence)];
  for (const key of evidence) {
    if (typeof key !== "string" || !NODE_KEY_PATTERN.test(key) || key.length > MAX_NODE_KEY) {
      throw new IntegrityGraphError("GRAPH_EVIDENCE_INVALID", "Every evidence entry must be a valid node key.");
    }
  }
  const inferred = input.inferred === true;
  let confidence: number | null = null;
  if (input.confidence !== undefined && input.confidence !== null) {
    if (typeof input.confidence !== "number" || !Number.isFinite(input.confidence) || input.confidence < 0 || input.confidence > 1) {
      throw new IntegrityGraphError("GRAPH_CONFIDENCE_INVALID", "confidence must be a number between 0 and 1.");
    }
    confidence = input.confidence;
  }
  if (inferred && confidence === null) {
    throw new IntegrityGraphError("GRAPH_CONFIDENCE_REQUIRED", "An inferred edge must carry a confidence: a model-suggested link may not be recorded indistinguishably from an attested one.");
  }
  return {
    tenantId: requireText(input.tenantId, "GRAPH_TENANT_REQUIRED", "tenantId", 200),
    edgeType: input.edgeType as GraphEdgeType,
    fromNodeKey: input.fromNodeKey,
    toNodeKey: input.toNodeKey,
    evidence,
    inferred,
    confidence,
    createdBy: requireText(input.createdBy, "GRAPH_ACTOR_REQUIRED", "createdBy", 200),
    nowIso: input.nowIso,
  };
}

// ---------------------------------------------------------------------------
// Node reads and writes
// ---------------------------------------------------------------------------

const NODE_COLUMNS =
  "id, tenant_id AS \"tenantId\", node_key AS \"nodeKey\", kind, version, lineage_parent_id AS \"lineageParentId\", matter_id AS \"matterId\", title, summary, attributes, sensitivity, source_ref AS \"sourceRef\", record_hash AS \"recordHash\", created_by AS \"createdBy\", created_at AS \"createdAt\"";

interface NodeRow {
  id: string;
  tenantId: string;
  nodeKey: string;
  kind: string;
  version: number | string;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  summary: string | null;
  attributes: string;
  sensitivity: string;
  sourceRef: string | null;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

function parseNode(row: NodeRow): GraphNode {
  let attributes: unknown;
  try {
    attributes = JSON.parse(row.attributes);
  } catch {
    throw new IntegrityGraphError("GRAPH_RECORD_CORRUPT", `Stored graph node ${row.id} has unparseable attributes.`);
  }
  if (typeof attributes !== "object" || attributes === null || Array.isArray(attributes)) {
    throw new IntegrityGraphError("GRAPH_RECORD_CORRUPT", `Stored graph node ${row.id} has malformed attributes.`);
  }
  return {
    schema: "aletheia.integrity-graph-node/v1",
    id: row.id,
    tenantId: row.tenantId,
    nodeKey: row.nodeKey,
    kind: row.kind as GraphNodeKind,
    version: Number(row.version),
    lineageParentId: row.lineageParentId,
    matterId: row.matterId,
    title: row.title,
    summary: row.summary,
    attributes: attributes as Record<string, unknown>,
    sensitivity: row.sensitivity as GraphSensitivity,
    sourceRef: row.sourceRef,
    recordHash: row.recordHash,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

async function latestNodeRow(store: Store, tenantId: string, nodeKey: string): Promise<NodeRow | undefined> {
  return store.get<NodeRow>(
    `SELECT ${NODE_COLUMNS} FROM integrity_graph_nodes WHERE tenant_id = ? AND node_key = ? ORDER BY version DESC LIMIT 1`,
    tenantId,
    nodeKey,
  );
}

/**
 * Create a node, or supersede it: a write to an existing (tenant, nodeKey)
 * records a new version whose lineage parent is the version it replaces.
 * The node kind is fixed at first version — a key that changes kind is a
 * different node, not a new version of this one.
 */
export async function createNode(store: Store, rawInput: CreateNodeInput): Promise<GraphNode> {
  const input = validateNodeInput(rawInput);
  const prior = await latestNodeRow(store, input.tenantId, input.nodeKey);
  if (prior && prior.kind !== input.kind) {
    throw new IntegrityGraphError(
      "GRAPH_NODE_KIND_IMMUTABLE",
      `Node "${input.nodeKey}" already exists as kind "${prior.kind}"; a new version cannot change its kind. Use a new node key for a different kind.`,
    );
  }
  const version = prior ? Number(prior.version) + 1 : 1;
  const id = newId("ign");
  const hash = recordHash({
    tenantId: input.tenantId,
    nodeKey: input.nodeKey,
    kind: input.kind,
    version,
    lineageParentId: prior?.id ?? null,
    matterId: input.matterId,
    title: input.title,
    summary: input.summary,
    attributes: input.attributes,
    sensitivity: input.sensitivity,
    sourceRef: input.sourceRef,
  });
  await store.run(
    "INSERT INTO integrity_graph_nodes (id, tenant_id, node_key, kind, version, lineage_parent_id, matter_id, title, summary, attributes, sensitivity, source_ref, record_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    input.tenantId,
    input.nodeKey,
    input.kind,
    version,
    prior?.id ?? null,
    input.matterId,
    input.title,
    input.summary,
    JSON.stringify(input.attributes),
    input.sensitivity,
    input.sourceRef,
    hash,
    input.createdBy,
    input.nowIso,
  );
  const row = await store.get<NodeRow>(`SELECT ${NODE_COLUMNS} FROM integrity_graph_nodes WHERE id = ?`, id);
  if (!row) throw new IntegrityGraphError("GRAPH_RECORD_CORRUPT", "The node version was written but could not be read back.");
  return parseNode(row);
}

/** The latest version of a node, or null when the tenant holds no such key. */
export async function getNode(store: Store, tenantId: string, nodeKey: string): Promise<GraphNode | null> {
  const row = await latestNodeRow(store, tenantId, nodeKey);
  return row ? parseNode(row) : null;
}

/** The version in effect at a moment in time — the historical-reconstruction read. */
export async function getNodeAt(store: Store, tenantId: string, nodeKey: string, atIso: string): Promise<GraphNode | null> {
  const row = await store.get<NodeRow>(
    `SELECT ${NODE_COLUMNS} FROM integrity_graph_nodes WHERE tenant_id = ? AND node_key = ? AND created_at <= ? ORDER BY version DESC LIMIT 1`,
    tenantId,
    nodeKey,
    atIso,
  );
  return row ? parseNode(row) : null;
}

/** Every recorded version of a node, oldest first — the full lineage. */
export async function listNodeVersions(store: Store, tenantId: string, nodeKey: string): Promise<GraphNode[]> {
  const rows = await store.all<NodeRow>(
    `SELECT ${NODE_COLUMNS} FROM integrity_graph_nodes WHERE tenant_id = ? AND node_key = ? ORDER BY version`,
    tenantId,
    nodeKey,
  );
  return rows.map(parseNode);
}

/** Latest version of every node in the tenant, optionally filtered by kind or matter. */
export async function listNodes(store: Store, tenantId: string, filters: { kind?: string; matterId?: string } = {}): Promise<GraphNode[]> {
  if (filters.kind !== undefined && !(NODE_KINDS as readonly string[]).includes(filters.kind)) {
    throw new IntegrityGraphError("GRAPH_NODE_KIND_INVALID", `kind must be one of: ${NODE_KINDS.join(", ")}.`);
  }
  let sql = `SELECT ${NODE_COLUMNS} FROM integrity_graph_nodes AS n WHERE n.tenant_id = ? AND n.version = (SELECT MAX(version) FROM integrity_graph_nodes WHERE tenant_id = n.tenant_id AND node_key = n.node_key)`;
  const params: string[] = [tenantId];
  if (filters.kind !== undefined) {
    sql += " AND n.kind = ?";
    params.push(filters.kind);
  }
  if (filters.matterId !== undefined) {
    sql += " AND n.matter_id = ?";
    params.push(filters.matterId);
  }
  sql += " ORDER BY n.node_key";
  const rows = await store.all<NodeRow>(sql, ...params);
  return rows.map(parseNode);
}

// ---------------------------------------------------------------------------
// Edge reads and writes
// ---------------------------------------------------------------------------

const EDGE_COLUMNS =
  "id, tenant_id AS \"tenantId\", edge_type AS \"edgeType\", from_node_key AS \"fromNodeKey\", from_version AS \"fromVersion\", to_node_key AS \"toNodeKey\", to_version AS \"toVersion\", evidence, inferred, confidence, record_hash AS \"recordHash\", created_by AS \"createdBy\", created_at AS \"createdAt\"";

interface EdgeRow {
  id: string;
  tenantId: string;
  edgeType: string;
  fromNodeKey: string;
  fromVersion: number | string;
  toNodeKey: string;
  toVersion: number | string;
  evidence: string;
  inferred: number | string | boolean;
  confidence: number | string | null;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

function parseEdge(row: EdgeRow): GraphEdge {
  let evidence: unknown;
  try {
    evidence = JSON.parse(row.evidence);
  } catch {
    throw new IntegrityGraphError("GRAPH_RECORD_CORRUPT", `Stored graph edge ${row.id} has unparseable evidence.`);
  }
  if (!Array.isArray(evidence) || evidence.some((e) => typeof e !== "string")) {
    throw new IntegrityGraphError("GRAPH_RECORD_CORRUPT", `Stored graph edge ${row.id} has malformed evidence.`);
  }
  return {
    schema: "aletheia.integrity-graph-edge/v1",
    id: row.id,
    tenantId: row.tenantId,
    edgeType: row.edgeType as GraphEdgeType,
    fromNodeKey: row.fromNodeKey,
    fromVersion: Number(row.fromVersion),
    toNodeKey: row.toNodeKey,
    toVersion: Number(row.toVersion),
    evidence: evidence as string[],
    inferred: row.inferred === true || Number(row.inferred) === 1,
    confidence: row.confidence === null ? null : Number(row.confidence),
    recordHash: row.recordHash,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

function checkKindPair(edgeType: GraphEdgeType, from: NodeRow, to: NodeRow): void {
  const rule = EDGE_KIND_RULES[edgeType];
  if (!rule) return;
  if (rule.from && !(rule.from as readonly string[]).includes(from.kind)) {
    throw new IntegrityGraphError("GRAPH_EDGE_KIND_MISMATCH", `A "${edgeType}" edge must start at a ${rule.from.join(" or ")} node; "${from.nodeKey}" is a ${from.kind} node.`);
  }
  if (rule.to && !(rule.to as readonly string[]).includes(to.kind)) {
    throw new IntegrityGraphError("GRAPH_EDGE_KIND_MISMATCH", `A "${edgeType}" edge must end at a ${rule.to.join(" or ")} node; "${to.nodeKey}" is a ${to.kind} node.`);
  }
}

/**
 * Record an edge between two nodes in the tenant. Both endpoints must
 * exist; every evidence entry must resolve to a proof-kind node in the
 * same tenant — an entry that names a node of another kind, or a key
 * this tenant does not hold (including a key held only by another
 * tenant), is refused, per RFC-014's packet-binding rule.
 */
export async function createEdge(store: Store, rawInput: CreateEdgeInput): Promise<GraphEdge> {
  const input = validateEdgeInput(rawInput);
  const from = await latestNodeRow(store, input.tenantId, input.fromNodeKey);
  if (!from) throw new IntegrityGraphError("GRAPH_NODE_NOT_FOUND", `No node "${input.fromNodeKey}" exists in this institution.`);
  const to = await latestNodeRow(store, input.tenantId, input.toNodeKey);
  if (!to) throw new IntegrityGraphError("GRAPH_NODE_NOT_FOUND", `No node "${input.toNodeKey}" exists in this institution.`);
  checkKindPair(input.edgeType, from, to);
  for (const key of input.evidence) {
    const proof = await latestNodeRow(store, input.tenantId, key);
    if (!proof) {
      throw new IntegrityGraphError("GRAPH_EVIDENCE_UNRESOLVED", `Evidence entry "${key}" does not resolve to a node in this institution; an edge may only cite proof recorded here.`);
    }
    if (proof.kind !== "proof") {
      throw new IntegrityGraphError("GRAPH_EVIDENCE_NOT_PROOF", `Evidence entry "${key}" is a ${proof.kind} node; an edge's evidence list may only cite proof nodes.`);
    }
  }
  const id = newId("ige");
  const hash = recordHash({
    tenantId: input.tenantId,
    edgeType: input.edgeType,
    fromNodeKey: input.fromNodeKey,
    fromVersion: Number(from.version),
    toNodeKey: input.toNodeKey,
    toVersion: Number(to.version),
    evidence: input.evidence,
    inferred: input.inferred,
    // The canonical form behind recordHash admits only safe integers, so
    // the confidence is bound into the hash in its string form; the
    // column itself stays REAL.
    confidence: input.confidence === null ? null : String(input.confidence),
  });
  await store.run(
    "INSERT INTO integrity_graph_edges (id, tenant_id, edge_type, from_node_key, from_version, to_node_key, to_version, evidence, inferred, confidence, record_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    input.tenantId,
    input.edgeType,
    input.fromNodeKey,
    Number(from.version),
    input.toNodeKey,
    Number(to.version),
    JSON.stringify(input.evidence),
    input.inferred ? 1 : 0,
    input.confidence,
    hash,
    input.createdBy,
    input.nowIso,
  );
  const row = await store.get<EdgeRow>(`SELECT ${EDGE_COLUMNS} FROM integrity_graph_edges WHERE id = ?`, id);
  if (!row) throw new IntegrityGraphError("GRAPH_RECORD_CORRUPT", "The edge was written but could not be read back.");
  return parseEdge(row);
}

/** Edges touching a node, in either direction, optionally filtered by type or direction. */
export async function listEdges(
  store: Store,
  tenantId: string,
  nodeKey: string,
  filters: { edgeType?: string; direction?: "out" | "in" | "both" } = {},
): Promise<GraphEdge[]> {
  if (filters.edgeType !== undefined && !(EDGE_TYPES as readonly string[]).includes(filters.edgeType)) {
    throw new IntegrityGraphError("GRAPH_EDGE_TYPE_INVALID", `edgeType must be one of: ${EDGE_TYPES.join(", ")}.`);
  }
  const direction = filters.direction ?? "both";
  let condition: string;
  if (direction === "out") condition = "from_node_key = ?";
  else if (direction === "in") condition = "to_node_key = ?";
  else condition = "(from_node_key = ? OR to_node_key = ?)";
  let sql = `SELECT ${EDGE_COLUMNS} FROM integrity_graph_edges WHERE tenant_id = ? AND ${condition}`;
  const params: string[] = direction === "both" ? [tenantId, nodeKey, nodeKey] : [tenantId, nodeKey];
  if (filters.edgeType !== undefined) {
    sql += " AND edge_type = ?";
    params.push(filters.edgeType);
  }
  sql += " ORDER BY created_at, id";
  const rows = await store.all<EdgeRow>(sql, ...params);
  return rows.map(parseEdge);
}

// ---------------------------------------------------------------------------
// Trace: bounded traversal for historical reconstruction
// ---------------------------------------------------------------------------

const MAX_TRACE_DEPTH = 5;
const MAX_TRACE_NODES = 200;

/**
 * Walk the recorded links outward from a node, breadth-first, to a
 * bounded depth. Node versions are read as of `atIso` when given (the
 * reconstruction view), otherwise at their latest. The result is the
 * subgraph a reader needs to answer "what is connected to this, and on
 * what proof" — the trace the AOCA slice's detection and a future
 * console view consume.
 */
export async function traceGraph(
  store: Store,
  tenantId: string,
  rootNodeKey: string,
  options: { depth?: number; atIso?: string | null } = {},
): Promise<GraphTrace> {
  const depth = options.depth ?? 3;
  if (!Number.isSafeInteger(depth) || depth < 0 || depth > MAX_TRACE_DEPTH) {
    throw new IntegrityGraphError("GRAPH_TRACE_DEPTH_INVALID", `depth must be an integer between 0 and ${MAX_TRACE_DEPTH}.`);
  }
  const atIso = options.atIso ?? null;
  const readNode = async (key: string): Promise<GraphNode | null> => (atIso ? getNodeAt(store, tenantId, key, atIso) : getNode(store, tenantId, key));
  const root = await readNode(rootNodeKey);
  if (!root) throw new IntegrityGraphError("GRAPH_NODE_NOT_FOUND", `No node "${rootNodeKey}" exists in this institution.`);
  const nodes = new Map<string, GraphNode>([[rootNodeKey, root]]);
  const edges = new Map<string, GraphEdge>();
  let frontier: string[] = [rootNodeKey];
  for (let level = 0; level < depth && frontier.length > 0; level++) {
    const next: string[] = [];
    for (const key of frontier) {
      for (const edge of await listEdges(store, tenantId, key)) {
        edges.set(edge.id, edge);
        for (const neighbour of [edge.fromNodeKey, edge.toNodeKey]) {
          if (nodes.has(neighbour)) continue;
          if (nodes.size >= MAX_TRACE_NODES) continue;
          const node = await readNode(neighbour);
          if (node) {
            nodes.set(neighbour, node);
            next.push(neighbour);
          }
        }
      }
    }
    frontier = next;
  }
  const included = new Set(nodes.keys());
  return {
    rootNodeKey,
    tenantId,
    at: atIso,
    depth,
    nodes: [...nodes.values()],
    edges: [...edges.values()].filter((e) => included.has(e.fromNodeKey) && included.has(e.toNodeKey)),
  };
}

// ---------------------------------------------------------------------------
// Contradiction projection: reuse of the existing substrate
// ---------------------------------------------------------------------------

interface ContradictionRecordShape {
  id: string;
  matterId: string;
  kind: string;
  materiality: string;
  statement: string;
  raisedByName: string;
  createdAt: string;
}

/**
 * Mirror a sealed contradiction record (domain/contradictions.ts) into
 * the graph as a contradiction node keyed `contradiction:<record id>`,
 * carrying the record's own hash in its attributes. Idempotent on the
 * record hash: projecting the same record twice returns the existing
 * node; a record whose stored hash no longer verifies is refused.
 * The projected node's key is accepted as the identifier as well as
 * the bare record id, and a contradiction node already standing in
 * the graph under the given key is returned unchanged.
 */
export async function projectContradiction(
  store: Store,
  input: { tenantId: string; contradictionId: string; createdBy: string; nowIso: string },
): Promise<{ node: GraphNode; created: boolean }> {
  const lookupRecord = (id: string) =>
    store.get<{ id: string; matter_id: string; record_json: string; record_hash: string }>(
      "SELECT id, matter_id, record_json, record_hash FROM contradiction_records WHERE id = ?",
      id,
    );
  // The identifier is a contradiction record id; the projected node's
  // key (`contradiction:<record id>`) is accepted too, since that key
  // is what the graph shows a reader — and a contradiction node that
  // already stands in this institution's graph under the given key is
  // already projected by definition, so it is returned as-is.
  let row = await lookupRecord(input.contradictionId);
  if (!row && input.contradictionId.startsWith("contradiction:")) {
    row = await lookupRecord(input.contradictionId.slice("contradiction:".length));
  }
  if (!row) {
    const existingNode = await getNode(store, input.tenantId, input.contradictionId);
    if (existingNode && existingNode.kind === "contradiction") return { node: existingNode, created: false };
    throw new IntegrityGraphError("GRAPH_CONTRADICTION_NOT_FOUND", `No contradiction record "${input.contradictionId}" exists.`);
  }
  const opened = openRecord<ContradictionRecordShape>(row.record_json, row.record_hash);
  if (!opened.valid) {
    throw new IntegrityGraphError("GRAPH_CONTRADICTION_INTEGRITY_FAILURE", "The contradiction record does not verify against its stored hash; it cannot be projected until that is resolved.");
  }
  const record = opened.record;
  const nodeKey = `contradiction:${record.id}`;
  const existing = await getNode(store, input.tenantId, nodeKey);
  if (existing && existing.attributes["recordHash"] === row.record_hash) return { node: existing, created: false };
  const node = await createNode(store, {
    tenantId: input.tenantId,
    nodeKey,
    kind: "contradiction",
    matterId: record.matterId,
    title: `Contradiction (${record.kind})`,
    summary: record.statement,
    attributes: {
      contradictionId: record.id,
      contradictionKind: record.kind,
      materiality: record.materiality,
      recordHash: row.record_hash,
      raisedByName: record.raisedByName,
      raisedAt: record.createdAt,
    },
    sensitivity: "internal",
    sourceRef: `contradiction_records:${record.id}`,
    createdBy: input.createdBy,
    nowIso: input.nowIso,
  });
  return { node, created: true };
}
