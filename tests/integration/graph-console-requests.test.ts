// Regression coverage for the live-demo failures of 2026-12-17: the
// console (web/src/pages/Graph.tsx) percent-encodes every path
// parameter with encodeURIComponent and records a policy's approval
// requirement the way its own attribute guidance describes it — as
// top-level attribute keys. The API suites beside this one send raw
// (unencoded) colon keys and the nested `requirements` object, so
// three defects shipped behind green CI:
//
//   1. AOCA detection read only `attributes.requirements`, so a
//      policy whose requirement was recorded as top-level
//      `requiredApprovals` / `requiredRoles` attributes was invisible
//      to detection ("0 approval-requirement policies").
//   2. The router matched path parameters against the raw request
//      path with a character class that excluded "%", so every
//      encoded key — resolution keys and finding keys carry ":" —
//      fell through to 404 "No such endpoint." (the resolution detail
//      panel, the projection form), and keys over 100 characters
//      could not match at all.
//   3. The contradiction projection looked only in the sealed-record
//      table, so the key of a contradiction node already standing in
//      the graph ("Contradiction record was not found.") could not be
//      projected, even though that key is what the graph shows.
//
// These tests drive the exact request shapes the console sends.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const enc = encodeURIComponent;
const PROOF = "proof:console-pkt";

async function mustNode(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cw: { post: (path: string, body: unknown) => Promise<any> },
  nodeKey: string,
  kind: string,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const created = await cw.post("/api/v1/graph/nodes", { nodeKey, kind, title, ...extra });
  assert.equal(created.status, 201, created.text);
}

test("console requests: AOCA detection sees a requirement recorded as top-level attributes", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    await mustNode(cw, PROOF, "proof", "Proof packet (synthetic)");
    // The shape the console's attribute guidance describes and the
    // live demo recorded: the two fields as top-level attribute keys.
    await mustNode(cw, "policy:retention", "policy", "Case records are retained for seven years", {
      attributes: { requiredApprovals: 1, requiredRoles: ["records-administrator"] },
    });
    await mustNode(cw, "records-administrator", "role", "Records Administrator");
    await mustNode(cw, "execution:purge-at-year-3", "execution", "Records purge executed at year 3 (synthetic)");
    const edge = await cw.post("/api/v1/graph/edges", {
      edgeType: "governs",
      fromNodeKey: "policy:retention",
      toNodeKey: "execution:purge-at-year-3",
      evidence: [PROOF],
    });
    assert.equal(edge.status, 201, edge.text);

    // A top-level requirement attempted but malformed is skipped with
    // a recorded reason, exactly like the nested shape.
    await mustNode(cw, "policy:malformed", "policy", "A requirement stated without a count", {
      attributes: { requiredRoles: ["records-administrator"] },
    });

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.equal(run.body.run.scannedPolicies, 2, "both requirement-carrying policies are scanned");
    assert.equal(run.body.run.scannedExecutions, 1);
    assert.equal(run.body.run.detections.length, 1);
    const finding = run.body.run.detections[0].node;
    assert.equal(finding.nodeKey, "aoca:policy:retention:execution:purge-at-year-3");
    assert.equal(finding.attributes.requiredApprovals, 1);
    assert.deepEqual(finding.attributes.requiredRoles, ["records-administrator"]);
    assert.deepEqual(finding.attributes.missingRoles, ["records-administrator"]);
    assert.equal(run.body.run.skipped.length, 1);
    assert.equal(run.body.run.skipped[0].policyNodeKey, "policy:malformed");
    assert.match(run.body.run.skipped[0].reason, /requiredApprovals/);
  } finally {
    await env.close();
  }
});

