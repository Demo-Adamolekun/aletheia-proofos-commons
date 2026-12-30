// CN-REG (40A) — the twelve-case permanent regression matrix,
// implemented as far as the machinery on this tree allows.
//
// REGRESSION_MATRIX.md designates the Golden Scenario's
// Engineering Validation mode as the suite's core and the twelve
// cases as the coverage matrix that suite and its successors must
// collectively satisfy. The Golden Scenario suite itself is a
// separate family's build (GS-1) and is not on this tree; this
// file implements each matrix case against the machinery that
// exists here, at the level that machinery enforces, and records
// the two cases whose blocking items have not landed as skipped
// — with the blocker named, never folded into the passes:
//
//   case 1  valid authorization        IMPLEMENTED (PG)
//   case 2  invalid authorization      IMPLEMENTED (PG)
//   case 3  missing evidence           IMPLEMENTED — consent as a
//           gate input + the readiness completeness assessment;
//           the Golden Scenario §4.5 dedicated gate-input route
//           remains GS-family work, as its specification records
//   case 4  policy conflict            IMPLEMENTED — the policy-
//           authoring conflict queue (material conflict blocks
//           proposal until disposed on the record)
//   case 5  expired delegation         IMPLEMENTED at the level
//           the machinery enforces (matrix: "Partial, by design"):
//           an expired reviewer-access delegation is refused and
//           the refusal recorded, exactly as GS §4.1 describes for
//           GS-1
//   case 6  independent review         IMPLEMENTED — self-approval
//           and self-review refused by name; the gate names the
//           missing independent approval until it exists
//   case 7  failed execution           IMPLEMENTED — dispatch of a
//           non-authorized order refused on the record; a
//           connector failure recorded as failed, never as
//           completed, with no receipt
//   case 8  successful verification    IMPLEMENTED (PG) — the
//           delivered matter's export verifies in both standalone
//           verifiers (parity in full: CN-VER's run)
//   case 9  historical reconstruction  IMPLEMENTED — a graph node
//           read as of a past moment returns the version then in
//           effect; the lineage is intact
//   case 10 decision reversal          IMPLEMENTED at the level
//           the machinery enforces — a reversal recorded as a
//           Governed Execution outcome (reported, never
//           confirmed), the original execution's record intact;
//           RM3's (22W) dedicated reversal workflow has not
//           landed and will deepen this case when it does
//   case 11 corrective action          BLOCKED on OB-1 (22Y) —
//           the obligation object does not exist yet; skipped
//   case 12 institutional reporting    BLOCKED on stage 16 — no
//           single executive report artefact exists yet; skipped
//
// Cases 1, 2, and 8 need protected execution (PostgreSQL) and run
// when ALETHEIA_TEST_POSTGRES_URL is set; otherwise they pass
// with a recorded skip. The rest run on the standard harness.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { PASSWORD, preparedNotice, startTestEnv, type Client, type TestEnv } from "../helpers/harness.js";

const pgUrl = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const PY = join(packageRoot(), "verifier", "python", "aletheia_verify.py");
const scratch = mkdtempSync(join(tmpdir(), "aletheia-cnreg-"));
let counter = 0;

