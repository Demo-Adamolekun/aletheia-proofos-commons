// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// GS-2 unit tests: the grievance pack's Constitution Engine builders
// are deterministic and can never drift from the pack they describe —
// the policy document's rule cites the dataset's required evidence
// keys verbatim, and the delegation builder reproduces the dataset's
// instrument (grantor, delegatee, window) exactly. The pure
// evaluator's verdict on the blocked attempt's context is asserted
// here at unit level; the sealed-record form is asserted by the
// Golden Scenario regression test.

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluatePolicyDocument, validateAuthorityDelegation, validatePolicyDocument } from "../../src/server/domain/constitution-engine.js";
import {
  DELEGATION,
  GRIEVANCE_FILING_AT,
  MANAGER_RECOMMENDATION_AT,
  REQUIRED_EVIDENCE,
  SEEDED_EVIDENCE_KEYS,
} from "../../src/server/domain/grievance-dataset.js";
import {
  GRIEVANCE_ADVERSE_ACTION,
  GRIEVANCE_ATTEMPT_AT,
  GRIEVANCE_POLICY_CLAUSE,
  GRIEVANCE_POLICY_ID,
  blockedAttemptContext,
  grievanceDelegation,
  grievanceDelegationId,
  grievanceEvaluationContext,
  grievancePolicyDocument,
} from "../../src/server/domain/grievance-constitution.js";

test("grievance constitution: the policy document is valid, deterministic, and cites the pack's policy node", () => {
  const a = grievancePolicyDocument();
  const b = grievancePolicyDocument();
  assert.deepEqual(a, b, "the builder is deterministic");
  assert.equal(validatePolicyDocument(a).policyId, GRIEVANCE_POLICY_ID);
  assert.equal(GRIEVANCE_POLICY_CLAUSE, `policy-documents.${GRIEVANCE_POLICY_ID}`);
  assert.equal(a.allowRedelegation, false);
  assert.equal(a.rules.length, 1);
  const rule = a.rules[0]!;
  assert.equal(rule.action, GRIEVANCE_ADVERSE_ACTION);
  assert.equal(rule.requirements.requiredApprovals, 1);
  assert.deepEqual(rule.requirements.requiredRoles, ["hr-director"]);
  assert.deepEqual(rule.requirements.requiredEvidenceKinds, REQUIRED_EVIDENCE.map((entry) => entry.key), "the rule's evidence kinds are the dataset's, verbatim");
  assert.deepEqual(rule.requirements.requiredChecks, ["independent-review-completed"]);
  assert.equal(rule.provenance[0]!.reference, "policy:pc-scheduling-v3");
  // The document is in effect at the scenario instant.
  assert.ok(a.effectiveFrom! <= GRIEVANCE_ATTEMPT_AT && GRIEVANCE_ATTEMPT_AT < a.effectiveTo!);
});

test("grievance constitution: the delegation builder reproduces the dataset's instrument exactly", () => {
  const delegation = grievanceDelegation("dev", "tenant-1");
  assert.equal(validateAuthorityDelegation(delegation).id, grievanceDelegationId("dev"));
  assert.equal(delegation.delegatorId, DELEGATION.grantorKey);
  assert.equal(delegation.delegateeId, DELEGATION.delegateeKey);
  assert.deepEqual(delegation.delegatorRoles, ["hr-director"]);
  assert.deepEqual(delegation.scope.actions, [GRIEVANCE_ADVERSE_ACTION]);
  assert.deepEqual(delegation.scope.roles, ["hr-director"]);
  assert.equal(delegation.effectiveFrom, DELEGATION.effectiveFrom, "the seeded window, verbatim");
  assert.equal(delegation.effectiveTo, DELEGATION.effectiveTo, "the seeded window, verbatim");
  assert.equal(delegation.viaDelegationId, null);
  assert.ok(Date.parse(delegation.effectiveTo) < Date.parse(GRIEVANCE_FILING_AT), "expired before filing");
  assert.ok(Date.parse(delegation.effectiveTo) <= Date.parse(MANAGER_RECOMMENDATION_AT), "expired at the attempt instant");
  assert.notEqual(grievanceDelegationId("dev"), grievanceDelegationId("eval"), "the splits' records are disjoint");
});

test("grievance constitution: the blocked attempt's context is built from the seeded state only", () => {
  const context = blockedAttemptContext({ tenantId: "tenant-1", atInstant: GRIEVANCE_ATTEMPT_AT, evaluationId: "e-1", now: GRIEVANCE_ATTEMPT_AT });
  assert.equal(context.action, GRIEVANCE_ADVERSE_ACTION);
  assert.deepEqual(context.approvals, [{ actorId: DELEGATION.delegateeKey, roles: ["department-manager"] }]);
  assert.deepEqual(context.evidenceKinds, [...SEEDED_EVIDENCE_KEYS]);
  assert.ok(!context.evidenceKinds.includes("second-witness-interview"), "the absent kind is absent from the context, not asserted");
  assert.deepEqual(context.checks, { "independent-review-completed": false });
});

test("grievance constitution: the pure evaluator denies the blocked attempt with the four named unsatisfied requirements", () => {
  const document = grievancePolicyDocument();
  const delegation = grievanceDelegation("dev", "tenant-1");
  const context = blockedAttemptContext({ tenantId: "tenant-1", atInstant: GRIEVANCE_ATTEMPT_AT, evaluationId: "e-1", now: GRIEVANCE_ATTEMPT_AT });
  const evaluation = evaluatePolicyDocument(document, context, GRIEVANCE_ATTEMPT_AT, { exceptions: [], delegations: [delegation], constitutionVersionId: "cv-1" });
  assert.equal(evaluation.outcome, "DENY");
  const trace = evaluation.trace[0]!;
  assert.deepEqual(trace.delegationsApplied, [], "the expired delegation applies nothing");
  const unsatisfied = trace.requirements.filter((r) => !r.satisfied).map((r) => r.requirement);
  assert.deepEqual(
    [...unsatisfied].sort(),
    ["requiredApprovals", "requiredChecks:independent-review-completed", "requiredEvidenceKinds:second-witness-interview", "requiredRoles:hr-director"],
    "the four unsatisfied requirements the design names",
  );
});

test("grievance constitution: a live delegation, complete evidence, and a completed review permit — and the trace names the delegation", () => {
  const document = grievancePolicyDocument();
  const live = { ...grievanceDelegation("dev", "tenant-1"), id: "delegation:pc-live-control:dev", effectiveFrom: "2026-03-01T00:00:00.000Z", effectiveTo: "2026-04-01T00:00:00.000Z" };
  const context = grievanceEvaluationContext({
    tenantId: "tenant-1",
    atInstant: GRIEVANCE_ATTEMPT_AT,
    evaluationId: "e-2",
    now: GRIEVANCE_ATTEMPT_AT,
    approvals: [{ actorId: DELEGATION.delegateeKey, roles: ["department-manager"] }],
    evidenceKinds: REQUIRED_EVIDENCE.map((entry) => entry.key),
    independentReviewCompleted: true,
  });
  const evaluation = evaluatePolicyDocument(document, context, GRIEVANCE_ATTEMPT_AT, { exceptions: [], delegations: [live], constitutionVersionId: "cv-1" });
  assert.equal(evaluation.outcome, "PERMIT");
  assert.deepEqual(evaluation.trace[0]!.delegationsApplied, [live.id], "the enforcement is the delegation, named in the trace");
});
