// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Clause Change Impact Simulation (RFC-055) — before a clause change is
// committed, show what it disturbs. The simulation walks the changed
// clause's recorded relations in the Clause Integrity Graph (RFC-014) to
// a bounded depth and reports the impacted set, a severity from a stated
// rule, and whether the change may be committed. It never edits the
// graph itself: committing creates the new clause version through the
// RFC-014 module, citing the simulation.
//
// The severity rule is `clause-impact-severity/v1`, stated in the build
// spec and implemented exactly once, in computeSeverity below. RFC-055's
// prose relation names (refines, requires, limits, supersedes, conflicts)
// are mapped onto RFC-014's recorded taxonomy: refines → definition
// dependency; supersedes and conflicts → condition altered; a clause's
// recorded application to a case → adjacent. (RFC-014's taxonomy has no
// requires/limits edge types; nothing is invented here to fill them.)
//
// The known blind spot is stated, not hidden: if the changed clause's
// chain has no recorded relations, the walk finds nothing because there
// is nothing recorded to find — the simulation reports
// incomplete_around_change and severity critical, and the commit is
// blocked. Absence of recorded relations is never reported as safety.

import { recordHash, sha256Hex } from "../crypto/hash.js";
import type { Store, TxStore } from "../db/store.js";
import { newId } from "../util.js";
import {
  chainOf,
  createGraphNode,
  getGraphVersion,
  loadGraphEdges,
  loadGraphNodes,
  resolveLatest,
  type GraphEdgeRecord,
  type GraphNodeRecord,
} from "./integrity-graph.js";

export class ImpactSimulationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ImpactSimulationError";
    this.code = code;
  }
}

function refuse(code: string, message: string): never {
  throw new ImpactSimulationError(code, message);
}

export const IMPACT_SEVERITY_RULE = "clause-impact-severity/v1";
export const IMPACT_MAX_DEPTH = 3;

export type ImpactSeverity = "none" | "low" | "medium" | "high" | "critical";
export type ImpactKind = "definition_dependency" | "condition_altered" | "adjacent";

export interface ImpactedNode {
  nodeId: string;
  nodeType: string;
  kind: ImpactKind;
  depth: number;
}

export interface ImpactComputation {
  impacted: ImpactedNode[];
  incomplete: boolean;
  severity: ImpactSeverity;
  commitAllowed: boolean;
}

const WALK_EDGE_KINDS: Readonly<Record<string, ImpactKind>> = {
  clause_refines_clause: "definition_dependency",
  clause_supersedes_clause: "condition_altered",
  clause_conflicts_clause: "condition_altered",
  clause_applies_to_case: "adjacent",
};

const KIND_STRENGTH: Readonly<Record<ImpactKind, number>> = {
  adjacent: 1,
  definition_dependency: 2,
  condition_altered: 3,
};

/**
 * The severity rule, clause-impact-severity/v1. Pure and total: every
 * computation lands in exactly one severity.
 */
export function computeSeverity(impacted: readonly ImpactedNode[], incomplete: boolean): ImpactSeverity {
  if (incomplete) return "critical";
  if (impacted.some((i) => i.kind === "condition_altered") || impacted.length >= 5) return "high";
  if (impacted.some((i) => i.kind === "definition_dependency") || impacted.length >= 3) return "medium";
  if (impacted.length >= 1) return "low";
  return "none";
}

/**
 * The deterministic walk: breadth-first from the changed clause's whole
 * version chain over the recorded walk relations, to depth
 * IMPACT_MAX_DEPTH. A node reached by several paths keeps the strongest
 * disturbance kind (condition altered > definition dependency >
 * adjacent), then the shallowest depth. The output is sorted by
 * (depth, nodeId) — two runs over the same graph produce the identical
 * impacted set.
 */
