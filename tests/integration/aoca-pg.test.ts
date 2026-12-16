// AOCA contradiction detection (Slice 2 of the compliance-engine
// build) against real PostgreSQL.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database; otherwise the test passes with a recorded skip (same
// convention as tests/integration/integrity-graph-pg.test.ts).
//
// What this proves against real PostgreSQL 16: a detection pass over
// graph state stored through the PG store records the finding (the
// camelCase fields of the finding's attributes survive the PG store's
// quoted aliases), a re-run is idempotent, and a disposition lands as
// a new version of the contradiction node.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

test("aoca against PostgreSQL: detection records the finding, disposition supersedes it", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const cw = await env.as("caseworker");
    const node = (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => ({ nodeKey: key, kind, title, ...extra });
    const mustNode = async (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => {
      const created = await cw.post("/api/v1/graph/nodes", node(key, kind, title, extra));
      assert.equal(created.status, 201, created.text);
      return created.body.node;
    };
    const mustEdge = async (edgeType: string, fromNodeKey: string, toNodeKey: string) => {
      const created = await cw.post("/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: ["proof:pkt-aoca-pg"] });
      assert.equal(created.status, 201, created.text);
      return created.body.edge;
    };

    await mustNode("proof:pkt-aoca-pg", "proof", "Proof packet (synthetic)");
    await mustNode("policy:two-approvals", "policy", "Two approvals, one from Compliance", {
      attributes: { requirements: { requiredApprovals: 2, requiredRoles: ["role:compliance-officer"] } },
    });
    await mustNode("control:dual-signoff", "control", "Dual sign-off control");
    await mustNode("role:compliance-officer", "role", "Compliance Officer");
    await mustNode("actor:fd-1", "actor", "Fran Finance (synthetic)");
    await mustNode("execution:txn-pg-1", "execution", "High-risk transaction (synthetic)");
    await mustEdge("governs", "policy:two-approvals", "control:dual-signoff");
    await mustEdge("implements", "execution:txn-pg-1", "control:dual-signoff");
    await mustEdge("approved_by", "execution:txn-pg-1", "actor:fd-1");

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.equal(run.body.run.detections.length, 1);
    const finding = run.body.run.detections[0];
    assert.equal(finding.created, true);
    assert.equal(finding.node.nodeKey, "aoca:policy:two-approvals:execution:txn-pg-1", "camelCase fields survive the PG store (quoted aliases)");
    assert.equal(finding.node.attributes.observedApprovalCount, 1);
    assert.deepEqual(finding.node.attributes.missingRoles, ["role:compliance-officer"]);

    const rerun = await cw.post("/api/v1/graph/detections", {});
    assert.equal(rerun.body.run.detections.length, 1);
    assert.equal(rerun.body.run.detections[0].created, false, "idempotent on PostgreSQL too");

    const disposed = await cw.post("/api/v1/graph/contradictions/aoca:policy:two-approvals:execution:txn-pg-1/dispose", {
      disposition: "resolved",
      rationale: "The second approval was recorded and verified (synthetic).",
    });
    assert.equal(disposed.status, 201, disposed.text);
    assert.equal(disposed.body.node.version, 2);
    assert.equal(disposed.body.node.attributes.status, "resolved");

    const versions = await cw.get("/api/v1/graph/nodes/aoca:policy:two-approvals:execution:txn-pg-1/versions");
    assert.equal(versions.body.versions.length, 2);
  } finally {
    await env.close();
  }
});
