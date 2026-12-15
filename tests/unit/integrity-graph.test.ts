// Integrity Graph record layer (RFC-014) — the pure validation layer and
// the closed vocabularies.
//
// The governing rules under test: node kinds and edge types are closed
// sets (the founder directive's fifteen node kinds); an edge must cite
// at least one proof node (RFC-014's packet-binding rule); an inferred
// edge must carry a confidence so a model-suggested link is never
// recorded indistinguishably from an attested one; the semantic edge
// types fix an endpoint kind (an approval is by an actor or a role, a
// verification is by a proof).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EDGE_KIND_RULES,
  EDGE_TYPES,
  IntegrityGraphError,
  NODE_KINDS,
  SENSITIVITIES,
  validateEdgeInput,
  validateNodeInput,
  type CreateEdgeInput,
  type CreateNodeInput,
} from "../../src/server/domain/integrity-graph.js";

const nodeBase: CreateNodeInput = {
  tenantId: "default",
  nodeKey: "policy:two-approvals",
  kind: "policy",
  title: "Two approvals before a high-risk transaction",
  createdBy: "usr_caseworker",
  nowIso: "2026-12-15T12:00:00.000Z",
};

const edgeBase: CreateEdgeInput = {
  tenantId: "default",
  edgeType: "governs",
  fromNodeKey: "regulation:rule-9",
  toNodeKey: "policy:two-approvals",
  evidence: ["proof:pkt-1"],
  createdBy: "usr_caseworker",
  nowIso: "2026-12-15T12:00:00.000Z",
};

function expectNodeCode(input: CreateNodeInput, code: string): void {
  assert.throws(
    () => validateNodeInput(input),
    (error: unknown) => error instanceof IntegrityGraphError && error.code === code,
  );
}

function expectEdgeCode(input: CreateEdgeInput, code: string): void {
  assert.throws(
    () => validateEdgeInput(input),
    (error: unknown) => error instanceof IntegrityGraphError && error.code === code,
  );
}

test("the vocabularies are the directive's closed sets", () => {
  assert.deepEqual([...NODE_KINDS], [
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
  ]);
  assert.equal(EDGE_TYPES.length, 16);
  assert.deepEqual([...SENSITIVITIES], ["public", "internal", "confidential", "restricted"]);
  assert.deepEqual(EDGE_KIND_RULES.verified_by?.to, ["proof"]);
  assert.deepEqual(EDGE_KIND_RULES.approved_by?.to, ["actor", "role"]);
  assert.deepEqual(EDGE_KIND_RULES.resulted_in?.to, ["outcome"]);
});

test("positive: a complete node validates; sensitivity defaults to internal", () => {
  const out = validateNodeInput(nodeBase);
  assert.equal(out.kind, "policy");
  assert.equal(out.sensitivity, "internal");
  assert.deepEqual(out.attributes, {});
  assert.equal(out.matterId, null);
});

test("negative: unknown kinds, bad keys and bad sensitivity are refused", () => {
  expectNodeCode({ ...nodeBase, kind: "case" }, "GRAPH_NODE_KIND_INVALID");
  expectNodeCode({ ...nodeBase, kind: "metric_snapshot" }, "GRAPH_NODE_KIND_INVALID");
  expectNodeCode({ ...nodeBase, nodeKey: "has space" }, "GRAPH_NODE_KEY_INVALID");
  expectNodeCode({ ...nodeBase, nodeKey: "has/slash" }, "GRAPH_NODE_KEY_INVALID");
  expectNodeCode({ ...nodeBase, nodeKey: "-leading-separator" }, "GRAPH_NODE_KEY_INVALID");
  expectNodeCode({ ...nodeBase, sensitivity: "secret" }, "GRAPH_SENSITIVITY_INVALID");
  expectNodeCode({ ...nodeBase, title: "  " }, "GRAPH_TITLE_REQUIRED");
});

test("negative: attributes must be a bounded JSON object", () => {
  expectNodeCode({ ...nodeBase, attributes: ["not", "an", "object"] as unknown as Record<string, unknown> }, "GRAPH_ATTRIBUTES_INVALID");
  expectNodeCode({ ...nodeBase, attributes: { blob: "x".repeat(21000) } }, "GRAPH_ATTRIBUTES_TOO_LARGE");
});

test("positive: an attested edge validates; duplicate evidence entries are folded", () => {
  const out = validateEdgeInput({ ...edgeBase, evidence: ["proof:pkt-1", "proof:pkt-1", "proof:pkt-2"] });
  assert.deepEqual(out.evidence, ["proof:pkt-1", "proof:pkt-2"]);
  assert.equal(out.inferred, false);
  assert.equal(out.confidence, null);
});

test("negative: an edge with no evidence is refused — the packet-binding rule", () => {
  expectEdgeCode({ ...edgeBase, evidence: [] }, "GRAPH_EVIDENCE_REQUIRED");
});

test("negative: unknown edge types and malformed evidence keys are refused", () => {
  expectEdgeCode({ ...edgeBase, edgeType: "causes" }, "GRAPH_EDGE_TYPE_INVALID");
  expectEdgeCode({ ...edgeBase, evidence: ["not a key"] }, "GRAPH_EVIDENCE_INVALID");
  expectEdgeCode({ ...edgeBase, fromNodeKey: "" }, "GRAPH_NODE_KEY_INVALID");
});

test("inferred edges must carry a confidence in range; attested edges may omit it", () => {
  expectEdgeCode({ ...edgeBase, inferred: true }, "GRAPH_CONFIDENCE_REQUIRED");
  expectEdgeCode({ ...edgeBase, inferred: true, confidence: 1.5 }, "GRAPH_CONFIDENCE_INVALID");
  expectEdgeCode({ ...edgeBase, confidence: -0.1 }, "GRAPH_CONFIDENCE_INVALID");
  const out = validateEdgeInput({ ...edgeBase, inferred: true, confidence: 0.4 });
  assert.equal(out.inferred, true);
  assert.equal(out.confidence, 0.4);
});