export function computeImpact(
  nodes: readonly GraphNodeRecord[],
  edges: readonly GraphEdgeRecord[],
  clauseNodeId: string,
): ImpactComputation {
  const chain = chainOf(nodes, clauseNodeId);
  if (chain.length === 0) {
    return { impacted: [], incomplete: true, severity: "critical", commitAllowed: false };
  }
  const chainIds = new Set(chain.map((n) => n.nodeId));
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const walkEdges = edges
    .filter((e) => e.edgeType in WALK_EDGE_KINDS)
    .sort((a, b) => (a.edgeId < b.edgeId ? -1 : a.edgeId > b.edgeId ? 1 : 0));
  const touchesChain = walkEdges.some((e) => chainIds.has(e.fromId) || chainIds.has(e.toId));
  const found = new Map<string, ImpactedNode>();
  let frontier = new Set(chainIds);
  const visited = new Set(chainIds);
  for (let depth = 1; depth <= IMPACT_MAX_DEPTH; depth++) {
    const next = new Set<string>();
    for (const edge of walkEdges) {
      const fromHit = frontier.has(edge.fromId);
      const toHit = frontier.has(edge.toId);
      if (!fromHit && !toHit) continue;
      const neighbourId = fromHit ? edge.toId : edge.fromId;
      if (visited.has(neighbourId)) continue;
      const neighbour = byId.get(neighbourId);
      if (!neighbour) continue;
      const kind = WALK_EDGE_KINDS[edge.edgeType]!;
      const existing = found.get(neighbourId);
      if (!existing || KIND_STRENGTH[kind] > KIND_STRENGTH[existing.kind]) {
        found.set(neighbourId, { nodeId: neighbourId, nodeType: neighbour.nodeType, kind, depth });
      }
      next.add(neighbourId);
    }
    for (const id of next) visited.add(id);
    frontier = next;
    if (frontier.size === 0) break;
  }
  const impacted = [...found.values()].sort((a, b) => a.depth - b.depth || (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0));
  const incomplete = !touchesChain;
  const severity = computeSeverity(impacted, incomplete);
  return { impacted, incomplete, severity, commitAllowed: severity !== "critical" && severity !== "high" };
}

// ---------------------------------------------------------------------------
// Stored simulations and reviews.
// ---------------------------------------------------------------------------

export interface ImpactSimulationRecord {
  id: string;
  tenantId: string;
  clauseNodeId: string;
  proposedChange: string;
  graphVersion: number;
  severity: ImpactSeverity;
  impacted: ImpactedNode[];
  impactedHash: string;
  incomplete: boolean;
  commitAllowed: boolean;
  committedNodeId: string | null;
  recordedBy: string;
  createdAt: string;
}

export interface ImpactReviewRecord {
  id: string;
  tenantId: string;
  simulationId: string;
  impactedHash: string;
  reviewerNote: string;
  recordedBy: string;
  createdAt: string;
}

interface SimulationRow {
  id: string;
  tenantId: string;
  clauseNodeId: string;
  proposedChange: string;
  graphVersion: number;
  severity: string;
  impactedJson: string;
  impactedHash: string;
  incomplete: number;
  commitAllowed: number;
  committedNodeId: string | null;
  recordedBy: string;
  createdAt: string;
}

const SIM_COLUMNS =
  "id, tenant_id AS tenantId, clause_node_id AS clauseNodeId, proposed_change AS proposedChange, graph_version AS graphVersion, severity, impacted_json AS impactedJson, impacted_hash AS impactedHash, incomplete, commit_allowed AS commitAllowed, committed_node_id AS committedNodeId, recorded_by AS recordedBy, created_at AS createdAt";

function toSimulation(row: SimulationRow): ImpactSimulationRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    clauseNodeId: row.clauseNodeId,
    proposedChange: row.proposedChange,
    graphVersion: Number(row.graphVersion),
    severity: row.severity as ImpactSeverity,
    impacted: JSON.parse(row.impactedJson) as ImpactedNode[],
    impactedHash: row.impactedHash,
    incomplete: Number(row.incomplete) === 1,
    commitAllowed: Number(row.commitAllowed) === 1,
    committedNodeId: row.committedNodeId,
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
  };
}

type Db = Store | TxStore;

const allNodes = loadGraphNodes;
const allEdges = loadGraphEdges;

/**
 * Run (or re-find) a simulation. The simulation's identity derives from
 * its canonical content — tenant, clause, proposed change, graph version
 * and the computed impacted set — so re-running the same simulation
 * against the same graph returns the stored record instead of storing a
 * duplicate.
 */