function pyVerify(pkg: unknown, trusted: unknown): { valid: boolean } {
  counter += 1;
  const pkgPath = join(scratch, `pkg-${counter}.json`);
  const keysPath = join(scratch, `keys-${counter}.json`);
  writeFileSync(pkgPath, JSON.stringify(pkg));
  writeFileSync(keysPath, JSON.stringify(trusted));
  const res = spawnSync("python3", ["-I", PY, pkgPath, "--json", "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
  if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
  const report = JSON.parse(res.stdout) as { valid: boolean };
  assert.equal(res.status, report.valid ? 0 : 1);
  return report;
}

const MATTER = { title: "SYNTHETIC regression-matrix matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test matter for the CN-REG matrix.", isSynthetic: true };

// ---------------------------------------------------------------- cases 1, 2, 8 (PostgreSQL)

test("CN-REG cases 1, 2, 3 (gate arm), 6, 8: authorization, missing evidence, independent review, verification", async (t) => {
  if (!pgUrl) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env: TestEnv = await startTestEnv({ postgresUrl: pgUrl });
  try {
    const cw = await env.as("caseworker");

    // Case 2 first (it needs an unsubmitted action): an execute
    // attempt on a draft is DENIED with the named check, and the
    // denial is persisted as signed evidence.
    const matter = await cw.post("/api/matters", MATTER);
    assert.equal(matter.status, 201, matter.text);
    const matterId = matter.body.matter.id as string;
    const draft = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Premature letter",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: "Synthetic content.",
      recommendationId: null,
    });
    assert.equal(draft.status, 201, draft.text);
    const blocked = await cw.execute(draft.body.action.id as string);
    assert.equal(blocked.status, 403, blocked.text);
    assert.equal(blocked.body.decision, "DENY", "case 2: the blocked attempt is a DENY");
    assert.ok((blocked.body.reasons as string[]).includes("ACTION_NOT_SUBMITTED"), `case 2: named check, got ${JSON.stringify(blocked.body.reasons)}`);
    const denyRow = await env.app.context.store.get<{ decision: string }>("SELECT decision FROM gate_evaluations WHERE id = ?", blocked.body.evaluationId as string);
    assert.equal(denyRow?.decision, "DENY", "case 2: the denial itself is persisted");

    // Case 3, gate arm: a third-party release with no consent on
    // file previews as DENY naming the missing evidence.
    const release = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "release_records_to_third_party",
      title: "Records to an agency",
      recipient: { kind: "agency", name: "Example Agency", address: "agency@example.invalid" },
      content: "Synthetic records release.",
      recommendationId: null,
    });
    assert.equal(release.status, 201, release.text);
    const releaseId = release.body.action.id as string;
    assert.equal((await cw.post(`/api/actions/${releaseId}/submit`, { expectedRevision: 1 })).status, 200);
    const preview3 = await cw.get(`/api/actions/${releaseId}/gate-preview`);
    assert.equal(preview3.body.decision, "DENY");
    assert.ok((preview3.body.reasons as string[]).includes("CONSENT_MISSING"), `case 3: the missing evidence is named, got ${JSON.stringify(preview3.body.reasons)}`);

    // Case 6: a person holding both roles still cannot approve or
    // review their own proposal, and the gate names the missing
    // independent approval. The dual-role user is created through
    // the two-person pending-change flow.
    const admin = await env.as("admin");
    const dual = await admin.post("/api/admin/users", { email: "dual-cnreg@test.invalid", displayName: "Dual Role", roles: ["caseworker", "reviewer"], password: PASSWORD });
    assert.equal(dual.status, 202, dual.text);
    const admin2 = await env.as("admin2");
    const applied = await admin2.post(`/api/admin/pending-changes/${dual.body.pendingChange.id}/approve`, { reason: "Second-admin approval (CN-REG case 6)." });
    assert.equal(applied.status, 200, applied.text);
    const d = env.client();
    await d.login("dual-cnreg@test.invalid");
    assert.equal((await d.post("/api/auth/password", { currentPassword: PASSWORD, newPassword: `${PASSWORD}-own` })).status, 200);
    assert.equal((await d.login("dual-cnreg@test.invalid", `${PASSWORD}-own`)).status, 200);
    const dm = await d.post("/api/matters", MATTER);
    assert.equal(dm.status, 201, dm.text);
    const da = await d.post(`/api/matters/${dm.body.matter.id}/actions`, {
      type: "send_client_notice",
      title: "Own proposal",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: "Synthetic content.",
      recommendationId: null,
    });
    assert.equal(da.status, 201, da.text);
    const daId = da.body.action.id as string;
    assert.equal((await d.post(`/api/actions/${daId}/submit`, { expectedRevision: 1 })).status, 200);
    const selfApprove = await d.post(`/api/actions/${daId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "I approve myself" });
    assert.equal(selfApprove.status, 409, selfApprove.text);
    assert.equal(selfApprove.body.error.code, "SELF_APPROVAL_NOT_PERMITTED", "case 6: the proposer cannot be the independent reviewer");
    const selfReview = await d.post(`/api/actions/${daId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "" });
    assert.equal(selfReview.status, 409, selfReview.text);
    assert.equal(selfReview.body.error.code, "SELF_REVIEW_NOT_PERMITTED");
    const preview6 = await d.get(`/api/actions/${daId}/gate-preview`);
    assert.equal(preview6.body.decision, "DENY");
    assert.ok((preview6.body.reasons as string[]).includes("APPROVAL_MISSING"), "case 6: until an independent approval exists, the gate names it missing");

    // Case 1: the full human workflow authorizes and delivers.
    const { actionId, matterId: noticeMatterId } = await preparedNotice(env);
    const cw2 = await env.as("caseworker");
    const exec = await cw2.execute(actionId);
    assert.equal(exec.status, 200, exec.text);
    assert.equal(exec.body.decision, "PERMIT", "case 1: valid authorization is a PERMIT");
    await env.app.tick();
    const after = await cw2.get(`/api/actions/${actionId}`);
    assert.equal(after.body.action.status, "delivered", "case 1: the authorized action is delivered");
    assert.equal(after.body.receipt.payload.outcome, "DELIVERED");

    // Case 8: the delivered matter's export verifies in both
    // standalone verifiers.
    const auditor = await env.as("auditor");
    const trusted = (await auditor.get("/api/keys/trusted")).body;
    const pkgRes = await auditor.get(`/api/matters/${noticeMatterId}/evidence-package?mode=full`);
    assert.equal(pkgRes.status, 200, pkgRes.text);
    const js = await verifyPackage(structuredClone(pkgRes.body), { trustedKeys: structuredClone(trusted) });
    assert.equal(js.valid, true, "case 8: the JS verifier passes the export");
    assert.equal(pyVerify(pkgRes.body, trusted).valid, true, "case 8: the Python verifier passes the same export");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------- case 3

test("CN-REG case 3: missing evidence — the completeness assessment names the blocker", async () => {
  // The gate arm of this case (preview DENY naming CONSENT_MISSING)
  // runs in the PostgreSQL test above: gate preview requires the
  // Postgres gate. This arm runs everywhere: the readiness
  // completeness assessment for the same shape of matter.
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const matter = await cw.post("/api/matters", MATTER);
    const matterId = matter.body.matter.id as string;
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "release_records_to_third_party",
      title: "Records to an agency",
      recipient: { kind: "agency", name: "Example Agency", address: "agency@example.invalid" },
      content: "Synthetic records release.",
      recommendationId: null,
    });
    assert.equal(action.status, 201, action.text);
    const actionId = action.body.action.id as string;
    assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);

    const readiness = await cw.get(`/api/matters/${matterId}/readiness`);
    assert.equal(readiness.status, 200, readiness.text);
    const actionReadiness = (readiness.body.actions as { actionId: string; items: { id: string; status: string }[] }[]).find((a) => a.actionId === actionId);
    assert.ok(actionReadiness, "case 3: the completeness assessment covers the action");
    const consentItem = actionReadiness!.items.find((i) => i.id === "consent");
    assert.ok(consentItem, "case 3: the completeness assessment carries a consent item for the action");
    assert.equal(consentItem!.status, "blocking", "case 3: the completeness assessment names consent as the blocker");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------- case 4

