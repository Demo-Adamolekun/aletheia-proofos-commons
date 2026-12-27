// SPDX-License-Identifier: MPL-2.0
// Policy as Code PC3 — seven-state presentation conformance tests
// (POLICY-AS-CODE-SPEC §8; docs/build-specs/policy-as-code-pc3-build-spec.md).
//
// Covers: all seven states reached from PC2 engine evaluations, plus
// NOT_APPLICABLE presented as itself; Permitted as the only
// permitting state; the DENY decomposition (evidence / authorization
// / prohibition, with prohibition taking precedence and both
// satisfiable deficits listed); the INDETERMINATE decomposition
// (conflict or ambiguity → Policy ambiguity; absent review-check
// result alone → Independent review required; absent context →
// Unable to evaluate); the explanation contract (applied rule and
// matched conditions, evidence considered, satisfied vs unresolved,
// exception paths named from recorded exceptions and refused
// plainly where none exists, review options); the gate
// presentation; and determinism.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluatePolicyDocument,
  validatePolicyDocument,
  type PolicyDocument,
  type PolicyException,
} from "../../src/server/domain/constitution-engine.js";
import { presentGateEvaluation, presentPolicyEvaluation } from "../../src/server/domain/policy-presentation.js";

const AT = "2026-06-15T12:00:00.000Z";

function doc(input: unknown): PolicyDocument {
  return validatePolicyDocument(input);
}

const POL001 = doc({
  policyId: "POL001",
  version: 1,
  action: "financialTransaction",
  conditions: { riskClass: "high" },
  requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
});

const BOTH = [
  { actorId: "officer-1", roles: ["ComplianceOfficer"] },
  { actorId: "director-1", roles: ["FinanceDirector"] },
];

test("PERMIT presents as PERMITTED — the only permitting state — with the explanation contract", () => {
  const evaluation = evaluatePolicyDocument(POL001, { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: BOTH, evidenceKinds: [], checks: {} }, AT);
  const presentation = presentPolicyEvaluation(evaluation);
  assert.equal(presentation.state, "PERMITTED");
  assert.equal(presentation.permits, true);
  assert.equal(presentation.outcome, "PERMIT");
  assert.match(presentation.notice, /not a definitive determination of legal compliance/);
  assert.equal(presentation.explanation.appliedRules.length, 1);
  assert.equal(presentation.explanation.appliedRules[0]!.ruleId, "POL001");
  assert.deepEqual(presentation.explanation.appliedRules[0]!.conditionsMet.map((c) => c.attribute), ["riskClass"]);
  assert.equal(presentation.explanation.unresolved.length, 0);
  assert.deepEqual(presentation.explanation.reviewOptions, [{ kind: "none", detail: "none" }]);
});

test("DENY from a missing approval presents as Additional authorization required, named", () => {
  const evaluation = evaluatePolicyDocument(POL001, { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: [BOTH[0]!], evidenceKinds: [], checks: {} }, AT);
  const presentation = presentPolicyEvaluation(evaluation);
  assert.equal(presentation.state, "ADDITIONAL_AUTHORIZATION_REQUIRED");
  assert.equal(presentation.permits, false);
  assert.ok(presentation.explanation.unresolved.some((u) => u.kind === "authorization" && u.name === "requiredApprovals"));
  assert.ok(presentation.explanation.exceptionPaths.some((p) => p.requirement === "requiredApprovals" && p.exceptionId === null && /no exception path exists/.test(p.note)));
});

test("DENY from missing evidence presents as Additional evidence required, named (§9 fixture)", () => {
  const withEvidence = doc({
    schema: "aletheia.policy-document/v1",
    policyId: "POL002",
    version: 1,
    rules: [
      {
        ruleId: "discipline-evidence",
        action: "disciplinaryResolution",
        conditions: {},
        requirements: { requiredEvidenceKinds: ["investigationReport"], requiredChecks: ["reviewOpportunityDocumented"] },
      },
    ],
  });
  const evaluation = evaluatePolicyDocument(
    withEvidence,
    { action: "disciplinaryResolution", attributes: {}, approvals: [], evidenceKinds: [], checks: { reviewOpportunityDocumented: true } },
    AT,
  );
  assert.equal(evaluation.outcome, "DENY");
  const presentation = presentPolicyEvaluation(evaluation);
  assert.equal(presentation.state, "ADDITIONAL_EVIDENCE_REQUIRED");
  assert.ok(presentation.explanation.unresolved.some((u) => u.kind === "evidence" && u.name === "requiredEvidenceKinds:investigationReport"));
  assert.deepEqual(presentation.explanation.evidenceConsidered, [{ kind: "investigationReport", present: false }]);
});

test("a prohibition takes precedence over satisfiable deficits, and the deficits are still listed", () => {
  const forbidding = doc({
    schema: "aletheia.policy-document/v1",
    policyId: "POL003",
    version: 1,
    rules: [
      {
        ruleId: "no-draft-ledger",
        action: "financialTransaction",
        conditions: {},
        requirements: { requiredEvidenceKinds: ["auditReport"], forbiddenEvidenceKinds: ["draftLedger"] },
      },
    ],
  });
  const evaluation = evaluatePolicyDocument(forbidding, { action: "financialTransaction", attributes: {}, approvals: [], evidenceKinds: ["draftLedger"], checks: {} }, AT);
  assert.equal(evaluation.outcome, "DENY");
  const presentation = presentPolicyEvaluation(evaluation);
  assert.equal(presentation.state, "PROHIBITED");
  assert.ok(presentation.explanation.unresolved.some((u) => u.kind === "prohibition" && u.name === "forbiddenEvidenceKinds:draftLedger"));
  assert.ok(presentation.explanation.unresolved.some((u) => u.kind === "evidence" && u.name === "requiredEvidenceKinds:auditReport"));
});

