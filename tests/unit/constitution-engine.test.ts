// SPDX-License-Identifier: MPL-2.0
// Constitution Engine — pure evaluator conformance tests (directive
// Step 4; docs/build-specs/constitution-engine-build-spec.md).
//
// Covers the spec's unit test plan against
// src/server/domain/constitution-engine.ts: the four-outcome matrix,
// the directive's POL001 fixture, determinism at the evaluated-
// content level (including shuffled context key order), effective
// windows and historical resolution, conflicts and document-declared
// priority, exceptions (live / expired / unnamed / unrecorded),
// delegations (live / expired / out-of-scope / beyond the delegator /
// self / re-delegation), and INDETERMINATE's non-coercibility.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluatePolicyDocument,
  resolveEffectiveVersion,
  validateAuthorityDelegation,
  validateEvaluationContext,
  validatePolicyDocument,
  type AuthorityDelegation,
  type PolicyDocument,
  type PolicyDocumentVersion,
  type PolicyException,
} from "../../src/server/domain/constitution-engine.js";

const AT = "2026-06-15T12:00:00.000Z";
const BEFORE = "2026-01-15T12:00:00.000Z";
const AFTER = "2027-01-15T12:00:00.000Z";

function throwsCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (e: unknown) => e instanceof Error && ((e as { code?: string }).code === code || e.message.includes(code)));
}

/** The directive's canonical example, verbatim in shape. */
const POL001 = {
  policyId: "POL001",
  version: 1,
  action: "financialTransaction",
  conditions: { riskClass: "high" },
  requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
};

function pol001(): PolicyDocument {
  return validatePolicyDocument(POL001);
}

function bothApprovals() {
  return [
    { actorId: "officer-1", roles: ["ComplianceOfficer"] },
    { actorId: "director-1", roles: ["FinanceDirector"] },
  ];
}

test("POL001 fixture: PERMIT with both required roles, DENY with one, INDETERMINATE without riskClass", () => {
  const doc = pol001();
  const permit = evaluatePolicyDocument(doc, { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: bothApprovals(), evidenceKinds: [], checks: {} }, AT);
  assert.equal(permit.outcome, "PERMIT");
  assert.equal(permit.policyId, "POL001");
  assert.equal(permit.documentVersion, 1);
  assert.match(permit.documentHash, /^sha256:/);
  assert.match(permit.contextHash, /^sha256:/);
  assert.match(permit.evaluatedContentHash, /^sha256:/);

  const deny = evaluatePolicyDocument(doc, { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: [bothApprovals()[0]!], evidenceKinds: [], checks: {} }, AT);
  assert.equal(deny.outcome, "DENY");

  const wrongRole = evaluatePolicyDocument(
    doc,
    { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: [{ actorId: "a", roles: ["ComplianceOfficer"] }, { actorId: "b", roles: ["ComplianceOfficer"] }], evidenceKinds: [], checks: {} },
    AT,
  );
  assert.equal(wrongRole.outcome, "DENY");

  const indeterminate = evaluatePolicyDocument(doc, { action: "financialTransaction", attributes: {}, approvals: bothApprovals(), evidenceKinds: [], checks: {} }, AT);
  assert.equal(indeterminate.outcome, "INDETERMINATE");
  assert.equal(indeterminate.trace[0]!.conditions[0]!.result, "absent");
});

test("outcome matrix: NOT_APPLICABLE when no rule governs, and when conditions are not met", () => {
  const doc = pol001();
  const otherAction = evaluatePolicyDocument(doc, { action: "recordAccess", attributes: { riskClass: "high" }, approvals: bothApprovals(), evidenceKinds: [], checks: {} }, AT);
  assert.equal(otherAction.outcome, "NOT_APPLICABLE");
  const lowRisk = evaluatePolicyDocument(doc, { action: "financialTransaction", attributes: { riskClass: "low" }, approvals: [], evidenceKinds: [], checks: {} }, AT);
  assert.equal(lowRisk.outcome, "NOT_APPLICABLE");
});

