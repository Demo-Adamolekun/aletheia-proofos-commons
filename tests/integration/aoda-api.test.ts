// AODA evaluation records (directive §12, Slice 4 of the
// compliance-engine build) — end to end over HTTP, extending the
// Slice 3 scenario: AOCA detection has fired on a high-risk
// transaction executed with a single approval where the policy
// requires two. A resolution is opened against the finding, and an
// AODA evaluation of the candidate interventions is recorded
// against both — bound to the finding's version and hash and to the
// resolution's. The recorded weights and criterion values produce
// the sealed result: a recommendation with its decomposition, the
// Pareto frontier, and the sensitivity record. An amendment
// re-weighs and recomputes as a new version; a withdrawal stands as
// the terminal version. The guardrail is exercised over the wire:
// a candidate that names a person or an organization as its subject
// is refused, and nothing about the evaluation authorises or
// executes anything.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { aodaVersionHash, type AodaEvaluation } from "../../src/server/domain/aoda.js";

const PROOF = "proof:pkt-rb-1";
const POLICY = "policy:high-risk-two-approvals";
const CONTROL = "control:dual-signoff";
const TXN = "execution:txn-101";
const FINDING = `aoca:${POLICY}:${TXN}`;
const RESOLUTION = "resolution:txn-101";
const EVALUATION = "aoda:txn-101";
const MATTER = "matter:txn-review";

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
  {
    candidateKey: "intervention:reverse-transaction",
    subjectKind: "intervention",
    title: "Reverse transaction 101 with the counterparty",
    permitted: true,
    values: { benefit: 60, effectiveness: 80, fairness: 40, reversibility: 20, learning: 50, cost: 70, risk: 60, uncertainty: 50 },
    evidenceRefs: [PROOF],
  },
  {
    candidateKey: "intervention:suspend-approver",
    subjectKind: "intervention",
    title: "Suspend the approver pending review",
    permitted: false,
    constraint: "An employment measure follows the institution's separate employment process; it is not a permissible corrective intervention for this finding.",
    values: null,
    evidenceRefs: [],
  },
  {
    candidateKey: "intervention:replace-vendor",
    subjectKind: "intervention",
    title: "Replace the settlement vendor",
    permitted: true,
    values: { benefit: 50, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 50, risk: 50, uncertainty: 50 },
    evidenceRefs: [],
  },
];

