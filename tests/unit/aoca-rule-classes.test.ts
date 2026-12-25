// SPDX-License-Identifier: MPL-2.0
// The Section 10 AOCA rule classes — the pure layer: financial fact
// and requirement parsing (including the label-isolation guard: a
// facts record carrying a labels key is malformed, so label data
// cannot reach the detector through the facts channel), and the
// layered evaluators (sequence → conflict → authority), exception
// classification, and evidence completeness, each with its negative
// cases.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyException,
  evaluateApprovalSequence,
  evaluateApproverAuthority,
  evaluateEvidenceCompleteness,
  evaluateRoleConflict,
  financialRequirementInForce,
  parseFinancialFacts,
  parseFinancialRequirement,
  type FinancialApprovalFact,
  type FinancialFacts,
} from "../../src/server/domain/aoca.js";

const ROLE = "role:operations-supervisor";
const EXECUTED = "2026-02-01T12:00:00.000Z";
const BEFORE = "2026-02-01T11:00:00.000Z";
const AFTER = "2026-02-01T13:00:00.000Z";

function approval(approverNodeKey: string, approvedAt: string, approverLevel = 3, approverRoles: string[] = [ROLE]): FinancialApprovalFact {
  return { approverNodeKey, approvedAt, approverLevel, approverRoles };
}

function facts(overrides: Partial<FinancialFacts> = {}): FinancialFacts {
  return {
    transactionId: "txn:test-1",
    amount: 20000,
    executedAt: EXECUTED,
    initiatorNodeKey: "emp:E001",
    approvals: [approval("emp:E002", BEFORE), approval("emp:E003", BEFORE)],
    exception: null,
    evidence: { receipt: true, counterpartyRecord: true },
    ...overrides,
  };
}

test("parseFinancialFacts: absent without a financial record", () => {
  assert.equal(parseFinancialFacts({}).state, "absent");
});

test("parseFinancialFacts: a labels key makes the record malformed (label isolation)", () => {
  const parsed = parseFinancialFacts({
    financial: {
      schema: "aletheia.financial-transaction-facts/v1",
      transactionId: "txn:x",
      amount: 5,
      executedAt: EXECUTED,
      initiatorNodeKey: "emp:E001",
      approvals: [],
      exception: null,
      evidence: {},
      labels: ["missing_approval"],
    },
  });
  assert.equal(parsed.state, "malformed");
});

test("parseFinancialFacts: well-formed facts parse", () => {
  const f = facts();
  const parsed = parseFinancialFacts({
    financial: { schema: "aletheia.financial-transaction-facts/v1", ...f },
  });
  assert.equal(parsed.state, "ok");
  if (parsed.state === "ok") assert.equal(parsed.facts.transactionId, "txn:test-1");
});

test("parseFinancialRequirement: absent without extensions; obligationSource and threshold read from nested or top level", () => {
  assert.equal(parseFinancialRequirement({}).state, "absent");
  const nested = parseFinancialRequirement({ requirements: { requiredApprovals: 2, minAuthorizationLevel: 3, independenceRequired: true, threshold: 10000 }, obligationSource: "demonstration" });
  assert.equal(nested.state, "ok");
  if (nested.state === "ok") {
    assert.equal(nested.requirement.minAuthorizationLevel, 3);
    assert.equal(nested.requirement.independenceRequired, true);
    assert.equal(nested.requirement.threshold, 10000);
    assert.equal(nested.requirement.obligationSource, "demonstration");
    assert.equal(nested.requirement.recurrenceThreshold, 3);
  }
  const malformed = parseFinancialRequirement({ requirements: { minAuthorizationLevel: "high" } });
  assert.equal(malformed.state, "malformed");
});

test("financialRequirementInForce: threshold and window both gate", () => {
  const requirement = { minAuthorizationLevel: 3, independenceRequired: true, recurrenceThreshold: 3, requiredEvidence: ["receipt"], threshold: 10000, effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: "2026-04-01T00:00:00.000Z", obligationSource: "demonstration" };
  assert.equal(financialRequirementInForce(requirement, facts({ amount: 10000 })), false, "at the threshold is not above it");
  assert.equal(financialRequirementInForce(requirement, facts({ amount: 10001 })), true);
  assert.equal(financialRequirementInForce(requirement, facts({ amount: 20000, executedAt: "2026-05-01T00:00:00.000Z" })), false, "outside the window");
});

