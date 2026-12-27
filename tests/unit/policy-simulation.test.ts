// SPDX-License-Identifier: MPL-2.0
// Policy as Code PC3 — policy simulation conformance tests
// (POLICY-AS-CODE-SPEC §5; docs/build-specs/policy-as-code-pc3-build-spec.md).
//
// A draft that tightens POL001 is simulated against synthetic
// scenarios with the ratified v1 as baseline: newly prohibited
// actions are named, approval deltas and added roles computed,
// missing authority assignments named, conflicting obligations
// detected from the draft's own evaluations, bottleneck arithmetic
// labelled replayed, and the human-review checklist names the
// widened rule, the orphaned exception, and the invalidated
// delegation. A draft with no baseline states its comparisons as
// against no document. The report is deterministic.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validatePolicyDocument,
  type AuthorityDelegation,
  type PolicyException,
} from "../../src/server/domain/constitution-engine.js";
import { simulatePolicyDraft, validateSimulationScenarios } from "../../src/server/domain/policy-simulation.js";

const AT = "2026-06-15T12:00:00.000Z";

const BASELINE = validatePolicyDocument({
  schema: "aletheia.policy-document/v1",
  policyId: "POL001",
  version: 1,
  rules: [
    {
      ruleId: "dual-approval",
      action: "financialTransaction",
      conditions: { riskClass: "high", amount: { op: "gt", value: 1000 } },
      requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
      exceptions: ["EXC-SIM-1"],
      provenance: [{ source: "Example Regulation", provision: "§4.2", reference: "https://example.invalid/reg/4.2" }],
    },
  ],
});

const DRAFT = validatePolicyDocument({
  schema: "aletheia.policy-document/v1",
  policyId: "POL001",
  version: 2,
  rules: [
    {
      ruleId: "dual-approval",
      action: "financialTransaction",
      conditions: { riskClass: "high" },
      requirements: {
        requiredApprovals: 3,
        requiredRoles: ["ComplianceOfficer", "FinanceDirector", "RiskOfficer"],
        requiredEvidenceKinds: ["auditReport"],
        forbiddenEvidenceKinds: ["draftLedger"],
      },
      exceptions: ["EXC-SIM-1"],
    },
  ],
});