test("aoda: an evaluation of interventions is recorded against a finding and its resolution, and recomputes on amendment", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    assert.equal((await anon.post("/api/v1/aoda/evaluations", {})).status, 401);

    const cw = await env.as("caseworker");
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
      decisionStatement: "Transaction 101 stands; the remediation is chosen from the evaluated interventions.",
      rationale: "The execution settled before the finding was raised; the recorded practice is corrected going forward.",
      authority: "Compliance Officer, under Financial Regulation 12",
      contradictionNodeKey: FINDING,
      proofNodeKeys: [PROOF],
    });
    assert.equal(opened.status, 201, opened.text);
    const resolution = opened.body.resolution;

    const createBody = (overrides: Record<string, unknown> = {}) => ({
      evaluationKey: EVALUATION,
      title: "Choose the remediation for transaction 101",
      rationale: "The finding stands open; the institution records how the candidate remediations compare before the decision is taken.",
      contradictionNodeKey: FINDING,
      resolutionKey: RESOLUTION,
      weights: WEIGHTS,
      candidates: CANDIDATES,
      ...overrides,
    });

    // The guardrail, over the wire: AODA evaluates interventions only.
    const personCandidate = await cw.post("/api/v1/aoda/evaluations", createBody({ candidates: [{ ...CANDIDATES[0], subjectKind: "person" }] }));
    assert.equal(personCandidate.status, 400, personCandidate.text);
    assert.equal(personCandidate.body.error.code, "AODA_SUBJECT_NOT_INTERVENTION");
    const orgCandidate = await cw.post("/api/v1/aoda/evaluations", createBody({ candidates: [{ ...CANDIDATES[0], subjectKind: "organization" }] }));
    assert.equal(orgCandidate.status, 400, orgCandidate.text);
    assert.equal(orgCandidate.body.error.code, "AODA_SUBJECT_NOT_INTERVENTION");
    const smuggledField = await cw.post("/api/v1/aoda/evaluations", createBody({ candidates: [{ ...CANDIDATES[0], personId: "actor:co-1" }] }));
    assert.equal(smuggledField.status, 400, smuggledField.text);
    assert.equal(smuggledField.body.error.code, "AODA_CANDIDATE_FIELD_UNKNOWN");

    // Binding refusals: the evaluation binds only to records that are there, of the right kind.
    const missingFinding = await cw.post("/api/v1/aoda/evaluations", createBody({ contradictionNodeKey: "contradiction:not-recorded" }));
    assert.equal(missingFinding.status, 404, missingFinding.text);
    const notAContradiction = await cw.post("/api/v1/aoda/evaluations", createBody({ contradictionNodeKey: POLICY }));
    assert.equal(notAContradiction.status, 400, notAContradiction.text);
    assert.equal(notAContradiction.body.error.code, "AODA_NOT_A_CONTRADICTION");
    const missingResolution = await cw.post("/api/v1/aoda/evaluations", createBody({ resolutionKey: "resolution:not-recorded" }));
    assert.equal(missingResolution.status, 404, missingResolution.text);
    const badWeights = await cw.post("/api/v1/aoda/evaluations", createBody({ weights: { ...WEIGHTS, reputation: 5 } }));
    assert.equal(badWeights.status, 400, badWeights.text);
    assert.equal(badWeights.body.error.code, "AODA_CRITERION_UNKNOWN");
    assert.equal((await auditor.post("/api/v1/aoda/evaluations", createBody())).status, 403, "the auditor reads evaluations but may not record them");

    // Create: version 1, bound to the finding and the resolution as they stand, result computed and sealed in.
    const created = await cw.post("/api/v1/aoda/evaluations", createBody());
    assert.equal(created.status, 201, created.text);
    const v1 = created.body.evaluation as AodaEvaluation;
    assert.equal(v1.version, 1);
    assert.equal(v1.state, "recorded");
    assert.equal(v1.contradictionNodeKey, FINDING);
    assert.equal(v1.contradictionVersion, 1);
    assert.equal(v1.contradictionRecordHash, finding.recordHash);
    assert.equal(v1.resolutionKey, RESOLUTION);
    assert.equal(v1.resolutionVersion, 1);
    assert.equal(v1.resolutionRecordHash, resolution.recordHash);
    assert.equal(v1.matterId, MATTER, "the matter is inherited from the finding");
    assert.equal(v1.operation.kind, "created");
    assert.equal(v1.result.outcome, "recommended");
    assert.equal(v1.result.recommendedCandidateKey, "intervention:retrain-and-tighten");
    const top = v1.result.candidates.find((entry) => entry.candidateKey === "intervention:retrain-and-tighten")!;
    assert.equal(top.utility, 580, "3*80 + 2*70 + 2*90 + 1*90 + 1*80 - (2*30 + 3*20 + 1*30)");
    assert.equal(top.contributions?.risk, -60, "the utility decomposes into the recorded weights and values");
    assert.equal(top.rank, 1);
    const reversal = v1.result.candidates.find((entry) => entry.candidateKey === "intervention:reverse-transaction")!;
    assert.equal(reversal.utility, 120);
    assert.equal(reversal.rank, 2);
    const barred = v1.result.candidates.find((entry) => entry.candidateKey === "intervention:suspend-approver")!;
    assert.equal(barred.status, "excluded_constraint");
    assert.equal(barred.utility, null);
    const unevidenced = v1.result.candidates.find((entry) => entry.candidateKey === "intervention:replace-vendor")!;
    assert.equal(unevidenced.status, "excluded_evidence");
    assert.equal(aodaVersionHash(v1), v1.recordHash, "version 1 verifies against its stored hash");

    const duplicate = await cw.post("/api/v1/aoda/evaluations", createBody());
    assert.equal(duplicate.status, 409, duplicate.text);
    assert.equal(duplicate.body.error.code, "AODA_KEY_EXISTS");

    // The auditor reads the evaluation and its result.
    const read = await auditor.get(`/api/v1/aoda/evaluations/${EVALUATION}`);
    assert.equal(read.status, 200, read.text);
    assert.equal(read.body.evaluation.result.recommendedCandidateKey, "intervention:retrain-and-tighten");

    // Amendment: the risk weight falls, the result recomputes, the bindings carry forward.
    const amended = await cw.post(`/api/v1/aoda/evaluations/${EVALUATION}/amend`, {
      title: "Choose the remediation for transaction 101",
      rationale: "The finding stands open; the institution records how the candidate remediations compare before the decision is taken.",
      weights: { ...WEIGHTS, risk: 1 },
      candidates: CANDIDATES,
      note: "The risk weight is corrected to the committee's recorded scale; the evaluation is recomputed on the corrected weights.",
    });
    assert.equal(amended.status, 201, amended.text);
    const v2 = amended.body.evaluation as AodaEvaluation;
    assert.equal(v2.version, 2);
    assert.equal(v2.lineageParentId, v1.id);
    assert.equal(v2.operation.kind, "amended");
    assert.equal(v2.contradictionRecordHash, finding.recordHash, "the finding binding carries forward untouched");
    assert.equal(v2.resolutionRecordHash, resolution.recordHash);
    const topV2 = v2.result.candidates.find((entry) => entry.candidateKey === "intervention:retrain-and-tighten")!;
    assert.equal(topV2.utility, 620, "the recomputation follows the amended weights: 730 - (60 + 20 + 30)");

    // The list filters see the recorded evaluation.
    const byOutcome = await cw.get("/api/v1/aoda/evaluations?outcome=recommended");
    assert.deepEqual((byOutcome.body.evaluations as AodaEvaluation[]).map((entry) => entry.evaluationKey), [EVALUATION]);
    const byFinding = await cw.get(`/api/v1/aoda/evaluations?contradictionNodeKey=${encodeURIComponent(FINDING)}`);
    assert.equal(byFinding.body.evaluations.length, 1);
    const byResolution = await cw.get(`/api/v1/aoda/evaluations?resolutionKey=${encodeURIComponent(RESOLUTION)}`);
    assert.equal(byResolution.body.evaluations.length, 1);

    // Withdrawal: terminal, with its reason recorded.
    const reasonless = await cw.post(`/api/v1/aoda/evaluations/${EVALUATION}/withdraw`, { rationale: "no" });
    assert.equal(reasonless.status, 400, reasonless.text);
    assert.equal(reasonless.body.error.code, "AODA_RATIONALE_REQUIRED");
    const withdrawn = await cw.post(`/api/v1/aoda/evaluations/${EVALUATION}/withdraw`, {
      rationale: "The committee took the decision on the amended record and a fresh evaluation will be recorded if the finding reopens.",
    });
    assert.equal(withdrawn.status, 201, withdrawn.text);
    assert.equal(withdrawn.body.evaluation.state, "withdrawn");
    assert.equal(withdrawn.body.evaluation.operation.kind, "withdrawn");

    const amendAfterWithdraw = await cw.post(`/api/v1/aoda/evaluations/${EVALUATION}/amend`, {
      title: "Too late",
      rationale: "Amending a withdrawn evaluation.",
      weights: WEIGHTS,
      candidates: CANDIDATES,
      note: "Too late.",
    });
    assert.equal(amendAfterWithdraw.status, 409, amendAfterWithdraw.text);
    assert.equal(amendAfterWithdraw.body.error.code, "AODA_NOT_RECORDED");

    // The full history stands and every version verifies.
    const versionsRes = await cw.get(`/api/v1/aoda/evaluations/${EVALUATION}/versions`);
    const versions = versionsRes.body.versions as AodaEvaluation[];
    assert.equal(versions.length, 3);
    assert.deepEqual(versions.map((entry) => entry.operation.kind), ["created", "amended", "withdrawn"]);
    for (let i = 0; i < versions.length; i++) {
      const record = versions[i]!;
      assert.equal(record.version, i + 1);
      assert.equal(record.lineageParentId, i === 0 ? null : versions[i - 1]!.id);
      assert.equal(aodaVersionHash(record), record.recordHash, `version ${record.version} verifies against its stored hash`);
    }

    // Tenant isolation, as with the other record layers.
    const store = env.app.context.store;
    await store.run("INSERT INTO tenants (id, display_name, created_at) VALUES (?, ?, ?)", "tenant-b", "Tenant B (synthetic)", "2026-11-20T15:00:00.000Z");
    await store.run("INSERT INTO user_tenants (user_id, tenant_id, granted_at) VALUES (?, ?, ?)", env.users.caseworker2.id, "tenant-b", "2026-11-20T15:00:00.000Z");
    const foreignRead = await cw.get("/api/v1/aoda/evaluations?tenantId=tenant-b");
    assert.equal(foreignRead.status, 403, foreignRead.text);
    const cw2 = await env.as("caseworker2");
    const invisible = await cw2.get(`/api/v1/aoda/evaluations/${EVALUATION}?tenantId=tenant-b`);
    assert.equal(invisible.status, 404, invisible.text);
  } finally {
    await env.close();
  }
});