const POLICY_METADATA = {
  name: "Procurement policy",
  governingAuthority: "Board of the institution",
  jurisdiction: "Institution-wide",
  departments: ["Operations"],
  decisions: ["procurement"],
  reviewProcedures: ["Annual review"],
  escalationConditions: [],
  approvalTtlSeconds: null,
  sourceText: "A procurement decision exceeding the configured threshold requires two approvals.",
};

function contradictoryDocument(policyId: string): unknown {
  return {
    schema: "aletheia.policy-document/v1",
    policyId,
    version: 1,
    effectiveFrom: null,
    effectiveTo: null,
    rules: [
      { ruleId: "needs-check", action: "procurement", conditions: {}, requirements: { requiredApprovals: 0, requiredChecks: ["identityVerified"] } },
      { ruleId: "forbids-check", action: "release", conditions: {}, requirements: { requiredApprovals: 0, forbiddenChecks: ["identityVerified"] } },
    ],
  };
}

test("CN-REG case 4: policy conflict — a material conflict surfaces and blocks until disposed on the record", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const created = await admin.post("/api/policy-authoring/drafts", { draftId: "draft-cnreg-pol400", document: contradictoryDocument("POL400"), metadata: POLICY_METADATA });
    assert.equal(created.status, 201, created.text);
    assert.equal(created.body.draft.findings.length, 1);
    assert.equal(created.body.draft.findings[0].conflictClass, "contradictory_requirements", "case 4: the conflicting versions' clash is surfaced as a finding");

    const queue = await admin.get("/api/policy-authoring/conflicts");
    const entry = (queue.body.queue as { id: string; draftId: string; standing: string }[]).find((q) => q.draftId === "draft-cnreg-pol400");
    assert.ok(entry, "case 4: the conflict stands in the queue");
    assert.equal(entry!.standing, "open");

    const blocked = await admin.post("/api/policy-authoring/drafts/draft-cnreg-pol400/propose", { changeReason: "SYNTHETIC.", originRef: "board-minute" });
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.body.error.code, "POLICY_CONFLICTS_UNRESOLVED", "case 4: an unresolved material conflict blocks");

    const disposed = await admin.post(`/api/policy-authoring/conflicts/${entry!.id}/dispose`, { rationale: "The two rules govern different actions; the clash is apparent only, recorded for the ratifiers." });
    assert.equal(disposed.status, 201, disposed.text);
    const proposed = await admin.post("/api/policy-authoring/drafts/draft-cnreg-pol400/propose", { changeReason: "SYNTHETIC.", originRef: "board-minute" });
    assert.equal(proposed.status, 201, proposed.text, "case 4: once disposed on the record, the controlling path opens");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------- case 5

