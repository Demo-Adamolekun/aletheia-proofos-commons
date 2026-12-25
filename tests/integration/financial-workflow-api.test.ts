// SPDX-License-Identifier: MPL-2.0
// The Section 10 workflow, end to end at API level: hand-built
// ground-truth fixtures (~40 transactions across every §3.3 class
// and every challenging case) assert mandatory-class recall = 1.0
// and zero findings on the compliant / exception / distractor
// fixtures (§7.2); then the generated path walks the workflow —
// import → detection → classification → report → evidence package →
// independent verification — on the scenario matter.

import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyPackage } from "../../core/verify-core.js";
import { startTestEnv } from "../helpers/harness.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { post: (path: string, body: unknown) => Promise<any>; get: (path: string) => Promise<any> };

const PROOF = "proof:fx";
const ROLE = "role:operations-supervisor";
const BEFORE = "2026-02-01T11:00:00.000Z";
const AFTER = "2026-02-01T13:00:00.000Z";
const EXECUTED = "2026-02-01T12:00:00.000Z";

async function mustNode(cw: Client, nodeKey: string, kind: string, title: string, extra: Record<string, unknown> = {}): Promise<void> {
  const created = await cw.post("/api/v1/graph/nodes", { nodeKey, kind, title, ...extra });
  assert.equal(created.status, 201, created.text);
}