test("determinism: identical evaluated content across runs, wall-clock times, and shuffled key order", () => {
  const doc = pol001();
  const context = { action: "financialTransaction", attributes: { riskClass: "high", amount: 5000 }, approvals: bothApprovals(), evidenceKinds: [], checks: {} };
  const first = evaluatePolicyDocument(doc, context, AT);
  const second = evaluatePolicyDocument(doc, context, AT);
  assert.equal(first.evaluatedContentHash, second.evaluatedContentHash);
  assert.deepEqual(first, second);
  // Same context, keys in a different order: canonical hashing makes
  // the evaluated content identical.
  const shuffled = JSON.parse('{"checks":{},"evidenceKinds":[],"approvals":[{"roles":["ComplianceOfficer"],"actorId":"officer-1"},{"roles":["FinanceDirector"],"actorId":"director-1"}],"attributes":{"amount":5000,"riskClass":"high"},"action":"financialTransaction"}') as typeof context;
  const third = evaluatePolicyDocument(doc, validateEvaluationContext(shuffled), AT);
  assert.equal(third.evaluatedContentHash, first.evaluatedContentHash);
  assert.equal(third.contextHash, first.contextHash);
});

test("effective windows: before / within / after, historical resolution, and overlap", () => {
  const v1 = validatePolicyDocument({ policyId: "POL002", version: 1, effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: "2026-07-01T00:00:00.000Z", rules: [{ ruleId: "r1", action: "a", conditions: {}, requirements: {} }] });
  const v2 = validatePolicyDocument({ policyId: "POL002", version: 2, effectiveFrom: "2026-07-01T00:00:00.000Z", effectiveTo: null, rules: [{ ruleId: "r1", action: "a", conditions: {}, requirements: {} }] });
  const versions: PolicyDocumentVersion[] = [
    { document: v1, constitutionVersionId: "CE_v1", ratifiedAt: "2025-12-20T00:00:00.000Z", rolledBackAt: null },
    { document: v2, constitutionVersionId: "CE_v2", ratifiedAt: "2026-06-20T00:00:00.000Z", rolledBackAt: null },
  ];
  assert.equal(resolveEffectiveVersion(versions, BEFORE).status, "one");
  assert.equal((resolveEffectiveVersion(versions, BEFORE) as { version: PolicyDocumentVersion }).version.document.version, 1);
  assert.equal((resolveEffectiveVersion(versions, AT) as { version: PolicyDocumentVersion }).version.document.version, 1);
  assert.equal((resolveEffectiveVersion(versions, AFTER) as { version: PolicyDocumentVersion }).version.document.version, 2);
  // Before ratification of v1, nothing is in effect.
  assert.equal(resolveEffectiveVersion(versions, "2025-12-01T00:00:00.000Z").status, "none");
  // A rolled-back version is out of effect from its rollback instant.
  const rolled = [{ ...versions[0]!, rolledBackAt: "2026-03-01T00:00:00.000Z" }];
  assert.equal(resolveEffectiveVersion(rolled, AT).status, "none");
  assert.equal(resolveEffectiveVersion(rolled, BEFORE).status, "one");
  // Overlapping windows: INDETERMINATE territory — resolution reports
  // the overlap and picks nothing.
  const overlapping: PolicyDocumentVersion[] = [
    { document: v1, constitutionVersionId: "CE_v1", ratifiedAt: "2025-12-20T00:00:00.000Z", rolledBackAt: null },
    { document: { ...v2, effectiveFrom: "2026-06-01T00:00:00.000Z" }, constitutionVersionId: "CE_v2", ratifiedAt: "2026-05-20T00:00:00.000Z", rolledBackAt: null },
  ];
  const overlap = resolveEffectiveVersion(overlapping, AT);
  assert.equal(overlap.status, "overlap");
});

function conflictDocument(priorityA: number | null, priorityB: number | null): PolicyDocument {
  return validatePolicyDocument({
    policyId: "POL003",
    version: 1,
    rules: [
      { ruleId: "needs-review", action: "release", conditions: {}, requirements: { requiredChecks: ["dualReview"] }, priority: priorityA },
      { ruleId: "no-review", action: "release", conditions: {}, requirements: { forbiddenChecks: ["dualReview"] }, priority: priorityB },
    ],
  });
}

test("conflicts: incompatible rules are INDETERMINATE naming both; a declared priority resolves deterministically", () => {
  const context = { action: "release", attributes: {}, approvals: [], evidenceKinds: [], checks: { dualReview: true } };
  const unresolved = evaluatePolicyDocument(conflictDocument(null, null), context, AT);
  assert.equal(unresolved.outcome, "INDETERMINATE");
  assert.equal(unresolved.conflicts.length, 1);
  assert.deepEqual(unresolved.conflicts[0]!.ruleIds, ["needs-review", "no-review"]);
  assert.equal(unresolved.conflicts[0]!.resolvedByPriority, null);

  const resolved = evaluatePolicyDocument(conflictDocument(10, 1), context, AT);
  assert.equal(resolved.conflicts[0]!.resolvedByPriority, "needs-review");
  assert.equal(resolved.outcome, "PERMIT");
  const winnerTrace = resolved.trace.find((t) => t.ruleId === "needs-review")!;
  const loserTrace = resolved.trace.find((t) => t.ruleId === "no-review")!;
  assert.equal(winnerTrace.priorityApplied, true);
  assert.equal(loserTrace.supersededByPriorityOf, "needs-review");
});