test("approval_sequence: a late approval that drops the count below the requirement is a violation", () => {
  const evaluation = evaluateApprovalSequence(facts({ approvals: [approval("emp:E002", BEFORE), approval("emp:E003", AFTER)] }), 2);
  assert.equal(evaluation.violation, true);
  assert.equal(evaluation.lateApprovals.length, 1);
  assert.equal(evaluation.onTimeApprovals.length, 1);
});

test("approval_sequence: a late approval on an otherwise satisfied requirement is not a finding of this class", () => {
  const evaluation = evaluateApprovalSequence(
    facts({ approvals: [approval("emp:E002", BEFORE), approval("emp:E003", BEFORE), approval("emp:E004", AFTER)] }),
    2,
  );
  assert.equal(evaluation.violation, false);
  assert.equal(evaluation.lateApprovals.length, 1);
});

test("role_conflict: self-approval and duplicate approver violate independence; distinct approvers do not", () => {
  const self = evaluateRoleConflict([approval("emp:E001", BEFORE), approval("emp:E002", BEFORE)], facts(), 2, true);
  assert.equal(self.violation, true);
  assert.equal(self.selfApprovalPresent, true);
  const dup = evaluateRoleConflict([approval("emp:E002", BEFORE), approval("emp:E002", BEFORE)], facts(), 2, true);
  assert.equal(dup.violation, true);
  assert.equal(dup.duplicatePresent, true);
  const clean = evaluateRoleConflict(facts().approvals, facts(), 2, true);
  assert.equal(clean.violation, false);
  const noIndependence = evaluateRoleConflict([approval("emp:E001", BEFORE), approval("emp:E002", BEFORE)], facts(), 2, false);
  assert.equal(noIndependence.violation, false, "without an independence requirement there is no conflict class");
});

test("approver_authority: below-level and outside-role approvers are named; authorized approvers pass", () => {
  const low = evaluateApproverAuthority([approval("emp:E010", BEFORE, 1)], { minAuthorizationLevel: 3, requiredRoles: [ROLE] });
  assert.equal(low.violation, true);
  assert.equal(low.violations[0]!.belowMinimumLevel, true);
  const outsideRole = evaluateApproverAuthority([approval("emp:E011", BEFORE, 4, [])], { minAuthorizationLevel: 3, requiredRoles: [ROLE] });
  assert.equal(outsideRole.violation, true);
  assert.equal(outsideRole.violations[0]!.missingRequiredRole, true);
  const clean = evaluateApproverAuthority(facts().approvals, { minAuthorizationLevel: 3, requiredRoles: [ROLE] });
  assert.equal(clean.violation, false);
});

test("exception_classification: legitimate, retroactive, and unauthorized exceptions", () => {
  const requirement = { minAuthorizationLevel: 3, requiredRoles: [ROLE] };
  assert.equal(classifyException(facts(), requirement).state, "none");
  const legitimate = classifyException(facts({ exception: approval("emp:E009", BEFORE) }), requirement);
  assert.equal(legitimate.state, "legitimate");
  const retroactive = classifyException(facts({ exception: approval("emp:E009", AFTER) }), requirement);
  assert.deepEqual(retroactive, { state: "violation", reason: "retroactive_exception" });
  const unauthorized = classifyException(facts({ exception: approval("emp:E009", BEFORE, 1) }), requirement);
  assert.deepEqual(unauthorized, { state: "violation", reason: "unauthorized_exception_approver" });
});

test("evidence_completeness: missing references are listed", () => {
  const evaluation = evaluateEvidenceCompleteness(facts({ evidence: { receipt: false, counterpartyRecord: true } }), ["receipt", "counterpartyRecord"]);
  assert.equal(evaluation.complete, false);
  assert.deepEqual(evaluation.missingEvidence, ["receipt"]);
  assert.equal(evaluateEvidenceCompleteness(facts(), ["receipt", "counterpartyRecord"]).complete, true);
});
