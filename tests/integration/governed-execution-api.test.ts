// Governed Execution order records (directive §9, Slice 6 of the
// compliance-engine build) — end to end over HTTP, extending the
// Slice 4 scenario: AOCA detection has fired, an AODA evaluation
// of the candidate interventions stands recorded, and the
// Resolution Book decision is closed. Governed execution is where
// that closed decision is carried out: an order binds the closed
// resolution and the advisory evaluation, states one exact
// intent, and may be dispatched only after a second person has
// authorized that exact intent. The whole flow is driven with the
// console's exact request shapes — URL-encoded keys throughout —
// because the endpoint-fix slice proved the console's encoding is
// where untested paths hide.
//
// The governing rules under test: the requester never authorizes;
// an amended intent has no authorization; dispatch re-verifies
// everything and refuses on the record; a confirmed receipt means
// the platform performed the change and verified it by read-back,
// a reported receipt means it recorded an external actor's
// account; exactly-once is never claimed — re-dispatch returns
// the recorded receipt.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { executionVersionHash, type ExecutionOrder } from "../../src/server/domain/governed-execution.js";

const PROOF = "proof:pkt-rb-1";
const POLICY = "policy:high-risk-two-approvals";
const CONTROL = "control:dual-signoff";
const TXN = "execution:txn-101";
const FINDING = `aoca:${POLICY}:${TXN}`;
const RESOLUTION = "resolution:txn-101";
const RESOLUTION_OPEN = "resolution:still-open";
const EVALUATION = "aoda:txn-101";
const MATTER = "matter:txn-review";

const ORDER_A = "execution-order:txn-101-tighten";
const ORDER_B = "execution-order:txn-101-premature";
const ORDER_C = "execution-order:txn-101-outcome";
const ORDER_D = "execution-order:txn-101-cross-matter";
const ORDER_E = "execution-order:txn-101-wrong-kind";
const ORDER_I = "execution-order:txn-101-withdrawn";

const WEIGHTS = { benefit: 3, effectiveness: 2, fairness: 2, reversibility: 1, learning: 1, cost: 2, risk: 3, uncertainty: 1 };
const CANDIDATES = [
  {
    candidateKey: "intervention:retrain-and-tighten",
    subjectKind: "intervention",
    title: "Retrain approvers and tighten the control to block single-approval release",
    permitted: true,
    values: { benefit: 80, effectiveness: 70, fairness: 90, reversibility: 90, learning: 80, cost: 30, risk: 20, uncertainty: 30 },
    evidenceRefs: [PROOF],
  },
];

const enc = encodeURIComponent;

