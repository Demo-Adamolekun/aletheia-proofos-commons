// SPDX-License-Identifier: MPL-2.0
// The Integrated Compliance Scenario (Milestone 12 + the First
// Integration Target) as a permanent regression test: ONE synthetic
// financial-institution matter carried through every stage of the
// chain in a single reconciled run —
//
//   ingest and normalize the operational evidence (financial import)
//   → the institution's relationships in the Integrity Graph
//   → AOCA identifies the policy/practice contradiction (the
//     dual-approval rule, repeatedly violated)
//   → PCA deliberation over the matter (six typed roles, dissent
//     preserved verbatim where it occurs)
//   → interventions constructed (a limited training trial, a control
//     change, and the prohibited removal of the approval requirement)
//   → AODA evaluation (the prohibited intervention is excluded by
//     the mandatory constraint filter before any scoring)
//   → the Resolution Book registers the selected path
//   → the Constitution Engine evaluates the authorization rule
//     (one approver DENIED; two distinct eligible approvers PERMIT)
//   → human authorization at the release gate (no approval DENIED;
//     the proposer's own approval refused; a single approver DENIED;
//     two distinct reviewers PERMIT and the release is delivered)
//   → Governed Execution carries out the authorized intervention
//     (self-authorization refused; a second person authorizes)
//   → the Concordance evidence package is exported and verified by
//     BOTH standalone verifiers (exit 0), and a one-field tamper is
//     rejected by both (exit 1)
//   → the outcome window is measured against the pre-intervention
//     window under the plan declared below, before measuring
//   → the Learning Loop report is generated over the recorded run.
//
// MEASUREMENT PLAN — declared here, before any measurement runs.
//   Institution: Alder Creek Community Bank (fictional), the
//   generator's synthetic institution. Pre-intervention window: the
//   "development" split, seed 20261230, 400 records. Outcome window:
//   the "outcome" split (a remediated period, by construction), same
//   seed and record count, imported only after the intervention has
//   been authorized and executed. Primary measure: the labelled
//   violation rate per 1,000 governed transactions, pre vs outcome,
//   from the datasets' ground truth (measureRemediation). Stop
//   condition: if the outcome window's labelled rate is not lower
//   than the pre window's, the scenario's recorded conclusion is
//   "not yet effective" and this test fails — the measurement is
//   reported as an observed change in rate, never as an effect the
//   intervention caused. The trial is the smallest lawful measurable
//   one: of the lawful interventions, only the selected control
//   change is executed; the training trial is evaluated and compared
//   in AODA but not enacted, and the prohibited removal is excluded
//   outright.
//
// Postgres-only, like the rest of the gate's end-to-end suites:
// runs ONLY when ALETHEIA_TEST_POSTGRES_URL names a disposable
// database. Test identities appear only inside this isolated
// fixture; every human act in the run is performed by the harness's
// own test users through the HTTP API, and no real human step is
// simulated as completed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { envelopeHash } from "../../src/server/crypto/signing.js";
import { readConstitutionLedger, withConstitutionLedger } from "../../src/server/domain/constitution-store.js";
import { getPolicyEvaluation, recordPolicyEvaluation, syncPolicyDocuments } from "../../src/server/domain/constitution-engine-store.js";
import type { PolicyDocument } from "../../src/server/domain/constitution-engine.js";
import { getFinancialDataset } from "../../src/server/domain/financial-import.js";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const NODE_VERIFY = join(packageRoot(), "verifier", "aletheia-verify.mjs");
const PY_VERIFY = join(packageRoot(), "verifier", "python", "aletheia_verify.py");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-ics-"));
let counter = 0;

const SEED = 20261230;
const RECORD_COUNT = 400;
const SCENARIO_INSTANT = "2026-06-01T00:00:00.000Z";

/** The institution's intervention-authorization rule, authored as a
 * policy document (rule data an institution declares, not scenario
 * code): authorizing a compliance intervention requires two distinct
 * approvers carrying the operations-supervisor role, the detection
 * report, and the resolution record. */
