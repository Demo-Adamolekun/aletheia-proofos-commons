// Unit tests for the clause change impact walk and severity rule
// (RFC-055, rule clause-impact-severity/v1). Pure: fabricated nodes and
// edges, no I/O. The commit gate's store behaviour is covered by
// tests/integration/clause-impact-api.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { computeImpact, computeSeverity, type ImpactedNode } from "../../src/server/graph/impact-simulation.js";
import type { GraphEdgeRecord, GraphNodeRecord } from "../../src/server/graph/integrity-graph.js";

function node(nodeId: string, nodeType: GraphNodeRecord["nodeType"] = "clause", lineageParent: string | null = null, versionId = 1): GraphNodeRecord {
  return {
    tenantId: "default",
    nodeId,
    versionId,
    nodeType,
    lineageParent,
    sensitivity: "internal",
    tags: [],
    fields: {},
    fieldSensitivity: {},
    recordedBy: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

let edgeSeq = 0;
function edge(fromId: string, toId: string, edgeType: GraphEdgeRecord["edgeType"]): GraphEdgeRecord {
  edgeSeq += 1;
  return {
    tenantId: "default",
    edgeId: `edge_${edgeSeq}`,
    fromId,
    toId,
    edgeType,
    evidence: ["PK_1_v1"],
    confidence: null,
    inferred: false,
    recordedBy: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

const PK = node("PK_1_v1", "proof_packet");

test("the walk follows refinements as definition dependencies, to depth 3 and no further", () => {
  const nodes = [PK, node("CL_A"), node("CL_B"), node("CL_C"), node("CL_D"), node("CL_E")];
  const edges = [
    edge("CL_B", "CL_A", "clause_refines_clause"),
    edge("CL_C", "CL_B", "clause_refines_clause"),
    edge("CL_D", "CL_C", "clause_refines_clause"),
    edge("CL_E", "CL_D", "clause_refines_clause"),
  ];
  const result = computeImpact(nodes, edges, "CL_A");
  assert.deepEqual(
    result.impacted.map((i) => [i.nodeId, i.depth]),
    [
      ["CL_B", 1],
      ["CL_C", 2],
      ["CL_D", 3],
    ],
  );
  assert.ok(result.impacted.every((i) => i.kind === "definition_dependency"));
  assert.equal(result.incomplete, false);
  assert.equal(result.severity, "medium", "three definition dependencies reach the medium count boundary");
});

test("conflicts and supersessions are condition-altered and make the severity high", () => {
  const nodes = [PK, node("CL_A"), node("CL_B")];
  const edges = [edge("CL_A", "CL_B", "clause_conflicts_clause")];
  const result = computeImpact(nodes, edges, "CL_A");
  assert.equal(result.impacted.length, 1);
  assert.equal(result.impacted[0]!.kind, "condition_altered");
  assert.equal(result.severity, "high");
  assert.equal(result.commitAllowed, false, "high severity requires a recorded review before commit");
});

test("a clause applied to a case reports the case as adjacent, severity low", () => {
  const nodes = [PK, node("CL_A"), node("CASE_1", "case")];
  const edges = [edge("CL_A", "CASE_1", "clause_applies_to_case")];
  const result = computeImpact(nodes, edges, "CL_A");
  assert.deepEqual(
    result.impacted.map((i) => [i.nodeId, i.kind]),
    [["CASE_1", "adjacent"]],
  );
  assert.equal(result.severity, "low");
  assert.equal(result.commitAllowed, true);
});

test("a clause with no recorded relations is incomplete and critical — never 'safe'", () => {
  const nodes = [PK, node("CL_LONELY")];
  const result = computeImpact(nodes, [], "CL_LONELY");
  assert.equal(result.incomplete, true);
  assert.equal(result.severity, "critical");
  assert.equal(result.commitAllowed, false);
  assert.deepEqual(result.impacted, []);
});

test("an unknown clause is likewise incomplete and critical", () => {
  const result = computeImpact([PK], [], "CL_GHOST");
  assert.equal(result.incomplete, true);
  assert.equal(result.severity, "critical");
});

test("the walk starts from the clause's whole version chain, not one version", () => {
  const nodes = [PK, node("CL_A_v1"), node("CL_A_v2", "clause", "CL_A_v1", 2), node("CL_B")];
  const edges = [edge("CL_B", "CL_A_v1", "clause_refines_clause")];
  const result = computeImpact(nodes, edges, "CL_A_v2");
  assert.deepEqual(
    result.impacted.map((i) => i.nodeId),
    ["CL_B"],
    "a relation recorded against the first version still disturbs the chain",
  );
});

test("non-walk relations (approvals, packet links) do not propagate impact", () => {
  const nodes = [PK, node("CL_A"), node("CASE_1", "case")];
  const edges = [edge("CASE_1", "PK_1_v1", "case_has_packet")];
  const result = computeImpact(nodes, edges, "CL_A");
  assert.equal(result.incomplete, true, "only the four walk relations count as recorded relations for impact");
});

test("severity rule boundaries (clause-impact-severity/v1)", () => {
  const mk = (kind: ImpactedNode["kind"], n: number): ImpactedNode[] =>
    Array.from({ length: n }, (_, i) => ({ nodeId: `N${i}`, nodeType: "clause", kind, depth: 1 }));
  assert.equal(computeSeverity([], true), "critical");
  assert.equal(computeSeverity(mk("adjacent", 5), false), "high", "five impacted nodes reach high by count");
  assert.equal(computeSeverity(mk("condition_altered", 1), false), "high");
  assert.equal(computeSeverity(mk("adjacent", 4), false), "medium", "four adjacent-only impacts are medium by count");
  assert.equal(computeSeverity(mk("definition_dependency", 1), false), "medium");
  assert.equal(computeSeverity(mk("adjacent", 2), false), "low");
  assert.equal(computeSeverity(mk("adjacent", 1), false), "low");
  assert.equal(computeSeverity([], false), "none");
});
