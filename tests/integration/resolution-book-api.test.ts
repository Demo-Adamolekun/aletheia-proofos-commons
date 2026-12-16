// Resolution Book record layer (RFC-001, Slice 3 of the
// compliance-engine build) — end to end over HTTP.
//
// The scenario: AOCA detection (Slice 2) has fired on a high-risk
// transaction executed with a single approval where the policy
// requires two, one from Compliance and one from Finance. The
// finding stands open in the Integrity Graph. A resolution is opened
// against it in the Resolution Book — bound to the finding's version
// and hash, citing the proof packet — and is then approved, met with
// recorded dissent, answered, and amended, each act a new version
// with the full history carried forward. Closing the resolution
// disposes of the finding through AOCA's own flow: the finding gains
// a "resolved" version whose disposition names the resolution, and
// the resolution's closure version records the disposal. Nothing in
// either record is ever edited.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { resolutionVersionHash, type ResolutionPath } from "../../src/server/domain/resolution-book.js";

const PROOF = "proof:pkt-rb-1";
const POLICY = "policy:high-risk-two-approvals";
const CONTROL = "control:dual-signoff";
const TXN = "execution:txn-101";
const FINDING = `aoca:${POLICY}:${TXN}`;
const RESOLUTION = "resolution:txn-101";
const MATTER = "matter:txn-review";