function scenarioPolicyDocument(): PolicyDocument {
  return {
    schema: "aletheia.policy-document/v1",
    policyId: "AC-INTERVENTION-AUTHORIZATION",
    version: 1,
    effectiveFrom: "2026-01-01T00:00:00.000Z",
    effectiveTo: "2027-01-01T00:00:00.000Z",
    allowRedelegation: false,
    rules: [
      {
        ruleId: "intervention-requires-two-distinct-supervisors",
        action: "authorizeIntervention",
        conditions: {},
        requirements: {
          requiredApprovals: 2,
          requiredRoles: ["operations-supervisor"],
          requiredEvidenceKinds: ["detection-report", "resolution-record"],
          requiredChecks: [],
          forbiddenChecks: [],
          forbiddenEvidenceKinds: [],
        },
        exceptions: [],
        provenance: [
          {
            source: "Alder Creek Community Bank (fictional) — operational risk policy, dual-approval control",
            provision: "Authorization of a compliance intervention",
            reference: "policy:ac-dual-approval-v1",
          },
        ],
        priority: null,
      },
    ],
  };
}

function cliVerify(pkg: unknown, keys: unknown, label: string): { nodeStatus: number; pyStatus: number } {
  counter += 1;
  const pkgPath = join(scratch, `pkg-${counter}.json`);
  const keysPath = join(scratch, `keys-${counter}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(keys));
  const node = spawnSync(process.execPath, [NODE_VERIFY, pkgPath, "--trusted-keys", keysPath], { encoding: "utf8" });
  assert.ok(node.status === 0 || node.status === 1, `${label}: the Node standalone verifier must exit 0 or 1, got ${node.status}: ${node.stderr}`);
  const py = spawnSync("python3", ["-I", PY_VERIFY, pkgPath, "--json", "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
  assert.ok(py.status === 0 || py.status === 1, `${label}: the Python standalone verifier must exit 0 or 1, got ${py.status}: ${py.stderr}`);
  return { nodeStatus: node.status, pyStatus: py.status };
}

test("Integrated Compliance Scenario: one matter through the whole chain, blocked and successful runs reconciled", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const cw = await env.as("caseworker");
    const rv1 = await env.as("reviewer1");
    const rv2 = await env.as("reviewer2");
    const auditor = await env.as("auditor");
    const admin = await env.as("admin");
    const store = env.app.context.store;

    // ---- Stage 1 · Ingest and normalize ------------------------------
    const imported = await cw.post("/api/v1/financial/import", { split: "development", seed: SEED, recordCount: RECORD_COUNT });
    assert.equal(imported.status, 201, imported.text);
    const dataset = imported.body.dataset;
    const datasetId = dataset.id as string;
    const matterId = dataset.matterId as string;
    assert.ok(matterId, "the import materializes the scenario matter");
    const detail = await cw.get(`/api/v1/financial/datasets/${datasetId}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.body.summary.recordsEvaluated, RECORD_COUNT);
    assert.ok(detail.body.summary.governedTransactions > 0, "the window carries governed transactions");
    const datasetRow = await getFinancialDataset(store, "default", datasetId);
    assert.ok(datasetRow);
    const tenantId = datasetRow.tenantId;
    const proofKey = `proof:financial-dataset:${datasetId}`;

    // ---- Stage 2 · AOCA contradiction --------------------------------
    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    const detections = run.body.run.detections as { node: { nodeKey: string; attributes: Record<string, unknown> } }[];
    assert.ok(detections.length > 0, "detection finds the scenario's violations");
    const approvalFindings = detections.filter((d) => d.node.attributes["rule"] === "approval_requirement");
    assert.ok(approvalFindings.length > 0, "the dual-approval rule is repeatedly violated in the pre-intervention window");
    const findingKey = approvalFindings[0]!.node.nodeKey;
    const recurrence = detections.find((d) => d.node.attributes["rule"] === "recurring_failure");
    assert.ok(recurrence, "the repeated violations aggregate into a recurrence finding");

    // ---- Stage 3 · PCA deliberation ----------------------------------
    const deliberation = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(deliberation.status, 201, deliberation.text);
    const delib = deliberation.body.deliberation ?? deliberation.body;
    assert.equal(delib.matterId, matterId, "the deliberation is recorded on the scenario matter");
    assert.ok(delib.integrityVerified, "the deliberation's seal verifies on read");
    assert.ok(Array.isArray(delib.contributions) && delib.contributions.length >= 2, "the typed roles contribute to the deliberation");
    const roleKeys = new Set(delib.contributions.map((c: { roleKey: string }) => c.roleKey));
    assert.ok(roleKeys.size >= 2, "more than one typed role is heard");
    assert.ok(delib.synthesis && Array.isArray(delib.synthesis.disagreementRegister), "the synthesis carries its disagreement register");
    assert.ok(delib.synthesis.dissent && Array.isArray(delib.synthesis.dissent.statements), "dissent, where present, is preserved as recorded statements");

    // ---- Stage 4 · AODA evaluation of the interventions --------------
    // The two competing explanations the deliberation stage frames,
    // with their distinct evidence: a training gap (violations by
    // initiators whose recorded training lapsed) against shortcut
    // incentives (violations concentrated where the second approval
    // was treated as friction). The interventions answer them.
    const evaluationKey = `aoda:integrated-scenario-${datasetId}`;
    const aoda = await cw.post("/api/v1/aoda/evaluations", {
      evaluationKey,
      title: "Remediation for the repeated dual-approval violations — Alder Creek (fictional)",
      rationale:
        "Two competing explanations stand on distinct evidence. Training gap: some violating transactions were initiated by staff whose recorded training had lapsed (the detection record). " +
        "Shortcut incentive: the recurrence finding aggregates repeated missing-approval executions by the same initiators, which training alone does not explain. " +
        "Three interventions are evaluated; the third is not a lawful option and is put to the constraint filter, not to scoring.",
      weights: { benefit: 3, effectiveness: 3, fairness: 2, reversibility: 1, learning: 2, cost: 2, risk: 3, uncertainty: 2 },
      candidates: [
        {
          candidateKey: "intervention:training-trial",
          subjectKind: "intervention",
          title: "Limited training trial for initiating staff",
          permitted: true,
          values: { benefit: 55, effectiveness: 45, fairness: 80, reversibility: 95, learning: 75, cost: 30, risk: 25, uncertainty: 55 },
          evidenceRefs: [findingKey],
        },
        {
          candidateKey: "intervention:control-change",
          subjectKind: "intervention",
          title: "Control change: the release path enforces two distinct eligible approvers",
          permitted: true,
          values: { benefit: 80, effectiveness: 85, fairness: 85, reversibility: 60, learning: 55, cost: 55, risk: 20, uncertainty: 30 },
          evidenceRefs: [findingKey],
        },
        {
          candidateKey: "intervention:remove-approval-requirement",
          subjectKind: "intervention",
          title: "Remove the second-approval requirement",
          permitted: false,
          constraint:
            "Mandatory constraint: the dual-approval requirement — two distinct eligible approvers — is a mandatory control under the institution's policy and the obligation the detection enforces. An intervention that removes it is excluded by the constraint filter before scoring, whatever its estimated benefit.",
          values: null,
          evidenceRefs: [findingKey],
        },
      ],
      matterId,
      contradictionNodeKey: findingKey,
      resolutionKey: null,
    });
    assert.equal(aoda.status, 201, aoda.text);
    assert.equal(aoda.body.evaluation.matterId, matterId, "the evaluation is bound to the scenario matter");
    const candidates = aoda.body.evaluation.result.candidates as { candidateKey: string; status: string; rank: number | null }[];
    const byKey = new Map(candidates.map((c) => [c.candidateKey, c]));
    assert.equal(byKey.get("intervention:remove-approval-requirement")!.status, "excluded_constraint", "the prohibited removal is excluded, not merely low-scored");
    assert.equal(byKey.get("intervention:control-change")!.rank, 1, "the control change ranks first on the recorded values");
    assert.equal(aoda.body.evaluation.result.recommendedCandidateKey, "intervention:control-change");

    // ---- Stage 5 · Resolution Book ------------------------------------
    const resolutionKey = `resolution:integrated-scenario-${datasetId}`;
    const opened = await cw.post("/api/v1/resolutions", {
      resolutionKey,
      title: "Enforce two distinct eligible approvers on the release path",
      decisionStatement:
        "The control change selected in the AODA evaluation is adopted: the release path enforces two distinct eligible approvers for governed transactions, effective for the outcome window. The training trial is recorded as the compared alternative, not enacted. Removal of the approval requirement is excluded and is not a path.",
      rationale:
        "Supporting evidence: the detection record (repeated approval_requirement findings and the recurrence aggregation) and the AODA evaluation on the recorded values. " +
        "Contradictory evidence: the training-gap hypothesis is not fully excluded — some violations involve lapsed training — so the outcome window's measurement, not this record, decides whether the control change sufficed. " +
        "Dissent: the training trial's reversibility and learning values were the strongest of any candidate on those criteria; that preference is preserved here rather than averaged away.",
      authority: "Alder Creek Community Bank (fictional) — compliance intervention authorization",
      contradictionNodeKey: findingKey,
      proofNodeKeys: [proofKey],
    });
    assert.equal(opened.status, 201, opened.text);
    const closed = await cw.post(`/api/v1/resolutions/${encodeURIComponent(resolutionKey)}/close`, {
      outcome: "closed",
      rationale: "The decision is taken and stands closed; authorization and execution may now proceed against it.",
    });
    assert.equal(closed.status, 201, closed.text);

    // ---- Stage 6 · Constitution Engine --------------------------------
    const document = scenarioPolicyDocument();
    const text = JSON.stringify(document);
    const ratifiedAt = document.effectiveFrom ?? "2026-01-01T00:00:00.000Z";
    const proposer = { kind: "user" as const, actorId: env.users.caseworker.id, roles: ["caseworker"] };
    const ratifier = { kind: "user" as const, actorId: "seed:integrated-scenario-ratifier", roles: ["admin"] };
    const ledger = await readConstitutionLedger(store, tenantId);
    const alreadyRatified = ledger.snapshotState().versions.some((v) => v.clauseId === "policy-documents.AC-INTERVENTION-AUTHORIZATION" && v.text === text && !v.rolledBack);
    if (!alreadyRatified) {
      const proposal = await withConstitutionLedger(store, tenantId, ratifiedAt, (l) =>
        l.propose(
          {
            tenantId,
            clauseId: "policy-documents.AC-INTERVENTION-AUTHORIZATION",
            proposedText: text,
            changeReason: "Integrated Compliance Scenario (synthetic): the institution's intervention-authorization rule, authored as a policy document so the Constitution Engine evaluates authorization against it.",
            proposedBy: proposer,
            advisoryOrigin: { originKind: "human", originRef: "integrated-scenario", debateRecordId: null },
            emergencyWindow: null,
          },
          ratifiedAt,
        ),
      );
      await withConstitutionLedger(store, tenantId, ratifiedAt, (l) => l.recordShadowReview(proposal.id, { reviewRef: "integrated-scenario:shadow-review", reviewer: proposer }, ratifiedAt));
      await withConstitutionLedger(store, tenantId, ratifiedAt, (l) =>
        l.commit(proposal.id, { actor: proposer, commitRef: "integrated-scenario:commit", dissent: [], rollbackConditions: [{ kind: "time_bound", detail: "Reassess after 90 days" }] }, ratifiedAt),
      );
      await withConstitutionLedger(store, tenantId, ratifiedAt, (l) => l.recordVerification(proposal.id, { verificationRef: "integrated-scenario:verification", passed: true }, ratifiedAt));
      await withConstitutionLedger(store, tenantId, ratifiedAt, (l) => l.ratify(proposal.id, { actor: ratifier, rationale: "Ratified as Integrated Compliance Scenario seed data (synthetic)." }, ratifiedAt));
    }
    await syncPolicyDocuments(store, tenantId, ratifiedAt);
    const ceContext = (approvals: { actorId: string; roles: string[] }[]) => ({
      action: "authorizeIntervention",
      attributes: {},
      approvals,
      evidenceKinds: ["detection-report", "resolution-record"],
      checks: {},
    });
    const supervisorA = { actorId: "actor:ac-operations-supervisor-a", roles: ["operations-supervisor"] };
    const supervisorB = { actorId: "actor:ac-operations-supervisor-b", roles: ["operations-supervisor"] };
    const ceNone = await recordPolicyEvaluation(store, { tenantId, policyId: document.policyId, context: ceContext([]), atInstant: SCENARIO_INSTANT, evaluationId: "evaluation:ics-ce-none", now: SCENARIO_INSTANT });
    assert.equal(ceNone.evaluation.outcome, "DENY", "no approver: the authorization rule denies");
    const ceSingle = await recordPolicyEvaluation(store, { tenantId, policyId: document.policyId, context: ceContext([supervisorA]), atInstant: SCENARIO_INSTANT, evaluationId: "evaluation:ics-ce-single", now: SCENARIO_INSTANT });
    assert.equal(ceSingle.evaluation.outcome, "DENY", "a single approver does not satisfy a two-approver rule");
    const singleTrace = ceSingle.evaluation.trace.find((tr) => tr.ruleId === "intervention-requires-two-distinct-supervisors");
    assert.ok(singleTrace);
    assert.equal(singleTrace.requirements.find((r) => r.requirement === "requiredApprovals")?.satisfied, false, "the trace names the unsatisfied requirement");
    const cePermit = await recordPolicyEvaluation(store, { tenantId, policyId: document.policyId, context: ceContext([supervisorA, supervisorB]), atInstant: SCENARIO_INSTANT, evaluationId: "evaluation:ics-ce-permit", now: SCENARIO_INSTANT });
    assert.equal(cePermit.evaluation.outcome, "PERMIT", "two distinct eligible approvers satisfy the rule");
    const ceStored = await getPolicyEvaluation(store, tenantId, "evaluation:ics-ce-permit");
    assert.equal(ceStored?.evaluation.outcome, "PERMIT", "the sealed evaluation record reads back");

    // ---- Stage 7 · Human authorization at the release gate ------------
    const recipient = { kind: "third_party", name: "Example State Department of Financial Oversight (fictional)", address: "examinations@oversight.example.invalid" };
    const consent = await cw.post(`/api/matters/${matterId}/consents`, {
      subjectName: "Alder Creek Community Bank (fictional)",
      scope: ["release_records_to_third_party"],
      recipient,
      method: "written",
      evidenceReference: "Board-authorized examination release (synthetic)",
    });
    assert.equal(consent.status, 201, consent.text);
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "release_records_to_third_party",
      title: "Release the compliance evidence file to the external examiner",
      recipient,
      content:
        "Compliance evidence file for the dual-approval control review: the detection summary, the AODA evaluation, the closed resolution, and the measurement record for Alder Creek Community Bank (fictional). Synthetic demonstration data only; no real person's information appears.",
      recommendationId: null,
    });
    assert.equal(action.status, 201, action.text);
    const actionId = action.body.action.id as string;
    assert.equal(action.body.action.matterId, matterId);
    assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);

    // Blocked run 1: no approval at all.
    const blockedNone = await rv1.execute(actionId);
    assert.equal(blockedNone.body.decision, "DENY", blockedNone.text);
    assert.ok(blockedNone.body.reasons.includes("APPROVAL_MISSING"), `expected APPROVAL_MISSING, got ${JSON.stringify(blockedNone.body.reasons)}`);

    // Blocked run 2: the proposer cannot approve their own action.
    const selfApproval = await cw.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "I propose it, so I approve it." });
    assert.equal(selfApproval.status, 403, selfApproval.text);

    // Blocked run 3: a single approver, however often they repeat it.
    assert.equal((await rv1.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "First of the two required approvals." })).status, 201);
    const duplicate = await rv1.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "The same approver again." });
    assert.equal(duplicate.status, 409, duplicate.text);
    const blockedSingle = await rv1.execute(actionId);
    assert.equal(blockedSingle.body.decision, "DENY", blockedSingle.text);
    assert.equal(env.deliveries().length, 0, "nothing is delivered while the gate denies");

    // The corrective path: redaction review cleared on the record,
    // then the second distinct reviewer approves.
    const actionDetail = await rv1.get(`/api/actions/${actionId}`);
    const fingerprints = (actionDetail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
    const redaction = await rv1.post(`/api/actions/${actionId}/redaction-reviews`, {
      expectedRevision: 1,
      decision: "cleared",
      acknowledgedFingerprints: fingerprints,
      notes: "Evidence file reviewed against the record before release.",
    });
    assert.equal(redaction.status, 201, redaction.text);
    assert.equal((await rv2.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Second distinct approval; consent and redaction review are on the record." })).status, 201);

    const permitted = await rv1.execute(actionId);
    assert.equal(permitted.body.decision, "PERMIT", permitted.text);
    assert.ok(permitted.body.executionId);
    await env.app.tick();
    const settled = await rv1.get(`/api/actions/${actionId}`);
    assert.equal(settled.body.action.status, "delivered");
    assert.equal(settled.body.receipt.payload.outcome, "DELIVERED");
    assert.equal(env.deliveries().length, 1, "exactly one delivery");

    // ---- Stage 8 · Governed Execution ----------------------------------
    const orderKey = `execution-order:integrated-scenario-${datasetId}`;
    const order = await cw.post("/api/v1/executions/orders", {
      orderKey,
      idempotencyKey: `idem-ics-${datasetId}`,
      actionKind: "apply_node_version",
      targetKey: "policy:ac-dual-approval-v2",
      resolutionKey,
      evaluationKey,
      payload: {
        kind: "policy",
        title: "Dual-approval control v2 — the release path enforces two distinct eligible approvers",
        summary: "The control change selected in the AODA evaluation and closed in the Resolution Book, applied under the Constitution Engine's PERMIT evaluation (evaluation:ics-ce-permit).",
        attributes: { scenario: "integrated-compliance-scenario", intervention: "intervention:control-change", constitutionEvaluationId: "evaluation:ics-ce-permit" },
        matterId,
      },
    });
    assert.equal(order.status, 201, order.text);
    assert.equal(order.body.order.state, "requested");
    const selfAuth = await cw.post(`/api/v1/executions/orders/${encodeURIComponent(orderKey)}/authorize`, {});
    assert.equal(selfAuth.body.error?.code, "EXECUTION_SELF_AUTHORIZATION", selfAuth.text);
    const authorized = await rv1.post(`/api/v1/executions/orders/${encodeURIComponent(orderKey)}/authorize`, {});
    assert.equal(authorized.status, 201, authorized.text);
    assert.equal(authorized.body.order.state, "authorized");
    const dispatched = await rv1.post(`/api/v1/executions/orders/${encodeURIComponent(orderKey)}/dispatch`, {});
    assert.equal(dispatched.status, 201, dispatched.text);
    assert.equal(dispatched.body.order.state, "executed");
    assert.ok(dispatched.body.order.receipt, "the dispatch retains its receipt");

    // ---- Stage 9 · Concordance package, verified independently ---------
    const keys = (await auditor.get("/api/keys/trusted")).body;
    const pkgRes = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(pkgRes.status, 200, pkgRes.text);
    assert.equal(pkgRes.body.format, "aletheia.evidence-package/v2");
    const pkg = pkgRes.body;
    assert.ok(JSON.stringify(pkg.manifest).includes(matterId), "the package manifest is bound to the scenario matter");

    const inProcess = await verifyPackage(structuredClone(pkg), { trustedKeys: structuredClone(keys) });
    assert.equal(inProcess.valid, true, JSON.stringify(inProcess.checks.filter((c: { ok: boolean }) => !c.ok)));
    const validCodes = cliVerify(structuredClone(pkg), structuredClone(keys), "valid package");
    assert.equal(validCodes.nodeStatus, 0, "the Node standalone verifier accepts the package (exit 0)");
    assert.equal(validCodes.pyStatus, 0, "the Python standalone verifier accepts the package (exit 0)");

    const tampered = structuredClone(pkg);
    tampered.records.approvals[0].createdAt = "2026-01-01T00:00:00.000Z";
    const tamperedInProcess = await verifyPackage(tampered, { trustedKeys: structuredClone(keys) });
    assert.equal(tamperedInProcess.valid, false, "a one-field tamper is rejected in-process");
    const tamperedCodes = cliVerify(tampered, structuredClone(keys), "tampered package");
    assert.equal(tamperedCodes.nodeStatus, 1, "the Node standalone verifier rejects the tampered package (exit 1)");
    assert.equal(tamperedCodes.pyStatus, 1, "the Python standalone verifier rejects the tampered package (exit 1)");

    // ---- Stage 10 · Outcome recorded and measured -----------------------
    const outcomeImport = await cw.post("/api/v1/financial/import", { split: "outcome", seed: SEED, recordCount: RECORD_COUNT });
    assert.equal(outcomeImport.status, 201, outcomeImport.text);
    const outcomeDatasetId = outcomeImport.body.dataset.id as string;
    const detectionsAfter = await cw.post("/api/v1/graph/detections", {});
    assert.equal(detectionsAfter.status, 201, detectionsAfter.text);
    // Measurement is an evaluation act: the caseworker role does not
    // hold financial.evaluate; the auditor does, and measures.
    const measurementRes = await auditor.post(`/api/v1/financial/datasets/${datasetId}/measure`, { outcomeDatasetId });
    // The endpoint creates the measurement (201) or returns the one
    // already recorded for the pair (200); the content assertions
    // below are the check, as with the learning-report snapshot.
    assert.ok(measurementRes.status === 201 || measurementRes.status === 200, measurementRes.text);
    const measurement = measurementRes.body.measurement;
    assert.equal(measurement.preDatasetId, datasetId);
    assert.equal(measurement.outcomeDatasetId, outcomeDatasetId);
    assert.ok(measurement.labelled.preGoverned > 0 && measurement.labelled.outcomeGoverned > 0, "both windows carry governed transactions");
    assert.ok(measurement.labelled.preViolations > 0, "the pre-intervention window carries labelled violations");
    assert.ok(
      measurement.labelled.outcomeRatePer1000 < measurement.labelled.preRatePer1000,
      `the declared stop condition: the outcome window's labelled violation rate (${measurement.labelled.outcomeRatePer1000}/1000) must be lower than the pre window's (${measurement.labelled.preRatePer1000}/1000); if it is not, the recorded conclusion is "not yet effective"`,
    );

    // The report is bound to the exported package by the package's
    // own identifier: the hash of its signed manifest envelope — the
    // same hash the export appends to the transparency log.
    const pkgHash = envelopeHash(pkg.manifest);
    const report = await cw.post("/api/v1/financial/reports", { datasetId, evidencePackageHash: pkgHash });
    assert.equal(report.status, 201, report.text);
    assert.match(report.body.report.reportHash, /^[0-9a-f]{64}$/);
    assert.equal(report.body.report.evidencePackage.packageHash, pkgHash, "the compliance report is bound to the verified evidence package");

    // ---- Stage 11 · Learning Loop ---------------------------------------
    const snapshot = await admin.post("/api/learning/reports", {});
    assert.ok(snapshot.status === 201 || snapshot.status === 200, snapshot.text);
    const reportId = snapshot.body.report.reportId as string;
    const learning = await auditor.get(`/api/learning/reports/${reportId}`);
    assert.equal(learning.status, 200, learning.text);
    assert.equal(learning.body.report.schema, "aletheia.institutional-learning-report/v1");
    assert.equal(learning.body.report.tenantId, tenantId, "the learning report is computed over the scenario institution's records");
    assert.ok(!JSON.stringify(learning.body.report).includes("@test.invalid"), "no person identifier appears in the learning report");

    // ---- Recorded run (only when a record path is requested) -----------
    const recordPath = process.env["ALETHEIA_SCENARIO_RECORD"];
    if (recordPath) {
      const record = {
        scenario: "integrated-compliance-scenario",
        recordedAt: new Date().toISOString(),
        provenance: {
          baseRevision: process.env["ALETHEIA_SCENARIO_BASE"] ?? null,
          command: "npm run build, then node --test dist/tests/integration/integrated-compliance-scenario.test.js with ALETHEIA_TEST_POSTGRES_URL and ALETHEIA_TEST_POSTGRES_APP_URL set (the CI integration environment)",
          environment: "Disposable PostgreSQL 16, roles and migrations applied with the CI-identical bootstrap (migrations/pg/roles.sql, npm run db:migrate)",
        },
        parameters: { seed: SEED, recordCount: RECORD_COUNT, preSplit: "development", outcomeSplit: "outcome" },
        matterId,
        stages: {
          ingest: { datasetId, recordsEvaluated: detail.body.summary.recordsEvaluated, governedTransactions: detail.body.summary.governedTransactions },
          detection: {
            findings: detections.length,
            approvalRequirementFindings: approvalFindings.length,
            recurrenceFinding: recurrence?.node.nodeKey ?? null,
            findingNodeKey: findingKey,
          },
          deliberation: {
            roles: [...roleKeys],
            dissentPresent: delib.synthesis.dissent.present,
            dissentRoleKeys: delib.synthesis.dissent.roleKeys,
            disagreementEntries: delib.synthesis.disagreementRegister.length,
          },
          aoda: {
            evaluationKey,
            candidates: candidates.map((c) => ({ candidateKey: c.candidateKey, status: c.status, rank: c.rank })),
            recommendedCandidateKey: aoda.body.evaluation.result.recommendedCandidateKey,
          },
          resolution: { resolutionKey, outcome: "closed" },
          constitutionEngine: {
            policyId: document.policyId,
            noApprover: ceNone.evaluation.outcome,
            singleApprover: ceSingle.evaluation.outcome,
            twoDistinctApprovers: cePermit.evaluation.outcome,
          },
          releaseGate: {
            actionId,
            blockedNoApproval: { decision: blockedNone.body.decision, reasons: blockedNone.body.reasons },
            selfApprovalStatus: selfApproval.status,
            duplicateApprovalStatus: duplicate.status,
            blockedSingleApprover: { decision: blockedSingle.body.decision, reasons: blockedSingle.body.reasons },
            permitted: { decision: permitted.body.decision, executionId: permitted.body.executionId },
            delivered: settled.body.action.status,
            deliveries: env.deliveries().length,
          },
          governedExecution: { orderKey, selfAuthorizationCode: selfAuth.body.error?.code ?? null, finalState: dispatched.body.order.state },
          verification: {
            packageFormat: pkg.format,
            packageManifestEnvelopeHash: pkgHash,
            nodeVerifierValidExit: validCodes.nodeStatus,
            pythonVerifierValidExit: validCodes.pyStatus,
            nodeVerifierTamperedExit: tamperedCodes.nodeStatus,
            pythonVerifierTamperedExit: tamperedCodes.pyStatus,
          },
          measurement: measurement.labelled,
          complianceReport: { reportHash: report.body.report.reportHash, evidencePackageHash: report.body.report.evidencePackage.packageHash },
          learningLoop: { reportId, schema: learning.body.report.schema, contentHash: learning.body.report.contentHash },
        },
      };
      writeFileSync(recordPath, JSON.stringify(record, null, 2) + "\n");
    }
  } finally {
    await env.close();
  }
});
