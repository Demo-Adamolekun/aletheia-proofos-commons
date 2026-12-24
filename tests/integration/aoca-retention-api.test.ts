// SPDX-License-Identifier: MPL-2.0
// AOCA retention-rule detection — the regression for the live-demo
// failure of 2026-12-24: the README's five-minute path runs detection
// on the retention worked example (a policy requiring seven years of
// retention, a purge executed at year three) and the run reported
// zero findings, three times, even after the contradiction record
// was projected into the graph.
//
// The diagnosis, established against the detector's code and the
// worked example's recorded shapes (the shapes the console recorded,
// reproduced in graph-console-requests.test.ts): the detector's only
// rule was approval-requirement compliance; the purge satisfied it
// (one approval, from the records-administrator role the policy
// requires); and the seven-year term existed only in the policy's
// title prose — no structured retention term was recorded anywhere,
// and no rule read one. Detection cannot fire on a term that was
// never recorded as data, under a rule that was never built.
//
// This suite runs detection over the worked example recorded the way
// the console's attribute guidance now describes — the approval
// requirement as the live example carries it, the retention term as
// a structured attribute, and the purge execution stating its
// disposal facts — and asserts the retention finding fires, the
// satisfied approval requirement produces no finding, and the
// finding flows through disposition like any other AOCA detection.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const PROOF = "proof:retention-pkt";
const POLICY = "policy:retention";
const ROLE = "records-administrator";
const PURGE = "execution:purge-at-year-3";
const RETENTION_FINDING = `aoca:retention:${POLICY}:${PURGE}`;
const APPROVAL_FINDING = `aoca:${POLICY}:${PURGE}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { post: (path: string, body: unknown) => Promise<any>; get: (path: string) => Promise<any> };

async function mustNode(cw: Client, nodeKey: string, kind: string, title: string, extra: Record<string, unknown> = {}): Promise<void> {
  const created = await cw.post("/api/v1/graph/nodes", { nodeKey, kind, title, ...extra });
  assert.equal(created.status, 201, created.text);
}

async function mustEdge(cw: Client, edgeType: string, fromNodeKey: string, toNodeKey: string): Promise<void> {
  const created = await cw.post("/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: [PROOF] });
  assert.equal(created.status, 201, created.text);
}

/** The worked example, recorded in structured form. The purge's
 * approval satisfies the policy's approval requirement — exactly as
 * in the live graph — so any finding must come from the retention
 * rule, not the approval rule. */
async function seedWorkedExample(cw: Client, purgeAttributes: Record<string, unknown>): Promise<void> {
  await mustNode(cw, PROOF, "proof", "Proof packet (synthetic)");
  await mustNode(cw, POLICY, "policy", "Case records are retained for seven years", {
    attributes: { requiredApprovals: 1, requiredRoles: [ROLE], retentionYears: 7 },
  });
  await mustNode(cw, ROLE, "role", "Records Administrator");
  await mustNode(cw, "actor:records-admin", "actor", "Riley Records (synthetic)");
  await mustEdge(cw, "assigned_to", "actor:records-admin", ROLE);
  await mustNode(cw, PURGE, "execution", "Records purge executed at year 3 (synthetic)", { attributes: purgeAttributes });
  await mustEdge(cw, "governs", POLICY, PURGE);
  await mustEdge(cw, "approved_by", PURGE, "actor:records-admin");
}

test("aoca retention: detection over the worked example finds the early purge", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    await seedWorkedExample(cw, { disposal: true, recordCreatedAt: "2020-01-01", executedAt: "2023-01-01" });

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.equal(run.body.run.scannedPolicies, 1);
    assert.equal(run.body.run.scannedExecutions, 1);
    assert.equal(run.body.run.detections.length, 1, "exactly one finding: the retention breach");
    const finding = run.body.run.detections[0];
    assert.equal(finding.created, true);
    assert.equal(finding.node.nodeKey, RETENTION_FINDING);
    assert.equal(finding.node.kind, "contradiction");
    assert.equal(finding.node.attributes.detection, "aoca");
    assert.equal(finding.node.attributes.rule, "retention_period");
    assert.equal(finding.node.attributes.status, "open");
    assert.equal(finding.node.attributes.retentionYears, 7);
    assert.equal(finding.node.attributes.recordCreatedAt, "2020-01-01");
    assert.equal(finding.node.attributes.executedAt, "2023-01-01");
    assert.equal(finding.node.attributes.retentionDeadline, "2027-01-01T00:00:00.000Z");
    assert.deepEqual(finding.node.attributes.proofNodeKeys, [PROOF]);

    // The approval requirement was satisfied, so the approval rule
    // records no finding for the same pair.
    const approvalFinding = await cw.get(`/api/v1/graph/nodes/${encodeURIComponent(APPROVAL_FINDING)}`);
    assert.equal(approvalFinding.status, 404, approvalFinding.text);

    // The finding is wired into the graph like any AOCA detection.
    const contradicts = await cw.get(`/api/v1/graph/nodes/${encodeURIComponent(PURGE)}/edges?type=contradicts&direction=out`);
    assert.equal(contradicts.body.edges.length, 1);
    assert.equal(contradicts.body.edges[0].toNodeKey, POLICY);

    // Re-running over unchanged facts writes nothing new.
    const rerun = await cw.post("/api/v1/graph/detections", {});
    assert.equal(rerun.status, 201, rerun.text);
    assert.equal(rerun.body.run.detections.length, 1);
    assert.equal(rerun.body.run.detections[0].created, false);
    assert.equal(rerun.body.run.detections[0].node.version, finding.node.version);

    // A person disposes of the retention finding through the same flow.
    const disposed = await cw.post(`/api/v1/graph/contradictions/${encodeURIComponent(RETENTION_FINDING)}/dispose`, {
      disposition: "acknowledged",
      rationale: "The purge ran four years before the retention deadline; the breach is acknowledged and under review.",
    });
    assert.equal(disposed.status, 201, disposed.text);
    assert.equal(disposed.body.node.attributes.status, "acknowledged");
    assert.equal(disposed.body.node.attributes.rule, "retention_period");
  } finally {
    await env.close();
  }
});

test("aoca retention: a disposal that kept the full term, and a routine execution, produce no finding", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    await mustNode(cw, PROOF, "proof", "Proof packet (synthetic)");
    await mustNode(cw, POLICY, "policy", "Case records are retained for seven years", {
      attributes: { retention: { retentionYears: 7 } },
    });
    await mustNode(cw, "execution:purge-at-year-7", "execution", "Records purge executed at year 7 (synthetic)", {
      attributes: { disposal: true, recordCreatedAt: "2020-01-01", executedAt: "2027-01-01" },
    });
    await mustEdge(cw, "governs", POLICY, "execution:purge-at-year-7");
    // A routine execution under the same policy breaches nothing,
    // whenever it happened: the retention rule governs disposals.
    await mustNode(cw, "execution:access-at-year-3", "execution", "Records access at year 3 (synthetic)", {
      attributes: { recordCreatedAt: "2020-01-01", executedAt: "2023-01-01" },
    });
    await mustEdge(cw, "governs", POLICY, "execution:access-at-year-3");

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.equal(run.body.run.scannedPolicies, 1);
    assert.equal(run.body.run.scannedExecutions, 2);
    assert.equal(run.body.run.detections.length, 0);
    assert.deepEqual(run.body.run.skipped, []);
  } finally {
    await env.close();
  }
});

test("aoca retention: a disposal without its dates, and a malformed term, are skipped with reasons", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    await mustNode(cw, PROOF, "proof", "Proof packet (synthetic)");
    await mustNode(cw, POLICY, "policy", "Case records are retained for seven years", {
      attributes: { retentionYears: 7 },
    });
    await mustNode(cw, PURGE, "execution", "Records purge, dates not stated (synthetic)", {
      attributes: { disposal: true, recordCreatedAt: "2020-01-01" },
    });
    await mustEdge(cw, "governs", POLICY, PURGE);
    await mustNode(cw, "policy:malformed-retention", "policy", "A retention term stated without a number of years", {
      attributes: { retention: { years: 7 } },
    });

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);
    assert.equal(run.body.run.detections.length, 0, "nothing is guessed at: no finding without the recorded dates");
    const reasons = (run.body.run.skipped as { policyNodeKey: string; reason: string }[]).map((s) => `${s.policyNodeKey} :: ${s.reason}`);
    assert.ok(reasons.some((r) => r.startsWith(`${POLICY} ::`) && r.includes(PURGE) && r.includes("executedAt")), reasons.join("\n"));
    assert.ok(reasons.some((r) => r.startsWith("policy:malformed-retention ::") && r.includes("retentionYears")), reasons.join("\n"));
  } finally {
    await env.close();
  }
});
