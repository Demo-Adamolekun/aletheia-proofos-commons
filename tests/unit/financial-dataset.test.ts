// SPDX-License-Identifier: MPL-2.0
// The Section 10 synthetic dataset generator: determinism is the
// contract — same (version, split, seed) → byte-identical records,
// labels, and dataset hash; different seeds → different records;
// splits are independently generated with disjoint id namespaces.
// Ground truth is assigned by construction, and these tests check
// the constructions against the class definitions independently of
// the generator's own labels (a record labelled missing_approval
// must in fact carry no approvals, and so on).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FINANCIAL_DEPARTMENTS,
  FINANCIAL_POLICY_VERSIONS,
  SCENARIO_INTERVENTIONS,
  generateFinancialDataset,
  policyVersionAt,
} from "../../src/server/domain/financial-dataset.js";
import { validateCandidates } from "../../src/server/domain/aoda.js";

test("scenario interventions: the candidate data passes AODA's own candidate validation", () => {
  const validated = validateCandidates(SCENARIO_INTERVENTIONS);
  assert.equal(validated.length, SCENARIO_INTERVENTIONS.length);
  for (const candidate of validated) assert.equal(candidate.subjectKind, "intervention");
  const excluded = validated.filter((c) => !c.permitted);
  assert.equal(excluded.length, 1, "exactly one candidate is excluded by the scenario mandate, with its constraint recorded");
  assert.ok(excluded[0]!.constraint);
});

test("generator: same seed produces an identical dataset hash", () => {
  const a = generateFinancialDataset({ split: "development", seed: 42, recordCount: 400 });
  const b = generateFinancialDataset({ split: "development", seed: 42, recordCount: 400 });
  assert.equal(a.manifest.datasetHash, b.manifest.datasetHash);
  assert.deepEqual(a.transactions, b.transactions);
  assert.deepEqual(a.labels, b.labels);
});

test("generator: different seeds produce different records", () => {
  const a = generateFinancialDataset({ split: "development", seed: 1, recordCount: 200 });
  const b = generateFinancialDataset({ split: "development", seed: 2, recordCount: 200 });
  assert.notEqual(a.manifest.datasetHash, b.manifest.datasetHash);
});

test("generator: split namespaces are disjoint and identities differ", () => {
  const dev = generateFinancialDataset({ split: "development", seed: 7, recordCount: 100 });
  const evalDs = generateFinancialDataset({ split: "evaluation", seed: 7, recordCount: 100 });
  const devIds = new Set(dev.transactions.map((t) => t.id));
  for (const txn of evalDs.transactions) assert.ok(!devIds.has(txn.id), `evaluation id ${txn.id} must not appear in development`);
  assert.notEqual(dev.manifest.datasetHash, evalDs.manifest.datasetHash);
});

test("generator: population shape — 100 employees, 6 departments, levels 0-4, one manager each but the root", () => {
  const ds = generateFinancialDataset({ split: "development", seed: 3, recordCount: 50 });
  assert.equal(ds.employees.length, 100);
  assert.equal(new Set(ds.employees.map((e) => e.departmentKey)).size, FINANCIAL_DEPARTMENTS.length);
  for (const employee of ds.employees) {
    assert.ok(employee.authorizationLevel >= 0 && employee.authorizationLevel <= 4);
  }
  const roots = ds.employees.filter((e) => e.managerNodeKey === null);
  assert.equal(roots.length, 1);
  const keys = new Set(ds.employees.map((e) => e.nodeKey));
  for (const employee of ds.employees) {
    if (employee.managerNodeKey !== null) assert.ok(keys.has(employee.managerNodeKey), "manager must be an employee");
  }
  // The unauthorized-approver construction needs low-level role holders to exist.
  assert.ok(ds.employees.some((e) => e.supervisorRole && e.authorizationLevel < 3), "low-level role holders must exist");
  assert.ok(ds.employees.some((e) => e.supervisorRole && e.authorizationLevel >= 3), "valid approvers must exist");
});

test("generator: full-size split produces 10,000 records", () => {
  const ds = generateFinancialDataset({ split: "evaluation", seed: 99 });
  assert.equal(ds.transactions.length, 10000);
  assert.equal(ds.labels.length, 10000);
  assert.equal(ds.manifest.recordCount, 10000);
});

