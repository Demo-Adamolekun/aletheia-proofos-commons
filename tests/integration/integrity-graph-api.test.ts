// Integrity Graph record layer (RFC-014) — end to end over HTTP.
//
// What this proves: nodes are versioned by supersession with lineage
// (never edited in place); a time-bound read reconstructs the version in
// effect then; edges are first-class records that must cite proof nodes
// in the same tenant (empty evidence, a non-proof citation, and a key
// held only by another tenant are all refused); the semantic edge types
// fix an endpoint kind; a trace walks the recorded links; and the
// contradiction projection mirrors the sealed substrate record with its
// own hash, idempotently.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const MATTER = { title: "SYNTHETIC graph matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true };

test("integrity graph: versioned nodes, proof-bound edges, trace, and the contradiction projection", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    const unauthenticated = await anon.get("/api/v1/graph/nodes");
    assert.equal(unauthenticated.status, 401, unauthenticated.text);

    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");

    const node = (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => ({ nodeKey: key, kind, title, ...extra });

    // The auditor reads the graph but may not write it.
    const auditorWrite = await auditor.post("/api/v1/graph/nodes", node("proof:pkt-1", "proof", "Proof packet 1"));
    assert.equal(auditorWrite.status, 403, auditorWrite.text);

    // A proof node first: edges may only cite proof recorded here.
    const proof = await cw.post("/api/v1/graph/nodes", node("proof:pkt-1", "proof", "Proof packet 1 (synthetic)"));
    assert.equal(proof.status, 201, proof.text);
    assert.equal(proof.body.node.version, 1);
    assert.equal(proof.body.node.lineageParentId, null);

    let policyV1Id = "";
    for (const [key, kind, title] of [
      ["regulation:rule-9", "regulation", "Rule 9 — dual authorisation"],
      ["policy:two-approvals", "policy", "Two approvals before a high-risk transaction"],
      ["control:dual-signoff", "control", "Dual sign-off control"],
      ["evidence:audit-log", "evidence", "Audit log extract (synthetic)"],
      ["actor:compliance-officer", "actor", "Compliance officer"],
      ["decision:adopt-training", "decision", "Adopt refresher training"],
      ["execution:training-run", "execution", "Training delivered"],
      ["outcome:violations-down", "outcome", "Repeat violations reduced"],
    ] as const) {
      const created = await cw.post("/api/v1/graph/nodes", node(key, kind, title));
      assert.equal(created.status, 201, created.text);
      if (key === "policy:two-approvals") policyV1Id = created.body.node.id as string;
    }

    const edge = (edgeType: string, fromNodeKey: string, toNodeKey: string, evidence: string[], extra: Record<string, unknown> = {}) => ({
      edgeType,
      fromNodeKey,
      toNodeKey,
      evidence,
      ...extra,
    });

    // The packet-binding rule: no proof cited, no edge.
    const noEvidence = await cw.post("/api/v1/graph/edges", edge("governs", "regulation:rule-9", "policy:two-approvals", []));
    assert.equal(noEvidence.status, 400, noEvidence.text);
    assert.equal(noEvidence.body.error.code, "GRAPH_EVIDENCE_REQUIRED");

    // Evidence must cite proof nodes, not just any node.
    const wrongKind = await cw.post("/api/v1/graph/edges", edge("governs", "regulation:rule-9", "policy:two-approvals", ["control:dual-signoff"]));
    assert.equal(wrongKind.status, 400, wrongKind.text);
    assert.equal(wrongKind.body.error.code, "GRAPH_EVIDENCE_NOT_PROOF");

    // Endpoints must exist in this tenant.
    const missing = await cw.post("/api/v1/graph/edges", edge("governs", "regulation:rule-9", "policy:does-not-exist", ["proof:pkt-1"]));
    assert.equal(missing.status, 400, missing.text);
    assert.equal(missing.body.error.code, "GRAPH_NODE_NOT_FOUND");

    // A proof key held only by another tenant does not resolve here.
    await env.app.context.store.run("INSERT INTO tenants (id, display_name, created_at) VALUES (?, ?, ?)", "tenant-b", "Tenant B (synthetic)", "2026-11-20T15:00:00.000Z");
    await env.app.context.store.run("INSERT INTO user_tenants (user_id, tenant_id, granted_at) VALUES (?, ?, ?)", env.users.caseworker2.id, "tenant-b", "2026-11-20T15:00:00.000Z");
    const cw2 = await env.as("caseworker2");
    const foreignProof = await cw2.post("/api/v1/graph/nodes", { tenantId: "tenant-b", ...node("proof:foreign", "proof", "Foreign tenant proof") });
    assert.equal(foreignProof.status, 201, foreignProof.text);
    const crossTenant = await cw.post("/api/v1/graph/edges", edge("governs", "regulation:rule-9", "policy:two-approvals", ["proof:foreign"]));
    assert.equal(crossTenant.status, 400, crossTenant.text);
    assert.equal(crossTenant.body.error.code, "GRAPH_EVIDENCE_UNRESOLVED");

    // A tenant the caller does not belong to is refused outright.
    const foreignRead = await cw.get("/api/v1/graph/nodes?tenantId=tenant-b");
    assert.equal(foreignRead.status, 403, foreignRead.text);

    // Semantic endpoint rules: verification is by a proof, approval by an actor or role.
    const badVerify = await cw.post("/api/v1/graph/edges", edge("verified_by", "decision:adopt-training", "control:dual-signoff", ["proof:pkt-1"]));
    assert.equal(badVerify.status, 400, badVerify.text);
    assert.equal(badVerify.body.error.code, "GRAPH_EDGE_KIND_MISMATCH");

    // The working chain.
    for (const [type, from, to] of [
      ["governs", "regulation:rule-9", "policy:two-approvals"],
      ["governs", "policy:two-approvals", "control:dual-signoff"],
      ["evidences", "evidence:audit-log", "control:dual-signoff"],
      ["approved_by", "decision:adopt-training", "actor:compliance-officer"],
      ["resulted_in", "execution:training-run", "outcome:violations-down"],
      ["verified_by", "decision:adopt-training", "proof:pkt-1"],
    ] as const) {
      const created = await cw.post("/api/v1/graph/edges", edge(type, from, to, ["proof:pkt-1"]));
      assert.equal(created.status, 201, created.text);
      assert.equal(created.body.edge.fromVersion, 1);
    }

    // An inferred edge without a confidence is refused; with one, it is recorded as inferred.
    const inferredBare = await cw.post("/api/v1/graph/edges", edge("supports", "evidence:audit-log", "decision:adopt-training", ["proof:pkt-1"], { inferred: true }));
    assert.equal(inferredBare.status, 400, inferredBare.text);
    assert.equal(inferredBare.body.error.code, "GRAPH_CONFIDENCE_REQUIRED");
    const inferred = await cw.post("/api/v1/graph/edges", edge("supports", "evidence:audit-log", "decision:adopt-training", ["proof:pkt-1"], { inferred: true, confidence: 0.4 }));
    assert.equal(inferred.status, 201, inferred.text);
    assert.equal(inferred.body.edge.inferred, true);
    assert.equal(inferred.body.edge.confidence, 0.4);

    // Trace: depth counts hops — regulation → policy → control → the
    // evidence recorded against the control is three hops out.
    const trace = await cw.get("/api/v1/graph/nodes/regulation:rule-9/trace?depth=3");
    assert.equal(trace.status, 200, trace.text);
    const tracedKeys = (trace.body.trace.nodes as { nodeKey: string }[]).map((n) => n.nodeKey).sort();
    assert.deepEqual(tracedKeys, ["control:dual-signoff", "evidence:audit-log", "policy:two-approvals", "regulation:rule-9"]);
    assert.equal(trace.body.trace.edges.length, 3);
    const shallow = await cw.get("/api/v1/graph/nodes/regulation:rule-9/trace?depth=1");
    assert.deepEqual((shallow.body.trace.nodes as { nodeKey: string }[]).map((n) => n.nodeKey).sort(), ["policy:two-approvals", "regulation:rule-9"]);

    // Edges listing, direction-filtered.
    const outEdges = await cw.get("/api/v1/graph/nodes/policy:two-approvals/edges?direction=out");
    assert.equal(outEdges.body.edges.length, 1);
    assert.equal(outEdges.body.edges[0].edgeType, "governs");
    const inEdges = await cw.get("/api/v1/graph/nodes/policy:two-approvals/edges?direction=in");
    assert.equal(inEdges.body.edges.length, 1);

    // Supersession: the policy node changes by new versions, never by edits.
    env.clock.advanceSeconds(3600);
    const v2 = await cw.post("/api/v1/graph/nodes", node("policy:two-approvals", "policy", "Two approvals, one from Compliance"));
    assert.equal(v2.status, 201, v2.text);
    assert.equal(v2.body.node.version, 2);
    assert.equal(v2.body.node.lineageParentId, policyV1Id);
    env.clock.advanceSeconds(3600);
    const v3 = await cw.post("/api/v1/graph/nodes", node("policy:two-approvals", "policy", "Two approvals, one from Compliance, one from Finance"));
    assert.equal(v3.body.node.version, 3);
    assert.equal(v3.body.node.lineageParentId, v2.body.node.id);

    const versions = await cw.get("/api/v1/graph/nodes/policy:two-approvals/versions");
    assert.equal(versions.body.versions.length, 3);
    assert.equal(versions.body.versions[0].lineageParentId, null);
    assert.equal(versions.body.versions[1].lineageParentId, versions.body.versions[0].id);

    // A node key cannot change kind by supersession.
    const kindChange = await cw.post("/api/v1/graph/nodes", node("policy:two-approvals", "control", "Now a control"));
    assert.equal(kindChange.status, 400, kindChange.text);
    assert.equal(kindChange.body.error.code, "GRAPH_NODE_KIND_IMMUTABLE");

    // Historical reconstruction: at a moment between v1 and v2, v1 was in effect.
    const atV1 = await cw.get("/api/v1/graph/nodes/policy:two-approvals?at=2026-11-20T15:30:00.000Z");
    assert.equal(atV1.status, 200, atV1.text);
    assert.equal(atV1.body.node.version, 1);
    const latest = await cw.get("/api/v1/graph/nodes/policy:two-approvals");
    assert.equal(latest.body.node.version, 3);

    // Listing filters by kind.
    const proofs = await cw.get("/api/v1/graph/nodes?kind=proof");
    assert.deepEqual((proofs.body.nodes as { nodeKey: string }[]).map((n) => n.nodeKey), ["proof:pkt-1"]);

    // The contradiction projection mirrors the sealed substrate record.
    const matter = await cw.post("/api/matters", MATTER);
    assert.equal(matter.status, 201, matter.text);
    const matterId = matter.body.matter.id as string;
    const raised = await cw.post(`/api/matters/${matterId}/contradictions`, {
      kind: "rule_conflict",
      materiality: "material",
      statement: "The file shows one approval where the policy requires two (synthetic).",
    });
    assert.equal(raised.status, 201, raised.text);
    const contradictionId = raised.body.contradiction.id as string;
    const projected = await cw.post(`/api/v1/graph/projections/contradictions/${contradictionId}`, {});
    assert.equal(projected.status, 201, projected.text);
    assert.equal(projected.body.created, true);
    assert.equal(projected.body.node.kind, "contradiction");
    assert.equal(projected.body.node.nodeKey, `contradiction:${contradictionId}`);
    assert.equal(projected.body.node.attributes.recordHash, raised.body.contradiction.recordHash);
    assert.equal(projected.body.node.matterId, matterId);
    const reprojected = await cw.post(`/api/v1/graph/projections/contradictions/${contradictionId}`, {});
    assert.equal(reprojected.status, 200, reprojected.text);
    assert.equal(reprojected.body.created, false);
    const missingProjection = await cw.post("/api/v1/graph/projections/contradictions/con_missing", {});
    assert.equal(missingProjection.status, 404, missingProjection.text);
  } finally {
    await env.close();
  }
});
