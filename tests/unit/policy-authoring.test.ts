// SPDX-License-Identifier: MPL-2.0
// Policy as Code PC1 (backlog item 56) — pure authoring-layer tests
// against src/server/domain/policy-authoring.ts: draft and metadata
// validation (closed, in the house manner), the seven static
// conflict checks of docs/build-specs/policy-as-code-build-spec.md
// §6 (each class detected, and absent where the draft is clean),
// determinism of the check run, and the four canonical examples of
// spec §3 as fixtures — examples 1–2 as rule data evaluated by the
// Constitution Engine, example 3 as the hard floor it is, example 4
// as the delegation lifecycle property it states.

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluatePolicyDocument, type AuthorityDelegation, type PolicyDocument, type PolicyException } from "../../src/server/domain/constitution-engine.js";
import {
  CANONICAL_POLICY_EXAMPLES,
  POLICY_AUTHORING_NOTICE,
  attributeConjunctionProblems,
  checkPolicyDraft,
  validatePolicyDraft,
  validatePolicyDraftMetadata,
  type PolicyCheckContext,
  type PolicyDraft,
} from "../../src/server/domain/policy-authoring.js";

const AT = "2026-06-15T12:00:00.000Z";

function metadata(overrides: Record<string, unknown> = {}): PolicyDraft["metadata"] {
  return validatePolicyDraftMetadata({
    name: "Test policy",
    governingAuthority: "Board of the institution",
    jurisdiction: "Institution-wide",
    departments: ["Operations"],
    decisions: ["procurement"],
    reviewProcedures: ["Annual review"],
    escalationConditions: [],
    approvalTtlSeconds: null,
    sourceText: "Original policy text.",
    ...overrides,
  });
}

function document(overrides: Record<string, unknown> = {}): PolicyDocument {
  return {
    schema: "aletheia.policy-document/v1",
    policyId: "POL-T",
    version: 1,
    effectiveFrom: null,
    effectiveTo: null,
    allowRedelegation: false,
    rules: [
      {
        ruleId: "r1",
        action: "procurement",
        conditions: {},
        requirements: { requiredApprovals: 1, requiredRoles: ["ProcurementOfficer"], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] },
        exceptions: [],
        provenance: [],
        priority: null,
      },
    ],
    ...overrides,
  } as PolicyDocument;
}

function draft(doc: PolicyDocument, meta: PolicyDraft["metadata"] = metadata()): PolicyDraft {
  return validatePolicyDraft({
    id: "draft-1",
    tenantId: "default",
    document: doc,
    metadata: meta,
    status: "draft",
    proposalId: null,
    createdBy: "admin-1",
    createdAt: AT,
    updatedAt: AT,
  });
}

const EMPTY_CONTEXT: PolicyCheckContext = { otherVersions: [], exceptions: [], delegations: [] };

function delegation(overrides: Partial<AuthorityDelegation> = {}): AuthorityDelegation {
  return {
    schema: "aletheia.authority-delegation/v1",
    id: "DEL-1",
    tenantId: "default",
    delegatorId: "alice",
    delegatorRoles: ["ProcurementOfficer"],
    delegateeId: "bob",
    scope: { actions: ["procurement"], roles: ["ProcurementOfficer"] },
    effectiveFrom: "2026-01-01T00:00:00.000Z",
    effectiveTo: "2027-01-01T00:00:00.000Z",
    viaDelegationId: null,
    createdBy: "admin-1",
    createdAt: AT,
    ...overrides,
  };
}

function exception(overrides: Partial<PolicyException> = {}): PolicyException {
  return {
    schema: "aletheia.policy-exception/v1",
    id: "EXC-1",
    tenantId: "default",
    policyId: "POL-T",
    scope: { kind: "rule", ruleId: "r1" },
    exceptedRequirements: ["requiredApprovals"],
    authorization: { authorizedBy: "admin-1", rationale: "Recorded for the exercise.", recordedAt: AT },
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdBy: "admin-1",
    createdAt: AT,
    ...overrides,
  };
}

