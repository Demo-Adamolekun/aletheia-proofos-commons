// AOCA contradiction detection (Slice 2 of the compliance-engine
// build) — end to end over HTTP, on the directive §21 scenario.
//
// A fictional financial institution: a regulation requires two
// approvals for a high-risk transaction, one from Compliance and one
// from Finance; the policy node carries that requirement in
// structured form; the operational evidence shows repeated practice.
// Three executions are recorded — one with a single approval, one
// with two approvals from the wrong roles, one compliant. Detection
// must fire on exactly the first two, bind each finding to the proof
// and evidence it rests on, stay idempotent on re-run, reopen a
// disposed finding when the facts change (carrying the disposition
// forward, never erasing it), and leave the compliant execution
// alone. A person disposes of a finding; the disposition is a new
// version of the contradiction node.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const PROOF = "proof:pkt-aoca-1";
const POLICY = "policy:high-risk-two-approvals";
const CONTROL = "control:dual-signoff";
const TXN_101 = "execution:txn-101";
const TXN_102 = "execution:txn-102";
const FINDING_101 = `aoca:${POLICY}:${TXN_101}`;
const FINDING_102 = `aoca:${POLICY}:${TXN_102}`;

test("aoca: the §21 scenario — detection, idempotency, disposition, remediation, trace", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    assert.equal((await anon.post("/api/v1/graph/detections", {})).status, 401);

    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");
    assert.equal((await auditor.post("/api/v1/graph/detections", {})).status, 403, "the auditor reads the graph but may not run detection");

    const node = (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => ({ nodeKey: key, kind, title, ...extra });
    const edge = (edgeType: string, fromNodeKey: string, toNodeKey: string) => ({ edgeType, fromNodeKey, toNodeKey, evidence: [PROOF] });
    const mustNode = async (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => {
      const created = await cw.post("/api/v1/graph/nodes", node(key, kind, title, extra));
      assert.equal(created.status, 201, created.text);
      return created.body.node;
    };
    const mustEdge = async (edgeType: string, fromNodeKey: string, toNodeKey: string) => {
      const created = await cw.post("/api/v1/graph/edges", edge(edgeType, fromNodeKey, toNodeKey));
      assert.equal(created.status, 201, created.text);
      return created.body.edge;
    };

    // The institution, as recorded state.
    await mustNode(PROOF, "proof", "Proof packet: dual-authorisation evidence bundle (synthetic)");
    await mustNode("regulation:fin-reg-12", "regulation", "Financial Regulation 12 — dual authorisation for high-risk transactions");
    await mustNode(POLICY, "policy", "Two approvals for a high-risk transaction, one from Compliance and one from Finance", {
      attributes: { requirements: { requiredApprovals: 2, requiredRoles: ["role:compliance-officer", "role:finance-director"] } },
    });
    await mustNode("policy:unstructured", "policy", "A policy with no structured requirement (not scanned)");
    await mustNode("policy:malformed", "policy", "A policy whose requirement cannot be evaluated", {
      attributes: { requirements: { requiredApprovals: 0 } },
    });
    await mustNode(CONTROL, "control", "Dual sign-off control");
    await mustNode("role:compliance-officer", "role", "Compliance Officer");
    await mustNode("role:finance-director", "role", "Finance Director");
    await mustNode("role:operations-manager", "role", "Operations Manager");
    await mustNode("actor:co-1", "actor", "Casey Compliance (synthetic)");
    await mustNode("actor:fd-1", "actor", "Fran Finance (synthetic)");
    await mustNode("actor:om-1", "actor", "Ollie Operations (synthetic)");
    await mustNode("evidence:ops-log-q3", "evidence", "Operational log extract: repeated single-approval executions (synthetic)");

    await mustEdge("governs", "regulation:fin-reg-12", POLICY);
    await mustEdge("governs", POLICY, CONTROL);
    await mustEdge("evidences", "evidence:ops-log-q3", CONTROL);
    await mustEdge("assigned_to", "actor:co-1", "role:compliance-officer");
    await mustEdge("assigned_to", "actor:fd-1", "role:finance-director");
    await mustEdge("assigned_to", "actor:om-1", "role:operations-manager");

    // The practice, as recorded executions.
    await mustNode(TXN_101, "execution", "High-risk transaction 101 (synthetic)");
    await mustNode(TXN_102, "execution", "High-risk transaction 102 (synthetic)");
    await mustNode("execution:txn-103", "execution", "High-risk transaction 103 (synthetic)");
    for (const txn of [TXN_101, TXN_102, "execution:txn-103"]) await mustEdge("implements", txn, CONTROL);
    await mustEdge("approved_by", TXN_101, "actor:co-1");
    await mustEdge("approved_by", TXN_102, "actor:co-1");
    await mustEdge("approved_by", TXN_102, "actor:om-1");
    await mustEdge("approved_by", "execution:txn-103", "actor:co-1");
    await mustEdge("approved_by", "execution:txn-103", "actor:fd-1");

    // Detection fires on exactly the two violating executions.
    const run1 = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run1.status, 201, run1.text);
    assert.equal(run1.body.run.scannedPolicies, 2, "the structured policy and the malformed one; the unstructured policy does not participate");
    assert.deepEqual(run1.body.run.skipped, [{ policyNodeKey: "policy:malformed", reason: "requirements.requiredApprovals must be an integer of at least 1." }]);
    assert.equal(run1.body.run.scannedExecutions, 3);
    assert.equal(run1.body.run.detections.length, 2);
    type DetectionEntry = { executionNodeKey: string; created: boolean; node: { nodeKey: string; kind: string; attributes: Record<string, unknown> } };
    const byExecution = new Map<string, DetectionEntry>();
    for (const d of run1.body.run.detections as DetectionEntry[]) byExecution.set(d.executionNodeKey, d);
    const finding101 = byExecution.get(TXN_101);
    const finding102 = byExecution.get(TXN_102);
    assert.ok(finding101 && finding102, "both violating executions are detected; the compliant one is not");
    assert.equal(finding101.created, true);
    assert.equal(finding101.node.nodeKey, FINDING_101);
    assert.equal(finding101.node.kind, "contradiction");
    assert.equal(finding101.node.attributes.status, "open");
    assert.equal(finding101.node.attributes.observedApprovalCount, 1);
    assert.deepEqual(finding101.node.attributes.missingRoles, ["role:finance-director"]);
    assert.deepEqual(finding101.node.attributes.controlNodeKeys, [CONTROL]);
    assert.deepEqual(finding101.node.attributes.evidenceNodeKeys, ["evidence:ops-log-q3"]);
    assert.deepEqual(finding101.node.attributes.proofNodeKeys, [PROOF]);
    assert.equal(finding102.node.attributes.observedApprovalCount, 2, "the second execution met the count but not the roles");
    assert.deepEqual(finding102.node.attributes.missingRoles, ["role:finance-director"]);

    // The finding is wired into the graph: the practice contradicts
    // the policy, and the contradiction records the execution.
    const contradicts = await cw.get(`/api/v1/graph/nodes/${TXN_101}/edges?type=contradicts&direction=out`);
    assert.equal(contradicts.body.edges.length, 1);
    assert.equal(contradicts.body.edges[0].toNodeKey, POLICY);
    assert.deepEqual(contradicts.body.edges[0].evidence, [PROOF]);
    const findingEdges = await cw.get(`/api/v1/graph/nodes/${FINDING_101}/edges?direction=out`);
    assert.deepEqual(
      (findingEdges.body.edges as { edgeType: string; toNodeKey: string }[]).map((e) => `${e.edgeType}->${e.toNodeKey}`).sort(),
      [`cites->${POLICY}`, `records->${TXN_101}`],
    );

    // Idempotent on re-run: same findings, no new versions.
    const run2 = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run2.body.run.detections.length, 2);
    assert.ok(run2.body.run.detections.every((d: { created: boolean }) => d.created === false));
    const versionsAfterRerun = await cw.get(`/api/v1/graph/nodes/${FINDING_101}/versions`);
    assert.equal(versionsAfterRerun.body.versions.length, 1);

    // The disposition flow: a person decides, with a rationale, and
    // the disposition is a new version — never an edit.
    assert.equal((await auditor.post(`/api/v1/graph/contradictions/${FINDING_101}/dispose`, { disposition: "acknowledged", rationale: "Reviewed (synthetic)." })).status, 403);
    const shortRationale = await cw.post(`/api/v1/graph/contradictions/${FINDING_101}/dispose`, { disposition: "acknowledged", rationale: "ok" });
    assert.equal(shortRationale.status, 400, shortRationale.text);
    assert.equal(shortRationale.body.error.code, "AOCA_RATIONALE_REQUIRED");
    const badDisposition = await cw.post(`/api/v1/graph/contradictions/${FINDING_101}/dispose`, { disposition: "closed", rationale: "Reviewed (synthetic)." });
    assert.equal(badDisposition.status, 400, badDisposition.text);
    assert.equal(badDisposition.body.error.code, "AOCA_DISPOSITION_INVALID");
    const notADetection = await cw.post(`/api/v1/graph/contradictions/${POLICY}/dispose`, { disposition: "acknowledged", rationale: "Reviewed (synthetic)." });
    assert.equal(notADetection.status, 400, notADetection.text);
    assert.equal(notADetection.body.error.code, "AOCA_NOT_A_DETECTION");
    const missing = await cw.post("/api/v1/graph/contradictions/aoca:policy:missing:execution:missing/dispose", { disposition: "acknowledged", rationale: "Reviewed (synthetic)." });
    assert.equal(missing.status, 404, missing.text);

    const disposed = await cw.post(`/api/v1/graph/contradictions/${FINDING_101}/dispose`, {
      disposition: "acknowledged",
      rationale: "Reviewed with the compliance team; the transaction stands and retraining is scheduled (synthetic).",
    });
    assert.equal(disposed.status, 201, disposed.text);
    assert.equal(disposed.body.node.version, 2);
    assert.equal(disposed.body.node.attributes.status, "acknowledged");
    assert.equal(disposed.body.node.attributes.disposition.kind, "acknowledged");
    assert.equal(disposed.body.node.attributes.disposition.rationale, "Reviewed with the compliance team; the transaction stands and retraining is scheduled (synthetic).");
    assert.equal(disposed.body.node.attributes.disposition.decidedBy, env.users.caseworker.id);
    assert.equal(disposed.body.node.attributes.fingerprint, finding101.node.attributes.fingerprint, "the disposition version rests on the same detected facts");

    const disposedAgain = await cw.post(`/api/v1/graph/contradictions/${FINDING_101}/dispose`, { disposition: "resolved", rationale: "Second thoughts (synthetic)." });
    assert.equal(disposedAgain.status, 409, disposedAgain.text);
    assert.equal(disposedAgain.body.error.code, "AOCA_ALREADY_DISPOSED");

    // Facts change under the disposed finding: a second approval is
    // recorded (still not Finance). Detection reopens the finding as
    // a new version, carrying the disposition forward — not erasing it.
    await mustEdge("approved_by", TXN_101, "actor:om-1");
    const run3 = await cw.post("/api/v1/graph/detections", {});
    const reopened = run3.body.run.detections.find((d: { executionNodeKey: string }) => d.executionNodeKey === TXN_101);
    assert.ok(reopened, "the changed finding is reported again");
    assert.equal(reopened.created, true);
    assert.equal(reopened.node.version, 3);
    assert.equal(reopened.node.attributes.status, "open");
    assert.equal(reopened.node.attributes.observedApprovalCount, 2);
    assert.deepEqual(reopened.node.attributes.missingRoles, ["role:finance-director"]);
    assert.equal(reopened.node.attributes.priorDisposition.kind, "acknowledged");
    const lineage = await cw.get(`/api/v1/graph/nodes/${FINDING_101}/versions`);
    assert.equal(lineage.body.versions.length, 3, "detection, disposition, re-detection — the full history stands");

    // Remediation: the missing Finance approval is recorded for
    // txn-102, and detection no longer reports it.
    await mustEdge("approved_by", TXN_102, "actor:fd-1");
    const run4 = await cw.post("/api/v1/graph/detections", {});
    assert.deepEqual(
      run4.body.run.detections.map((d: { executionNodeKey: string; created: boolean }) => [d.executionNodeKey, d.created]),
      [[TXN_101, false]],
      "only the still-violating execution remains, unchanged since its last version",
    );

    // The response to the finding, recorded in the same graph.
    await mustNode("decision:remediation", "decision", "Adopt dual sign-off retraining");
    await mustNode("approval:remediation-approval", "approval", "Compliance approval of the remediation decision");
    await mustNode("execution:training-delivered", "execution", "Dual sign-off retraining delivered");
    await mustNode("outcome:fewer-violations", "outcome", "Repeat violations reduced in the following quarter (synthetic)");
    await mustEdge("cites", "decision:remediation", FINDING_101);
    await mustEdge("records", "approval:remediation-approval", "decision:remediation");
    await mustEdge("approved_by", "decision:remediation", "actor:co-1");
    await mustEdge("derived_from", "execution:training-delivered", "decision:remediation");
    await mustEdge("executed_by", "execution:training-delivered", "actor:om-1");
    await mustEdge("resulted_in", "execution:training-delivered", "outcome:fewer-violations");
    await mustEdge("verified_by", "decision:remediation", PROOF);

    // The trace walks the whole chain from the regulation.
    const trace = await cw.get("/api/v1/graph/nodes/regulation:fin-reg-12/trace?depth=5");
    assert.equal(trace.status, 200, trace.text);
    const tracedKeys = new Set((trace.body.trace.nodes as { nodeKey: string }[]).map((n) => n.nodeKey));
    for (const key of [
      "regulation:fin-reg-12",
      POLICY,
      CONTROL,
      "evidence:ops-log-q3",
      FINDING_101,
      "decision:remediation",
      "approval:remediation-approval",
      "execution:training-delivered",
      "outcome:fewer-violations",
      PROOF,
    ]) {
      assert.ok(tracedKeys.has(key), `trace includes ${key}`);
    }
    const tracedKinds = new Set((trace.body.trace.nodes as { kind: string }[]).map((n) => n.kind));
    assert.deepEqual(
      [...tracedKinds].sort(),
      ["actor", "approval", "contradiction", "control", "decision", "evidence", "execution", "outcome", "policy", "proof", "regulation", "role"],
    );
  } finally {
    await env.close();
  }
});

