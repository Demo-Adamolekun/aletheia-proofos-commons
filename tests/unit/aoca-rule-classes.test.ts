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
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classifyException,
  evaluateApprovalSequence,
  evaluateApproverAuthority,
  evaluateEvidenceCompleteness,
  evaluateIncentivePattern,
  evaluateRoleConflict,
  financialRequirementInForce,
  parseFinancialFacts,
  parseFinancialRequirement,
  runAocaDetection,
  type FinancialApprovalFact,
  type FinancialFacts,
} from "../../src/server/domain/aoca.js";
import { createEdge, createNode, getNode } from "../../src/server/domain/integrity-graph.js";
import { runRuleClassBattery, RULE_CLASS_FIXTURES } from "../helpers/aoca-rule-class-battery.js";
import { startTestEnv } from "../helpers/harness.js";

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
  const requirement = { minAuthorizationLevel: 3, independenceRequired: true, recurrenceThreshold: 3, requiredEvidence: ["receipt"], threshold: 10000, effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: "2026-04-01T00:00:00.000Z", obligationSource: "demonstration", incentiveWindowMinutes: null };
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

// ---------------------------------------------------------------------------
// The incentive class (Milestone 09): parsing, the pure evaluator, the
// run layer, and the six-class fixture battery against simple rules.
// ---------------------------------------------------------------------------

test("parseFinancialRequirement: the incentive window parses, bounds, and counts toward presence", () => {
  const parsed = parseFinancialRequirement({ requirements: { incentiveWindowMinutes: 30 } });
  assert.equal(parsed.state, "ok", "a policy stating only the window is a financial policy, not absent");
  if (parsed.state === "ok") assert.equal(parsed.requirement.incentiveWindowMinutes, 30);
  const unset = parseFinancialRequirement({ requirements: { minAuthorizationLevel: 3 } });
  assert.equal(unset.state, "ok");
  if (unset.state === "ok") assert.equal(unset.requirement.incentiveWindowMinutes, null, "no stated window: the class does not run");
  for (const bad of [0, 1441, 1.5, "30"]) {
    assert.equal(parseFinancialRequirement({ requirements: { incentiveWindowMinutes: bad } }).state, "malformed", `window ${JSON.stringify(bad)} is malformed, never guessed at`);
  }
});

test("incentive_pattern: clustered counting approvals are a timing pattern; the evaluation states timing, never a cause", () => {
  const f = facts({ executedAt: "2026-06-30T17:00:00.000Z", approvals: [approval("emp:A", "2026-06-30T16:50:00.000Z"), approval("emp:B", "2026-06-30T16:55:00.000Z")] });
  const evaluation = evaluateIncentivePattern(f, f.approvals, 30);
  assert.equal(evaluation.violation, true);
  assert.equal(evaluation.countingApprovalCount, 2);
  assert.equal(evaluation.firstApprovalAt, "2026-06-30T16:50:00.000Z");
  assert.equal(evaluation.lastApprovalAt, "2026-06-30T16:55:00.000Z");
  assert.equal(evaluation.spanMinutes, 5);
});

test("incentive_pattern: the window's edge is outside it, an early approval breaks the pattern, and one approval abstains", () => {
  const edge = facts({ executedAt: "2026-06-30T17:00:00.000Z", approvals: [approval("emp:A", "2026-06-30T16:30:00.000Z"), approval("emp:B", "2026-06-30T16:55:00.000Z")] });
  assert.equal(evaluateIncentivePattern(edge, edge.approvals, 30).violation, false, "an approval exactly at the window's edge is outside it");
  const early = facts({ executedAt: "2026-06-30T17:00:00.000Z", approvals: [approval("emp:A", "2026-06-30T14:00:00.000Z"), approval("emp:B", "2026-06-30T16:55:00.000Z")] });
  assert.equal(evaluateIncentivePattern(early, early.approvals, 30).violation, false);
  const single = facts({ executedAt: "2026-06-30T17:00:00.000Z", approvals: [approval("emp:A", "2026-06-30T16:55:00.000Z")] });
  const singleEval = evaluateIncentivePattern(single, single.approvals, 30);
  assert.equal(singleEval.violation, false, "a single approval has no timing pattern to compress");
  assert.equal(singleEval.firstApprovalAt, null);
  assert.equal(singleEval.spanMinutes, null);
});