test("CN-REG case 5: expired delegation — access under an expired grant is refused and the refusal recorded", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const cw = await env.as("caseworker");
    const r1 = await env.as("reviewer1");
    const auditor = await env.as("auditor");
    const matter = await cw.post("/api/matters", MATTER);
    const matterId = matter.body.matter.id as string;

    const issued = await admin.post("/api/reviewer-grants", {
      reviewerUserId: env.users.reviewer1.id,
      matterScope: [matterId],
      artifactScope: "redacted_bundle",
      expiresAt: new Date(env.clock.now().getTime() + 2 * 3600_000).toISOString(),
    });
    assert.equal(issued.status, 201, issued.text);
    const grantId = issued.body.grant.grantId as string;

    const live = await r1.post(`/api/reviewer-grants/${grantId}/access`, { matterId, artifactRef: "evidence-bundle", requestedScope: "metadata_only" });
    assert.equal(live.status, 201, live.text, "case 5: within its window, the delegation works");

    env.clock.advanceSeconds(3 * 3600);
    const expired = await r1.post(`/api/reviewer-grants/${grantId}/access`, { matterId, artifactRef: "evidence-bundle", requestedScope: "metadata_only" });
    assert.equal(expired.status, 403, expired.text, "case 5: after its window, the delegation is refused");
    const detail = await auditor.get(`/api/reviewer-grants/${grantId}`);
    assert.equal(detail.body.receipts.length, 1, "case 5: the expired attempt wrote no receipt");
    assert.ok(
      (detail.body.refusals as { reasons: string[] }[]).some((r) => r.reasons[0] === "GRANT_EXPIRED"),
      "case 5: the refusal is recorded with its reason",
    );
  } finally {
    await env.close();
  }
});

