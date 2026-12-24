// AOCA contradiction detection (Slice 2 of the compliance-engine
// build) — the pure layer: the structured approval requirement a
// policy node carries, the comparison of recorded approvals against
// it, the detection node key, and the fingerprint that makes
// re-running detection idempotent.
//
// The governing rules under test: a requirement is evaluated only in
// its structured form (absent means the policy does not participate;
// malformed is reported, never guessed at); an approver covers a
// required role by being that role node or by being an actor assigned
// to it; the fingerprint changes when any fact a detection rests on
// changes, and only then.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectionFingerprint,
  detectionNodeKey,
  evaluateApprovals,
  evaluateRetention,
  parseApprovalRequirement,
  parseDisposalFacts,
  parseRetentionTerm,
  retentionDetectionFingerprint,
  retentionDetectionNodeKey,
  type DetectionFacts,
  type RetentionDetectionFacts,
} from "../../src/server/domain/aoca.js";

test("parseApprovalRequirement: absent when the policy carries no requirements", () => {
  assert.deepEqual(parseApprovalRequirement({}), { state: "absent" });
  assert.deepEqual(parseApprovalRequirement({ other: 1 }), { state: "absent" });
});

test("parseApprovalRequirement: the structured form, roles deduplicated and sorted", () => {
  const parsed = parseApprovalRequirement({
    requirements: { requiredApprovals: 2, requiredRoles: ["role:finance-director", "role:compliance-officer", "role:finance-director"] },
  });
  assert.equal(parsed.state, "ok");
  if (parsed.state === "ok") {
    assert.equal(parsed.requirement.requiredApprovals, 2);
    assert.deepEqual(parsed.requirement.requiredRoles, ["role:compliance-officer", "role:finance-director"]);
  }
  const minimal = parseApprovalRequirement({ requirements: { requiredApprovals: 1 } });
  assert.equal(minimal.state, "ok");
  if (minimal.state === "ok") assert.deepEqual(minimal.requirement.requiredRoles, []);
});

test("parseApprovalRequirement: the top-level form the console's guidance describes", () => {
  // The console's attribute guidance names the two fields directly,
  // and a policy recorded that way (the live demo's retention policy)
  // states the same requirement as the nested object.
  const parsed = parseApprovalRequirement({ requiredApprovals: 1, requiredRoles: ["records-administrator"] });
  assert.equal(parsed.state, "ok");
  if (parsed.state === "ok") {
    assert.equal(parsed.requirement.requiredApprovals, 1);
    assert.deepEqual(parsed.requirement.requiredRoles, ["records-administrator"]);
  }
  // The nested object wins when both shapes are present.
  const both = parseApprovalRequirement({ requirements: { requiredApprovals: 3 }, requiredApprovals: 1 });
  assert.equal(both.state, "ok");
  if (both.state === "ok") assert.equal(both.requirement.requiredApprovals, 3);
  // A top-level attempt without a usable count is malformed, not absent.
  assert.equal(parseApprovalRequirement({ requiredRoles: ["records-administrator"] }).state, "malformed");
  assert.equal(parseApprovalRequirement({ requiredApprovals: 0 }).state, "malformed");
});

test("parseApprovalRequirement: malformed requirements are reported, never guessed at", () => {
  for (const attributes of [
    { requirements: "two approvals" },
    { requirements: null },
    { requirements: [2] },
    { requirements: {} },
    { requirements: { requiredApprovals: 0 } },
    { requirements: { requiredApprovals: -1 } },
    { requirements: { requiredApprovals: 1.5 } },
    { requirements: { requiredApprovals: "2" } },
    { requirements: { requiredApprovals: 2, requiredRoles: "role:compliance-officer" } },
    { requirements: { requiredApprovals: 2, requiredRoles: ["role:compliance-officer", 7] } },
    { requirements: { requiredApprovals: 2, requiredRoles: ["not a key"] } },
    { requirements: { requiredApprovals: 2, requiredRoles: [""] } },
  ]) {
    const parsed = parseApprovalRequirement(attributes);
    assert.equal(parsed.state, "malformed", JSON.stringify(attributes));
    if (parsed.state === "malformed") assert.ok(parsed.reason.length > 0);
  }
});

test("evaluateApprovals: a satisfied requirement is not a violation", () => {
  const evaluation = evaluateApprovals({ requiredApprovals: 2, requiredRoles: ["role:compliance-officer", "role:finance-director"] }, [
    { approverNodeKey: "actor:co-1", approverKind: "actor", roleNodeKeys: ["role:compliance-officer"] },
    { approverNodeKey: "actor:fd-1", approverKind: "actor", roleNodeKeys: ["role:finance-director"] },
  ]);
  assert.deepEqual(evaluation, { approvalCount: 2, missingRoles: [], violation: false });
});