test("incentive_pattern (run layer): a clustered execution is recorded as an observation; unclustered and windowless policies record none", async () => {
  const env = await startTestEnv();
  try {
    const store = env.app.context.store;
    const tenantId = "default";
    const createdBy = env.users.caseworker.id;
    const nowIso = "2026-07-02T00:00:00.000Z";
    await createNode(store, { tenantId, nodeKey: "proof:battery-1", kind: "proof", title: "Battery proof packet", summary: "Synthetic proof packet for the rule-class battery.", attributes: {}, sensitivity: "internal", sourceRef: "battery", createdBy, nowIso });
    const policyAttributes = (withWindow: boolean): Record<string, unknown> => ({
      requirements: { requiredApprovals: 2, requiredRoles: [], minAuthorizationLevel: 3, independenceRequired: true, ...(withWindow ? { incentiveWindowMinutes: 30 } : {}) },
      threshold: 10000,
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      effectiveTo: "2027-01-01T00:00:00.000Z",
      obligationSource: "battery",
    });
    const executionAttributes = (transactionId: string, approvals: FinancialApprovalFact[]): Record<string, unknown> => ({
      financial: { schema: "aletheia.financial-transaction-facts/v1", transactionId, amount: 500000, executedAt: "2026-06-30T17:00:00.000Z", initiatorNodeKey: "emp:init", approvals, exception: null, evidence: {} },
    });
    const apprAt = (key: string, time: string): FinancialApprovalFact => ({ approverNodeKey: key, approvedAt: time, approverLevel: 4, approverRoles: [] });
    await createNode(store, { tenantId, nodeKey: "policy:battery-window", kind: "policy", title: "Battery dual-approval policy (window stated)", summary: "Synthetic policy stating an incentive window.", attributes: policyAttributes(true), sensitivity: "internal", sourceRef: "battery", createdBy, nowIso });
    await createNode(store, { tenantId, nodeKey: "policy:battery-nowindow", kind: "policy", title: "Battery dual-approval policy (no window)", summary: "Synthetic policy stating no incentive window.", attributes: policyAttributes(false), sensitivity: "internal", sourceRef: "battery", createdBy, nowIso });
    await createNode(store, {
      tenantId,
      nodeKey: "execution:battery-clustered",
      kind: "execution",
      title: "Battery clustered execution",
      summary: "Synthetic execution whose counting approvals cluster in the final window.",
      attributes: executionAttributes("txn:battery-clustered", [apprAt("emp:a", "2026-06-30T16:50:00.000Z"), apprAt("emp:b", "2026-06-30T16:55:00.000Z")]),
      sensitivity: "internal",
      sourceRef: "battery",
      createdBy,
      nowIso,
    });
    await createNode(store, {
      tenantId,
      nodeKey: "execution:battery-spread",
      kind: "execution",
      title: "Battery spread execution",
      summary: "Synthetic execution whose counting approvals do not cluster.",
      attributes: executionAttributes("txn:battery-spread", [apprAt("emp:a", "2026-06-30T14:00:00.000Z"), apprAt("emp:b", "2026-06-30T16:55:00.000Z")]),
      sensitivity: "internal",
      sourceRef: "battery",
      createdBy,
      nowIso,
    });
    for (const [policy, execution] of [
      ["policy:battery-window", "execution:battery-clustered"],
      ["policy:battery-window", "execution:battery-spread"],
      ["policy:battery-nowindow", "execution:battery-clustered"],
    ] as const) {
      await createEdge(store, { tenantId, edgeType: "governs", fromNodeKey: policy, toNodeKey: execution, evidence: ["proof:battery-1"], createdBy, nowIso });
    }

    const run = await runAocaDetection(store, { tenantId, createdBy, nowIso });
    const incentiveFindings = run.detections.filter((d) => d.node.attributes["rule"] === "incentive_pattern");
    assert.equal(incentiveFindings.length, 1, "exactly one incentive finding: the clustered execution under the windowed policy");
    const finding = incentiveFindings[0]!;
    assert.equal(finding.executionNodeKey, "execution:battery-clustered");
    assert.equal(finding.policyNodeKey, "policy:battery-window");
    assert.equal(finding.node.attributes["incentiveWindowMinutes"], 30);
    assert.equal(finding.node.attributes["spanMinutes"], 5);
    const summary = finding.node.summary ?? "";
    assert.match(summary, /recorded as an observation/);
    assert.match(summary, /not why/);
    assert.match(summary, /neither states one nor authorizes anything/);
    const readBack = await getNode(store, tenantId, finding.node.nodeKey);
    assert.ok(readBack && readBack.attributes["rule"] === "incentive_pattern", "the finding reads back from the graph");
  } finally {
    await env.close();
  }
});

