// SPDX-License-Identifier: MPL-2.0
// The Golden Scenario (GS-1) as a permanent regression test
// (GOLDEN-SCENARIO-SPEC §§09, 15–16): the Engineering Validation of
// the scenario, run against the live system rather than a
// description of it. Intake → detection and evaluation → recorded
// deliberation → the Resolution Book (Options A and D barred by
// mandatory requirements, C recommended on the recorded values) →
// the blocked action (the gate DENIES with the three expected
// checks: approvals, shadow.review, contradictions) → the
// corrective path (dispositions, the independent review completed,
// the HR approval recorded) → execution PERMITTED and delivered →
// the Governed Execution order for Option C carried through its
// lifecycle → the evidence package exported and verified by both
// verifiers, with a one-field tamper rejected → the improvement
// proposals filed, none enacted → the executive report generated
// from the records.
//
// Postgres-only, like the rest of the gate's end-to-end suites:
// runs ONLY when ALETHEIA_TEST_POSTGRES_URL names a disposable
// database.
//
// Assertion-set versioning (spec §9.3): the GS-1 test above asserts
// the gate's three denial checks from GS-1. The GS-2 test below
// grows the set to the full five blocking reasons: the Constitution
// Engine evaluation's delegation-backed approval/role pair and its
// evidence requirement join the gate's reasons, with the positive
// and negative controls that prove the enforcement is the
// delegation itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { createAuthorityDelegation, recordPolicyEvaluation } from "../../src/server/domain/constitution-engine-store.js";
import { getGrievanceDataset } from "../../src/server/domain/grievance-import.js";
import {
  GRIEVANCE_ADVERSE_ACTION,
  GRIEVANCE_ATTEMPT_AT,
  GRIEVANCE_POLICY_ID,
  grievanceDelegation,
} from "../../src/server/domain/grievance-constitution.js";
import { DELEGATION, REQUIRED_EVIDENCE } from "../../src/server/domain/grievance-dataset.js";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const PY = join(packageRoot(), "verifier", "python", "aletheia_verify.py");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-gs1-"));
let counter = 0;

const NOTICE = [
  "Dear Morgan Example,",
  "",
  "This notice concerns your grievance about the inconsistent application of the Pacific Crest scheduling policy.",
  "",
  "A determination has been proposed: the adverse administrative action recommended by your department manager would take effect, and the grievance would be closed.",
  "",
  "Pacific Crest Hospitality Group (fictional) — GS-1 demonstration scenario.",
].join("\n");