test("INDETERMINATE from absent context presents as Unable to evaluate", () => {
  const evaluation = evaluatePolicyDocument(POL001, { action: "financialTransaction", attributes: {}, approvals: BOTH, evidenceKinds: [], checks: {} }, AT);
  assert.equal(evaluation.outcome, "INDETERMINATE");
  const presentation = presentPolicyEvaluation(evaluation);
  assert.equal(presentation.state, "UNABLE_TO_EVALUATE");
  assert.equal(presentation.permits, false);
  assert.ok(presentation.explanation.unresolved.some((u) => u.kind === "context" && u.name === "riskClass"));
});

test("INDETERMINATE from an unresolved conflict presents as Policy ambiguity with the rules named (§9 fixture)", () => {
  const conflicting = doc({
    schema: "aletheia.policy-document/v1",
    policyId: "POL004",
    version: 1,
    rules: [
      { ruleId: "requires-seal", action: "release", conditions: {}, requirements: { requiredChecks: ["sealVerified"] } },
      { ruleId: "forbids-seal", action: "release", conditions: {}, requirements: { forbiddenChecks: ["sealVerified"] } },
    ],
  });
  const evaluation = evaluatePolicyDocument(conflicting, { action: "release", attributes: {}, approvals: [], evidenceKinds: [], checks: { sealVerified: true } }, AT);
  assert.equal(evaluation.outcome, "INDETERMINATE");
  const presentation = presentPolicyEvaluation(evaluation);
  assert.equal(presentation.state, "POLICY_AMBIGUITY");
  assert.ok(presentation.explanation.unresolved.some((u) => u.kind === "conflict" && u.name.includes("requires-seal") && u.name.includes("forbids-seal")));
  assert.ok(presentation.explanation.reviewOptions.some((o) => o.kind === "policy-conflict-queue"));
});

test("an absent independent-review result alone presents as Independent review required (§9 fixture)", () => {
  const reviewDoc = doc({
    schema: "aletheia.policy-document/v1",
    policyId: "POL005",
    version: 1,
    rules: [
      {
        ruleId: "needs-independent-review",
        action: "disciplinaryResolution",
        conditions: { riskClass: "high" },
        requirements: { requiredChecks: ["independentReview"] },
      },
    ],
  });
  const evaluation = evaluatePolicyDocument(reviewDoc, { action: "disciplinaryResolution", attributes: { riskClass: "high" }, approvals: [], evidenceKinds: [], checks: {} }, AT);
  assert.equal(evaluation.outcome, "INDETERMINATE");
  const presentation = presentPolicyEvaluation(evaluation);
  assert.equal(presentation.state, "INDEPENDENT_REVIEW_REQUIRED");
  assert.equal(presentation.permits, false);
  assert.ok(presentation.explanation.unresolved.some((u) => u.kind === "review" && u.name === "requiredChecks:independentReview"));
});

test("NOT_APPLICABLE is presented as itself — not as one of the seven states — and does not permit", () => {
  const evaluation = evaluatePolicyDocument(POL001, { action: "procurement", attributes: {}, approvals: [], evidenceKinds: [], checks: {} }, AT);
  assert.equal(evaluation.outcome, "NOT_APPLICABLE");
  const presentation = presentPolicyEvaluation(evaluation);
  assert.equal(presentation.state, "NOT_APPLICABLE");
  assert.equal(presentation.permits, false);
});

test("the exception path names a recorded exception and its authorizer", () => {
  const evaluation = evaluatePolicyDocument(POL001, { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: [BOTH[0]!], evidenceKinds: [], checks: {} }, AT);
  const exception: PolicyException = {
    schema: "aletheia.policy-exception/v1",
    id: "EXC-PRES-1",
    tenantId: "tenant-1",
    policyId: "POL001",
    scope: { kind: "document" },
    exceptedRequirements: ["requiredApprovals"],
    authorization: { authorizedBy: "board-secretary", rationale: "Recorded board authorization.", recordedAt: "2026-01-01T00:00:00.000Z" },
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdBy: "admin-1",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const presentation = presentPolicyEvaluation(evaluation, { exceptions: [exception] });
  const path = presentation.explanation.exceptionPaths.find((p) => p.requirement === "requiredApprovals");
  assert.ok(path);
  assert.equal(path.exceptionId, "EXC-PRES-1");
  assert.equal(path.authorizedBy, "board-secretary");
});

test("gate evaluations present as PERMITTED / PROHIBITED from the gate record's own checks", () => {
  const permit = presentGateEvaluation({ decision: "PERMIT", checks: [{ id: "policy.rule", passed: true, code: "OK" }], reasons: [] });
  assert.equal(permit.state, "PERMITTED");
  assert.equal(permit.permits, true);
  const deny = presentGateEvaluation({
    decision: "DENY",
    checks: [
      { id: "policy.rule", passed: true, code: "OK" },
      { id: "approvals", passed: false, code: "INSUFFICIENT_APPROVALS" },
    ],
    reasons: ["INSUFFICIENT_APPROVALS"],
  });
  assert.equal(deny.state, "PROHIBITED");
  assert.equal(deny.permits, false);
  assert.ok(deny.explanation.unresolved.some((u) => u.name === "approvals" && u.detail.includes("INSUFFICIENT_APPROVALS")));
  assert.ok(deny.explanation.exceptionPaths.some((p) => /hard floors cannot be configured away/.test(p.note)));
});

test("presentation is deterministic: the same evaluation presents identically twice", () => {
  const evaluation = evaluatePolicyDocument(POL001, { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: [BOTH[0]!], evidenceKinds: [], checks: {} }, AT);
  assert.deepEqual(presentPolicyEvaluation(evaluation), presentPolicyEvaluation(evaluation));
});