test("governed execution: a closed decision is authorized by a second person and dispatched under the gate", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    assert.equal((await anon.post("/api/v1/executions/orders", {})).status, 401);

    const cw = await env.as("caseworker");
    const reviewer = await env.as("reviewer1");
    const auditor = await env.as("auditor");

    const mustNode = async (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => {
      const created = await cw.post("/api/v1/graph/nodes", { nodeKey: key, kind, title, ...extra });
      assert.equal(created.status, 201, created.text);
      return created.body.node;
    };
    const mustEdge = async (edgeType: string, fromNodeKey: string, toNodeKey: string) => {
      const created = await cw.post("/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: [PROOF] });
      assert.equal(created.status, 201, created.text);
      return created.body.edge;
    };

    await mustNode(PROOF, "proof", "Proof packet: dual-authorisation evidence bundle (synthetic)");
    await mustNode(POLICY, "policy", "Two approvals for a high-risk transaction, one from Compliance and one from Finance", {
      attributes: { requirements: { requiredApprovals: 2, requiredRoles: ["role:compliance-officer", "role:finance-director"] } },
    });
    await mustNode(CONTROL, "control", "Dual sign-off control");
    await mustNode("role:compliance-officer", "role", "Compliance Officer");
    await mustNode("role:finance-director", "role", "Finance Director");
    await mustNode("actor:co-1", "actor", "Casey Compliance (synthetic)");
    await mustNode(TXN, "execution", "High-risk transaction 101 (synthetic)", { matterId: MATTER });
    await mustEdge("governs", POLICY, CONTROL);
    await mustEdge("assigned_to", "actor:co-1", "role:compliance-officer");
    await mustEdge("implements", TXN, CONTROL);
    await mustEdge("approved_by", TXN, "actor:co-1");

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.equal(run.body.run.detections.length, 1);
    const finding = run.body.run.detections[0].node;
    assert.equal(finding.nodeKey, FINDING);

    const opened = await cw.post("/api/v1/resolutions", {
      resolutionKey: RESOLUTION,
      title: "Remediate the single-approval execution",
      decisionStatement: "Transaction 101 stands; the control is tightened to block single-approval release, and the reversal is recorded.",
      rationale: "The execution settled before the finding was raised; the recorded practice is corrected going forward.",
      authority: "Compliance Officer, under Financial Regulation 12",
      contradictionNodeKey: FINDING,
      proofNodeKeys: [PROOF],
    });
    assert.equal(opened.status, 201, opened.text);

    const evaluationRes = await cw.post("/api/v1/aoda/evaluations", {
      evaluationKey: EVALUATION,
      title: "Choose the remediation for transaction 101",
      rationale: "The finding stands open; the institution records how the candidate remediations compare before the decision is taken.",
      contradictionNodeKey: FINDING,
      resolutionKey: RESOLUTION,
      weights: WEIGHTS,
      candidates: CANDIDATES,
    });
    assert.equal(evaluationRes.status, 201, evaluationRes.text);
    const evaluation = evaluationRes.body.evaluation;

    const approvedRes = await cw.post(`/api/v1/resolutions/${enc(RESOLUTION)}/approvals`, { role: "caseworker" });
    assert.equal(approvedRes.status, 201, approvedRes.text);
    const closedRes = await cw.post(`/api/v1/resolutions/${enc(RESOLUTION)}/close`, {
      outcome: "closed",
      rationale: "The committee adopts the evaluated remediation: tighten the control, and record the reversal outcome.",
    });
    assert.equal(closedRes.status, 201, closedRes.text);
    const closedResolution = closedRes.body.resolution;
    assert.equal(closedResolution.state, "closed");

    // An order binds only a closed decision.
    const stillOpen = await cw.post("/api/v1/resolutions", {
      resolutionKey: RESOLUTION_OPEN,
      title: "A decision still being taken",
      decisionStatement: "Nothing decided yet.",
      rationale: "Opened to prove the execution layer refuses an open decision.",
      authority: "Compliance Officer, under Financial Regulation 12",
      proofNodeKeys: [PROOF],
    });
    assert.equal(stillOpen.status, 201, stillOpen.text);
    const againstOpen = await cw.post("/api/v1/executions/orders", {
      orderKey: "execution-order:against-open",
      idempotencyKey: "idem:against-open",
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "Premature change" },
      resolutionKey: RESOLUTION_OPEN,
    });
    assert.equal(againstOpen.status, 409, againstOpen.text);
    assert.equal(againstOpen.body.error.code, "EXECUTION_RESOLUTION_NOT_CLOSED");
    const missingResolution = await cw.post("/api/v1/executions/orders", {
      orderKey: "execution-order:against-nothing",
      idempotencyKey: "idem:against-nothing",
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "Change against nothing" },
      resolutionKey: "resolution:not-recorded",
    });
    assert.equal(missingResolution.status, 404, missingResolution.text);

    // Order A: apply the tightened control version.
    const createA = (overrides: Record<string, unknown> = {}) => ({
      orderKey: ORDER_A,
      idempotencyKey: "idem:txn-101-tighten",
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "Dual sign-off control — tightened", attributes: { tightened: true } },
      resolutionKey: RESOLUTION,
      evaluationKey: EVALUATION,
      ...overrides,
    });
    assert.equal((await auditor.post("/api/v1/executions/orders", createA())).status, 403, "the auditor reads orders but may not request them");
    const createdA = await cw.post("/api/v1/executions/orders", createA());
    assert.equal(createdA.status, 201, createdA.text);
    const a1 = createdA.body.order as ExecutionOrder;
    assert.equal(a1.version, 1);
    assert.equal(a1.state, "requested");
    assert.equal(a1.matterId, MATTER, "the matter is inherited from the bound resolution");
    assert.equal(a1.resolutionVersion, closedResolution.version);
    assert.equal(a1.resolutionRecordHash, closedResolution.recordHash);
    assert.equal(a1.evaluationVersion, evaluation.version);
    assert.equal(a1.evaluationRecordHash, evaluation.recordHash);
    assert.equal(a1.authorization, null);
    assert.equal(executionVersionHash(a1), a1.recordHash, "version 1 verifies against its stored hash");

    const duplicate = await cw.post("/api/v1/executions/orders", createA());
    assert.equal(duplicate.status, 409, duplicate.text);
    assert.equal(duplicate.body.error.code, "EXECUTION_KEY_EXISTS");
    const reusedKey = await cw.post("/api/v1/executions/orders", createA({ orderKey: "execution-order:other" }));
    assert.equal(reusedKey.status, 409, reusedKey.text);
    assert.equal(reusedKey.body.error.code, "EXECUTION_IDEMPOTENCY_KEY_USED");

    // The two-person rule: the requester cannot authorize, and the refusal is on the record.
    const selfAuth = await cw.post(`/api/v1/executions/orders/${enc(ORDER_A)}/authorize`, {});
    assert.equal(selfAuth.status, 409, selfAuth.text);
    assert.equal(selfAuth.body.error.code, "EXECUTION_SELF_AUTHORIZATION");
    const store = env.app.context.store;
    const selfRefusal = await store.get<{ reasons: string; severity: string }>(
      "SELECT reasons, severity FROM refused_action_records WHERE source_ref = ?",
      ORDER_A,
    );
    assert.ok(selfRefusal, "the self-authorization refusal is recorded as an RFC-080 record");
    assert.deepEqual(JSON.parse(selfRefusal.reasons), ["EXECUTION_SELF_AUTHORIZATION"]);
    assert.equal(selfRefusal.severity, "authority");
    const afterSelf = await cw.get(`/api/v1/executions/orders/${enc(ORDER_A)}`);
    assert.equal(afterSelf.body.order.state, "requested", "a refused authorization writes no version; another person may still authorize");

    // A second person authorizes the exact intent.
    const authorizedA = await reviewer.post(`/api/v1/executions/orders/${enc(ORDER_A)}/authorize`, {});
    assert.equal(authorizedA.status, 201, authorizedA.text);
    const a2 = authorizedA.body.order as ExecutionOrder;
    assert.equal(a2.state, "authorized");
    assert.equal(a2.authorization?.recordedBy, env.users.reviewer1.id);
    assert.equal(a2.authorization?.role, "reviewer");
    assert.equal(a2.authorization?.version, 2);
    assert.equal(a2.authorization?.intentHash, a1.intentHash);

    // Amending the intent voids the authorization: the changed intent is a new thing to authorize.
    const amendedA = await cw.post(`/api/v1/executions/orders/${enc(ORDER_A)}/amend`, {
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "Dual sign-off control — tightened: single-approval release blocked", attributes: { tightened: true } },
      note: "The committee's wording is corrected to name the blocked behaviour exactly.",
    });
    assert.equal(amendedA.status, 201, amendedA.text);
    const a3 = amendedA.body.order as ExecutionOrder;
    assert.equal(a3.version, 3);
    assert.equal(a3.state, "requested");
    assert.equal(a3.authorization, null);
    assert.notEqual(a3.intentHash, a1.intentHash);

    // Dispatch from requested is refused on the record (a separate order, so the refusal's terminal state costs nothing).
    const createdB = await cw.post("/api/v1/executions/orders", {
      orderKey: ORDER_B,
      idempotencyKey: "idem:txn-101-premature",
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "A change nobody authorized" },
      resolutionKey: RESOLUTION,
    });
    assert.equal(createdB.status, 201, createdB.text);
    const premature = await cw.post(`/api/v1/executions/orders/${enc(ORDER_B)}/dispatch`, {});
    assert.equal(premature.status, 409, premature.text);
    assert.equal(premature.body.error.code, "EXECUTION_NOT_AUTHORIZED");
    const bNow = await cw.get(`/api/v1/executions/orders/${enc(ORDER_B)}`);
    assert.equal(bNow.body.order.state, "refused");
    assert.deepEqual(bNow.body.order.refusal.reasonCodes, ["EXECUTION_NOT_AUTHORIZED"]);
    const bRefusal = await store.get<{ reasons: string }>("SELECT reasons FROM refused_action_records WHERE source_ref = ?", ORDER_B);
    assert.ok(bRefusal, "the dispatch refusal is recorded as an RFC-080 record");
    const controlBefore = await cw.get(`/api/v1/graph/nodes/${enc(CONTROL)}`);
    assert.equal(controlBefore.body.node.version, 1, "a refused dispatch changes no institutional state");

    // Re-authorize the amended intent, then dispatch: the receipt is confirmed, by read-back.
    const reauthorizedA = await reviewer.post(`/api/v1/executions/orders/${enc(ORDER_A)}/authorize`, {});
    assert.equal(reauthorizedA.status, 201, reauthorizedA.text);
    const dispatchedA = await cw.post(`/api/v1/executions/orders/${enc(ORDER_A)}/dispatch`, {});
    assert.equal(dispatchedA.status, 201, dispatchedA.text);
    assert.equal(dispatchedA.body.idempotentReplay, false);
    const a5 = dispatchedA.body.order as ExecutionOrder;
    assert.equal(a5.state, "executed");
    assert.equal(a5.receipt?.confirmation, "confirmed");
    assert.equal(a5.receipt?.nodes.length, 1);
    assert.equal(a5.receipt?.nodes[0]?.nodeKey, CONTROL);
    assert.equal(a5.receipt?.nodes[0]?.version, 2);
    const controlAfter = await cw.get(`/api/v1/graph/nodes/${enc(CONTROL)}`);
    assert.equal(controlAfter.body.node.version, 2);
    assert.equal(controlAfter.body.node.title, "Dual sign-off control — tightened: single-approval release blocked");
    assert.equal(a5.receipt?.nodes[0]?.recordHash, controlAfter.body.node.recordHash);

    // Re-dispatch returns the recorded receipt and acts again on nothing.
    const replayA = await cw.post(`/api/v1/executions/orders/${enc(ORDER_A)}/dispatch`, {});
    assert.equal(replayA.status, 201, replayA.text);
    assert.equal(replayA.body.idempotentReplay, true);
    assert.deepEqual(replayA.body.receipt, a5.receipt);
    const versionsAfterReplay = await cw.get(`/api/v1/executions/orders/${enc(ORDER_A)}/versions`);
    assert.equal(versionsAfterReplay.body.versions.length, 5, "the replay wrote no new version");
    const controlAfterReplay = await cw.get(`/api/v1/graph/nodes/${enc(CONTROL)}`);
    assert.equal(controlAfterReplay.body.node.version, 2, "the replay applied nothing again");

    // Reconciliation verifies the receipt against standing state — and refuses orders with no receipt.
    const reconciledA = await auditor.get(`/api/v1/executions/orders/${enc(ORDER_A)}/reconcile`);
    assert.equal(reconciledA.status, 200, reconciledA.text);
    assert.equal(reconciledA.body.reconciliation.consistent, true);
    assert.equal(reconciledA.body.reconciliation.items[0].status, "verified");
    const reconcileB = await cw.get(`/api/v1/executions/orders/${enc(ORDER_B)}/reconcile`);
    assert.equal(reconcileB.status, 409, reconcileB.text);
    assert.equal(reconcileB.body.error.code, "EXECUTION_NOT_EXECUTED");

    // Order C: the outcome of an external action, recorded as reported — never as confirmed.
    const createdC = await cw.post("/api/v1/executions/orders", {
      orderKey: ORDER_C,
      idempotencyKey: "idem:txn-101-outcome",
      actionKind: "record_execution_outcome",
      targetKey: TXN,
      payload: {
        execution: { title: "Transaction 101 reversed with the counterparty", attributes: { channel: "external" } },
        outcome: { title: "Transaction 101 reversed; funds returned in full" },
        proofNodeKeys: [PROOF],
      },
      resolutionKey: RESOLUTION,
    });
    assert.equal(createdC.status, 201, createdC.text);
    assert.equal((await reviewer.post(`/api/v1/executions/orders/${enc(ORDER_C)}/authorize`, {})).status, 201);
    const dispatchedC = await cw.post(`/api/v1/executions/orders/${enc(ORDER_C)}/dispatch`, {});
    assert.equal(dispatchedC.status, 201, dispatchedC.text);
    const cOrder = dispatchedC.body.order as ExecutionOrder;
    assert.equal(cOrder.state, "executed");
    assert.equal(cOrder.receipt?.confirmation, "reported");
    const execNodeKey = `execution:${ORDER_C}`;
    const outcomeNodeKey = `outcome:${ORDER_C}`;
    assert.deepEqual(
      cOrder.receipt?.nodes.map((node) => node.nodeKey),
      [execNodeKey, outcomeNodeKey],
    );
    const execNode = await cw.get(`/api/v1/graph/nodes/${enc(execNodeKey)}`);
    assert.equal(execNode.body.node.kind, "execution");
    assert.equal(execNode.body.node.matterId, MATTER);
    const outcomeNode = await cw.get(`/api/v1/graph/nodes/${enc(outcomeNodeKey)}`);
    assert.equal(outcomeNode.body.node.kind, "outcome");
    const edges = await cw.get(`/api/v1/graph/nodes/${enc(execNodeKey)}/edges`);
    const resultedIn = (edges.body.edges as { edgeType: string; toNodeKey: string }[]).filter((edge) => edge.edgeType === "resulted_in");
    assert.equal(resultedIn.length, 1);
    assert.equal(resultedIn[0]?.toNodeKey, outcomeNodeKey);
    const reconciledC = await cw.get(`/api/v1/executions/orders/${enc(ORDER_C)}/reconcile`);
    assert.equal(reconciledC.body.reconciliation.consistent, true);

    // Order D: an intent aimed at another matter is refused at the scope check.
    const createdD = await cw.post("/api/v1/executions/orders", {
      orderKey: ORDER_D,
      idempotencyKey: "idem:txn-101-cross-matter",
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "A change belonging to another matter", matterId: "matter:someone-elses" },
      resolutionKey: RESOLUTION,
    });
    assert.equal(createdD.status, 201, createdD.text);
    assert.equal((await reviewer.post(`/api/v1/executions/orders/${enc(ORDER_D)}/authorize`, {})).status, 201);
    const dispatchedD = await cw.post(`/api/v1/executions/orders/${enc(ORDER_D)}/dispatch`, {});
    assert.equal(dispatchedD.status, 409, dispatchedD.text);
    assert.equal(dispatchedD.body.error.code, "EXECUTION_SCOPE_MISMATCH");
    const dNow = await cw.get(`/api/v1/executions/orders/${enc(ORDER_D)}`);
    assert.equal(dNow.body.order.state, "refused");
    assert.deepEqual(dNow.body.order.refusal.reasonCodes, ["EXECUTION_SCOPE_MISMATCH"]);

    // Order E: the authorization was in order; the connector cannot apply a control version over a policy node — a failure, not a refusal.
    const createdE = await cw.post("/api/v1/executions/orders", {
      orderKey: ORDER_E,
      idempotencyKey: "idem:txn-101-wrong-kind",
      actionKind: "apply_node_version",
      targetKey: POLICY,
      payload: { kind: "control", title: "A control record aimed at a policy node" },
      resolutionKey: RESOLUTION,
    });
    assert.equal(createdE.status, 201, createdE.text);
    assert.equal((await reviewer.post(`/api/v1/executions/orders/${enc(ORDER_E)}/authorize`, {})).status, 201);
    const dispatchedE = await cw.post(`/api/v1/executions/orders/${enc(ORDER_E)}/dispatch`, {});
    assert.equal(dispatchedE.status, 201, dispatchedE.text);
    assert.equal(dispatchedE.body.order.state, "failed");
    assert.equal(dispatchedE.body.order.failure.errorCode, "EXECUTION_TARGET_KIND_MISMATCH");
    assert.equal(dispatchedE.body.receipt, null);

    // Order I: withdrawal is terminal, with its reason recorded.
    const createdI = await cw.post("/api/v1/executions/orders", {
      orderKey: ORDER_I,
      idempotencyKey: "idem:txn-101-withdrawn",
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "A change the institution decided not to take" },
      resolutionKey: RESOLUTION,
    });
    assert.equal(createdI.status, 201, createdI.text);
    const withdrawnI = await cw.post(`/api/v1/executions/orders/${enc(ORDER_I)}/withdraw`, {
      rationale: "The committee superseded this change with a wider control revision; this order is not taken.",
    });
    assert.equal(withdrawnI.status, 201, withdrawnI.text);
    assert.equal(withdrawnI.body.order.state, "withdrawn");
    const authorizeWithdrawn = await reviewer.post(`/api/v1/executions/orders/${enc(ORDER_I)}/authorize`, {});
    assert.equal(authorizeWithdrawn.status, 409, authorizeWithdrawn.text);
    assert.equal(authorizeWithdrawn.body.error.code, "EXECUTION_ORDER_TERMINAL");

    // The list filters see the orders as they stand.
    const executedList = await cw.get("/api/v1/executions/orders?state=executed");
    assert.deepEqual(
      (executedList.body.orders as ExecutionOrder[]).map((order) => order.orderKey).sort(),
      [ORDER_A, ORDER_C].sort(),
    );
    const byResolution = await cw.get(`/api/v1/executions/orders?resolutionKey=${enc(RESOLUTION)}`);
    assert.equal(byResolution.body.orders.length, 6);

    // Order A's full history stands, every version sealed and chained.
    const versionsRes = await cw.get(`/api/v1/executions/orders/${enc(ORDER_A)}/versions`);
    const versions = versionsRes.body.versions as ExecutionOrder[];
    assert.deepEqual(
      versions.map((entry) => entry.operation.kind),
      ["requested", "authorized", "amended", "authorized", "executed"],
    );
    for (let i = 0; i < versions.length; i++) {
      const record = versions[i]!;
      assert.equal(record.version, i + 1);
      assert.equal(record.lineageParentId, i === 0 ? null : versions[i - 1]!.id);
      assert.equal(executionVersionHash(record), record.recordHash, `version ${record.version} verifies against its stored hash`);
    }

    // Tenant isolation, as with the other record layers.
    await store.run("INSERT INTO tenants (id, display_name, created_at) VALUES (?, ?, ?)", "tenant-b", "Tenant B (synthetic)", "2026-11-20T15:00:00.000Z");
    await store.run("INSERT INTO user_tenants (user_id, tenant_id, granted_at) VALUES (?, ?, ?)", env.users.caseworker2.id, "tenant-b", "2026-11-20T15:00:00.000Z");
    const foreignRead = await cw.get("/api/v1/executions/orders?tenantId=tenant-b");
    assert.equal(foreignRead.status, 403, foreignRead.text);
    const cw2 = await env.as("caseworker2");
    const invisible = await cw2.get(`/api/v1/executions/orders/${enc(ORDER_A)}?tenantId=tenant-b`);
    assert.equal(invisible.status, 404, invisible.text);
  } finally {
    await env.close();
  }
});