test("console requests: percent-encoded keys reach the graph, disposition, and resolution routes", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    await mustNode(cw, PROOF, "proof", "Proof packet (synthetic)");
    await mustNode(cw, "policy:two-approvals", "policy", "Two approvals for a high-risk transaction", {
      attributes: { requirements: { requiredApprovals: 2, requiredRoles: [] } },
    });
    await mustNode(cw, "execution:txn-9", "execution", "High-risk transaction 9 (synthetic)");
    const edge = await cw.post("/api/v1/graph/edges", {
      edgeType: "governs",
      fromNodeKey: "policy:two-approvals",
      toNodeKey: "execution:txn-9",
      evidence: [PROOF],
    });
    assert.equal(edge.status, 201, edge.text);
    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    const FINDING = "aoca:policy:two-approvals:execution:txn-9";
    assert.equal(run.body.run.detections[0].node.nodeKey, FINDING);

    // The node detail panel's four reads, encoded as Graph.tsx sends them.
    const detail = await cw.get(`/api/v1/graph/nodes/${enc(FINDING)}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.body.node.nodeKey, FINDING);
    assert.equal((await cw.get(`/api/v1/graph/nodes/${enc(FINDING)}/versions`)).status, 200);
    assert.equal((await cw.get(`/api/v1/graph/nodes/${enc(FINDING)}/edges`)).status, 200);
    assert.equal((await cw.get(`/api/v1/graph/nodes/${enc(FINDING)}/trace?depth=5`)).status, 200);

    // A key longer than the router's old 100-character bound.
    const LONG_KEY = `policy:${"long-".repeat(30)}retention`;
    assert.ok(LONG_KEY.length > 100);
    await mustNode(cw, LONG_KEY, "policy", "A policy with a long key (synthetic)");
    const longDetail = await cw.get(`/api/v1/graph/nodes/${enc(LONG_KEY)}`);
    assert.equal(longDetail.status, 200, longDetail.text);
    assert.equal(longDetail.body.node.nodeKey, LONG_KEY);

    // The resolution the console opens from the finding's panel: its
    // default key is `resolution:<finding key>` — two colons deep.
    const RESOLUTION = `resolution:${FINDING}`;
    const opened = await cw.post("/api/v1/resolutions", {
      resolutionKey: RESOLUTION,
      title: "Remediate the single-approval execution",
      decisionStatement: "Transaction 9 stands; dual sign-off is adopted for all high-risk executions.",
      rationale: "The execution settled before the finding was raised; the recorded practice is corrected going forward.",
      authority: "Compliance Officer, under Financial Regulation 12",
      contradictionNodeKey: FINDING,
      proofNodeKeys: [PROOF],
    });
    assert.equal(opened.status, 201, opened.text);

    // The detail panel's reads and the approval/close forms, encoded.
    const resDetail = await cw.get(`/api/v1/resolutions/${enc(RESOLUTION)}`);
    assert.equal(resDetail.status, 200, resDetail.text);
    assert.equal(resDetail.body.resolution.resolutionKey, RESOLUTION);
    assert.equal((await cw.get(`/api/v1/resolutions/${enc(RESOLUTION)}/versions`)).status, 200);
    const approved = await cw.post(`/api/v1/resolutions/${enc(RESOLUTION)}/approvals`, { role: "Compliance Officer" });
    assert.equal(approved.status, 201, approved.text);
    const closed = await cw.post(`/api/v1/resolutions/${enc(RESOLUTION)}/close`, {
      outcome: "closed",
      rationale: "The remediation is adopted and the finding is answered.",
    });
    assert.equal(closed.status, 201, closed.text);
    assert.equal(closed.body.resolution.state, "closed");
    const findingAfter = await cw.get(`/api/v1/graph/nodes/${enc(FINDING)}`);
    assert.equal(findingAfter.body.node.attributes.status, "resolved", "closing the resolution disposed of the finding");

    // The disposition route with an encoded finding key, on a second finding.
    await mustNode(cw, "execution:txn-10", "execution", "High-risk transaction 10 (synthetic)");
    const edge2 = await cw.post("/api/v1/graph/edges", {
      edgeType: "governs",
      fromNodeKey: "policy:two-approvals",
      toNodeKey: "execution:txn-10",
      evidence: [PROOF],
    });
    assert.equal(edge2.status, 201, edge2.text);
    const run2 = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run2.status, 201, run2.text);
    const FINDING2 = "aoca:policy:two-approvals:execution:txn-10";
    const disposed = await cw.post(`/api/v1/graph/contradictions/${enc(FINDING2)}/dispose`, {
      disposition: "acknowledged",
      rationale: "The shortfall is acknowledged; the execution is under review.",
    });
    assert.equal(disposed.status, 201, disposed.text);
    assert.equal(disposed.body.node.attributes.status, "acknowledged");
  } finally {
    await env.close();
  }
});

test("console requests: the projection accepts the identifiers the graph shows", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const matter = await cw.post("/api/matters", {
      title: "SYNTHETIC console projection matter",
      category: "housing",
      clientName: "Jordan Example",
      description: "Synthetic.",
      isSynthetic: true,
    });
    assert.equal(matter.status, 201, matter.text);
    const matterId = matter.body.matter.id as string;
    const raised = await cw.post(`/api/matters/${matterId}/contradictions`, {
      kind: "rule_conflict",
      materiality: "material",
      statement: "The file shows one approval where the policy requires two (synthetic).",
    });
    assert.equal(raised.status, 201, raised.text);
    const contradictionId = raised.body.contradiction.id as string;

    // By bare record id, encoded as the console sends it.
    const projected = await cw.post(`/api/v1/graph/projections/contradictions/${enc(contradictionId)}`, {});
    assert.equal(projected.status, 201, projected.text);
    assert.equal(projected.body.created, true);
    const NODE_KEY = `contradiction:${contradictionId}`;
    assert.equal(projected.body.node.nodeKey, NODE_KEY);

    // By the projected node's own key — the identifier the graph
    // shows a reader — again encoded.
    const byNodeKey = await cw.post(`/api/v1/graph/projections/contradictions/${enc(NODE_KEY)}`, {});
    assert.equal(byNodeKey.status, 200, byNodeKey.text);
    assert.equal(byNodeKey.body.created, false);
    assert.equal(byNodeKey.body.node.id, projected.body.node.id);

    // A contradiction node recorded directly in the graph is already
    // in the graph; projecting its key returns it unchanged.
    await mustNode(cw, "purge-contradiction", "contradiction", "The purge contradicted the retention obligation");
    const direct = await cw.post(`/api/v1/graph/projections/contradictions/${enc("purge-contradiction")}`, {});
    assert.equal(direct.status, 200, direct.text);
    assert.equal(direct.body.created, false);
    assert.equal(direct.body.node.nodeKey, "purge-contradiction");

    // Free text reaches the domain and gets its answer — a missing
    // record, not a missing endpoint.
    const freeText = await cw.post(`/api/v1/graph/projections/contradictions/${enc("the purge ran early")}`, {});
    assert.equal(freeText.status, 404, freeText.text);
    assert.equal(freeText.body.error.message, "Contradiction record was not found.");
  } finally {
    await env.close();
  }
});
