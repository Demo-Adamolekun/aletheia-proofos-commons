// Unit tests for the pure decision function. Each test starts from a snapshot that PERMITs and
// changes exactly one fact, so a passing suite shows each check is individually load-bearing.

import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, CHECK_IDS, type GateSnapshot } from "../../core/gate-decision.js";
import { defaultPolicyDefinition } from "../../core/policy.js";

const T0 = "2026-11-20T15:00:00.000Z";
const LATER = "2026-11-21T15:00:00.000Z";
const policy = defaultPolicyDefinition();

function base(): GateSnapshot {
  return {
    schema: "aletheia.gate-input/v1",
    phase: "execute",
    evaluatedAt: T0,
    requester: { userId: "usr_cw", active: true, roles: ["caseworker"] },
    matter: { id: "mat_1", status: "open" },
    action: {
      id: "act_1",
      type: "send_client_notice",
      status: "submitted",
      revision: 2,
      payloadHash: "a".repeat(64),
      payloadIntact: true,
      recipient: { kind: "client", name: "Client", address: "client@example.invalid" },
      proposedBy: "usr_cw",
    },
    policy: { policyId: "release-policy", version: 1, definitionHash: "f".repeat(64), active: true, integrityVerified: true, activatedAt: "2026-11-01T00:00:00.000Z" },
    approvals: [
      {
        id: "apr_1",
        recordHash: "1".repeat(64),
        integrity: { recordHashValid: true, chainEventPresent: true },
        actionId: "act_1",
        actionRevision: 2,
        payloadHash: "a".repeat(64),
        policyId: "release-policy",
        policyVersion: 1,
        reviewerId: "usr_rv",
        reviewerActive: true,
        reviewerRoles: ["reviewer"],
        decision: "approve",
        createdAt: "2026-11-20T14:00:00.000Z",
        expiresAt: LATER,
        revoked: false,
      },
    ],
    consents: [],
    redaction: {
      findings: [{ category: "phone", fingerprint: "phone#1" }],
      reviews: [
        {
          id: "rdr_1",
          recordHash: "2".repeat(64),
          integrity: { recordHashValid: true, chainEventPresent: true },
          actionId: "act_1",
          actionRevision: 2,
          payloadHash: "a".repeat(64),
          reviewerId: "usr_rv",
          reviewerActive: true,
          reviewerRoles: ["reviewer"],
          decision: "cleared",
          acknowledgedFingerprints: ["phone#1"],
          createdAt: "2026-11-20T14:00:00.000Z",
        },
      ],
    },
    execution: { executionId: null, status: null },
  };
}

function reasons(mutate: (s: GateSnapshot) => void, def: unknown = policy): string[] {
  const s = base();
  mutate(s);
  const r = decide(s, def);
  if (r.decision === "PERMIT") assert.deepEqual(r.reasons, []);
  return r.reasons;
}

test("baseline snapshot is permitted and every check is present in order", () => {
  const r = decide(base(), policy);
  assert.equal(r.decision, "PERMIT", JSON.stringify(r.reasons));
  assert.deepEqual(r.checks.map((c) => c.id), [...CHECK_IDS]);
});

test("decide is deterministic: identical input gives byte-identical output", () => {
  assert.equal(JSON.stringify(decide(base(), policy)), JSON.stringify(decide(base(), policy)));
});