test("policy authoring: the notice is the spec §0 sentence, and validation is closed", () => {
  assert.equal(
    POLICY_AUTHORING_NOTICE,
    "Policy enforcement by this system is an evaluation against the institution's encoded rules; it is not a definitive determination of legal compliance.",
  );
  assert.throws(() => validatePolicyDraftMetadata({ name: "x", governingAuthority: "y", jurisdiction: "z", smuggled: true }), /unknown field/);
  assert.throws(() => validatePolicyDraft({ id: "d", tenantId: "t", document: document(), metadata: metadata(), status: "live", createdBy: "a", createdAt: AT, updatedAt: AT }), /status/);
  // The document layer is the engine's validator, not a second one:
  // an unknown document field is refused by it.
  assert.throws(() => draft({ ...document(), bogus: 1 } as PolicyDocument), /unknown field/);
});

test("policy authoring: a clean draft produces no findings, deterministically", () => {
  const d = draft(document());
  const first = checkPolicyDraft(d, EMPTY_CONTEXT);
  assert.deepEqual(first, []);
  const second = checkPolicyDraft(d, EMPTY_CONTEXT);
  assert.deepEqual(second, first);
});

test("policy authoring: contradictory requirements are detected statically (and within one rule)", () => {
  const doc = document({
    rules: [
      { ruleId: "r1", action: "procurement", conditions: {}, requirements: { requiredApprovals: 0, requiredRoles: [], requiredEvidenceKinds: [], requiredChecks: ["identityVerified"], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: [], provenance: [], priority: null },
      { ruleId: "r2", action: "release", conditions: {}, requirements: { requiredApprovals: 0, requiredRoles: [], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: ["identityVerified"], forbiddenEvidenceKinds: [] }, exceptions: [], provenance: [], priority: null },
      { ruleId: "r3", action: "release", conditions: {}, requirements: { requiredApprovals: 0, requiredRoles: [], requiredEvidenceKinds: ["auditTrail"], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: ["auditTrail"] }, exceptions: [], provenance: [], priority: null },
    ],
  });
  const findings = checkPolicyDraft(draft(doc), EMPTY_CONTEXT).filter((f) => f.conflictClass === "contradictory_requirements");
  assert.equal(findings.length, 2);
  assert.deepEqual(findings[0]!.ruleIds, ["r1", "r2"]);
  assert.deepEqual(findings[1]!.ruleIds, ["r3"]);
  assert.ok(findings.every((f) => f.blocking && f.acceptable));
});

test("policy authoring: overlapping authority — rules without a priority, and delegations to different delegatees", () => {
  const doc = document({
    rules: [
      { ruleId: "r1", action: "procurement", conditions: { amount: { op: "gt", value: 100 } }, requirements: { requiredApprovals: 1, requiredRoles: ["ProcurementOfficer"], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: [], provenance: [], priority: null },
      { ruleId: "r2", action: "procurement", conditions: { amount: { op: "gt", value: 500 } }, requirements: { requiredApprovals: 1, requiredRoles: ["FinanceDirector"], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: [], provenance: [], priority: null },
    ],
  });
  const findings = checkPolicyDraft(draft(doc), EMPTY_CONTEXT).filter((f) => f.conflictClass === "overlapping_authority");
  assert.equal(findings.length, 1);
  // A declared differing priority is the document's own resolution.
  const ordered = document({
    rules: doc.rules.map((r, i) => ({ ...r, priority: i + 1 })),
  });
  assert.equal(checkPolicyDraft(draft(ordered), EMPTY_CONTEXT).filter((f) => f.conflictClass === "overlapping_authority").length, 0);
  // Provably disjoint scopes do not overlap.
  const disjoint = document({
    rules: [
      { ruleId: "r1", action: "procurement", conditions: { region: "north" }, requirements: { requiredApprovals: 1, requiredRoles: ["ProcurementOfficer"], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: [], provenance: [], priority: null },
      { ruleId: "r2", action: "procurement", conditions: { region: "south" }, requirements: { requiredApprovals: 1, requiredRoles: ["FinanceDirector"], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: [], provenance: [], priority: null },
    ],
  });
  assert.equal(checkPolicyDraft(draft(disjoint), EMPTY_CONTEXT).filter((f) => f.conflictClass === "overlapping_authority").length, 0);
  // Delegations granting the same action and role to different
  // delegatees over overlapping windows.
  const delegations = [delegation(), delegation({ id: "DEL-2", delegateeId: "carol" })];
  const viaDelegations = checkPolicyDraft(draft(document()), { ...EMPTY_CONTEXT, delegations }).filter((f) => f.conflictClass === "overlapping_authority");
  assert.equal(viaDelegations.length, 1);
  assert.deepEqual(viaDelegations[0]!.ruleIds, ["DEL-1", "DEL-2"]);
});

test("policy authoring: conflicting effective dates — overlapping windows and a reused version number", () => {
  const v1 = document({ effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: "2027-01-01T00:00:00.000Z" });
  const v2 = document({ version: 2, effectiveFrom: "2026-06-01T00:00:00.000Z", effectiveTo: null });
  const findings = checkPolicyDraft(draft(v2), { ...EMPTY_CONTEXT, otherVersions: [v1] }).filter((f) => f.conflictClass === "conflicting_effective_dates");
  assert.equal(findings.length, 1);
  assert.match(findings[0]!.detail, /overlaps version 1/);
  // Adjacent windows do not overlap.
  const v2Adjacent = document({ version: 2, effectiveFrom: "2027-01-01T00:00:00.000Z", effectiveTo: null });
  assert.equal(checkPolicyDraft(draft(v2Adjacent), { ...EMPTY_CONTEXT, otherVersions: [v1] }).filter((f) => f.conflictClass === "conflicting_effective_dates").length, 0);
  // The same version number with different content.
  const v1Altered = document({ rules: [{ ruleId: "other", action: "procurement", conditions: {}, requirements: { requiredApprovals: 0, requiredRoles: [], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: [], provenance: [], priority: null }] });
  const reused = checkPolicyDraft(draft(v1Altered), { ...EMPTY_CONTEXT, otherVersions: [v1] }).filter((f) => f.conflictClass === "conflicting_effective_dates");
  assert.equal(reused.length, 1);
  assert.match(reused[0]!.detail, /already exists with different content/);
});

test("policy authoring: circular approvals — a delegation cycle is named and can never be accepted", () => {
  const delegations = [
    delegation({ id: "DEL-A", delegatorId: "alice", delegateeId: "bob" }),
    delegation({ id: "DEL-B", delegatorId: "bob", delegateeId: "alice" }),
  ];
  const findings = checkPolicyDraft(draft(document()), { ...EMPTY_CONTEXT, delegations }).filter((f) => f.conflictClass === "circular_approvals");
  assert.equal(findings.length, 1);
  assert.match(findings[0]!.detail, /alice → bob → alice/);
  assert.equal(findings[0]!.acceptable, false);
  assert.equal(findings[0]!.blocking, true);
  // An acyclic chain is clean.
  const chain = [delegation({ id: "DEL-A", delegatorId: "alice", delegateeId: "bob" }), delegation({ id: "DEL-B", delegatorId: "bob", delegateeId: "carol" })];
  assert.equal(checkPolicyDraft(draft(document()), { ...EMPTY_CONTEXT, delegations: chain }).filter((f) => f.conflictClass === "circular_approvals").length, 0);
});

test("policy authoring: impossible conditions — the conjunction solver proves unsatisfiable combinations", () => {
  // The spec §6 example is a conjunction: amount both > X and ≤ X.
  // The solver is the checker for that conjunction, tested here
  // directly on predicate lists; the document walker feeds it each
  // rule's predicates as the v1 schema admits them (one per
  // attribute per rule today), so a satisfiable document reports
  // nothing and the solver stands as the one checker for the kind.
  assert.deepEqual(attributeConjunctionProblems("amount", [{ op: "gt", value: 500 }]), []);
  const closedRange = attributeConjunctionProblems("amount", [{ op: "gt", value: 500 }, { op: "lte", value: 100 }]);
  assert.equal(closedRange.length, 1);
  assert.match(closedRange[0]!, /greater than 500 and at most 100/);
  assert.equal(attributeConjunctionProblems("amount", [100, { op: "gt", value: 500 }]).length, 2);
  assert.equal(attributeConjunctionProblems("riskClass", ["high", { op: "neq", value: "high" }]).length, 1);
  assert.equal(attributeConjunctionProblems("riskClass", ["high", { op: "in", value: ["low", "medium"] }]).length, 1);
  assert.equal(attributeConjunctionProblems("amount", [{ op: "gte", value: 100 }, { op: "lte", value: 100 }]).length, 0);
  // The walker over a satisfiable document reports no finding.
  const doc = document({
    rules: [
      { ruleId: "r1", action: "procurement", conditions: { amount: { op: "gt", value: 500 } }, requirements: { requiredApprovals: 0, requiredRoles: [], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: [], provenance: [], priority: null },
    ],
  });
  assert.equal(checkPolicyDraft(draft(doc), EMPTY_CONTEXT).filter((f) => f.conflictClass === "impossible_conditions").length, 0);
});

test("policy authoring: undefined exceptions — unnamed, mis-scoped, and item-less exceptions are flagged", () => {
  const doc = document({
    rules: [
      { ruleId: "r1", action: "procurement", conditions: {}, requirements: { requiredApprovals: 1, requiredRoles: ["ProcurementOfficer"], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: ["EXC-MISSING"], provenance: [], priority: null },
    ],
  });
  const unnamed = checkPolicyDraft(draft(doc), EMPTY_CONTEXT).filter((f) => f.conflictClass === "undefined_exceptions");
  assert.equal(unnamed.length, 1);
  assert.match(unnamed[0]!.detail, /EXC-MISSING/);
  // A recorded exception scoped to a rule the document lacks.
  const misScoped = checkPolicyDraft(draft(document()), { ...EMPTY_CONTEXT, exceptions: [exception({ scope: { kind: "rule", ruleId: "nope" } })] }).filter((f) => f.conflictClass === "undefined_exceptions");
  assert.equal(misScoped.length, 1);
  // An exception excepting a role the scoped rule does not impose.
  const itemless = checkPolicyDraft(draft(document()), { ...EMPTY_CONTEXT, exceptions: [exception({ exceptedRequirements: ["requiredRoles:NonexistentRole"] })] }).filter((f) => f.conflictClass === "undefined_exceptions");
  assert.equal(itemless.length, 1);
  // A well-formed recorded exception is clean.
  const cleanDoc = document({
    rules: [
      { ruleId: "r1", action: "procurement", conditions: {}, requirements: { requiredApprovals: 1, requiredRoles: ["ProcurementOfficer"], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] }, exceptions: ["EXC-1"], provenance: [], priority: null },
    ],
  });
  assert.equal(checkPolicyDraft(draft(cleanDoc), { ...EMPTY_CONTEXT, exceptions: [exception()] }).filter((f) => f.conflictClass === "undefined_exceptions").length, 0);
});

test("policy authoring: incompatible deadlines — the approval window runs past an escalation deadline", () => {
  const meta = metadata({ approvalTtlSeconds: 86400, escalationConditions: [{ name: "unanswered-escalation", deadlineSeconds: 3600 }] });
  const findings = checkPolicyDraft(draft(document(), meta), EMPTY_CONTEXT).filter((f) => f.conflictClass === "incompatible_deadlines");
  assert.equal(findings.length, 1);
  assert.match(findings[0]!.detail, /86400s/);
  const okMeta = metadata({ approvalTtlSeconds: 1800, escalationConditions: [{ name: "unanswered-escalation", deadlineSeconds: 3600 }] });
  assert.equal(checkPolicyDraft(draft(document(), okMeta), EMPTY_CONTEXT).filter((f) => f.conflictClass === "incompatible_deadlines").length, 0);
});

test("policy authoring: the four canonical examples are the spec §3 fixtures", () => {
  assert.equal(CANONICAL_POLICY_EXAMPLES.length, 4);
  const [procurement, discipline, floor, delegationExample] = CANONICAL_POLICY_EXAMPLES;

  // Example 1 — procurement over the threshold: two independently
  // authorized roles. Evaluated by the engine: PERMIT with both
  // roles from distinct approvers, DENY with one, NOT_APPLICABLE
  // under the threshold.
  const ex1 = procurement!;
  assert.equal(ex1.kind, "rule");
  if (ex1.kind !== "rule") throw new Error("example 1 is rule data");
  const doc1 = ex1.document;
  const permit = evaluatePolicyDocument(
    doc1,
    { action: "procurement", attributes: { amount: 25000 }, approvals: [{ actorId: "po-1", roles: ["ProcurementOfficer"] }, { actorId: "fd-1", roles: ["FinanceDirector"] }], evidenceKinds: [], checks: {} },
    AT,
  );
  assert.equal(permit.outcome, "PERMIT");
  const deny = evaluatePolicyDocument(
    doc1,
    { action: "procurement", attributes: { amount: 25000 }, approvals: [{ actorId: "po-1", roles: ["ProcurementOfficer"] }], evidenceKinds: [], checks: {} },
    AT,
  );
  assert.equal(deny.outcome, "DENY");
  const under = evaluatePolicyDocument(doc1, { action: "procurement", attributes: { amount: 500 }, approvals: [], evidenceKinds: [], checks: {} }, AT);
  assert.equal(under.outcome, "NOT_APPLICABLE");

  // Example 2 — a disciplinary resolution cannot proceed until the
  // required evidence and review opportunities are documented.
  const ex2 = discipline!;
  assert.equal(ex2.kind, "rule");
  if (ex2.kind !== "rule") throw new Error("example 2 is rule data");
  const doc2 = ex2.document;
  const ready = evaluatePolicyDocument(
    doc2,
    { action: "disciplinaryResolution", attributes: {}, approvals: [{ actorId: "ro-1", roles: ["ReviewOfficer"] }], evidenceKinds: ["hearingRecord", "noticeOfCharges"], checks: { reviewOpportunityDocumented: true } },
    AT,
  );
  assert.equal(ready.outcome, "PERMIT");
  const missingEvidence = evaluatePolicyDocument(
    doc2,
    { action: "disciplinaryResolution", attributes: {}, approvals: [{ actorId: "ro-1", roles: ["ReviewOfficer"] }], evidenceKinds: ["hearingRecord"], checks: { reviewOpportunityDocumented: true } },
    AT,
  );
  assert.equal(missingEvidence.outcome, "DENY");
  const unresolved = evaluatePolicyDocument(
    doc2,
    { action: "disciplinaryResolution", attributes: {}, approvals: [{ actorId: "ro-1", roles: ["ReviewOfficer"] }], evidenceKinds: ["hearingRecord", "noticeOfCharges"], checks: {} },
    AT,
  );
  assert.equal(unresolved.outcome, "INDETERMINATE");

  // Example 3 — a hard floor, presented as a floor: not rule data,
  // and no canonical document carries it as a rule.
  assert.equal(floor!.kind, "hard_floor");
  assert.match(floor!.statement, /cannot independently authorize/);

  // Example 4 — an expired delegation cannot authorize a decision:
  // the delegatee's approval does not count once the delegation
  // has expired, and counts while it is live.
  assert.equal(delegationExample!.kind, "lifecycle_property");
  const expired = delegation({ effectiveFrom: "2025-01-01T00:00:00.000Z", effectiveTo: "2025-06-01T00:00:00.000Z" });
  const viaExpired = evaluatePolicyDocument(doc1, { action: "procurement", attributes: { amount: 25000 }, approvals: [{ actorId: "bob", roles: [] }, { actorId: "fd-1", roles: ["FinanceDirector"] }], evidenceKinds: [], checks: {} }, AT, { delegations: [expired] });
  assert.equal(viaExpired.outcome, "DENY");
  const live = delegation();
  const viaLive = evaluatePolicyDocument(
    doc1,
    { action: "procurement", attributes: { amount: 25000 }, approvals: [{ actorId: "bob", roles: [] }, { actorId: "fd-1", roles: ["FinanceDirector"] }], evidenceKinds: [], checks: {} },
    AT,
    { delegations: [{ ...live, scope: { actions: ["procurement"], roles: ["ProcurementOfficer"] } }] },
  );
  assert.equal(viaLive.outcome, "PERMIT");
});