test("governed execution: tampered bound records fail closed at authorize and at dispatch", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const reviewer = await env.as("reviewer1");
    const store = env.app.context.store;

    const proof = await cw.post("/api/v1/graph/nodes", { nodeKey: PROOF, kind: "proof", title: "Proof packet (synthetic)" });
    assert.equal(proof.status, 201, proof.text);

    const closeAResolution = async (key: string) => {
      const openedRes = await cw.post("/api/v1/resolutions", {
        resolutionKey: key,
        title: `Decision ${key}`,
        decisionStatement: "A recorded decision.",
        rationale: "Recorded for the tamper scenario.",
        authority: "Compliance Officer, under Financial Regulation 12",
        proofNodeKeys: [PROOF],
      });
      assert.equal(openedRes.status, 201, openedRes.text);
      const closed = await cw.post(`/api/v1/resolutions/${enc(key)}/close`, { outcome: "closed", rationale: "The decision is taken and stands closed." });
      assert.equal(closed.status, 201, closed.text);
      return closed.body.resolution;
    };
    await closeAResolution("resolution:tamper-source");
    await closeAResolution("resolution:clean-source");

    const orderBody = (orderKey: string, resolutionKey: string, extra: Record<string, unknown> = {}) => ({
      orderKey,
      idempotencyKey: `idem:${orderKey}`,
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "A change under a decision that must verify" },
      resolutionKey,
      ...extra,
    });
    await mustNodeControl(cw);
    async function mustNodeControl(client: Awaited<ReturnType<typeof env.as>>) {
      const created = await client.post("/api/v1/graph/nodes", { nodeKey: CONTROL, kind: "control", title: "Dual sign-off control" });
      assert.equal(created.status, 201, created.text);
    }

    // A bound resolution tampered after the order was requested: authorization refuses, and the order stands requested.
    const orderF = "execution-order:tamper-resolution";
    assert.equal((await cw.post("/api/v1/executions/orders", orderBody(orderF, "resolution:tamper-source"))).status, 201);
    await store.run("DROP TRIGGER resolution_paths_no_update");
    await store.run("UPDATE resolution_paths SET title = ? WHERE resolution_key = ?", "A decision that was never taken", "resolution:tamper-source");
    const authorizeF = await reviewer.post(`/api/v1/executions/orders/${enc(orderF)}/authorize`, {});
    assert.equal(authorizeF.status, 409, authorizeF.text);
    assert.equal(authorizeF.body.error.code, "EXECUTION_AUTHORIZATION_SOURCE_INVALID");
    const fNow = await cw.get(`/api/v1/executions/orders/${enc(orderF)}`);
    assert.equal(fNow.body.order.state, "requested", "the refused authorization wrote no version");

    // A bound evaluation tampered after authorization: dispatch refuses on the record.
    const evaluationRes = await cw.post("/api/v1/aoda/evaluations", {
      evaluationKey: EVALUATION,
      title: "Choose the remediation",
      rationale: "The institution records how the candidate remediations compare.",
      weights: WEIGHTS,
      candidates: CANDIDATES,
    });
    assert.equal(evaluationRes.status, 201, evaluationRes.text);
    const orderG = "execution-order:tamper-evaluation";
    assert.equal((await cw.post("/api/v1/executions/orders", orderBody(orderG, "resolution:clean-source", { evaluationKey: EVALUATION }))).status, 201);
    assert.equal((await reviewer.post(`/api/v1/executions/orders/${enc(orderG)}/authorize`, {})).status, 201);
    await store.run("DROP TRIGGER aoda_evaluations_no_update");
    await store.run("UPDATE aoda_evaluations SET title = ? WHERE evaluation_key = ?", "An evaluation that was never recorded", EVALUATION);
    const dispatchG = await cw.post(`/api/v1/executions/orders/${enc(orderG)}/dispatch`, {});
    assert.equal(dispatchG.status, 409, dispatchG.text);
    assert.equal(dispatchG.body.error.code, "EXECUTION_EVALUATION_SOURCE_INVALID");
    const gNow = await cw.get(`/api/v1/executions/orders/${enc(orderG)}`);
    assert.equal(gNow.body.order.state, "refused");
    assert.deepEqual(gNow.body.order.refusal.reasonCodes, ["EXECUTION_EVALUATION_SOURCE_INVALID"]);

    // The order's own stored version tampered: building on it fails closed and writes nothing.
    const orderH = "execution-order:tamper-self";
    assert.equal((await cw.post("/api/v1/executions/orders", orderBody(orderH, "resolution:clean-source"))).status, 201);
    await store.run("DROP TRIGGER execution_orders_no_update");
    await store.run("UPDATE execution_orders SET target_key = ? WHERE order_key = ?", "control:somewhere-else", orderH);
    const amendH = await cw.post(`/api/v1/executions/orders/${enc(orderH)}/amend`, {
      actionKind: "apply_node_version",
      targetKey: CONTROL,
      payload: { kind: "control", title: "Building on a tampered record" },
      note: "This amendment must never be written.",
    });
    assert.equal(amendH.status, 409, amendH.text);
    assert.equal(amendH.body.error.code, "EXECUTION_INTEGRITY_FAILURE");
    const hVersions = await cw.get(`/api/v1/executions/orders/${enc(orderH)}/versions`);
    assert.equal(hVersions.body.versions.length, 1, "the refused operation wrote no new version");
  } finally {
    await env.close();
  }
});