test("rule-class battery: all six classes run against their simple rules, with the tallies the artefact reports", () => {
  const report = runRuleClassBattery();
  assert.deepEqual(
    Object.keys(report.classes).sort(),
    ["approval_sequence", "approver_authority", "evidence_completeness", "exception_classification", "incentive_pattern", "role_conflict"],
    "one comparable report across all six classes",
  );
  assert.equal(report.fixtures.length, RULE_CLASS_FIXTURES.length);
  // The AOCA side separates the constructions the classes exist to
  // separate: no false positives and no misses on this battery.
  for (const [key, entry] of Object.entries(report.classes)) {
    assert.equal(entry.aoca.falsePositives, 0, `${key}: AOCA false positives`);
    assert.equal(entry.aoca.falseNegatives, 0, `${key}: AOCA misses`);
    assert.equal(entry.aoca.precision, 1, `${key}: AOCA precision`);
    assert.equal(entry.aoca.recall, 1, `${key}: AOCA recall`);
  }
  // The simple rules pay for their simplicity, per class — the
  // false positives and the miss the battery exists to report.
  assert.equal(report.classes.approval_sequence.simpleRule.falsePositives, 1);
  assert.equal(report.classes.role_conflict.simpleRule.falsePositives, 2);
  assert.equal(report.classes.role_conflict.simpleRule.falseNegatives, 1, "the duplicate-approver construction is the simple rule's miss");
  assert.equal(report.classes.approver_authority.simpleRule.falsePositives, 1);
  assert.equal(report.classes.exception_classification.simpleRule.falsePositives, 1);
  assert.equal(report.classes.evidence_completeness.simpleRule.falsePositives, 1);
  assert.equal(report.classes.incentive_pattern.simpleRule.falsePositives, 2);
  assert.equal(report.classes.incentive_pattern.simpleRule.precision, 0.5);
  assert.equal(report.classes.incentive_pattern.simpleRule.recall, 1);
  // The artefact on disk reports the same tallies this run computes:
  // the two cannot drift apart without this test failing.
  const artefactPath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "evidence", "financial-benchmark", "rule-class-battery.json");
  const artefact = JSON.parse(readFileSync(artefactPath, "utf8")) as { classes: Record<string, { aoca: unknown; simpleRule: unknown }> };
  for (const [key, entry] of Object.entries(report.classes)) {
    assert.deepEqual(artefact.classes[key]?.aoca, entry.aoca, `${key}: artefact AOCA tally matches the live battery`);
    assert.deepEqual(artefact.classes[key]?.simpleRule, entry.simpleRule, `${key}: artefact simple-rule tally matches the live battery`);
  }
});