test("aoda: an amendment over a tampered version fails closed and writes nothing", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const created = await cw.post("/api/v1/aoda/evaluations", {
      evaluationKey: "aoda:tamper-check",
      title: "An evaluation under review",
      rationale: "The rationale as recorded at creation.",
      weights: WEIGHTS,
      candidates: [CANDIDATES[0]],
    });
    assert.equal(created.status, 201, created.text);

    // Tamper with the stored version, bypassing the append-only
    // trigger the way an attacker with raw database access would
    // have to: the title no longer matches the version's sealed hash.
    const store = env.app.context.store;
    await store.run("DROP TRIGGER aoda_evaluations_no_update");
    await store.run("UPDATE aoda_evaluations SET title = ? WHERE evaluation_key = ?", "An evaluation that was never recorded", "aoda:tamper-check");

    const attempt = await cw.post("/api/v1/aoda/evaluations/aoda:tamper-check/amend", {
      title: "An evaluation under review",
      rationale: "The rationale as recorded at creation.",
      weights: WEIGHTS,
      candidates: [CANDIDATES[0]],
      note: "Building on a tampered record.",
    });
    assert.equal(attempt.status, 409, attempt.text);
    assert.equal(attempt.body.error.code, "AODA_INTEGRITY_FAILURE");

    const versions = await cw.get("/api/v1/aoda/evaluations/aoda:tamper-check/versions");
    assert.equal(versions.body.versions.length, 1, "the refused operation wrote no new version");
  } finally {
    await env.close();
  }
});
