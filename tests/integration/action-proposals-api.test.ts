// Minimum Sufficient Action Proposals API (RFC-077).
//
// Covers the whole proposal lifecycle over HTTP: permission-gated
// creation, fail-closed validation (a proposal naming a gate-governed
// send is refused at write time), the derived unsupported label,
// recorded human decisions with reasons, the override required to
// accept an unsupported proposal, and the one-decision rule. Synthetic
// data only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const MATTER = { title: "SYNTHETIC proposal matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true };

const PROPOSAL = {
  proposedAction: "Bind the missing policy source and request review",
  purpose: "Ground the draft in the policy text before anyone reviews it",
  requiredArtifacts: ["policy source"],
  requiredApprovals: [],
  consentBasis: "Client consented to records review on file",
  evidenceBasis: ["evidence_synthetic_1"],
  blockedUntil: [],
  expectedBenefit: "The review proceeds on a grounded draft",
  risksReduced: ["ungrounded advice"],
  risksIntroduced: [],
};

test("action proposals: creation, governed-action refusal, unsupported label, decided-once lifecycle", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    const admin = await env.as("admin");
    const cw = await env.as("caseworker");
    const reviewer = await env.as("reviewer1");
    const auditor = await env.as("auditor");

    const m = await cw.post("/api/matters", MATTER);
    assert.equal(m.status, 201, m.text);
    const matterId = m.body.matter.id as string;

    // Permissions: anonymous is unauthenticated; the auditor may read but not create or decide.
    assert.equal((await anon.get(`/api/matters/${matterId}/proposals`)).status, 401);
    assert.equal((await auditor.post(`/api/matters/${matterId}/proposals`, PROPOSAL)).status, 403);

    // Negative: a proposal naming a gate-governed send as its action is refused at write time.
    const governed = await cw.post(`/api/matters/${matterId}/proposals`, { ...PROPOSAL, actionType: "send_client_notice" });
    assert.equal(governed.status, 400, governed.text);
    assert.equal(governed.body.error.code, "PROPOSAL_NAMES_GOVERNED_ACTION");
    const unknownType = await cw.post(`/api/matters/${matterId}/proposals`, { ...PROPOSAL, actionType: "teleport_the_client" });
    assert.equal(unknownType.status, 400, unknownType.text);
    assert.equal(unknownType.body.error.code, "PROPOSAL_ACTION_TYPE_INVALID");

    // The console proposal form's exact payload shapes: choosing a governed
    // send in the form sends that actionType and is refused identically;
    // choosing "preparatory step only" sends an explicit null and succeeds
    // (on a second matter, so the lifecycle counts below are undisturbed).
    const uiGoverned = await cw.post(`/api/matters/${matterId}/proposals`, { ...PROPOSAL, actionType: "release_records_to_third_party" });
    assert.equal(uiGoverned.status, 400, uiGoverned.text);
    assert.equal(uiGoverned.body.error.code, "PROPOSAL_NAMES_GOVERNED_ACTION");
    const m2 = await cw.post("/api/matters", { ...MATTER, title: "SYNTHETIC proposal form matter" });
    assert.equal(m2.status, 201, m2.text);
    const uiPreparatory = await cw.post(`/api/matters/${m2.body.matter.id}/proposals`, { ...PROPOSAL, proposedAction: "Request the missing repair log from the landlord", actionType: null });
    assert.equal(uiPreparatory.status, 201, uiPreparatory.text);
    assert.equal(uiPreparatory.body.proposal.actionType, null);

    // Positive: a bounded, evidence-backed proposal is created and labelled supported.
    const created = await cw.post(`/api/matters/${matterId}/proposals`, PROPOSAL);
    assert.equal(created.status, 201, created.text);
    const proposal = created.body.proposal;
    assert.equal(proposal.status, "proposed");
    assert.equal(proposal.supportLabel, "supported");
    assert.equal(proposal.decidedBy, null);
    assert.equal(proposal.decisionRef, null);

    // An evidence-free proposal is created but carries the unsupported label.
    const unsupported = await cw.post(`/api/matters/${matterId}/proposals`, { ...PROPOSAL, proposedAction: "Interview the witness", evidenceBasis: [] });
    assert.equal(unsupported.status, 201, unsupported.text);
    assert.equal(unsupported.body.proposal.supportLabel, "unsupported");
    const unsupportedId = unsupported.body.proposal.proposalId as string;

    // Negative: accepting the unsupported proposal without a recorded override is refused.
    const noOverride = await reviewer.post(`/api/proposals/${unsupportedId}/decide`, { decision: "accepted", reason: "Proceeding" });
    assert.equal(noOverride.status, 400, noOverride.text);
    assert.equal(noOverride.body.error.code, "PROPOSAL_UNSUPPORTED_OVERRIDE_REQUIRED");

    // A caseworker cannot decide (proposals.decide is reviewer/admin only).
    assert.equal((await cw.post(`/api/proposals/${unsupportedId}/decide`, { decision: "rejected", reason: "No" })).status, 403);

    // Positive: with the override recorded, acceptance succeeds and the decision carries it.
    const accepted = await reviewer.post(`/api/proposals/${unsupportedId}/decide`, {
      decision: "accepted",
      reason: "Time-critical; the basis is being bound in parallel",
      overrideUnsupported: true,
    });
    assert.equal(accepted.status, 200, accepted.text);
    assert.equal(accepted.body.proposal.status, "accepted");
    assert.equal(accepted.body.proposal.decidedBy, env.users.reviewer1.id);
    assert.equal(accepted.body.proposal.decisionRef, accepted.body.decision.decisionId);
    assert.equal(accepted.body.decision.overridesUnsupported, true);

    // Adversarial: a decided proposal refuses every further decision.
    const again = await admin.post(`/api/proposals/${unsupportedId}/decide`, { decision: "rejected", reason: "Changed my mind" });
    assert.equal(again.status, 400, again.text);
    assert.equal(again.body.error.code, "PROPOSAL_ALREADY_DECIDED");

    // A decision without a reason is refused.
    const proposalId = proposal.proposalId as string;
    const noReason = await reviewer.post(`/api/proposals/${proposalId}/decide`, { decision: "accepted", reason: "" });
    assert.equal(noReason.status, 400, noReason.text);

    // Positive: the supported proposal is accepted without any override, and the record shows none was recorded.
    const ok = await reviewer.post(`/api/proposals/${proposalId}/decide`, { decision: "accepted", reason: "Smallest safe step; basis attached" });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(ok.body.decision.overridesUnsupported, false);

    // Reads: the detail view carries the proposal and its decision records; the auditor may read.
    const detail = await auditor.get(`/api/proposals/${proposalId}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.body.proposal.status, "accepted");
    assert.equal(detail.body.decisions.length, 1);
    assert.equal(detail.body.decisions[0].decision, "accepted");

    // The matter detail and the matter's proposal list both carry the proposals.
    const list = await cw.get(`/api/matters/${matterId}/proposals`);
    assert.equal(list.status, 200, list.text);
    assert.equal(list.body.proposals.length, 2);
    const matterDetail = await cw.get(`/api/matters/${matterId}`);
    assert.equal(matterDetail.body.proposals.length, 2);

    // Unknown proposal and unknown matter are 404s, never records.
    assert.equal((await cw.get("/api/proposals/proposal_does_not_exist")).status, 404);
    assert.equal((await cw.post("/api/matters/matter_does_not_exist/proposals", PROPOSAL)).status, 404);
  } finally {
    await env.close();
  }
});