test("evaluateApprovals: too few approvals is a violation even with the roles covered", () => {
  const evaluation = evaluateApprovals({ requiredApprovals: 3, requiredRoles: ["role:compliance-officer"] }, [
    { approverNodeKey: "actor:co-1", approverKind: "actor", roleNodeKeys: ["role:compliance-officer"] },
    { approverNodeKey: "actor:fd-1", approverKind: "actor", roleNodeKeys: [] },
  ]);
  assert.equal(evaluation.approvalCount, 2);
  assert.deepEqual(evaluation.missingRoles, []);
  assert.equal(evaluation.violation, true);
});

test("evaluateApprovals: the count can be met while a required role is missing", () => {
  const evaluation = evaluateApprovals({ requiredApprovals: 2, requiredRoles: ["role:finance-director"] }, [
    { approverNodeKey: "actor:co-1", approverKind: "actor", roleNodeKeys: ["role:compliance-officer"] },
    { approverNodeKey: "actor:om-1", approverKind: "actor", roleNodeKeys: ["role:operations-manager"] },
  ]);
  assert.equal(evaluation.approvalCount, 2);
  assert.deepEqual(evaluation.missingRoles, ["role:finance-director"]);
  assert.equal(evaluation.violation, true);
});

test("evaluateApprovals: a role node approving directly covers its own role", () => {
  const evaluation = evaluateApprovals({ requiredApprovals: 1, requiredRoles: ["role:finance-director"] }, [
    { approverNodeKey: "role:finance-director", approverKind: "role", roleNodeKeys: [] },
  ]);
  assert.deepEqual(evaluation, { approvalCount: 1, missingRoles: [], violation: false });
});

test("evaluateApprovals: no approvals at all violates any requirement", () => {
  const evaluation = evaluateApprovals({ requiredApprovals: 1, requiredRoles: [] }, []);
  assert.deepEqual(evaluation, { approvalCount: 0, missingRoles: [], violation: true });
});

test("detectionNodeKey: readable form, and a deterministic hash form for long key pairs", () => {
  assert.equal(detectionNodeKey("policy:two-approvals", "execution:txn-1"), "aoca:policy:two-approvals:execution:txn-1");
  const longPolicy = `policy:${"p".repeat(150)}`;
  const longExecution = `execution:${"e".repeat(150)}`;
  const key = detectionNodeKey(longPolicy, longExecution);
  assert.ok(key.startsWith("aoca:"));
  assert.equal(key.length, 5 + 64);
  assert.equal(key, detectionNodeKey(longPolicy, longExecution), "the fallback is deterministic");
  assert.notEqual(key, detectionNodeKey(longExecution, longPolicy), "the pair order matters");
});

const FACTS: DetectionFacts = {
  policyNodeKey: "policy:two-approvals",
  policyVersion: 1,
  policyRecordHash: "a".repeat(64),
  executionNodeKey: "execution:txn-1",
  executionVersion: 1,
  executionRecordHash: "b".repeat(64),
  requiredApprovals: 2,
  requiredRoles: ["role:finance-director"],
  observedApprovals: [{ approverNodeKey: "actor:co-1", approverKind: "actor", roleNodeKeys: ["role:compliance-officer"] }],
  controlNodeKeys: ["control:dual-signoff"],
  evidenceNodeKeys: ["evidence:ops-log"],
  proofNodeKeys: ["proof:pkt-1"],
};

test("detectionFingerprint: stable for identical facts, sensitive to every fact it rests on", () => {
  const base = detectionFingerprint(FACTS);
  assert.equal(base, detectionFingerprint({ ...FACTS }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, policyVersion: 2 }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, policyRecordHash: "c".repeat(64) }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, executionVersion: 2 }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, requiredApprovals: 3 }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, requiredRoles: [] }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, observedApprovals: [] }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, controlNodeKeys: [] }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, evidenceNodeKeys: [] }));
  assert.notEqual(base, detectionFingerprint({ ...FACTS, proofNodeKeys: ["proof:pkt-2"] }));
});

test("parseRetentionTerm: absent when the policy carries no retention term", () => {
  assert.deepEqual(parseRetentionTerm({}), { state: "absent" });
  // A retention period stated only in prose is not a term: there is
  // no attribute here for the rule to read, and none is invented.
  assert.deepEqual(parseRetentionTerm({ requiredApprovals: 1 }), { state: "absent" });
});

test("parseRetentionTerm: the nested and top-level forms state the same term", () => {
  assert.deepEqual(parseRetentionTerm({ retention: { retentionYears: 7 } }), { state: "ok", term: { retentionYears: 7 } });
  assert.deepEqual(parseRetentionTerm({ retentionYears: 7 }), { state: "ok", term: { retentionYears: 7 } });
  // The nested object wins when both are present, as with the approval requirement.
  assert.deepEqual(parseRetentionTerm({ retention: { retentionYears: 5 }, retentionYears: 7 }), { state: "ok", term: { retentionYears: 5 } });
});