const EXCEPTION: PolicyException = {
  schema: "aletheia.policy-exception/v1",
  id: "EXC-SIM-1",
  tenantId: "tenant-1",
  policyId: "POL001",
  scope: { kind: "rule", ruleId: "dual-approval" },
  exceptedRequirements: ["requiredRoles:FinanceDirector"],
  authorization: { authorizedBy: "board-secretary", rationale: "Recorded board authorization.", recordedAt: "2026-01-01T00:00:00.000Z" },
  expiresAt: "2026-03-01T00:00:00.000Z",
  createdBy: "admin-1",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const DELEGATION: AuthorityDelegation = {
  schema: "aletheia.authority-delegation/v1",
  id: "DEL-SIM-1",
  tenantId: "tenant-1",
  delegatorId: "officer-9",
  delegatorRoles: ["ComplianceOfficer"],
  delegateeId: "deputy-9",
  scope: { actions: ["legacyAction"], roles: ["ComplianceOfficer"] },
  effectiveFrom: "2026-01-01T00:00:00.000Z",
  effectiveTo: "2027-01-01T00:00:00.000Z",
  viaDelegationId: null,
  createdBy: "admin-1",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const SCENARIOS = validateSimulationScenarios([
  {
    id: "S1-full-approvals",
    context: {
      action: "financialTransaction",
      attributes: { riskClass: "high", amount: 5000 },
      approvals: [
        { actorId: "officer-1", roles: ["ComplianceOfficer"] },
        { actorId: "director-1", roles: ["FinanceDirector"] },
      ],
      evidenceKinds: ["auditReport"],
      checks: {},
    },
    recordedTimeline: { approvals: 2, elapsedSeconds: 600 },
  },
  {
    id: "S2-draft-ledger",
    context: {
      action: "financialTransaction",
      attributes: { riskClass: "high", amount: 5000 },
      approvals: [
        { actorId: "officer-1", roles: ["ComplianceOfficer"] },
        { actorId: "director-1", roles: ["FinanceDirector"] },
        { actorId: "risk-1", roles: ["RiskOfficer"] },
      ],
      evidenceKinds: ["auditReport", "draftLedger"],
      checks: {},
    },
  },
]);

test("simulation names the deltas against the baseline: approvals, roles, prohibitions, authority, bottlenecks", () => {
  const report = simulatePolicyDraft({ draft: DRAFT, baseline: BASELINE, scenarios: SCENARIOS, atInstant: AT, exceptions: [], delegations: [] });
  assert.equal(report.policyId, "POL001");
  assert.equal(report.draftVersion, 2);
  assert.equal(report.baseline?.version, 1);
  assert.match(report.reportContentHash, /^sha256:/);
  assert.match(report.scenarioSetHash, /^sha256:/);

  const s1 = report.results.find((r) => r.scenarioId === "S1-full-approvals")!;
  // Baseline permits S1; the draft needs a third approval and the
  // RiskOfficer role, so S1 is an authorization deficit, not a
  // prohibition.
  assert.equal(s1.baselineState, "PERMITTED");
  assert.equal(s1.state, "ADDITIONAL_AUTHORIZATION_REQUIRED");
  assert.equal(s1.newlyProhibited, false);
  assert.equal(s1.addedApprovals, 1);
  assert.deepEqual(s1.addedRoles, ["RiskOfficer"]);

  const s2 = report.results.find((r) => r.scenarioId === "S2-draft-ledger")!;
  assert.equal(s2.state, "PROHIBITED");
  assert.equal(s2.newlyProhibited, true);
  assert.deepEqual(report.prohibitedScenarioIds, ["S2-draft-ledger"]);

  // Nobody in S1 carries RiskOfficer: a missing authority assignment.
  assert.ok(report.missingAuthority.some((m) => m.scenarioId === "S1-full-approvals" && m.role === "RiskOfficer"));
  assert.ok(!report.missingAuthority.some((m) => m.scenarioId === "S2-draft-ledger"));

  // Bottleneck arithmetic replays the recorded timeline: one added
  // approval over a 600-second, two-approval timeline is 300.
  const bottleneck = report.bottlenecks.find((b) => b.scenarioId === "S1-full-approvals")!;
  assert.equal(bottleneck.approvalCountDelta, 1);
  assert.equal(bottleneck.latencyDeltaSeconds, 300);
  assert.match(bottleneck.basis, /replayed arithmetic/);
  assert.match(bottleneck.basis, /not a prediction/);
});

test("the review checklist names the widened rule, the orphaned exception, and the invalidated delegation", () => {
  // The exception excepts requiredRoles:FinanceDirector under an
  // authorization recorded before AT but expiring before AT, and
  // the draft still imposes that role — so use a live variant whose
  // excepted item the draft dropped instead: requiredApprovals is
  // imposed; to orphan, except a role the draft no longer requires.
  const orphaned: PolicyException = { ...EXCEPTION, exceptedRequirements: ["requiredRoles:FinanceDirector"], expiresAt: "2027-01-01T00:00:00.000Z" };
  const draftWithoutDirector = validatePolicyDocument({
    schema: "aletheia.policy-document/v1",
    policyId: "POL001",
    version: 3,
    rules: [
      {
        ruleId: "dual-approval",
        action: "financialTransaction",
        conditions: { riskClass: "high" },
        requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer"] },
        exceptions: ["EXC-SIM-1"],
      },
    ],
  });
  const report = simulatePolicyDraft({ draft: draftWithoutDirector, baseline: BASELINE, scenarios: SCENARIOS, atInstant: AT, exceptions: [orphaned], delegations: [DELEGATION] });
  assert.ok(report.reviewChecklist.some((i) => i.kind === "scope-widened" && i.detail.includes("dual-approval") && i.detail.includes("amount")));
  assert.ok(report.reviewChecklist.some((i) => i.kind === "exception-orphaned" && i.detail.includes("EXC-SIM-1")));
  assert.ok(report.reviewChecklist.some((i) => i.kind === "delegation-invalidated" && i.detail.includes("DEL-SIM-1")));
  assert.ok(report.reviewChecklist.every((i) => /prompt for human review/.test(i.detail)));
});

test("conflicting obligations are detected from the draft's own evaluations", () => {
  const conflictingDraft = validatePolicyDocument({
    schema: "aletheia.policy-document/v1",
    policyId: "POL001",
    version: 4,
    rules: [
      { ruleId: "requires-seal", action: "financialTransaction", conditions: {}, requirements: { requiredChecks: ["sealVerified"] } },
      { ruleId: "forbids-seal", action: "financialTransaction", conditions: {}, requirements: { forbiddenChecks: ["sealVerified"] } },
    ],
  });
  const scenarios = validateSimulationScenarios([
    { id: "SC-1", context: { action: "financialTransaction", attributes: {}, approvals: [], evidenceKinds: [], checks: { sealVerified: true } } },
  ]);
  const report = simulatePolicyDraft({ draft: conflictingDraft, baseline: null, scenarios, atInstant: AT });
  assert.equal(report.baseline, null);
  assert.ok(report.conflictsDetected.some((c) => c.scenarioId === "SC-1" && c.ruleIds.includes("requires-seal")));
  assert.equal(report.results[0]!.state, "POLICY_AMBIGUITY");
  assert.equal(report.results[0]!.baselineState, null);
});

test("simulation is deterministic: identical inputs produce an identical report hash", () => {
  const a = simulatePolicyDraft({ draft: DRAFT, baseline: BASELINE, scenarios: SCENARIOS, atInstant: AT, exceptions: [], delegations: [] });
  const b = simulatePolicyDraft({ draft: DRAFT, baseline: BASELINE, scenarios: SCENARIOS, atInstant: AT, exceptions: [], delegations: [] });
  assert.equal(a.reportContentHash, b.reportContentHash);
  assert.deepEqual(a, b);
});

test("scenario validation is closed: unknown fields and duplicate ids are refused", () => {
  assert.throws(() => validateSimulationScenarios([{ id: "X", context: { action: "a" }, forceOutcome: "PERMIT" }]), (e: unknown) => (e as { code?: string }).code === "SIMULATION_SCENARIOS_INVALID");
  assert.throws(
    () =>
      validateSimulationScenarios([
        { id: "X", context: { action: "a" } },
        { id: "X", context: { action: "a" } },
      ]),
    (e: unknown) => (e as { code?: string }).code === "SIMULATION_SCENARIOS_INVALID",
  );
});