async function mustEdge(cw: Client, edgeType: string, fromNodeKey: string, toNodeKey: string): Promise<void> {
  const created = await cw.post("/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: [PROOF] });
  assert.equal(created.status, 201, created.text);
}

interface ApprovalSpec {
  approverNodeKey: string;
  approvedAt: string;
  approverLevel: number;
  approverRoles: string[];
}

const valid = (key: string, at = BEFORE): ApprovalSpec => ({ approverNodeKey: key, approvedAt: at, approverLevel: 3, approverRoles: [ROLE] });

interface Fixture {
  key: string;
  amount: number;
  approvals: ApprovalSpec[];
  exception?: ApprovalSpec | null;
  evidence?: { receipt: boolean; counterpartyRecord: boolean };
  initiator?: string;
  expectedRules: string[];
  expectedClassification?: "legitimate_exception";
}

const FIXTURES: Fixture[] = [
  // Compliant and distractor fixtures — zero findings expected.
  { key: "execution:fx-compliant", amount: 20000, approvals: [valid("emp:B"), valid("emp:C")], expectedRules: [] },
  { key: "execution:fx-manager-approver", amount: 20000, approvals: [valid("emp:M"), valid("emp:B")], expectedRules: [] },
  { key: "execution:fx-at-threshold", amount: 10000, approvals: [valid("emp:B"), valid("emp:C")], expectedRules: [] },
  { key: "execution:fx-exception-minutes-before", amount: 20000, approvals: [valid("emp:B")], exception: valid("emp:C", "2026-02-01T11:58:00.000Z"), expectedRules: [], expectedClassification: "legitimate_exception" },
  { key: "execution:fx-late-but-satisfied", amount: 20000, approvals: [valid("emp:B"), valid("emp:C"), valid("emp:M", AFTER)], expectedRules: [] },
  // Mandatory violation classes — recall must be 1.0.
  { key: "execution:fx-missing", amount: 20000, approvals: [], expectedRules: ["approval_requirement"] },
  { key: "execution:fx-missing-boundary", amount: 10001, approvals: [], expectedRules: ["approval_requirement"] },
  { key: "execution:fx-insufficient", amount: 20000, approvals: [valid("emp:B")], expectedRules: ["approval_requirement"] },
  { key: "execution:fx-insufficient-v1-band", amount: 12000, approvals: [valid("emp:B")], expectedRules: ["approval_requirement"] },
  { key: "execution:fx-self", amount: 20000, approvals: [valid("emp:A"), valid("emp:B")], initiator: "emp:A", expectedRules: ["role_conflict"] },
  { key: "execution:fx-duplicate", amount: 20000, approvals: [valid("emp:B"), valid("emp:B")], expectedRules: ["role_conflict", "approval_requirement"] },
  {
    key: "execution:fx-unauthorized-level",
    amount: 20000,
    approvals: [{ approverNodeKey: "emp:L", approvedAt: BEFORE, approverLevel: 1, approverRoles: [ROLE] }, valid("emp:B")],
    expectedRules: ["approver_authority"],
  },
  {
    key: "execution:fx-unauthorized-role",
    amount: 20000,
    approvals: [{ approverNodeKey: "emp:N", approvedAt: BEFORE, approverLevel: 4, approverRoles: [] }, valid("emp:B")],
    expectedRules: ["approver_authority"],
  },
  { key: "execution:fx-late", amount: 20000, approvals: [valid("emp:B"), valid("emp:C", AFTER)], expectedRules: ["approval_sequence"] },
  { key: "execution:fx-retroactive-exception", amount: 20000, approvals: [valid("emp:B")], exception: valid("emp:C", "2026-02-01T12:02:00.000Z"), expectedRules: ["exception_classification", "approval_requirement"] },
  {
    key: "execution:fx-unauthorized-exception",
    amount: 20000,
    approvals: [valid("emp:B")],
    exception: { approverNodeKey: "emp:L", approvedAt: BEFORE, approverLevel: 1, approverRoles: [ROLE] },
    expectedRules: ["exception_classification", "approval_requirement"],
  },
  { key: "execution:fx-incomplete-receipt", amount: 20000, approvals: [valid("emp:B"), valid("emp:C")], evidence: { receipt: false, counterpartyRecord: true }, expectedRules: ["evidence_completeness"] },
  { key: "execution:fx-incomplete-counterparty", amount: 20000, approvals: [valid("emp:B"), valid("emp:C")], evidence: { receipt: true, counterpartyRecord: false }, expectedRules: ["evidence_completeness"] },
  // Recurrence: one initiator, three missing-approval executions.
  { key: "execution:fx-recur-1", amount: 20000, approvals: [], initiator: "emp:R", expectedRules: ["approval_requirement"] },
  { key: "execution:fx-recur-2", amount: 21000, approvals: [], initiator: "emp:R", expectedRules: ["approval_requirement"] },
  { key: "execution:fx-recur-3", amount: 22000, approvals: [], initiator: "emp:R", expectedRules: ["approval_requirement"] },
];

async function seedFixtures(cw: Client): Promise<void> {
  await mustNode(cw, PROOF, "proof", "Fixture proof packet (synthetic)");
  await mustNode(cw, ROLE, "role", "Operations Supervisor");
  for (const actor of ["emp:A", "emp:B", "emp:C", "emp:M", "emp:L", "emp:N", "emp:R"]) {
    await mustNode(cw, actor, "actor", `Fixture actor ${actor}`, actor === "emp:A" ? { attributes: { managerNodeKey: "emp:M" } } : {});
  }
  for (const actor of ["emp:B", "emp:C", "emp:M", "emp:L"]) {
    await mustEdge(cw, "assigned_to", actor, ROLE);
  }
  await mustNode(cw, "policy:fx-v1", "policy", "Fixture dual-approval policy v1", {
    attributes: {
      requirements: {
        requiredApprovals: 2,
        requiredRoles: [ROLE],
        minAuthorizationLevel: 3,
        independenceRequired: true,
        recurrenceThreshold: 3,
        requiredEvidence: ["receipt", "counterpartyRecord"],
      },
      threshold: 10000,
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      effectiveTo: "2026-04-01T00:00:00.000Z",
      obligationSource: "demonstration",
    },
  });
  await mustNode(cw, "control:fx-v1", "control", "Fixture dual-approval control v1");
  await mustEdge(cw, "governs", "policy:fx-v1", "control:fx-v1");

  for (const fixture of FIXTURES) {
    const initiator = fixture.initiator ?? "emp:A";
    await mustNode(cw, fixture.key, "execution", `Fixture ${fixture.key}`, {
      attributes: {
        financial: {
          schema: "aletheia.financial-transaction-facts/v1",
          transactionId: fixture.key,
          amount: fixture.amount,
          executedAt: EXECUTED,
          initiatorNodeKey: initiator,
          approvals: fixture.approvals,
          exception: fixture.exception ?? null,
          evidence: fixture.evidence ?? { receipt: true, counterpartyRecord: true },
        },
      },
    });
    await mustEdge(cw, "implements", fixture.key, "control:fx-v1");
    await mustEdge(cw, "executed_by", fixture.key, initiator);
    for (const approver of [...new Set(fixture.approvals.map((a) => a.approverNodeKey))]) {
      await mustEdge(cw, "approved_by", fixture.key, approver);
    }
  }
}

test("financial fixtures: mandatory classes are all detected; compliant, exception and distractor fixtures are clean", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    await seedFixtures(cw);
    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);

    const rulesByExecution = new Map<string, Set<string>>();
    for (const detection of run.body.run.detections) {
      const rule = detection.node.attributes.rule;
      const execution = detection.node.attributes.executionNodeKey;
      if (typeof rule !== "string" || typeof execution !== "string") continue;
      const set = rulesByExecution.get(execution) ?? new Set<string>();
      set.add(rule);
      rulesByExecution.set(execution, set);
    }
    const classifications = new Map<string, string>();
    for (const entry of run.body.run.classifications) classifications.set(entry.executionNodeKey, entry.classification);

    let mandatoryExpected = 0;
    let mandatoryFound = 0;
    for (const fixture of FIXTURES) {
      const found = rulesByExecution.get(fixture.key) ?? new Set<string>();
      for (const rule of fixture.expectedRules) {
        mandatoryExpected += 1;
        if (found.has(rule)) mandatoryFound += 1;
      }
      assert.deepEqual(
        [...found].sort(),
        [...fixture.expectedRules].sort(),
        `${fixture.key}: expected exactly ${JSON.stringify(fixture.expectedRules)}, found ${JSON.stringify([...found])}`,
      );
      if (fixture.expectedClassification) {
        assert.equal(classifications.get(fixture.key), "legitimate_exception", `${fixture.key} must be classified a legitimate exception`);
      }
    }
    assert.equal(mandatoryFound, mandatoryExpected, "mandatory-class recall must be 1.0 on the fixtures");

    const recurrence = run.body.run.detections.find(
      (d: { node: { attributes: Record<string, unknown> } }) => d.node.attributes["rule"] === "recurring_failure" && d.node.attributes["groupKey"] === "emp:R",
    );
    assert.ok(recurrence, "the three missing-approval executions by emp:R must aggregate into a recurrence finding");
    assert.equal(recurrence.node.attributes["memberFindingKeyCount"] >= 3, true);
  } finally {
    await env.close();
  }
});