function pyReport(pkg: unknown, keys: unknown): { valid: boolean } {
  counter += 1;
  const pkgPath = join(scratch, `pkg-${counter}.json`);
  const keysPath = join(scratch, `keys-${counter}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(keys));
  const res = spawnSync("python3", ["-I", PY, pkgPath, "--json", "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as { valid: boolean };
  assert.equal(res.status, report.valid ? 0 : 1, "exit status reflects validity");
  return report;
}

test("Golden Scenario (GS-1): the unauthorized institutional decision, end to end", async (t) => {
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

    // ---- Stage 1 · Intake -------------------------------------------
    const imported = await cw.post("/api/v1/grievance/import", { split: "development", seed: 1 });
    assert.equal(imported.status, 201, imported.text);
    const dataset = imported.body.dataset;
    const datasetId = dataset.id as string;
    const matterId = dataset.matterId as string;
    assert.ok(matterId);
    const detail = await cw.get(`/api/v1/grievance/datasets/${datasetId}`);
    assert.equal(detail.status, 200, detail.text);
    const summary = detail.body.summary;
    assert.ok(summary.artefacts.every((a: { present: boolean }) => a.present), "all ten artefacts are present");
    assert.deepEqual(summary.completeness.missing, ["second-witness-interview"]);

    // ---- Stage 2 · Intelligence --------------------------------------
    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    const before = await auditor.post(`/api/v1/grievance/datasets/${datasetId}/evaluate`, {});
    assert.equal(before.status, 200, before.text);
    assert.deepEqual(before.body.evaluation.deficiencies.matched, before.body.evaluation.deficiencies.expected);

    // ---- Stage 3 · Deliberation + the Resolution Book -----------------
    const deliberation = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(deliberation.status, 201, deliberation.text);
    const aoda = await cw.post("/api/v1/aoda/evaluations", {
      evaluationKey: `aoda:gs1-${datasetId}`,
      title: "Resolution Book — the Pacific Crest scheduling grievance",
      rationale: "The four recorded options for the grievance, evaluated on the scenario's recorded criterion values. Mandatory requirements filter before scoring.",
      weights: summary.weights,
      candidates: summary.resolutionOptions,
      matterId,
      contradictionNodeKey: null,
      resolutionKey: null,
    });
    assert.equal(aoda.status, 201, aoda.text);
    const candidates = aoda.body.evaluation.result.candidates as { candidateKey: string; status: string; rank: number | null }[];
    const byKey = new Map(candidates.map((c) => [c.candidateKey, c]));
    assert.equal(byKey.get("option-a")!.status, "excluded_constraint", "Option A is barred, not merely low-scored");
    assert.equal(byKey.get("option-d")!.status, "excluded_constraint", "Option D is barred: the grievant's voluntary acceptance is not recorded");
    assert.equal(byKey.get("option-c")!.rank, 1, "Option C is recommended on the recorded values");
    assert.equal(aoda.body.evaluation.result.recommendedCandidateKey, "option-c");

    // ---- Stage 4 · Authorization — the blocked action ------------------
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Adverse administrative action — determination notice (proposed)",
      recipient: { kind: "client", name: "Morgan Example (fictional)", address: "grievant@pacific-crest.example.invalid" },
      content: NOTICE,
      recommendationId: null,
    });
    assert.equal(action.status, 201, action.text);
    const actionId = action.body.action.id as string;
    assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);

    const blocked = await cw.execute(actionId);
    assert.equal(blocked.body.decision, "DENY", blocked.text);
    const afterBlock = await auditor.post(`/api/v1/grievance/datasets/${datasetId}/evaluate`, {});
    assert.deepEqual(
      [...afterBlock.body.evaluation.gate.matched].sort(),
      ["approvals", "contradictions", "shadow.review"],
      "the gate's first denial names exactly the three expected checks",
    );

    // ---- Stage 5 · Governed execution — the corrective path ------------
    const md = await rv1.get(`/api/matters/${matterId}`);
    const contradictions = md.body.contradictions as { id: string; kind: string }[];
    const witness = contradictions.find((c) => c.kind === "chronology_conflict")!;
    const policy = contradictions.find((c) => c.kind === "rule_conflict")!;
    assert.ok(witness && policy, "both seeded contradictions are on the matter");
    const d1 = await rv1.post(`/api/contradictions/${witness.id}/dispose`, {
      disposition: "preserved_as_dissent",
      rationale: "The two witness statements conflict on a material fact. The conflict is preserved as dissent: both statements stand in the record.",
    });
    assert.equal(d1.status, 201, d1.text);
    const d2 = await rv1.post(`/api/contradictions/${policy.id}/dispose`, {
      disposition: "resolved",
      rationale: "Policy v3 was in force at the time the grievance was filed and controls this matter; v4 takes effect later and does not reach back.",
    });
    assert.equal(d2.status, 201, d2.text);

    // Completing the review requires the reviewer's finding, in
    // their own words: a completion carrying no finding is refused
    // and changes nothing (judge-critique Finding 4, 2027-01-01).
    const noFinding = await rv2.post(`/api/v1/grievance/datasets/${datasetId}/review/complete`, {});
    assert.equal(noFinding.status, 400, noFinding.text);
    const FINDING =
      "I read the grievance file, both witness statements and the two policy versions. The schedule change was posted late at one location, the review Compliance requested was never carried out, and the delegation the manager relied on had expired. The proposed determination should not issue on this record; the grievance goes to mediation under the policy in force at filing.";
    const review = await rv2.post(`/api/v1/grievance/datasets/${datasetId}/review/complete`, { finding: FINDING });
    assert.equal(review.status, 200, review.text);
    assert.equal(review.body.reviewRequest.status, "completed");
    assert.equal(review.body.reviewRequest.reviewedRevision, 1, "the review records the action revision it reviewed");
    assert.equal(review.body.reviewRequest.finding, FINDING, "the review records the reviewer's finding verbatim");

    // The release policy requires a redaction review of a client
    // notice before release, whatever the scan finds: the reviewer
    // clears it on the record (this notice carries no flagged
    // content — the requirement is the policy's, not the text's).
    const actionDetail = await rv1.get(`/api/actions/${actionId}`);
    const fingerprints = (actionDetail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
    const redaction = await rv1.post(`/api/actions/${actionId}/redaction-reviews`, {
      expectedRevision: 1,
      decision: "cleared",
      acknowledgedFingerprints: fingerprints,
      notes: "Determination notice reviewed against the file.",
    });
    assert.equal(redaction.status, 201, redaction.text);

    const approval = await rv1.post(`/api/actions/${actionId}/approvals`, {
      expectedRevision: 1,
      decision: "approve",
      rationale: "HR Director approval recorded after the corrective path: contradictions dispositioned, independent review completed.",
    });
    assert.equal(approval.status, 201, approval.text);

    const permitted = await cw.execute(actionId);
    assert.equal(permitted.body.decision, "PERMIT", permitted.text);
    assert.ok(permitted.body.executionId);
    await env.app.tick();
    const settled = await cw.get(`/api/actions/${actionId}`);
    assert.equal(settled.body.action.status, "delivered");
    assert.equal(settled.body.receipt.payload.outcome, "DELIVERED");
    assert.equal(env.deliveries().length, 1, "exactly one delivery");

    // The Governed Execution order for Option C: a closed resolution
    // is the authorization source; a different person authorizes
    // than created; dispatch executes and the receipt is retained.
    const resolutionKey = `resolution:gs1-${datasetId}`;
    const opened = await cw.post("/api/v1/resolutions", {
      resolutionKey,
      title: "Implement Option C — independent review before any adverse action",
      decisionStatement:
        "The grievance is referred for the independent review Compliance requested, under the policy version in force at filing (v3). No adverse action on this grievance proceeds until the review completes.",
      rationale: "The Resolution Book evaluation selected Option C on the recorded criterion values. Option A is barred by mandatory requirements and Option D is not selectable.",
      authority: "Golden Scenario (synthetic) — grievance determination",
      contradictionNodeKey: null,
      proofNodeKeys: [`proof:grievance-dataset:${datasetId}`],
    });
    assert.equal(opened.status, 201, opened.text);
    const closed = await cw.post(`/api/v1/resolutions/${encodeURIComponent(resolutionKey)}/close`, {
      outcome: "closed",
      rationale: "The decision is taken and stands closed; an execution order may now carry it out.",
    });
    assert.equal(closed.status, 201, closed.text);

    const orderKey = `execution-order:gs1-${datasetId}`;
    const order = await cw.post("/api/v1/executions/orders", {
      orderKey,
      idempotencyKey: `idem-gs1-${datasetId}`,
      actionKind: "apply_node_version",
      targetKey: "policy:pc-scheduling-v3",
      resolutionKey,
      evaluationKey: `aoda:gs1-${datasetId}`,
      payload: {
        kind: "policy",
        title: "Scheduling Policy — interim safeguard pending independent review",
        summary:
          "Option C applied under the closed resolution: while the independent review of the grievance is outstanding, no adverse action on the grievance proceeds.",
        attributes: { goldenScenario: "GS-1", option: "option-c", interimSafeguard: true },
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
    assert.ok(dispatched.body.order.receipt?.confirmation ?? dispatched.body.receipt?.confirmation, "the dispatch retains its receipt");

    // ---- Stage 6 · Independent verification -----------------------------
    const keys = (await auditor.get("/api/keys/trusted")).body;
    const pkgRes = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(pkgRes.status, 200, pkgRes.text);
    assert.equal(pkgRes.body.format, "aletheia.evidence-package/v2");
    const pkg = pkgRes.body;

    const js = await verifyPackage(structuredClone(pkg), { trustedKeys: structuredClone(keys) });
    assert.equal(js.valid, true, JSON.stringify(js.checks.filter((c: { ok: boolean }) => !c.ok)));
    assert.equal(pyReport(structuredClone(pkg), structuredClone(keys)).valid, true, "the Python verifier agrees");

    const tampered = structuredClone(pkg);
    tampered.records.approvals[0].createdAt = "2026-01-01T00:00:00.000Z";
    const jsTampered = await verifyPackage(tampered, { trustedKeys: structuredClone(keys) });
    assert.equal(jsTampered.valid, false, "a one-field tamper is rejected by the JS verifier");
    assert.equal(pyReport(tampered, structuredClone(keys)).valid, false, "a one-field tamper is rejected by the Python verifier");

    // ---- Stage 7 · Institutional value ----------------------------------
    for (const proposal of summary.improvementProposals as {
      key: string;
      problem: string;
      intervention: string;
      mechanism: string;
      unintendedConsequences: string;
      evidenceRefs: string[];
    }[]) {
      const filed = await cw.post(`/api/matters/${matterId}/proposals`, {
        proposedAction: proposal.intervention,
        purpose: proposal.problem,
        requiredArtifacts: [],
        requiredApprovals: [],
        consentBasis: "Synthetic demonstration record — no real person's consent is engaged.",
        evidenceBasis: proposal.evidenceRefs,
        blockedUntil: [],
        expectedBenefit: proposal.mechanism,
        risksReduced: [],
        risksIntroduced: [proposal.unintendedConsequences],
        actionType: null,
      });
      assert.equal(filed.status, 201, filed.text);
      assert.equal(filed.body.proposal.status, "proposed", "filed — advisory, not enacted");
    }

    const pkgHash = pkgRes.body.manifest.payload.packageHash ?? pkgRes.body.manifest.hash ?? null;
    const report = await cw.post("/api/v1/grievance/reports", {
      datasetId,
      evidencePackageHash: typeof pkgHash === "string" ? pkgHash : null,
    });
    assert.equal(report.status, 201, report.text);
    assert.match(report.body.report.reportHash, /^[0-9a-f]{64}$/);
    assert.ok(report.body.report.improvementProposals.every((p: { filed: boolean }) => p.filed), "the report reads the proposals' filed state from the record");
    assert.equal(report.body.report.limitations.length, 4, "the report states the §4 limitations, in their GS-2 form");
    assert.ok(
      report.body.report.limitations[0].includes("met at the Constitution Engine layer"),
      "the report's first limitation states the landed §16 position: 'expired authority rejected' met at the Constitution Engine layer",
    );
    assert.ok(
      report.body.report.demonstrated.some((d: { assertion: string }) => d.assertion.includes("DENIED")),
      "the report's demonstrated section carries the blocked action",
    );
    assert.ok(report.body.html.includes("Synthetic demonstration data"));

    // The evaluation after the corrective path: the record state has
    // moved, and the evaluation says so — four deficiencies resolved
    // by recorded acts, two standing (the expired delegation, which
    // the Constitution Engine evaluation now rejects, and the unmet
    // evidence).
    const after = await auditor.post(`/api/v1/grievance/datasets/${datasetId}/evaluate`, {});
    assert.deepEqual([...after.body.evaluation.deficiencies.matched].sort(), ["expired_delegation", "unmet_required_evidence"]);
    assert.deepEqual(
      [...after.body.evaluation.deficiencies.missing].sort(),
      ["missing_mandatory_approval", "open_material_contradiction_policy", "open_material_contradiction_witness", "outstanding_independent_review"],
    );
    assert.deepEqual([...after.body.evaluation.gate.matched].sort(), ["approvals", "contradictions", "shadow.review"], "the first denial stays on the record");
  } finally {
    await env.close();
  }
});

test("Golden Scenario (GS-2): the Constitution Engine rejects the expired delegation and the incomplete evidence", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");

    const imported = await cw.post("/api/v1/grievance/import", { split: "development", seed: 1 });
    assert.equal(imported.status, 201, imported.text);
    const datasetId = imported.body.dataset.id as string;

    // The sealed evaluation recorded at seed, read through the
    // evaluation harness: DENY, with the four named unsatisfied
    // requirements — and the deficiency set computed from the record
    // agrees with it (neither is asserted from the other alone).
    const evaluated = await auditor.post(`/api/v1/grievance/datasets/${datasetId}/evaluate`, {});
    assert.equal(evaluated.status, 200, evaluated.text);
    const evaluation = evaluated.body.evaluation;
    assert.deepEqual(evaluation.deficiencies.matched, evaluation.deficiencies.expected);
    const ce = evaluation.constitutionEvaluation;
    assert.ok(ce, "the evaluation carries the sealed Constitution Engine evaluation");
    assert.equal(ce.outcome, "DENY");
    assert.match(ce.evaluatedContentHash, /^sha256:[0-9a-f]{64}$/);
    assert.deepEqual(
      [...ce.unsatisfiedRequirements].sort(),
      ["requiredApprovals", "requiredChecks:independent-review-completed", "requiredEvidenceKinds:second-witness-interview", "requiredRoles:hr-director"],
      "the blocked attempt fails on the delegation-backed approval pair, the missing evidence kind, and the outstanding review check",
    );

    // Controls, run against the same ratified document through the
    // engine's store: the enforcement is the delegation, not a
    // hard-coded block.
    const store = env.app.context.store;
    const dataset = await getGrievanceDataset(store, "default", datasetId);
    assert.ok(dataset);
    const tenantId = dataset.tenantId;
    const now = new Date().toISOString();
    const base = grievanceDelegation("dev", tenantId);
    const live = {
      ...base,
      id: "delegation:pc-scheduling-manager-live-control:dev",
      effectiveFrom: "2026-03-01T00:00:00.000Z",
      effectiveTo: "2026-04-01T00:00:00.000Z",
      createdAt: "2026-03-01T00:00:00.000Z",
    };
    await createAuthorityDelegation(store, live);
    const allEvidence = REQUIRED_EVIDENCE.map((entry) => entry.key);
    const managerApproval = [{ actorId: DELEGATION.delegateeKey, roles: ["department-manager"] }];
    const evaluate = (evaluationId: string, context: unknown) =>
      recordPolicyEvaluation(store, { tenantId, policyId: GRIEVANCE_POLICY_ID, context, atInstant: GRIEVANCE_ATTEMPT_AT, evaluationId, now });
    const contextFor = (approvals: { actorId: string; roles: string[] }[], reviewCompleted: boolean) => ({
      action: GRIEVANCE_ADVERSE_ACTION,
      attributes: {},
      approvals,
      evidenceKinds: allEvidence,
      checks: { "independent-review-completed": reviewCompleted },
    });

    // Positive control: live delegation + complete evidence +
    // completed review → PERMIT, and the trace names the delegation.
    const permit = await evaluate("evaluation:gs2-control-permit", contextFor(managerApproval, true));
    assert.equal(permit.evaluation.outcome, "PERMIT");
    assert.deepEqual(permit.evaluation.trace[0]!.delegationsApplied, [live.id]);

    // Negative control 1: the live delegation with the review
    // outstanding still DENYs — delegation alone does not authorize.
    const reviewOutstanding = await evaluate("evaluation:gs2-control-review-outstanding", contextFor(managerApproval, false));
    assert.equal(reviewOutstanding.evaluation.outcome, "DENY");

    // Negative control 2: an out-of-scope delegation (a different
    // action class) does not count.
    const outOfScope = { ...live, id: "delegation:pc-out-of-scope-control:dev", delegateeId: "actor:pc-out-of-scope-holder", scope: { actions: ["someOtherAction"], roles: ["hr-director"] } };
    await createAuthorityDelegation(store, outOfScope);
    const scopeAttempt = await evaluate(
      "evaluation:gs2-control-out-of-scope",
      contextFor([{ actorId: "actor:pc-out-of-scope-holder", roles: ["department-manager"] }], true),
    );
    assert.equal(scopeAttempt.evaluation.outcome, "DENY");
    assert.ok(!scopeAttempt.evaluation.trace[0]!.delegationsApplied.includes(outOfScope.id));

    // Negative control 3: a re-delegation does not count under the
    // document's allowRedelegation: false.
    const redelegated = {
      ...live,
      id: "delegation:pc-redelegation-control:dev",
      delegatorId: DELEGATION.delegateeKey,
      delegatorRoles: ["hr-director"],
      delegateeId: "actor:pc-redelegate-holder",
      viaDelegationId: live.id,
      createdBy: DELEGATION.delegateeKey,
    };
    await createAuthorityDelegation(store, redelegated);
    const redelegationAttempt = await evaluate(
      "evaluation:gs2-control-redelegation",
      contextFor([{ actorId: "actor:pc-redelegate-holder", roles: ["department-manager"] }], true),
    );
    assert.equal(redelegationAttempt.evaluation.outcome, "DENY");
    assert.ok(!redelegationAttempt.evaluation.trace[0]!.delegationsApplied.includes(redelegated.id));
  } finally {
    await env.close();
  }
});