export async function runImpactSimulation(
  db: Db,
  input: { tenantId: string; clauseNodeId: string; proposedChange: string; recordedBy: string; nowIso: string },
): Promise<{ simulation: ImpactSimulationRecord; created: boolean }> {
  const nodes = await allNodes(db, input.tenantId);
  const latest = resolveLatest(nodes, input.clauseNodeId);
  if (!latest) refuse("SIMULATION_CLAUSE_NOT_FOUND", `Clause node ${input.clauseNodeId} does not exist in this tenant.`);
  if (!input.proposedChange.trim()) refuse("SIMULATION_CHANGE_REQUIRED", "A simulation must state the proposed change in words.");
  const edges = await allEdges(db, input.tenantId);
  const graphVersion = await getGraphVersion(db, input.tenantId);
  const computation = computeImpact(nodes, edges, input.clauseNodeId);
  const impactedHash = sha256Hex(JSON.stringify(computation.impacted));
  const id = `sim_${recordHash({
    tenantId: input.tenantId,
    clauseNodeId: input.clauseNodeId,
    proposedChange: input.proposedChange,
    graphVersion,
    impacted: computation.impacted,
    severity: computation.severity,
    incomplete: computation.incomplete,
  }).slice(0, 32)}`;
  const existing = await db.get<SimulationRow>(`SELECT ${SIM_COLUMNS} FROM clause_impact_simulations WHERE tenant_id = ? AND id = ?`, input.tenantId, id);
  if (existing) return { simulation: toSimulation(existing), created: false };
  const record: ImpactSimulationRecord = {
    id,
    tenantId: input.tenantId,
    clauseNodeId: input.clauseNodeId,
    proposedChange: input.proposedChange,
    graphVersion,
    severity: computation.severity,
    impacted: computation.impacted,
    impactedHash,
    incomplete: computation.incomplete,
    commitAllowed: computation.commitAllowed,
    committedNodeId: null,
    recordedBy: input.recordedBy,
    createdAt: input.nowIso,
  };
  await db.run(
    "INSERT INTO clause_impact_simulations (id, tenant_id, clause_node_id, proposed_change, graph_version, severity, impacted_json, impacted_hash, incomplete, commit_allowed, committed_node_id, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    record.id,
    record.tenantId,
    record.clauseNodeId,
    record.proposedChange,
    record.graphVersion,
    record.severity,
    JSON.stringify(record.impacted),
    record.impactedHash,
    record.incomplete ? 1 : 0,
    record.commitAllowed ? 1 : 0,
    record.committedNodeId,
    record.recordedBy,
    record.createdAt,
  );
  return { simulation: record, created: true };
}

export async function getImpactSimulation(db: Db, tenantId: string, simulationId: string): Promise<ImpactSimulationRecord | null> {
  const row = await db.get<SimulationRow>(`SELECT ${SIM_COLUMNS} FROM clause_impact_simulations WHERE tenant_id = ? AND id = ?`, tenantId, simulationId);
  return row ? toSimulation(row) : null;
}

export async function listImpactReviews(db: Db, tenantId: string, simulationId: string): Promise<ImpactReviewRecord[]> {
  const rows = await db.all<{
    id: string;
    tenantId: string;
    simulationId: string;
    impactedHash: string;
    reviewerNote: string;
    recordedBy: string;
    createdAt: string;
  }>(
    "SELECT id, tenant_id AS tenantId, simulation_id AS simulationId, impacted_hash AS impactedHash, reviewer_note AS reviewerNote, recorded_by AS recordedBy, created_at AS createdAt FROM clause_impact_reviews WHERE tenant_id = ? AND simulation_id = ? ORDER BY created_at, id",
    tenantId,
    simulationId,
  );
  return rows;
}

/** A review names the exact impacted set it reviewed, by hash. A review of
 *  a different set — recorded against another simulation, or before the
 *  set changed — does not satisfy a later commit. */