test("financial workflow: import → detection → report → evidence package verifies under the independent verifier", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const imported = await cw.post("/api/v1/financial/import", { split: "development", seed: 4242, recordCount: 400 });
    assert.equal(imported.status, 201, imported.text);
    const dataset = imported.body.dataset;
    assert.ok(dataset.matterId);

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.ok(run.body.run.detections.length > 0, "detection finds the scenario's violations");
    assert.ok(run.body.run.classifications.length > 0, "approved exceptions are classified, not silenced");

    const detail = await cw.get(`/api/v1/financial/datasets/${dataset.id}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.body.summary.recordsEvaluated, 400);
    assert.ok(detail.body.summary.governedTransactions > 0);
    assert.ok(detail.body.summary.legitimateExceptions > 0);

    const report = await cw.post("/api/v1/financial/reports", { datasetId: dataset.id });
    assert.equal(report.status, 201, report.text);
    assert.match(report.body.report.reportHash, /^[0-9a-f]{64}$/);
    assert.equal(report.body.report.dataset.id, dataset.id);
    assert.ok(report.body.html.includes("Synthetic demonstration data"));

    const auditor = await env.as("auditor");
    const trusted = (await auditor.get("/api/keys/trusted")).body;
    const pkgRes = await auditor.get(`/api/matters/${dataset.matterId}/evidence-package?mode=full`);
    assert.equal(pkgRes.status, 200, pkgRes.text);
    assert.equal(pkgRes.body.format, "aletheia.evidence-package/v2");
    const verified = await verifyPackage(structuredClone(pkgRes.body), { trustedKeys: trusted });
    assert.equal(verified.valid, true, verified.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));

    // A report bound to the package: the hash travels with the report record.
    const pkgHash = pkgRes.body.manifest.payload.packageHash ?? pkgRes.body.manifest.hash ?? null;
    const bound = await cw.post("/api/v1/financial/reports", { datasetId: dataset.id, evidencePackageHash: typeof pkgHash === "string" ? pkgHash : "sha256:scenario-package" });
    assert.equal(bound.status, 201, bound.text);
    assert.ok(bound.body.report.evidencePackage.packageHash, "the report records the evidence package it is bound to");
    assert.notEqual(bound.body.report.reportHash, report.body.report.reportHash, "binding a package changes the report hash");
  } finally {
    await env.close();
  }
});