test("resolution book: a finding is resolved through the book, with the full history verifiable", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    assert.equal((await anon.post("/api/v1/resolutions", {})).status, 401);

    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");

    const node = (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => ({ nodeKey: key, kind, title, ...extra });
    const mustNode = async (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => {
      const created = await cw.post("/api/v1/graph/nodes", node(key, kind, title, extra));
      assert.equal(created.status, 201, created.text);
      return created.body.node;
    };
    const mustEdge = async (edgeType: string, fromNodeKey: string, toNodeKey: string) => {
      const created = await cw.post("/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: [PROOF] });
      assert.equal(created.status, 201, created.text);
      return created.body.edge;
    };

    // The institution and the violating practice, as recorded state.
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
    assert.equal(finding.version, 1);
    assert.equal(finding.attributes.status, "open");

    const openBody = (overrides: Record<string, unknown> = {}) => ({
      resolutionKey: RESOLUTION,
      title: "Remediate the single-approval execution",
      decisionStatement: "Transaction 101 stands; dual sign-off retraining is adopted for all high-risk executions.",
      rationale: "The execution settled before the finding was raised, and reversal would breach settlement finality; the recorded practice is corrected going forward.",
      authority: "Compliance Officer, under Financial Regulation 12",
      expectedOutcome: "No further single-approval executions in the following quarter.",
      contradictionNodeKey: FINDING,
      proofNodeKeys: [PROOF],
      ...overrides,
    });

    // Open refusals: the book records only decisions bound to proof
    // and to a real contradiction.
    assert.equal((await auditor.post("/api/v1/resolutions", openBody())).status, 403, "the auditor reads the book but may not write in it");
    const noProof = await cw.post("/api/v1/resolutions", openBody({ proofNodeKeys: [] }));
    assert.equal(noProof.status, 400, noProof.text);
    assert.equal(noProof.body.error.code, "RESOLUTION_PROOF_REQUIRED");
    const missingProof = await cw.post("/api/v1/resolutions", openBody({ proofNodeKeys: ["proof:not-recorded"] }));
    assert.equal(missingProof.status, 400, missingProof.text);
    assert.equal(missingProof.body.error.code, "RESOLUTION_PROOF_UNRESOLVED");
    const notProof = await cw.post("/api/v1/resolutions", openBody({ proofNodeKeys: [POLICY] }));
    assert.equal(notProof.status, 400, notProof.text);
    assert.equal(notProof.body.error.code, "RESOLUTION_PROOF_NOT_PROOF");
    const notAContradiction = await cw.post("/api/v1/resolutions", openBody({ contradictionNodeKey: POLICY }));
    assert.equal(notAContradiction.status, 400, notAContradiction.text);
    assert.equal(notAContradiction.body.error.code, "RESOLUTION_NOT_A_CONTRADICTION");
    const missingFinding = await cw.post("/api/v1/resolutions", openBody({ contradictionNodeKey: "contradiction:not-recorded" }));
    assert.equal(missingFinding.status, 404, missingFinding.text);
    const shortRationale = await cw.post("/api/v1/resolutions", openBody({ rationale: "ok" }));
    assert.equal(shortRationale.status, 400, shortRationale.text);
    assert.equal(shortRationale.body.error.code, "RESOLUTION_RATIONALE_REQUIRED");

    // Open: version 1, bound to the finding as it stands.
    const opened = await cw.post("/api/v1/resolutions", openBody());
    assert.equal(opened.status, 201, opened.text);
    const v1 = opened.body.resolution as ResolutionPath;
    assert.equal(v1.version, 1);
    assert.equal(v1.state, "open");
    assert.equal(v1.contradictionNodeKey, FINDING);
    assert.equal(v1.contradictionVersion, 1);
    assert.equal(v1.contradictionRecordHash, finding.recordHash, "the resolution is bound to the finding's sealed hash");
    assert.equal(v1.matterId, MATTER, "the matter is inherited from the finding");
    assert.equal(v1.operation.kind, "opened");
    assert.deepEqual(v1.approvals, []);
    assert.deepEqual(v1.dissents, []);

    const duplicate = await cw.post("/api/v1/resolutions", openBody());
    assert.equal(duplicate.status, 409, duplicate.text);
    assert.equal(duplicate.body.error.code, "RESOLUTION_KEY_EXISTS");

    // Approval, dissent, an answer to the dissent, an amendment —
    // each a new version, the history carried forward intact.
    assert.equal((await auditor.post(`/api/v1/resolutions/${RESOLUTION}/approvals`, { role: "Compliance Officer" })).status, 403);
    const approved = await cw.post(`/api/v1/resolutions/${RESOLUTION}/approvals`, { role: "Compliance Officer" });
    assert.equal(approved.status, 201, approved.text);
    assert.equal(approved.body.resolution.version, 2);
    assert.equal(approved.body.resolution.approvals.length, 1);
    assert.equal(approved.body.resolution.approvals[0].recordedBy, env.users.caseworker.id);
    assert.equal(approved.body.resolution.approvals[0].role, "Compliance Officer");

    const dissented = await cw.post(`/api/v1/resolutions/${RESOLUTION}/dissent`, {
      statement: "The transaction should have been reversed; letting it stand rewards the practice that produced it.",
      role: "Finance Director",
    });
    assert.equal(dissented.status, 201, dissented.text);
    assert.equal(dissented.body.resolution.version, 3);
    assert.equal(dissented.body.resolution.dissents.length, 1);
    assert.equal(dissented.body.resolution.dissents[0].answersIndex, null);

    const badAnswer = await cw.post(`/api/v1/resolutions/${RESOLUTION}/dissent`, { statement: "An answer to nothing.", answersIndex: 4 });
    assert.equal(badAnswer.status, 400, badAnswer.text);
    assert.equal(badAnswer.body.error.code, "RESOLUTION_DISSENT_NOT_FOUND");

    const answered = await cw.post(`/api/v1/resolutions/${RESOLUTION}/dissent`, {
      statement: "Reversal would breach settlement finality with the counterparty; the decision stands and the dissent is recorded with it.",
      answersIndex: 0,
    });
    assert.equal(answered.status, 201, answered.text);
    assert.equal(answered.body.resolution.version, 4);
    assert.equal(answered.body.resolution.dissents.length, 2);
    assert.equal(answered.body.resolution.dissents[1].answersIndex, 0);
    assert.equal(
      answered.body.resolution.dissents[0].statement,
      "The transaction should have been reversed; letting it stand rewards the practice that produced it.",
      "the answered dissent stands exactly as recorded",
    );

    const emptyAmendment = await cw.post(`/api/v1/resolutions/${RESOLUTION}/amend`, { note: "Correcting the record." });
    assert.equal(emptyAmendment.status, 400, emptyAmendment.text);
    assert.equal(emptyAmendment.body.error.code, "RESOLUTION_AMENDMENT_EMPTY");
    const amended = await cw.post(`/api/v1/resolutions/${RESOLUTION}/amend`, {
      decisionStatement: "Transaction 101 stands; dual sign-off retraining is adopted, and the control is tightened to block single-approval release.",
      note: "The control change was agreed after the dissent was answered; the statement is corrected to include it.",
    });
    assert.equal(amended.status, 201, amended.text);
    assert.equal(amended.body.resolution.version, 5);
    assert.ok(amended.body.resolution.decisionStatement.includes("tightened to block single-approval release"));
    assert.equal(amended.body.resolution.dissents.length, 2, "the amendment carries the dissent history forward untouched");
    assert.equal(amended.body.resolution.approvals.length, 1);
    assert.equal(amended.body.resolution.operation.kind, "amended");

    // The list and the by-contradiction filter see the open book.
    const listed = await cw.get("/api/v1/resolutions?state=open");
    assert.deepEqual((listed.body.resolutions as ResolutionPath[]).map((r) => r.resolutionKey), [RESOLUTION]);
    const byFinding = await cw.get(`/api/v1/resolutions?contradictionNodeKey=${encodeURIComponent(FINDING)}`);
    assert.equal(byFinding.body.resolutions.length, 1);

    // Closure: the resolution closes, and the finding is disposed
    // through AOCA's own flow as part of the same decision.
    const closed = await cw.post(`/api/v1/resolutions/${RESOLUTION}/close`, {
      outcome: "closed",
      rationale: "Retraining is delivered and the tightened control is in force; the finding is resolved on the strength of this record.",
    });
    assert.equal(closed.status, 201, closed.text);
    const v6 = closed.body.resolution as ResolutionPath;
    assert.equal(v6.version, 6);
    assert.equal(v6.state, "closed");
    assert.equal(v6.operation.kind, "closed");
    assert.equal(v6.operation.findingDisposition, "disposed");
    assert.equal(v6.operation.findingVersionAtClose, 1);

    const findingAfter = await cw.get(`/api/v1/graph/nodes/${FINDING}`);
    assert.equal(findingAfter.body.node.version, 2, "the disposition is a new version of the finding, never an edit");
    assert.equal(findingAfter.body.node.attributes.status, "resolved");
    assert.equal(findingAfter.body.node.attributes.disposition.kind, "resolved");
    assert.ok(
      String(findingAfter.body.node.attributes.disposition.rationale).includes(RESOLUTION),
      "the finding's disposition names the resolution that disposed of it",
    );

    // The full history stands and every version verifies.
    const versionsRes = await cw.get(`/api/v1/resolutions/${RESOLUTION}/versions`);
    const versions = versionsRes.body.versions as ResolutionPath[];
    assert.equal(versions.length, 6);
    assert.deepEqual(versions.map((r) => r.operation.kind), ["opened", "approval", "dissent", "dissent", "amended", "closed"]);
    for (let i = 0; i < versions.length; i++) {
      const record = versions[i]!;
      assert.equal(record.version, i + 1);
      assert.equal(record.lineageParentId, i === 0 ? null : versions[i - 1]!.id, "the lineage chains each version to the one it supersedes");
      assert.equal(resolutionVersionHash(record), record.recordHash, `version ${record.version} verifies against its stored hash`);
    }

    // A closed resolution is terminal: every operation refuses.
    for (const [path, body] of [
      ["approvals", { role: "Compliance Officer" }],
      ["dissent", { statement: "Too late." }],
      ["amend", { title: "Too late", note: "Too late." }],
      ["close", { outcome: "closed", rationale: "Closing a closed resolution." }],
      ["withdraw", { rationale: "Withdrawing a closed resolution." }],
    ] as const) {
      const refused = await cw.post(`/api/v1/resolutions/${RESOLUTION}/${path}`, body);
      assert.equal(refused.status, 409, `${path}: ${refused.text}`);
      assert.equal(refused.body.error.code, "RESOLUTION_NOT_OPEN");
    }

    // A second resolution against the now-disposed finding closes
    // without writing anything to the finding again.
    const second = await cw.post("/api/v1/resolutions", openBody({ resolutionKey: "resolution:txn-101-followup", title: "Follow-up review of transaction 101" }));
    assert.equal(second.status, 201, second.text);
    const secondClosed = await cw.post("/api/v1/resolutions/resolution:txn-101-followup/close", {
      outcome: "closed_with_exceptions",
      rationale: "The follow-up confirms the remediation, with the dissent noted as an exception carried on the record.",
    });
    assert.equal(secondClosed.status, 201, secondClosed.text);
    assert.equal(secondClosed.body.resolution.state, "closed_with_exceptions");
    assert.equal(secondClosed.body.resolution.operation.findingDisposition, "already_disposed");
    const findingVersions = await cw.get(`/api/v1/graph/nodes/${FINDING}/versions`);
    assert.equal(findingVersions.body.versions.length, 2, "no second disposition was written to the finding");

    // A standalone resolution (no contradiction link) opens and
    // withdraws; a withdrawal without a reason is refused.
    const standalone = await cw.post("/api/v1/resolutions", {
      resolutionKey: "resolution:policy-review",
      title: "Quarterly policy review cadence",
      decisionStatement: "Policy reviews move to a quarterly cadence.",
      rationale: "The annual cadence let the dual sign-off practice drift for two quarters before it was detected.",
      authority: "Compliance Officer, under Financial Regulation 12",
      proofNodeKeys: [PROOF],
    });
    assert.equal(standalone.status, 201, standalone.text);
    assert.equal(standalone.body.resolution.contradictionNodeKey, null);
    const reasonless = await cw.post("/api/v1/resolutions/resolution:policy-review/withdraw", { rationale: "no" });
    assert.equal(reasonless.status, 400, reasonless.text);
    assert.equal(reasonless.body.error.code, "RESOLUTION_RATIONALE_REQUIRED");
    const withdrawn = await cw.post("/api/v1/resolutions/resolution:policy-review/withdraw", {
      rationale: "The cadence change is folded into the remediation decision above; this record is withdrawn as duplicative.",
    });
    assert.equal(withdrawn.status, 201, withdrawn.text);
    assert.equal(withdrawn.body.resolution.state, "withdrawn");
    assert.equal(withdrawn.body.resolution.operation.kind, "withdrawn");

    // Tenant isolation: the book of an institution the caller does
    // not belong to is refused, and its keys are invisible from a
    // tenant that does not hold them.
    const store = env.app.context.store;
    await store.run("INSERT INTO tenants (id, display_name, created_at) VALUES (?, ?, ?)", "tenant-b", "Tenant B (synthetic)", "2026-11-20T15:00:00.000Z");
    await store.run("INSERT INTO user_tenants (user_id, tenant_id, granted_at) VALUES (?, ?, ?)", env.users.caseworker2.id, "tenant-b", "2026-11-20T15:00:00.000Z");
    const foreignRead = await cw.get("/api/v1/resolutions?tenantId=tenant-b");
    assert.equal(foreignRead.status, 403, foreignRead.text);
    const cw2 = await env.as("caseworker2");
    const invisible = await cw2.get(`/api/v1/resolutions/${RESOLUTION}?tenantId=tenant-b`);
    assert.equal(invisible.status, 404, invisible.text);
  } finally {
    await env.close();
  }
});

test("resolution book: an operation over a tampered version fails closed and writes nothing", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const proof = await cw.post("/api/v1/graph/nodes", { nodeKey: PROOF, kind: "proof", title: "Proof packet (synthetic)" });
    assert.equal(proof.status, 201, proof.text);
    const opened = await cw.post("/api/v1/resolutions", {
      resolutionKey: "resolution:tamper-check",
      title: "A decision under review",
      decisionStatement: "The decision as recorded.",
      rationale: "The rationale as recorded at opening.",
      authority: "Compliance Officer, under Financial Regulation 12",
      proofNodeKeys: [PROOF],
    });
    assert.equal(opened.status, 201, opened.text);

    // Tamper with the stored version, bypassing the append-only
    // trigger the way an attacker with raw database access would
    // have to: the title no longer matches the version's sealed hash.
    const store = env.app.context.store;
    await store.run("DROP TRIGGER resolution_paths_no_update");
    await store.run("UPDATE resolution_paths SET title = ? WHERE resolution_key = ?", "A decision that was never recorded", "resolution:tamper-check");

    const attempt = await cw.post("/api/v1/resolutions/resolution:tamper-check/approvals", { role: "Compliance Officer" });
    assert.equal(attempt.status, 409, attempt.text);
    assert.equal(attempt.body.error.code, "RESOLUTION_INTEGRITY_FAILURE");

    const versions = await cw.get("/api/v1/resolutions/resolution:tamper-check/versions");
    assert.equal(versions.body.versions.length, 1, "the refused operation wrote no new version");
  } finally {
    await env.close();
  }
});
