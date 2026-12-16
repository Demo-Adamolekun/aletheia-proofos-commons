// Resolution Book record layer (RFC-001, Slice 3 of the
// compliance-engine build) — PostgreSQL parity. Same scenario as
// the SQLite suite, against a real database through the pg adapter:
// detection fires on an execution recorded with no approvals where
// the policy requires one, a resolution is opened against the
// finding, approved, and closed — and the closure disposes of the
// finding through the same flow, on the same store, under the same
// code. The PG migration (pg 036) must also have landed its
// append-only triggers and role grants alongside the table.
//
// Gated on ALETHEIA_TEST_POSTGRES_URL like the other PG suites;
// skipped where no database is configured (CI provides one).

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { resolutionVersionHash, type ResolutionPath } from "../../src/server/domain/resolution-book.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"];

test("resolution book on PostgreSQL: a finding is resolved through the book", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const store = env.app.context.store;
    const guard = await store.get<{ blocked: string }>(
      "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'resolution_paths_no_change' AND NOT tgisinternal) THEN 'yes' ELSE 'no' END AS blocked",
    );
    assert.equal(guard?.blocked, "yes", "the PG append-only trigger must be installed");

    const cw = await env.as("caseworker");
    const proof = await cw.post("/api/v1/graph/nodes", { nodeKey: "proof:pkt-rb-pg", kind: "proof", title: "Proof packet (synthetic)" });
    assert.equal(proof.status, 201, proof.text);
    const policy = await cw.post("/api/v1/graph/nodes", {
      nodeKey: "policy:one-approval",
      kind: "policy",
      title: "One approval for a high-risk transaction",
      attributes: { requirements: { requiredApprovals: 1 } },
    });
    assert.equal(policy.status, 201, policy.text);
    const control = await cw.post("/api/v1/graph/nodes", { nodeKey: "control:signoff", kind: "control", title: "Sign-off control" });
    assert.equal(control.status, 201, control.text);
    const txn = await cw.post("/api/v1/graph/nodes", { nodeKey: "execution:txn-pg", kind: "execution", title: "High-risk transaction (synthetic)" });
    assert.equal(txn.status, 201, txn.text);
    for (const [edgeType, fromNodeKey, toNodeKey] of [
      ["governs", "policy:one-approval", "control:signoff"],
      ["implements", "execution:txn-pg", "control:signoff"],
    ] as const) {
      const edge = await cw.post("/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: ["proof:pkt-rb-pg"] });
      assert.equal(edge.status, 201, edge.text);
    }

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.equal(run.body.run.detections.length, 1, "the unapproved execution is detected");
    const finding = run.body.run.detections[0].node;
    const findingKey = finding.nodeKey as string;

    const opened = await cw.post("/api/v1/resolutions", {
      resolutionKey: "resolution:txn-pg",
      title: "Remediate the unapproved execution",
      decisionStatement: "The transaction stands; sign-off is enforced at release from today.",
      rationale: "The execution settled before detection; the correction is prospective and recorded here.",
      authority: "Compliance Officer, under Financial Regulation 12",
      contradictionNodeKey: findingKey,
      proofNodeKeys: ["proof:pkt-rb-pg"],
    });
    assert.equal(opened.status, 201, opened.text);
    assert.equal(opened.body.resolution.contradictionRecordHash, finding.recordHash);

    const approved = await cw.post("/api/v1/resolutions/resolution:txn-pg/approvals", { role: "Compliance Officer" });
    assert.equal(approved.status, 201, approved.text);
    const closed = await cw.post("/api/v1/resolutions/resolution:txn-pg/close", {
      outcome: "closed",
      rationale: "Sign-off enforcement is live; the finding is resolved on the strength of this record.",
    });
    assert.equal(closed.status, 201, closed.text);
    assert.equal(closed.body.resolution.operation.findingDisposition, "disposed");

    const findingAfter = await cw.get(`/api/v1/graph/nodes/${findingKey}`);
    assert.equal(findingAfter.body.node.version, 2);
    assert.equal(findingAfter.body.node.attributes.status, "resolved");

    const versions = await cw.get("/api/v1/resolutions/resolution:txn-pg/versions");
    const records = versions.body.versions as ResolutionPath[];
    assert.equal(records.length, 3);
    for (const record of records) {
      assert.equal(resolutionVersionHash(record), record.recordHash, `version ${record.version} verifies`);
    }
  } finally {
    await env.close();
  }
});
