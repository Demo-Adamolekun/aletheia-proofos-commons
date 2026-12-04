// Privacy-Preserving Learning Signals (RFC-046) — API behaviour.
// Access is limited to the roles the report addresses (admin, auditor);
// snapshots are deterministic (identical records -> identical report,
// stored once) and hash-verified on read; a fresh, small instance's
// honest report is suppressions, stated as such.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

test("GET /api/learning/report requires a session and the learning.read permission", async () => {
  const env = await startTestEnv();
  try {
    const anon = await env.client().get("/api/learning/report");
    assert.equal(anon.status, 401);
    const cw = await env.as("caseworker");
    const refused = await cw.get("/api/learning/report");
    assert.equal(refused.status, 403, "caseworkers do not hold learning.read");
    const rv = await env.as("reviewer1");
    assert.equal((await rv.get("/api/learning/report")).status, 403, "reviewers do not hold learning.read");
  } finally {
    await env.close();
  }
});

test("a fresh instance's report is empty of signals and says so structurally", async () => {
  const env = await startTestEnv();
  try {
    const auditor = await env.as("auditor");
    const res = await auditor.get("/api/learning/report");
    assert.equal(res.status, 200);
    const report = res.body.report;
    assert.equal(report.schema, "aletheia.institutional-learning-report/v1");
    assert.equal(report.internalOnly, true);
    assert.deepEqual(report.cohortFloor, { minMatters: 5, minContributors: 3 });
    assert.deepEqual(report.signals, []);
    assert.equal(report.tenantId, "default");
    const serialized = JSON.stringify(report);
    assert.ok(!serialized.includes("@test.invalid"), "no person identifier may appear in a report");
  } finally {
    await env.close();
  }
});