const cases: [string, (s: GateSnapshot) => void, string][] = [
  ["policy inactive", (s) => (s.policy.active = false), "POLICY_NOT_ACTIVE"],
  ["policy integrity failure", (s) => (s.policy.integrityVerified = false), "POLICY_INTEGRITY_FAILURE"],
  ["unknown action type (default deny)", (s) => (s.action.type = "wire_funds"), "ACTION_TYPE_NOT_PERMITTED"],
  ["matter closed", (s) => (s.matter.status = "closed"), "MATTER_NOT_OPEN"],
  ["payload altered", (s) => (s.action.payloadIntact = false), "ACTION_PAYLOAD_INTEGRITY_FAILURE"],
  ["already executed", (s) => (s.execution = { executionId: "exe_1", status: "pending_dispatch" }), "ALREADY_EXECUTED"],
  ["still a draft", (s) => (s.action.status = "draft"), "ACTION_NOT_SUBMITTED"],
  ["cancelled", (s) => (s.action.status = "cancelled"), "ACTION_STATE_INVALID"],
  ["requester disabled", (s) => (s.requester.active = false), "REQUESTER_INACTIVE"],
  ["requester without executor role", (s) => (s.requester.roles = ["auditor"]), "REQUESTER_NOT_AUTHORIZED"],
  ["no approvals", (s) => (s.approvals = []), "APPROVAL_MISSING"],
  ["approval revoked", (s) => ((s.approvals[0] as any).revoked = true), "APPROVAL_REVOKED"],
  ["approval for an older revision", (s) => ((s.approvals[0] as any).actionRevision = 1), "APPROVAL_STALE"],
  ["approval for different content", (s) => ((s.approvals[0] as any).payloadHash = "b".repeat(64)), "APPROVAL_STALE"],
  ["approval under another policy version", (s) => ((s.approvals[0] as any).policyVersion = 2), "APPROVAL_POLICY_VERSION_MISMATCH"],
  ["approval expired", (s) => ((s.approvals[0] as any).expiresAt = T0), "APPROVAL_EXPIRED"],
  ["approval dated in the future", (s) => ((s.approvals[0] as any).createdAt = LATER), "APPROVAL_NOT_YET_VALID"],
  ["reviewer disabled", (s) => ((s.approvals[0] as any).reviewerActive = false), "APPROVER_INACTIVE"],
  ["reviewer lost the role", (s) => ((s.approvals[0] as any).reviewerRoles = ["caseworker"]), "APPROVER_NOT_AUTHORIZED"],
  ["self-approval (separation of duties)", (s) => ((s.approvals[0] as any).reviewerId = "usr_cw"), "APPROVAL_SELF_APPROVAL"],
  ["approval record altered", (s) => ((s.approvals[0] as any).integrity.recordHashValid = false), "APPROVAL_INTEGRITY_FAILURE"],
  ["approval not attested in chain", (s) => ((s.approvals[0] as any).integrity.chainEventPresent = false), "APPROVAL_INTEGRITY_FAILURE"],
  ["approval for another action", (s) => ((s.approvals[0] as any).actionId = "act_2"), "APPROVAL_WRONG_ACTION"],
  [
    "valid rejection present",
    (s) => s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2", decision: "reject" }),
    "APPROVAL_REJECTED",
  ],
  ["approval given before the policy version was last activated", (s) => (s.policy.activatedAt = "2026-11-20T14:30:00.000Z"), "APPROVAL_PREDATES_POLICY_ACTIVATION"],
  [
    "a rejection does not expire",
    (s) => s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2", decision: "reject", expiresAt: T0 }),
    "APPROVAL_REJECTED",
  ],
  [
    "a rejection survives a policy change",
    (s) => s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2", decision: "reject", policyVersion: 0, createdAt: "2026-10-01T00:00:00.000Z" }),
    "APPROVAL_REJECTED",
  ],
  [
    "a rejection stands after its author is disabled or loses the role",
    (s) => s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2", decision: "reject", reviewerActive: false, reviewerRoles: [] }),
    "APPROVAL_REJECTED",
  ],
  [
    "an altered decision record blocks even when another approval is valid",
    (s) => s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2", integrity: { recordHashValid: true, chainEventPresent: false } }),
    "APPROVAL_INTEGRITY_FAILURE",
  ],
  ["blocking finding (SSN)", (s) => s.redaction.findings.push({ category: "ssn", fingerprint: "ssn#1" }), "REDACTION_BLOCKING_FINDINGS"],
  ["no redaction review", (s) => (s.redaction.reviews = []), "REDACTION_REVIEW_MISSING"],
  ["review of older revision", (s) => ((s.redaction.reviews[0] as any).actionRevision = 1), "REDACTION_REVIEW_STALE"],
  ["unacknowledged finding", (s) => s.redaction.findings.push({ category: "email", fingerprint: "email#1" }), "REDACTION_FINDINGS_UNACKNOWLEDGED"],
  ["review requires changes", (s) => ((s.redaction.reviews[0] as any).decision = "changes_required"), "REDACTION_CHANGES_REQUIRED"],
  ["self redaction review", (s) => ((s.redaction.reviews[0] as any).reviewerId = "usr_cw"), "REDACTION_SELF_REVIEW"],
  ["redaction reviewer lacks role", (s) => ((s.redaction.reviews[0] as any).reviewerRoles = ["auditor"]), "REDACTION_REVIEWER_NOT_AUTHORIZED"],
  ["recipient kind not allowed", (s) => (s.action.recipient.kind = "third_party"), "RECIPIENT_NOT_PERMITTED"],
  ["unsupported snapshot schema", (s) => ((s as any).schema = "v0"), "SNAPSHOT_UNSUPPORTED"],
  ["malformed timestamp fails closed", (s) => (s.evaluatedAt = "yesterday"), "POLICY_EVALUATION_ERROR"],
];