test("aoca: detection fails closed over a record whose hash no longer verifies", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const node = (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => ({ nodeKey: key, kind, title, ...extra });
    const created = async (path: string, body: unknown) => {
      const res = await cw.post(path, body);
      assert.equal(res.status, 201, res.text);
      return res.body;
    };
    await created("/api/v1/graph/nodes", node(PROOF, "proof", "Proof packet (synthetic)"));
    await created("/api/v1/graph/nodes", node(POLICY, "policy", "Two approvals required", { attributes: { requirements: { requiredApprovals: 2 } } }));
    await created("/api/v1/graph/nodes", node(CONTROL, "control", "Dual sign-off control"));
    await created("/api/v1/graph/nodes", node(TXN_101, "execution", "High-risk transaction (synthetic)"));
    await created("/api/v1/graph/edges", { edgeType: "governs", fromNodeKey: POLICY, toNodeKey: CONTROL, evidence: [PROOF] });
    await created("/api/v1/graph/edges", { edgeType: "implements", fromNodeKey: TXN_101, toNodeKey: CONTROL, evidence: [PROOF] });

    // Tamper with the stored policy version, bypassing the append-only
    // trigger the way an attacker with raw database access would have
    // to: the title no longer matches the version's sealed hash.
    const store = env.app.context.store;
    await store.run("DROP TRIGGER integrity_graph_nodes_no_update");
    await store.run("UPDATE integrity_graph_nodes SET title = ? WHERE node_key = ?", "A requirement that was never recorded", POLICY);

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 409, run.text);
    assert.equal(run.body.error.code, "AOCA_INTEGRITY_FAILURE");

    const contradictions = await cw.get("/api/v1/graph/nodes?kind=contradiction");
    assert.deepEqual(contradictions.body.nodes, [], "a refused run writes nothing");
  } finally {
    await env.close();
  }
});