test("snapshots: admin generates, generation is idempotent, reads verify the hash", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const first = await admin.post("/api/learning/reports", {});
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.created, true);
    const reportId = first.body.report.reportId as string;

    const second = await admin.post("/api/learning/reports", {});
    assert.equal(second.status, 200);
    assert.equal(second.body.created, false, "identical records produce the identical report, stored once");
    assert.equal(second.body.report.reportId, reportId);

    const auditor = await env.as("auditor");
    const list = await auditor.get("/api/learning/reports");
    assert.equal(list.status, 200);
    assert.equal(list.body.reports.length, 1);
    assert.equal(list.body.reports[0].reportId, reportId);

    const one = await auditor.get(`/api/learning/reports/${reportId}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.report.contentHash, list.body.reports[0].reportHash);

    const missing = await auditor.get("/api/learning/reports/ilr_does_not_exist");
    assert.equal(missing.status, 404);

    const cw = await env.as("caseworker");
    assert.equal((await cw.post("/api/learning/reports", {})).status, 403, "generation is an admin act");
    assert.equal((await cw.get("/api/learning/reports")).status, 403);
  } finally {
    await env.close();
  }
});

test("a populated cohort computes signals, suppresses the small cell, and names no person", async () => {
  const env = await startTestEnv();
  try {
    const store = env.app.context.store;
    const hash = "a".repeat(64);
    const at = "2026-11-19T10:00:00.000Z";
    await store.run("INSERT INTO contents (sha256, body, created_at) VALUES (?, ?, ?)", hash, "synthetic fixture body", at);
    const reviewers = [env.users.reviewer1.id, env.users.reviewer2.id, env.users.reviewer3.id];
    // Six matters. On matters 1-5: a policy-gap denial (with three distinct
    // approvers on the action) and three reviewer rejections of an
    // advisor-originated action. On matters 5-6: a redaction correction —
    // a two-matter cell, below the floor.
    for (let i = 1; i <= 6; i += 1) {
      const matterId = `mat_${String(i).padStart(32, "0")}`;
      await store.run(
        "INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'open', 1, ?, ?, ?)",
        matterId, `SYNTH-LEARN-${i}`, "Synthetic learning fixture", "housing", "Fixture Client", "Synthetic.", env.users.caseworker.id, at, at,
      );
      const actionId = `act_learn_${i}`;
      const recommendationId = `rec_learn_${i}`;
      await store.run("INSERT INTO recommendations (id, matter_id, record_json, record_hash, created_at) VALUES (?, ?, '{}', ?, ?)", recommendationId, matterId, hash, at);
      await store.run(
        "INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, recommendation_id, proposed_by, created_at, updated_at) VALUES (?, ?, 'send_client_notice', 'Fixture action', 'submitted', 1, ?, '{}', ?, ?, ?, ?)",
        actionId, matterId, hash, recommendationId, env.users.caseworker.id, at, at,
      );
      if (i <= 5) {
        await store.run(
          "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES (?, ?, ?, 'execute', 'api', 'DENY', ?, ?, ?)",
          `gev_learn_${i}`, matterId, actionId, JSON.stringify({ decision: "DENY", reasons: ["ACTION_TYPE_NOT_PERMITTED"] }), hash, at,
        );
        for (const [j, reviewer] of reviewers.entries()) {
          await store.run(
            "INSERT INTO approvals (id, matter_id, action_id, action_revision, payload_hash, policy_id, policy_version, reviewer_id, decision, record_json, record_hash, created_at, expires_at) VALUES (?, ?, ?, 1, ?, 'release-policy', 1, ?, 'reject', '{}', ?, ?, '2027-01-01T00:00:00.000Z')",
            `apr_learn_${i}_${j}`, matterId, actionId, hash, reviewer, hash, at,
          );
        }
      }
      if (i >= 5) {
        await store.run(
          "INSERT INTO redaction_reviews (id, matter_id, action_id, action_revision, payload_hash, reviewer_id, decision, record_json, record_hash, created_at) VALUES (?, ?, ?, 1, ?, ?, 'changes_required', '{}', ?, ?)",
          `rrv_learn_${i}`, matterId, actionId, hash, reviewers[0]!, hash, at,
        );
      }
    }

    const auditor = await env.as("auditor");
    const res = await auditor.get("/api/learning/report");
    assert.equal(res.status, 200);
    const report = res.body.report;
    const signals = report.signals as { signalType: string; sourceCounts: { blockedExports: number; editorialOperations: number } }[];
    const policyGap = signals.find((s) => s.signalType === "policy_gap");
    assert.ok(policyGap, "five matters of policy-gap denials with three contributors compute");
    assert.equal(policyGap.sourceCounts.blockedExports, 5);
    const overreach = signals.find((s) => s.signalType === "planner_overreach_pattern");
    assert.ok(overreach, "fifteen rejections of advisor-originated actions across five matters compute");
    assert.equal(overreach.sourceCounts.editorialOperations, 15);
    assert.ok(report.suppressedCells.includes("correction_cluster"), "the two-matter correction cell is withheld and named");
    assert.equal(report.benchmarks.bandDistributions.verdict_outcomes.DENY, 5);
    const serialized = JSON.stringify(report);
    for (const reviewer of reviewers) assert.ok(!serialized.includes(reviewer), "no reviewer id may appear in a report");
    for (let i = 1; i <= 6; i += 1) assert.ok(!serialized.includes(`mat_${String(i).padStart(32, "0")}`), "no matter id may appear in a report");
  } finally {
    await env.close();
  }
});

test("tenant scope and floor discipline are enforced at the API", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const foreign = await admin.get("/api/learning/report?tenantId=another-institution");
    assert.equal(foreign.status, 403, "a tenant outside the caller's memberships is refused");
    const lowFloor = await admin.post("/api/learning/reports", { cohortFloor: { minMatters: 1, minContributors: 1 } });
    assert.equal(lowFloor.status, 400, "a cohort floor below the series minimum is refused");
    const badPeriod = await admin.get("/api/learning/report?periodStart=2026-05-01&periodEnd=2026-04-01");
    assert.equal(badPeriod.status, 400);
  } finally {
    await env.close();
  }
});
