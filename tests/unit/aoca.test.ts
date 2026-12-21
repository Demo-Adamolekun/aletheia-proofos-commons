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
  parseApprovalRequirement,
  type DetectionFacts,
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
