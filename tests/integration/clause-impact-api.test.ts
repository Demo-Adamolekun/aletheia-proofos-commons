// Clause Change Impact Simulation (RFC-055) — API behaviour. A simulation
// is deterministic and stored once; committing through it is refused when
// the graph has moved, blocked at critical severity, and at high severity
// requires a recorded review of the exact impacted set first.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv, type Client } from "../helpers/harness.js";

async function seed(admin: Client) {
  for (const [nodeId, nodeType] of [
    ["PK_1_v1", "proof_packet"],
    ["CL_A_v1", "clause"],
    ["CL_B_v1", "clause"],
    ["CL_LONELY_v1", "clause"],
  ] as const) {
    const res = await admin.post("/api/graph/nodes", { nodeId, nodeType, fields: {} });
    assert.equal(res.status, 201, JSON.stringify(res.body));
  }
  const edge = await admin.post("/api/graph/edges", { fromId: "CL_A_v1", toId: "CL_B_v1", edgeType: "clause_conflicts_clause", evidence: ["PK_1_v1"] });
  assert.equal(edge.status, 201, JSON.stringify(edge.body));
}

test("simulations: deterministic, stored once, and readable with their reviews", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    await seed(admin);
    const first = await admin.post("/api/graph/clause-impact/simulations", { clauseNodeId: "CL_A_v1", proposedChange: "Raise the late fee" });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.simulation.severity, "high", "a recorded conflict makes the change high severity");
    assert.equal(first.body.simulation.commitAllowed, false);
    assert.deepEqual(
      first.body.simulation.impacted.map((i: { nodeId: string }) => i.nodeId),
      ["CL_B_v1"],
    );

    const second = await admin.post("/api/graph/clause-impact/simulations", { clauseNodeId: "CL_A_v1", proposedChange: "Raise the late fee" });
    assert.equal(second.status, 200);
    assert.equal(second.body.created, false);
    assert.equal(second.body.simulation.id, first.body.simulation.id);

    const auditor = await env.as("auditor");
    const detail = await auditor.get(`/api/graph/clause-impact/simulations/${first.body.simulation.id}`);
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body.reviews, []);

    const cw = await env.as("caseworker");
    assert.equal((await cw.post("/api/graph/clause-impact/simulations", { clauseNodeId: "CL_A_v1", proposedChange: "x" })).status, 403);
  } finally {
    await env.close();
  }
});

test("commit: high severity requires a review of the exact impacted set, then commits as a new version", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    await seed(admin);
    const sim = await admin.post("/api/graph/clause-impact/simulations", { clauseNodeId: "CL_A_v1", proposedChange: "Raise the late fee" });
    const simId = sim.body.simulation.id as string;

    const blocked = await admin.post(`/api/graph/clause-impact/simulations/${simId}/commit`, { nodeId: "CL_A_v2" });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body.error.code, "SIMULATION_REVIEW_REQUIRED");

    const review = await admin.post(`/api/graph/clause-impact/simulations/${simId}/reviews`, { reviewerNote: "Reviewed CL_B_v1; the conflict is intended and documented." });
    assert.equal(review.status, 201, JSON.stringify(review.body));
    assert.equal(review.body.review.impactedHash, sim.body.simulation.impactedHash);

    const committed = await admin.post(`/api/graph/clause-impact/simulations/${simId}/commit`, { nodeId: "CL_A_v2" });
    assert.equal(committed.status, 201, JSON.stringify(committed.body));
    assert.equal(committed.body.node.versionId, 2);
    assert.equal(committed.body.node.lineageParent, "CL_A_v1");
    assert.equal(committed.body.node.fields.impactSimulationId, simId);
    assert.equal(committed.body.simulation.committedNodeId, "CL_A_v2");

    const again = await admin.post(`/api/graph/clause-impact/simulations/${simId}/commit`, { nodeId: "CL_A_v3" });
    assert.equal(again.status, 400);
    assert.equal(again.body.error.code, "SIMULATION_ALREADY_COMMITTED");

    const detail = await admin.get("/api/graph/nodes/CL_A_v1");
    assert.equal(detail.body.node.nodeId, "CL_A_v2", "the chain now resolves to the committed version");
  } finally {
    await env.close();
  }
});

test("commit: a simulation against a moved graph is refused as stale", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    await seed(admin);
    // A low-severity clause: CL_C applies to a case with no onward walk
    // relations, so its only impact is one adjacent node. (Applying it to
    // CL_A instead would walk onward into CL_A's conflict — correctly
    // high severity, as the first test shows.)
    await admin.post("/api/graph/nodes", { nodeId: "CL_C_v1", nodeType: "clause", fields: {} });
    await admin.post("/api/graph/nodes", { nodeId: "CASE_9_v1", nodeType: "case", fields: {} });
    await admin.post("/api/graph/edges", { fromId: "CL_C_v1", toId: "CASE_9_v1", edgeType: "clause_applies_to_case", evidence: ["PK_1_v1"] });
    const sim = await admin.post("/api/graph/clause-impact/simulations", { clauseNodeId: "CL_C_v1", proposedChange: "Clarify wording" });
    assert.equal(sim.status, 201, JSON.stringify(sim.body));
    assert.equal(sim.body.simulation.severity, "low");
    const simId = sim.body.simulation.id as string;

    await admin.post("/api/graph/nodes", { nodeId: "CL_D_v1", nodeType: "clause", fields: {} });
    const stale = await admin.post(`/api/graph/clause-impact/simulations/${simId}/commit`, { nodeId: "CL_C_v2" });
    assert.equal(stale.status, 400);
    assert.equal(stale.body.error.code, "SIMULATION_STALE_GRAPH");
  } finally {
    await env.close();
  }
});

test("commit: a clause with no recorded relations is critical and can never commit", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    await seed(admin);
    const sim = await admin.post("/api/graph/clause-impact/simulations", { clauseNodeId: "CL_LONELY_v1", proposedChange: "Any change" });
    assert.equal(sim.status, 201, JSON.stringify(sim.body));
    assert.equal(sim.body.simulation.severity, "critical");
    assert.equal(sim.body.simulation.incomplete, true);
    const blocked = await admin.post(`/api/graph/clause-impact/simulations/${sim.body.simulation.id}/commit`, { nodeId: "CL_LONELY_v2" });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body.error.code, "SIMULATION_COMMIT_BLOCKED");
  } finally {
    await env.close();
  }
});
