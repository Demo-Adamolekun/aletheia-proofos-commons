// End-to-end workflow through the HTTP API: matter → recommendation → action → redaction review →
// approval → execution → dispatch → receipt → replay → export → finalize.
//
// Postgres-only (v21): the sync SQLite release gate is deleted, so protected
// execution requires the production gate on a real PostgreSQL database.
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database;
// otherwise each test passes with a recorded skip.

import { test } from "node:test";
import assert from "node:assert/strict";
import { effectCounts, preparedNotice, startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

test("complete institutional workflow over HTTP", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const cw = await env.as("caseworker");
    const rv = await env.as("reviewer1");
    const auditor = await env.as("auditor");

    const matter = await cw.post("/api/matters", { title: "SYNTHETIC eviction defense", category: "housing", clientName: "Jordan Example", description: "No heat for three weeks; 14-day notice received.", isSynthetic: true });
    assert.equal(matter.status, 201);
    const matterId = matter.body.matter.id;

    const rec = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(rec.status, 201);
    assert.equal(rec.body.recommendation.advisoryOnly, true);
    assert.equal(rec.body.recommendation.source.isAiModel, false);
    assert.equal(rec.body.recommendation.proposedActionType, "send_client_notice");

    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Advice letter",
      recipient: { kind: "client", name: "Jordan Example", address: "Jordan@Example.invalid" },
      content: rec.body.recommendation.draftContent,
      recommendationId: rec.body.recommendation.id,
    });
    assert.equal(action.status, 201);
    const actionId = action.body.action.id;
    assert.equal(action.body.action.recipient.address, "jordan@example.invalid", "email addresses are normalized");

    // Gate preview shows exactly what is missing and never authorizes.
    const preview = await cw.get(`/api/actions/${actionId}/gate-preview`);
    assert.equal(preview.body.preview, true);
    assert.equal(preview.body.decision, "DENY");
    assert.ok(preview.body.reasons.includes("ACTION_NOT_SUBMITTED"));

    assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);

    const detail = await rv.get(`/api/actions/${actionId}`);
    const fingerprints = detail.body.findings.map((f: { fingerprint: string }) => f.fingerprint);
    assert.equal((await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fingerprints, notes: "ok" })).status, 201);
    assert.equal((await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Reviewed and accurate." })).status, 201);

    const exec = await cw.execute(actionId);
    assert.equal(exec.status, 200, exec.text);
    assert.equal(exec.body.decision, "PERMIT");
    assert.ok(exec.body.executionId);
    assert.equal(effectCounts(env).deliveries, 0, "nothing is delivered until the dispatcher runs");

    await env.app.tick();
    const after = await cw.get(`/api/actions/${actionId}`);
    assert.equal(after.body.action.status, "delivered");
    assert.equal(after.body.receipt.payload.outcome, "DELIVERED");
    assert.equal(after.body.evaluations.length, 2, "one execute-phase and one dispatch-phase evaluation");
    assert.deepEqual(after.body.evaluations.map((e: { phase: string; decision: string }) => `${e.phase}:${e.decision}`), ["execute:PERMIT", "dispatch:PERMIT"]);
    assert.equal(env.deliveries().length, 1);

    // Replay every evaluation deterministically.
    for (const ev of after.body.evaluations) {
      const replay = await auditor.post(`/api/evaluations/${ev.evaluationId}/replay`, {});
      assert.equal(replay.status, 201, replay.text);
      assert.equal(replay.body.envelope.payload.matches, true);
      assert.equal(replay.body.envelope.payload.signatureValid, true);
    }

    // Export, then finalize, then export again.
    const pkg = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(pkg.status, 200);
    // P1-2 contract change: the HTTP export endpoint now serves v2 (the v1
    // builder is only the internal first stage of buildEvidencePackageV2).
    assert.equal(pkg.body.format, "aletheia.evidence-package/v2");
    assert.ok(pkg.headers.get("content-disposition")?.includes("attachment"));

    const fin = await rv.post(`/api/matters/${matterId}/finalize`, { closingNote: "Client notified." });
    assert.equal(fin.status, 201, fin.text);
    const closed = await cw.get(`/api/matters/${matterId}`);
    assert.equal(closed.body.matter.status, "closed");
    const blocked = await cw.post(`/api/matters/${matterId}/actions`, { type: "send_client_notice", title: "x", recipient: { kind: "client", name: "J", address: "j@example.invalid" }, content: "x", recommendationId: null });
    assert.equal(blocked.status, 409, "closed matters are read-only");

    const chain = await auditor.get(`/api/matters/${matterId}/events`);
    assert.equal(chain.body.chain.valid, true);
    const chains = await auditor.get("/api/audit/chains");
    assert.ok(chains.body.chains.every((c: { valid: boolean }) => c.valid));
  } finally {
    await env.close();
  }
});

test("prepared notice helper produces an executable action", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const { cw, actionId } = await preparedNotice(env);
    const res = await cw.execute(actionId);
    assert.equal(res.body.decision, "PERMIT", res.text);
  } finally {
    await env.close();
  }
});