test("generator: labels match constructions, checked independently", () => {
  const ds = generateFinancialDataset({ split: "development", seed: 11, recordCount: 1500 });
  const labelsById = new Map(ds.labels.map((l) => [l.transactionId, l.labels]));
  for (const txn of ds.transactions) {
    const labels = labelsById.get(txn.id)!;
    const policy = policyVersionAt(txn.executedAt);
    assert.equal(txn.governed, txn.amountCents > policy.thresholdCents, `${txn.id}: governed flag must follow the in-force threshold`);
    if (labels.includes("missing_approval")) {
      assert.equal(txn.approvals.length, 0, `${txn.id}: missing_approval carries no approvals`);
      assert.ok(txn.governed);
    }
    if (labels.includes("insufficient_approvals")) {
      assert.equal(txn.approvals.length, 1, `${txn.id}: insufficient_approvals carries exactly one approval`);
      assert.ok(txn.governed);
    }
    if (labels.includes("self_approval")) {
      assert.ok(txn.approvals.some((a) => a.approverNodeKey === txn.initiatorNodeKey), `${txn.id}: self_approval includes the initiator`);
    }
    if (labels.includes("duplicate_approver")) {
      const keys = txn.approvals.map((a) => a.approverNodeKey);
      assert.ok(new Set(keys).size < keys.length, `${txn.id}: duplicate_approver repeats an approver`);
    }
    if (labels.includes("unauthorized_approver")) {
      assert.ok(txn.approvals.some((a) => a.approverLevel < 3), `${txn.id}: unauthorized_approver includes a below-level approver`);
    }
    if (labels.includes("late_approval")) {
      assert.ok(txn.approvals.some((a) => Date.parse(a.approvedAt) > Date.parse(txn.executedAt)), `${txn.id}: late_approval approves after execution`);
    }
    if (labels.includes("retroactive_exception")) {
      assert.ok(txn.exception && Date.parse(txn.exception.approvedAt) > Date.parse(txn.executedAt), `${txn.id}: retroactive exception approved after execution`);
    }
    if (labels.includes("approved_exception")) {
      assert.ok(txn.exception && Date.parse(txn.exception.approvedAt) <= Date.parse(txn.executedAt), `${txn.id}: approved exception precedes execution`);
      assert.ok(txn.exception!.approverLevel >= 3, `${txn.id}: approved exception from an authorized approver`);
    }
    if (labels.includes("incomplete_evidence")) {
      assert.ok(!txn.evidence.receipt || !txn.evidence.counterpartyRecord, `${txn.id}: incomplete evidence misses a reference`);
    }
    if (labels.includes("compliant")) {
      assert.ok(txn.governed, `${txn.id}: compliant class is governed`);
      assert.equal(txn.approvals.length, 2);
      const approvers = new Set(txn.approvals.map((a) => a.approverNodeKey));
      assert.equal(approvers.size, 2, `${txn.id}: compliant approvals are distinct`);
      assert.ok(!approvers.has(txn.initiatorNodeKey), `${txn.id}: compliant approvals exclude the initiator`);
      for (const approval of txn.approvals) {
        assert.ok(approval.approverLevel >= 3 && approval.approverRoles.length > 0, `${txn.id}: compliant approvers hold level and role`);
        assert.ok(Date.parse(approval.approvedAt) <= Date.parse(txn.executedAt), `${txn.id}: compliant approvals precede execution`);
      }
    }
    if (labels.includes("compliant_below_threshold")) {
      assert.ok(!txn.governed, `${txn.id}: below-threshold class is not governed`);
    }
  }
});

test("generator: the reserved recurring constructions exist with four members each", () => {
  const ds = generateFinancialDataset({ split: "development", seed: 5, recordCount: 800 });
  const recurring = ds.labels.filter((l) => l.labels.includes("recurring_failure"));
  assert.equal(recurring.length, 12);
  const txnById = new Map(ds.transactions.map((t) => [t.id, t]));
  const initiators = new Set(recurring.map((l) => txnById.get(l.transactionId)!.initiatorNodeKey));
  assert.equal(initiators.size, 3);
});

test("generator: policy versions split the period at 2026-04-01 with the stated thresholds", () => {
  assert.equal(FINANCIAL_POLICY_VERSIONS.length, 2);
  assert.equal(policyVersionAt("2026-03-31T23:59:59.000Z").thresholdCents, 1_000_000);
  assert.equal(policyVersionAt("2026-04-01T00:00:00.000Z").thresholdCents, 1_500_000);
});

test("generator: outcome split scales violation classes down by construction", () => {
  const dev = generateFinancialDataset({ split: "development", seed: 21, recordCount: 3000 });
  const out = generateFinancialDataset({ split: "outcome", seed: 21, recordCount: 3000 });
  const violations = (ds: typeof dev) =>
    ds.labels.filter((l) => l.labels.some((x) => ["missing_approval", "insufficient_approvals", "self_approval", "duplicate_approver", "unauthorized_approver", "late_approval", "retroactive_exception"].includes(x))).length;
  assert.ok(violations(out) < violations(dev), `outcome violations (${violations(out)}) should be fewer than development (${violations(dev)})`);
});