function exceptionDoc(): PolicyDocument {
  return validatePolicyDocument({
    policyId: "POL004",
    version: 1,
    rules: [
      {
        ruleId: "dual-approval",
        action: "payment",
        conditions: {},
        requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
        exceptions: ["EXC-1"],
        provenance: [{ source: "Example Regulation", provision: "§4.2", reference: "https://example.invalid/reg/4.2" }],
      },
    ],
  });
}

function makeException(overrides: Partial<PolicyException>): PolicyException {
  return {
    schema: "aletheia.policy-exception/v1",
    id: "EXC-1",
    tenantId: "default",
    policyId: "POL004",
    scope: { kind: "rule", ruleId: "dual-approval" },
    exceptedRequirements: ["requiredApprovals", "requiredRoles:FinanceDirector"],
    authorization: { authorizedBy: "board-secretary", rationale: "Recorded board authorization.", recordedAt: "2026-06-01T00:00:00.000Z" },
    expiresAt: "2026-12-31T00:00:00.000Z",
    createdBy: "admin-1",
    createdAt: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

const oneApproval = { action: "payment", attributes: {}, approvals: [{ actorId: "officer-1", roles: ["ComplianceOfficer"] }], evidenceKinds: [], checks: {} };

test("exceptions: a live in-scope exception changes the outcome and is named in the trace", () => {
  const doc = exceptionDoc();
  const without = evaluatePolicyDocument(doc, oneApproval, AT);
  assert.equal(without.outcome, "DENY");
  const withExc = evaluatePolicyDocument(doc, oneApproval, AT, { exceptions: [makeException({})] });
  assert.equal(withExc.outcome, "PERMIT");
  assert.deepEqual(withExc.trace[0]!.exceptionsApplied, ["EXC-1"]);
  // Provenance is cited in the trace.
  assert.equal(withExc.trace[0]!.provenanceRecorded, true);
  assert.equal(withExc.trace[0]!.provenance[0]!.provision, "§4.2");
});

test("exceptions: expired, out-of-scope, unnamed, and unrecorded exceptions are treated as absent", () => {
  const doc = exceptionDoc();
  const expired = evaluatePolicyDocument(doc, oneApproval, AT, { exceptions: [makeException({ expiresAt: "2026-06-01T00:00:00.000Z" })] });
  assert.equal(expired.outcome, "DENY");
  const wrongRule = evaluatePolicyDocument(doc, oneApproval, AT, { exceptions: [makeException({ scope: { kind: "rule", ruleId: "another-rule" } })] });
  assert.equal(wrongRule.outcome, "DENY");
  const unrecorded = evaluatePolicyDocument(doc, oneApproval, AT, { exceptions: [makeException({ authorization: null })] });
  assert.equal(unrecorded.outcome, "DENY");
  // An exception the rule does not name (the document lists EXC-1;
  // this one is EXC-OTHER, document-scoped) does not fire.
  const unnamed = evaluatePolicyDocument(doc, oneApproval, AT, { exceptions: [makeException({ id: "EXC-OTHER", scope: { kind: "document" } })] });
  assert.equal(unnamed.outcome, "DENY");
});

function makeDelegation(overrides: Partial<AuthorityDelegation>): AuthorityDelegation {
  return {
    schema: "aletheia.authority-delegation/v1",
    id: "DEL-1",
    tenantId: "default",
    delegatorId: "director-1",
    delegatorRoles: ["FinanceDirector"],
    delegateeId: "deputy-1",
    scope: { actions: ["financialTransaction"], roles: ["FinanceDirector"] },
    effectiveFrom: "2026-06-01T00:00:00.000Z",
    effectiveTo: "2026-12-31T00:00:00.000Z",
    viaDelegationId: null,
    createdBy: "admin-1",
    createdAt: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

const delegatedContext = {
  action: "financialTransaction",
  attributes: { riskClass: "high" },
  approvals: [
    { actorId: "officer-1", roles: ["ComplianceOfficer"] },
    { actorId: "deputy-1", roles: [] },
  ],
  evidenceKinds: [],
  checks: {},
};

test("delegation: a delegatee's approval counts only under a live, in-scope delegation", () => {
  const doc = pol001();
  assert.equal(evaluatePolicyDocument(doc, delegatedContext, AT).outcome, "DENY");
  const live = evaluatePolicyDocument(doc, delegatedContext, AT, { delegations: [makeDelegation({})] });
  assert.equal(live.outcome, "PERMIT");
  assert.ok(live.trace[0]!.delegationsApplied.includes("DEL-1"));

  const expired = evaluatePolicyDocument(doc, delegatedContext, AT, { delegations: [makeDelegation({ effectiveTo: "2026-06-10T00:00:00.000Z" })] });
  assert.equal(expired.outcome, "DENY");
  const outOfScope = evaluatePolicyDocument(doc, delegatedContext, AT, { delegations: [makeDelegation({ scope: { actions: ["recordAccess"], roles: ["FinanceDirector"] } })] });
  assert.equal(outOfScope.outcome, "DENY");
  // Beyond the delegator's authority: the delegator does not hold
  // FinanceDirector, so the delegation conveys nothing.
  const beyond = evaluatePolicyDocument(doc, delegatedContext, AT, { delegations: [makeDelegation({ delegatorRoles: ["ComplianceOfficer"] })] });
  assert.equal(beyond.outcome, "DENY");
});

test("delegation: self-delegation is refused; re-delegation requires the document to permit it", () => {
  throwsCode(() => validateAuthorityDelegation({ ...makeDelegation({}), delegateeId: "director-1" }), "SELF_DELEGATION_NOT_PERMITTED");
  const doc = pol001();
  const redelegated = makeDelegation({ viaDelegationId: "DEL-0" });
  assert.equal(evaluatePolicyDocument(doc, delegatedContext, AT, { delegations: [redelegated] }).outcome, "DENY");
  const permitting = validatePolicyDocument({ ...POL001, allowRedelegation: true });
  assert.equal(evaluatePolicyDocument(permitting, delegatedContext, AT, { delegations: [redelegated] }).outcome, "PERMIT");
});

test("validation is strict and closed: unknown fields and fractional numbers are refused", () => {
  throwsCode(() => validatePolicyDocument({ ...POL001, overrideOutcome: "PERMIT" }), "POLICY_DOCUMENT_FIELD_UNKNOWN");
  throwsCode(() => validatePolicyDocument({ policyId: "P", version: 1, rules: [{ ruleId: "r", action: "a", conditions: { amount: { op: "gte", value: 1.5 } } }] }), "POLICY_DOCUMENT_INVALID");
  throwsCode(() => validateEvaluationContext({ action: "a", outcome: "PERMIT" }), "EVALUATION_CONTEXT_INVALID");
});

test("INDETERMINATE is terminal: no input shape coerces it to PERMIT", () => {
  const doc = pol001();
  // Extra fields are refused by the closed validators, at both the
  // document and the context surface — there is no override flag.
  throwsCode(() => validateEvaluationContext({ action: "financialTransaction", attributes: {}, approvals: [], evidenceKinds: [], checks: {}, forcePermit: true }), "EVALUATION_CONTEXT_INVALID");
  const indeterminate = evaluatePolicyDocument(doc, { action: "financialTransaction", attributes: {}, approvals: bothApprovals(), evidenceKinds: [], checks: {} }, AT);
  assert.equal(indeterminate.outcome, "INDETERMINATE");
  // Re-evaluation with the missing attribute supplied is a NEW
  // evaluation; the first record's outcome does not change.
  const resolved = evaluatePolicyDocument(doc, { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: bothApprovals(), evidenceKinds: [], checks: {} }, AT);
  assert.equal(resolved.outcome, "PERMIT");
  assert.notEqual(resolved.evaluatedContentHash, indeterminate.evaluatedContentHash);
});

test("a rule without provenance still evaluates, and the trace says so", () => {
  const doc = pol001();
  const result = evaluatePolicyDocument(doc, { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: bothApprovals(), evidenceKinds: [], checks: {} }, AT);
  assert.equal(result.outcome, "PERMIT");
  assert.equal(result.trace[0]!.provenanceRecorded, false);
  assert.deepEqual(result.trace[0]!.provenance, []);
});