// Case 6 (independent review) runs in the PostgreSQL test above:
// its gate-preview arm needs the Postgres gate, and its self-
// approval arm needs a dual-role user, whose creation flow is
// exercised there in full.

// ---------------------------------------------------------------- cases 7 + 10 (Governed Execution)

const GE = {
  proof: "proof:cnreg-pkt",
  policy: "policy:cnreg-two-approvals",
  control: "control:cnreg-signoff",
  txn: "execution:cnreg-txn",
  resolution: "resolution:cnreg-txn",
  weights: { benefit: 3, effectiveness: 2, fairness: 2, reversibility: 1, learning: 1, cost: 2, risk: 3, uncertainty: 1 },
};
const enc = encodeURIComponent;

async function governedExecutionSetup(env: TestEnv): Promise<{ cw: Client; reviewer: Client }> {
  const cw = await env.as("caseworker");
  const reviewer = await env.as("reviewer1");
  const mustNode = async (key: string, kind: string, title: string, extra: Record<string, unknown> = {}) => {
    const created = await cw.post("/api/v1/graph/nodes", { nodeKey: key, kind, title, ...extra });
    assert.equal(created.status, 201, created.text);
  };
  const mustEdge = async (edgeType: string, fromNodeKey: string, toNodeKey: string) => {
    const created = await cw.post("/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: [GE.proof] });
    assert.equal(created.status, 201, created.text);
  };
  await mustNode(GE.proof, "proof", "Proof packet (synthetic)");
  await mustNode(GE.policy, "policy", "Two approvals for a high-risk transaction", {
    attributes: { requirements: { requiredApprovals: 2, requiredRoles: ["role:compliance-officer", "role:finance-director"] } },
  });
  await mustNode(GE.control, "control", "Dual sign-off control");
  await mustNode("role:compliance-officer", "role", "Compliance Officer");
  await mustNode("role:finance-director", "role", "Finance Director");
  await mustNode("actor:cnreg-co", "actor", "Casey Compliance (synthetic)");
  await mustNode(GE.txn, "execution", "High-risk transaction (synthetic)", { matterId: "matter:cnreg-review" });
  await mustEdge("governs", GE.policy, GE.control);
  await mustEdge("assigned_to", "actor:cnreg-co", "role:compliance-officer");
  await mustEdge("implements", GE.txn, GE.control);
  await mustEdge("approved_by", GE.txn, "actor:cnreg-co");
  const run = await cw.post("/api/v1/graph/detections", {});
  assert.equal(run.status, 201, run.text);
  const finding = `aoca:${GE.policy}:${GE.txn}`;
  const opened = await cw.post("/api/v1/resolutions", {
    resolutionKey: GE.resolution,
    title: "Remediate the single-approval execution",
    decisionStatement: "The control is tightened; the reversal is recorded.",
    rationale: "Synthetic CN-REG setup.",
    authority: "Compliance Officer, under Financial Regulation 12",
    contradictionNodeKey: finding,
    proofNodeKeys: [GE.proof],
  });
  assert.equal(opened.status, 201, opened.text);
  assert.equal((await cw.post(`/api/v1/resolutions/${enc(GE.resolution)}/approvals`, { role: "caseworker" })).status, 201);
  const closed = await cw.post(`/api/v1/resolutions/${enc(GE.resolution)}/close`, { outcome: "closed", rationale: "Adopted." });
  assert.equal(closed.status, 201, closed.text);
  return { cw, reviewer };
}

test("CN-REG cases 7 + 10: failed execution is recorded, never completed; a reversal is recorded with the original intact", async () => {
  const env = await startTestEnv();
  try {
    const { cw, reviewer } = await governedExecutionSetup(env);
    const store = env.app.context.store;

    // Case 7a: dispatch of a non-authorized order is refused on
    // the record, and changes no institutional state.
    const orderB = "execution-order:cnreg-premature";
    const createdB = await cw.post("/api/v1/executions/orders", {
      orderKey: orderB,
      idempotencyKey: "idem:cnreg-premature",
      actionKind: "apply_node_version",
      targetKey: GE.control,
      payload: { kind: "control", title: "A change nobody authorized" },
      resolutionKey: GE.resolution,
    });
    assert.equal(createdB.status, 201, createdB.text);
    const premature = await cw.post(`/api/v1/executions/orders/${enc(orderB)}/dispatch`, {});
    assert.equal(premature.status, 409, premature.text);
    assert.equal(premature.body.error.code, "EXECUTION_NOT_AUTHORIZED", "case 7: dispatch without authorization is refused");
    const bNow = await cw.get(`/api/v1/executions/orders/${enc(orderB)}`);
    assert.equal(bNow.body.order.state, "refused");
    assert.deepEqual(bNow.body.order.refusal.reasonCodes, ["EXECUTION_NOT_AUTHORIZED"]);
    assert.ok(await store.get("SELECT reasons FROM refused_action_records WHERE source_ref = ?", orderB), "case 7: the refusal is an RFC-080 record");
    const controlBefore = await cw.get(`/api/v1/graph/nodes/${enc(GE.control)}`);
    assert.equal(controlBefore.body.node.version, 1, "case 7: a refused dispatch changes nothing");

    // Case 7b: a connector failure is a failure — recorded as
    // failed, with its error code, and no receipt.
    const orderE = "execution-order:cnreg-wrong-kind";
    assert.equal(
      (
        await cw.post("/api/v1/executions/orders", {
          orderKey: orderE,
          idempotencyKey: "idem:cnreg-wrong-kind",
          actionKind: "apply_node_version",
          targetKey: GE.policy,
          payload: { kind: "control", title: "A control record aimed at a policy node" },
          resolutionKey: GE.resolution,
        })
      ).status,
      201,
    );
    assert.equal((await reviewer.post(`/api/v1/executions/orders/${enc(orderE)}/authorize`, {})).status, 201);
    const dispatchedE = await cw.post(`/api/v1/executions/orders/${enc(orderE)}/dispatch`, {});
    assert.equal(dispatchedE.status, 201, dispatchedE.text);
    assert.equal(dispatchedE.body.order.state, "failed", "case 7: the failure is recorded as failed, never as completed");
    assert.equal(dispatchedE.body.order.failure.errorCode, "EXECUTION_TARGET_KIND_MISMATCH");
    assert.equal(dispatchedE.body.receipt, null, "case 7: a failed execution carries no receipt");

    // The successful order whose record case 10 must leave intact.
    const orderA = "execution-order:cnreg-tighten";
    assert.equal(
      (
        await cw.post("/api/v1/executions/orders", {
          orderKey: orderA,
          idempotencyKey: "idem:cnreg-tighten",
          actionKind: "apply_node_version",
          targetKey: GE.control,
          payload: { kind: "control", title: "Dual sign-off control — tightened", attributes: { tightened: true } },
          resolutionKey: GE.resolution,
        })
      ).status,
      201,
    );
    assert.equal((await reviewer.post(`/api/v1/executions/orders/${enc(orderA)}/authorize`, {})).status, 201);
    const dispatchedA = await cw.post(`/api/v1/executions/orders/${enc(orderA)}/dispatch`, {});
    assert.equal(dispatchedA.status, 201, dispatchedA.text);
    assert.equal(dispatchedA.body.order.state, "executed");
    const aVersionsBefore = (await cw.get(`/api/v1/executions/orders/${enc(orderA)}/versions`)).body.versions.length;

    // Case 10: the reversal is recorded as a Governed Execution
    // outcome — reported, never confirmed — and the original
    // execution's record is untouched by it.
    const orderC = "execution-order:cnreg-reversal";
    assert.equal(
      (
        await cw.post("/api/v1/executions/orders", {
          orderKey: orderC,
          idempotencyKey: "idem:cnreg-reversal",
          actionKind: "record_execution_outcome",
          targetKey: GE.txn,
          payload: {
            execution: { title: "Transaction reversed with the counterparty", attributes: { channel: "external" } },
            outcome: { title: "Transaction reversed; funds returned in full" },
            proofNodeKeys: [GE.proof],
          },
          resolutionKey: GE.resolution,
        })
      ).status,
      201,
    );
    assert.equal((await reviewer.post(`/api/v1/executions/orders/${enc(orderC)}/authorize`, {})).status, 201);
    const dispatchedC = await cw.post(`/api/v1/executions/orders/${enc(orderC)}/dispatch`, {});
    assert.equal(dispatchedC.status, 201, dispatchedC.text);
    assert.equal(dispatchedC.body.order.state, "executed");
    assert.equal(dispatchedC.body.order.receipt?.confirmation, "reported", "case 10: an external reversal is recorded as reported, never as confirmed");
    const aAfter = await cw.get(`/api/v1/executions/orders/${enc(orderA)}`);
    assert.equal(aAfter.body.order.state, "executed", "case 10: the original execution still stands");
    assert.deepEqual(aAfter.body.order.receipt, dispatchedA.body.order.receipt, "case 10: the original receipt is intact");
    assert.equal((await cw.get(`/api/v1/executions/orders/${enc(orderA)}/versions`)).body.versions.length, aVersionsBefore, "case 10: the reversal wrote no version onto the original order");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------- case 9

test("CN-REG case 9: historical reconstruction — a past-moment read returns the version then in effect", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const key = "policy:cnreg-reconstruction";
    const v1 = await cw.post("/api/v1/graph/nodes", { nodeKey: key, kind: "policy", title: "Two approvals" });
    assert.equal(v1.status, 201, v1.text);
    assert.equal(v1.body.node.version, 1);
    env.clock.advanceSeconds(3600);
    const v2 = await cw.post("/api/v1/graph/nodes", { nodeKey: key, kind: "policy", title: "Two approvals, one from Compliance" });
    assert.equal(v2.status, 201, v2.text);
    assert.equal(v2.body.node.version, 2);
    assert.equal(v2.body.node.lineageParentId, v1.body.node.id, "case 9: v2 descends from v1 on the record");

    const between = new Date(env.clock.now().getTime() - 1800_000).toISOString();
    const atV1 = await cw.get(`/api/v1/graph/nodes/${enc(key)}?at=${encodeURIComponent(between)}`);
    assert.equal(atV1.status, 200, atV1.text);
    assert.equal(atV1.body.node.version, 1, "case 9: as of a moment between the versions, v1 was in effect");
    const latest = await cw.get(`/api/v1/graph/nodes/${enc(key)}`);
    assert.equal(latest.body.node.version, 2, "case 9: the present read returns the current version");
    const versions = await cw.get(`/api/v1/graph/nodes/${enc(key)}/versions`);
    assert.equal(versions.body.versions.length, 2, "case 9: the full lineage is on the record");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------- cases 11 + 12 (blocked, recorded)

test("CN-REG case 11: corrective action — AOCA finding → Resolution Book → obligation chain", async (t) => {
  t.skip("blocked on OB-1 (22Y): the obligation object does not exist yet, so the chain's final link cannot be built or tested (REGRESSION_MATRIX.md case 11). Recorded as uncovered, not dropped.");
});

test("CN-REG case 12: institutional reporting — executive report generated from records only", async (t) => {
  t.skip("blocked on stage 16: no single executive report artefact exists yet (REGRESSION_MATRIX.md case 12; ARCHITECTURE.md §6). Recorded as uncovered, not dropped.");
});