for (const [name, mutate, code] of cases) {
  test(`deny: ${name} → ${code}`, () => {
    const r = reasons(mutate);
    assert.ok(r.includes(code), `expected ${code}, got ${JSON.stringify(r)}`);
  });
}

test("a rejection stops blocking only when its author withdraws it or the action gets a new revision", () => {
  const withRejection = (patch: Record<string, unknown>) => {
    const s = base();
    s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2", decision: "reject", ...patch });
    return decide(s, policy).decision;
  };
  assert.equal(withRejection({}), "DENY");
  assert.equal(withRejection({ revoked: true }), "PERMIT");
  assert.equal(withRejection({ actionRevision: 1 }), "PERMIT");
});

test("third-party release: consent required, must cover the recipient, two distinct approvers", () => {
  const make = () => {
    const s = base();
    s.action.type = "release_records_to_third_party";
    s.action.recipient = { kind: "third_party", name: "Agency", address: "records@agency.invalid" };
    s.requester.roles = ["reviewer"];
    s.requester.userId = "usr_rv3";
    s.redaction.findings = [];
    s.redaction.reviews[0]!.acknowledgedFingerprints = [];
    s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2" });
    s.consents = [
      {
        id: "cns_1",
        recordHash: "3".repeat(64),
        integrity: { recordHashValid: true, chainEventPresent: true },
        matterId: "mat_1",
        scope: ["release_records_to_third_party"],
        recipient: { kind: "third_party", name: "Agency", address: "records@agency.invalid" },
        grantedAt: "2026-11-01T00:00:00.000Z",
        expiresAt: null,
        revoked: false,
      },
    ];
    return s;
  };
  assert.equal(decide(make(), policy).decision, "PERMIT");
  const check = (mutate: (s: GateSnapshot) => void, code: string) => {
    const s = make();
    mutate(s);
    assert.ok(decide(s, policy).reasons.includes(code), code);
  };
  check((s) => (s.consents = []), "CONSENT_MISSING");
  check((s) => (s.consents[0]!.revoked = true), "CONSENT_REVOKED");
  check((s) => (s.consents[0]!.expiresAt = T0), "CONSENT_EXPIRED");
  check((s) => (s.consents[0]!.scope = ["send_client_notice"]), "CONSENT_SCOPE_MISMATCH");
  check((s) => (s.consents[0]!.recipient = { kind: "third_party", name: "Agency", address: "other@agency.invalid" }), "CONSENT_RECIPIENT_MISMATCH");
  check((s) => (s.consents[0]!.grantedAt = LATER), "CONSENT_NOT_YET_VALID");
  check((s) => s.approvals.pop(), "INSUFFICIENT_VALID_APPROVALS");
  check((s) => ((s.approvals[1] as any).reviewerId = "usr_rv"), "INSUFFICIENT_VALID_APPROVALS"); // same person twice
  check((s) => (s.requester.roles = ["caseworker"]), "REQUESTER_NOT_AUTHORIZED");
});

test("a policy cannot be loosened below the hard floor even if it reaches the gate", () => {
  const def = defaultPolicyDefinition() as any;
  def.actionRules.send_client_notice.requiredApprovals = 0;
  assert.ok(reasons(() => {}, def).includes("POLICY_RULE_INVALID"));
});

test("dispatch phase requires an executed action with a pending execution", () => {
  const s = base();
  s.phase = "dispatch";
  s.action.status = "executed";
  s.execution = { executionId: "exe_1", status: "pending_dispatch" };
  assert.equal(decide(s, policy).decision, "PERMIT");
  s.execution.status = "delivered";
  assert.ok(decide(s, policy).reasons.includes("DISPATCH_STATE_INVALID"));
});

test("no input crashes the function; garbage always yields DENY", () => {
  for (const junk of [null, undefined, {}, [], 42, "x", { schema: "aletheia.gate-input/v1", phase: "execute" }]) {
    const r = decide(junk as any, policy);
    assert.equal(r.decision, "DENY");
  }
  assert.equal(decide(base(), null).decision, "DENY");
});
