// Minimum Sufficient Action Proposals (RFC-077) — the pure checks.
//
// Creation refuses any proposal that names a gate-governed send as its
// action. The support label is derived from the evidence basis: empty
// means "unsupported". A decision requires an undecided proposal, and
// accepting an unsupported proposal requires a recorded override of
// the label; the already-decided refusal outranks the override rule so
// a refusal always names the strongest reason.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkProposalCreation,
  checkProposalDecision,
  supportLabelFor,
  type CreateProposalInput,
} from "../../src/server/domain/action-proposals.js";

const base: CreateProposalInput = {
  proposedAction: "Bind the missing policy source and request review",
  purpose: "Ground the draft in the policy text before anyone reviews it",
  requiredArtifacts: ["policy source"],
  requiredApprovals: [],
  consentBasis: "Client consented to records review on file",
  evidenceBasis: ["evidence_1"],
  blockedUntil: [],
  expectedBenefit: "The review proceeds on a grounded draft",
  risksReduced: ["ungrounded advice"],
  risksIntroduced: [],
  actionType: null,
};

test("positive: a bounded preparatory proposal with an evidence basis is creatable", () => {
  assert.equal(checkProposalCreation(base), null);
  assert.equal(supportLabelFor(base.evidenceBasis), "supported");
});

test("positive: a proposal with an empty evidence basis is creatable but labelled unsupported", () => {
  assert.equal(checkProposalCreation({ ...base, evidenceBasis: [] }), null);
  assert.equal(supportLabelFor([]), "unsupported");
});

test("negative: a proposal naming a gate-governed send as its action is refused at write time", () => {
  for (const actionType of ["send_client_notice", "release_records_to_third_party", "submit_agency_filing"] as const) {
    assert.equal(checkProposalCreation({ ...base, actionType }), "PROPOSAL_NAMES_GOVERNED_ACTION");
  }
});

test("negative: an unknown action type is refused as invalid, not silently dropped", () => {
  assert.equal(checkProposalCreation({ ...base, actionType: "teleport_the_client" as never }), "PROPOSAL_ACTION_TYPE_INVALID");
});

test("positive: a supported proposal can be accepted without any override", () => {
  assert.equal(
    checkProposalDecision({ status: "proposed", supportLabel: "supported" }, { decision: "accepted", reason: "Smallest safe step", overrideUnsupported: false }),
    null,
  );
});

test("negative: accepting an unsupported proposal without a recorded override is refused", () => {
  assert.equal(
    checkProposalDecision({ status: "proposed", supportLabel: "unsupported" }, { decision: "accepted", reason: "Proceeding anyway", overrideUnsupported: false }),
    "PROPOSAL_UNSUPPORTED_OVERRIDE_REQUIRED",
  );
});

test("positive: accepting an unsupported proposal with a recorded override is allowed", () => {
  assert.equal(
    checkProposalDecision({ status: "proposed", supportLabel: "unsupported" }, { decision: "accepted", reason: "Time-critical; basis to follow", overrideUnsupported: true }),
    null,
  );
});

test("boundary: rejecting or superseding an unsupported proposal never needs an override", () => {
  assert.equal(
    checkProposalDecision({ status: "proposed", supportLabel: "unsupported" }, { decision: "rejected", reason: "No basis", overrideUnsupported: false }),
    null,
  );
  assert.equal(
    checkProposalDecision({ status: "proposed", supportLabel: "unsupported" }, { decision: "superseded", reason: "Replaced by a grounded proposal", overrideUnsupported: false }),
    null,
  );
});

test("adversarial: a decided proposal refuses every further decision, and that refusal outranks the override rule", () => {
  for (const status of ["accepted", "rejected", "superseded"] as const) {
    assert.equal(
      checkProposalDecision({ status, supportLabel: "unsupported" }, { decision: "accepted", reason: "Decide it again", overrideUnsupported: false }),
      "PROPOSAL_ALREADY_DECIDED",
    );
    assert.equal(
      checkProposalDecision({ status, supportLabel: "unsupported" }, { decision: "accepted", reason: "Decide it again", overrideUnsupported: true }),
      "PROPOSAL_ALREADY_DECIDED",
    );
  }
});