export async function recordImpactReview(
  db: Db,
  input: { tenantId: string; simulationId: string; reviewerNote: string; recordedBy: string; nowIso: string },
): Promise<ImpactReviewRecord> {
  const simulation = await getImpactSimulation(db, input.tenantId, input.simulationId);
  if (!simulation) refuse("SIMULATION_NOT_FOUND", `Simulation ${input.simulationId} does not exist in this tenant.`);
  if (!input.reviewerNote.trim()) refuse("SIMULATION_REVIEW_NOTE_REQUIRED", "A review must record, in words, that the impacted set was reviewed.");
  const record: ImpactReviewRecord = {
    id: newId("irev"),
    tenantId: input.tenantId,
    simulationId: input.simulationId,
    impactedHash: simulation.impactedHash,
    reviewerNote: input.reviewerNote,
    recordedBy: input.recordedBy,
    createdAt: input.nowIso,
  };
  await db.run(
    "INSERT INTO clause_impact_reviews (id, tenant_id, simulation_id, impacted_hash, reviewer_note, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    record.id,
    record.tenantId,
    record.simulationId,
    record.impactedHash,
    record.reviewerNote,
    record.recordedBy,
    record.createdAt,
  );
  return record;
}

/**
 * Commit a simulated change: create the new clause version through the
 * RFC-014 module, citing the simulation. Refused when the graph has moved
 * since the simulation ran (the impacted set may have changed), when the
 * severity is critical, or — at high severity — until a review of the
 * exact impacted set is on record.
 */
export async function commitImpactSimulation(
  db: Db,
  input: { tenantId: string; simulationId: string; nodeId: string; fields?: Record<string, unknown>; recordedBy: string; nowIso: string },
): Promise<{ simulation: ImpactSimulationRecord; node: GraphNodeRecord }> {
  const simulation = await getImpactSimulation(db, input.tenantId, input.simulationId);
  if (!simulation) refuse("SIMULATION_NOT_FOUND", `Simulation ${input.simulationId} does not exist in this tenant.`);
  if (simulation.committedNodeId) {
    refuse("SIMULATION_ALREADY_COMMITTED", `Simulation ${simulation.id} already committed as ${simulation.committedNodeId}; run a new simulation for a further change.`);
  }
  const currentVersion = await getGraphVersion(db, input.tenantId);
  if (currentVersion !== simulation.graphVersion) {
    refuse(
      "SIMULATION_STALE_GRAPH",
      `The graph has moved since this simulation ran (version ${simulation.graphVersion} then, ${currentVersion} now); the impacted set may have changed. Re-run the simulation.`,
    );
  }
  if (simulation.severity === "critical") {
    refuse("SIMULATION_COMMIT_BLOCKED", "A critical simulation cannot be committed: the changed clause's relations are not recorded, so the impact is unknown rather than small.");
  }
  if (simulation.severity === "high") {
    const reviews = await listImpactReviews(db, input.tenantId, simulation.id);
    if (!reviews.some((r) => r.impactedHash === simulation.impactedHash)) {
      refuse("SIMULATION_REVIEW_REQUIRED", "A high-severity change may be committed only after a recorded review of this exact impacted set.");
    }
  }
  const nodes = await allNodes(db, input.tenantId);
  const latest = resolveLatest(nodes, simulation.clauseNodeId);
  if (!latest) refuse("SIMULATION_CLAUSE_NOT_FOUND", `Clause node ${simulation.clauseNodeId} does not exist in this tenant.`);
  const fieldSensitivity: Record<string, string> = {};
  for (const [key, value] of Object.entries(latest.fieldSensitivity)) if (value) fieldSensitivity[key] = value;
  const node = await createGraphNode(db, {
    tenantId: input.tenantId,
    nodeId: input.nodeId,
    nodeType: latest.nodeType,
    lineageParent: latest.nodeId,
    sensitivity: latest.sensitivity,
    tags: latest.tags,
    fields: { ...latest.fields, ...(input.fields ?? {}), proposedChange: simulation.proposedChange, impactSimulationId: simulation.id },
    fieldSensitivity,
    recordedBy: input.recordedBy,
    nowIso: input.nowIso,
  });
  await db.run("UPDATE clause_impact_simulations SET committed_node_id = ? WHERE tenant_id = ? AND id = ?", node.nodeId, input.tenantId, simulation.id);
  return { simulation: { ...simulation, committedNodeId: node.nodeId }, node };
}