test("parseRetentionTerm: malformed terms are reported, never guessed at", () => {
  assert.equal(parseRetentionTerm({ retentionYears: 0 }).state, "malformed");
  assert.equal(parseRetentionTerm({ retentionYears: 2.5 }).state, "malformed");
  assert.equal(parseRetentionTerm({ retentionYears: "7" }).state, "malformed");
  assert.equal(parseRetentionTerm({ retention: 7 }).state, "malformed");
  assert.equal(parseRetentionTerm({ retention: {} }).state, "malformed");
});

test("parseDisposalFacts: only an execution that states a disposal participates", () => {
  assert.deepEqual(parseDisposalFacts({}), { state: "not_disposal" });
  assert.deepEqual(parseDisposalFacts({ disposal: false, recordCreatedAt: "2020-01-01", executedAt: "2023-01-01" }), { state: "not_disposal" });
  assert.deepEqual(parseDisposalFacts({ disposal: "true", recordCreatedAt: "2020-01-01", executedAt: "2023-01-01" }), { state: "not_disposal" });
});

test("parseDisposalFacts: a disposal must state both of its dates", () => {
  assert.deepEqual(parseDisposalFacts({ disposal: true, recordCreatedAt: "2020-01-01", executedAt: "2023-01-01" }), {
    state: "ok",
    facts: { recordCreatedAt: "2020-01-01", executedAt: "2023-01-01" },
  });
  assert.equal(parseDisposalFacts({ disposal: true, executedAt: "2023-01-01" }).state, "malformed");
  assert.equal(parseDisposalFacts({ disposal: true, recordCreatedAt: "2020-01-01" }).state, "malformed");
  assert.equal(parseDisposalFacts({ disposal: true, recordCreatedAt: "not a date", executedAt: "2023-01-01" }).state, "malformed");
});

test("evaluateRetention: a disposal before the deadline violates; at or after it does not", () => {
  const term = { retentionYears: 7 };
  const early = evaluateRetention(term, { recordCreatedAt: "2020-01-01", executedAt: "2023-01-01" });
  assert.equal(early.violation, true);
  assert.equal(early.retentionDeadline, "2027-01-01T00:00:00.000Z");
  assert.equal(evaluateRetention(term, { recordCreatedAt: "2020-01-01", executedAt: "2027-01-01" }).violation, false, "disposal on the anniversary has kept the full term");
  assert.equal(evaluateRetention(term, { recordCreatedAt: "2020-01-01", executedAt: "2028-06-30" }).violation, false);
  assert.equal(evaluateRetention(term, { recordCreatedAt: "2020-03-15", executedAt: "2027-03-14" }).violation, true, "one day short of the deadline is still short");
});

test("retentionDetectionNodeKey: namespaced apart from the approval-requirement key", () => {
  assert.equal(retentionDetectionNodeKey("policy:retention", "execution:purge-at-year-3"), "aoca:retention:policy:retention:execution:purge-at-year-3");
  assert.notEqual(retentionDetectionNodeKey("policy:p", "execution:e"), detectionNodeKey("policy:p", "execution:e"));
  const long = retentionDetectionNodeKey(`policy:${"x".repeat(150)}`, `execution:${"y".repeat(150)}`);
  assert.ok(long.length <= 200 && long.startsWith("aoca:retention:"));
});

const RETENTION_FACTS: RetentionDetectionFacts = {
  policyNodeKey: "policy:retention",
  policyVersion: 1,
  policyRecordHash: "a".repeat(64),
  executionNodeKey: "execution:purge-at-year-3",
  executionVersion: 1,
  executionRecordHash: "b".repeat(64),
  retentionYears: 7,
  recordCreatedAt: "2020-01-01",
  executedAt: "2023-01-01",
  retentionDeadline: "2027-01-01T00:00:00.000Z",
  controlNodeKeys: [],
  evidenceNodeKeys: [],
  proofNodeKeys: ["proof:pkt-1"],
};

test("retentionDetectionFingerprint: stable for identical facts, sensitive to the facts it rests on", () => {
  const base = retentionDetectionFingerprint(RETENTION_FACTS);
  assert.equal(base, retentionDetectionFingerprint({ ...RETENTION_FACTS }));
  assert.notEqual(base, retentionDetectionFingerprint({ ...RETENTION_FACTS, retentionYears: 5 }));
  assert.notEqual(base, retentionDetectionFingerprint({ ...RETENTION_FACTS, executedAt: "2024-01-01" }));
  assert.notEqual(base, retentionDetectionFingerprint({ ...RETENTION_FACTS, policyVersion: 2 }));
  // The two rules never share a fingerprint space, even over the same pair.
  assert.notEqual(base, detectionFingerprint(FACTS));
});
