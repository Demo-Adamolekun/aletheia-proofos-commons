// Integrity Graph record layer (RFC-014) against real PostgreSQL.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database; otherwise the test passes with a recorded skip (same
// convention as tests/integration/control-coverage-pg.test.ts).
//
// What this proves against real PostgreSQL 16: migration pg 035 applies,
// nodes supersede through the PG store (quoted aliases intact —
// PostgreSQL folds unquoted aliases to lowercase, which would silently
// empty the camelCase fields), edges enforce the packet-binding rule
// against PG rows, and a trace walks the recorded links.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

test("integrity graph against PostgreSQL: nodes supersede, edges bind to proof, trace walks", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const cw = await env.as("caseworker");

    const proof = await cw.post("/api/v1/graph/nodes", { nodeKey: "proof:pkt-1", kind: "proof", title: "Proof packet 1 (synthetic)" });
    assert.equal(proof.status, 201, proof.text);
    assert.equal(proof.body.node.nodeKey, "proof:pkt-1", "camelCase fields survive the PG store (quoted aliases)");
    assert.equal(proof.body.node.version, 1);

    const policy = await cw.post("/api/v1/graph/nodes", { nodeKey: "policy:two-approvals", kind: "policy", title: "Two approvals" });
    assert.equal(policy.status, 201, policy.text);
    const control = await cw.post("/api/v1/graph/nodes", { nodeKey: "control:dual-signoff", kind: "control", title: "Dual sign-off" });
    assert.equal(control.status, 201, control.text);

    const noEvidence = await cw.post("/api/v1/graph/edges", { edgeType: "governs", fromNodeKey: "policy:two-approvals", toNodeKey: "control:dual-signoff", evidence: [] });
    assert.equal(noEvidence.status, 400, noEvidence.text);
    assert.equal(noEvidence.body.error.code, "GRAPH_EVIDENCE_REQUIRED");

    const edge = await cw.post("/api/v1/graph/edges", { edgeType: "governs", fromNodeKey: "policy:two-approvals", toNodeKey: "control:dual-signoff", evidence: ["proof:pkt-1"] });
    assert.equal(edge.status, 201, edge.text);
    assert.equal(edge.body.edge.fromNodeKey, "policy:two-approvals");
    assert.deepEqual(edge.body.edge.evidence, ["proof:pkt-1"]);

    const v2 = await cw.post("/api/v1/graph/nodes", { nodeKey: "policy:two-approvals", kind: "policy", title: "Two approvals, one from Compliance" });
    assert.equal(v2.status, 201, v2.text);
    assert.equal(v2.body.node.version, 2);
    assert.equal(v2.body.node.lineageParentId, policy.body.node.id);

    const versions = await cw.get("/api/v1/graph/nodes/policy:two-approvals/versions");
    assert.equal(versions.body.versions.length, 2);

    const trace = await cw.get("/api/v1/graph/nodes/policy:two-approvals/trace?depth=1");
    assert.equal(trace.status, 200, trace.text);
    assert.deepEqual((trace.body.trace.nodes as { nodeKey: string }[]).map((n) => n.nodeKey).sort(), ["control:dual-signoff", "policy:two-approvals"]);
    assert.equal(trace.body.trace.edges.length, 1);
  } finally {
    await env.close();
  }
});
