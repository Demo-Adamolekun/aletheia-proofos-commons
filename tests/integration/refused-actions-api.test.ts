// Refused Action Records API (RFC-080).
//
// One append-only record of every denied consequential action, written
// by the refusing subsystem at the point of refusal. This suite covers:
// the read permissions (refusals are audit material — admin and auditor
// only), the unification of reviewer-grant refusals (RFC-076's source
// set) into the cross-cutting record with source linkage, the severity
// and actor-class filters, the database-level append-only guarantee,
// and — against real Postgres, where the release gate lives — the
// unification of a persisted gate DENY. Synthetic data only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { recordRefusal } from "../../src/server/domain/refused-actions.js";

const MATTER = { title: "SYNTHETIC refusal matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true };
const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

test("refused action records: read permissions, grant-refusal unification, filters, append-only", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    const admin = await env.as("admin");
    const cw = await env.as("caseworker");
    const r1 = await env.as("reviewer1");
    const r2 = await env.as("reviewer2");
    const auditor = await env.as("auditor");

    const m = await cw.post("/api/matters", MATTER);
    assert.equal(m.status, 201, m.text);
    const matterId = m.body.matter.id as string;

    // Permissions: refusals.read is admin + auditor only. Caseworkers and
    // reviewers — the people whose actions get refused — cannot read the
    // refusal record; anonymous is unauthenticated.
    assert.equal((await anon.get("/api/refusals")).status, 401);
    assert.equal((await cw.get("/api/refusals")).status, 403);
    assert.equal((await r1.get("/api/refusals")).status, 403);
    assert.equal((await cw.get(`/api/matters/${matterId}/refusals`)).status, 403);
    assert.deepEqual((await auditor.get("/api/refusals")).body.refusals, []);
    assert.deepEqual((await admin.get(`/api/matters/${matterId}/refusals`)).body.refusals, []);

    // Produce a refusal at the grant boundary: reviewer2 exercises
    // reviewer1's grant — refused as NOT_THE_NAMED_REVIEWER.
    const inTwoHours = new Date(env.clock.now().getTime() + 2 * 3600_000).toISOString();
    const issued = await admin.post("/api/reviewer-grants", {
      reviewerUserId: env.users.reviewer1.id,
      matterScope: [matterId],
      artifactScope: "redacted_bundle",
      expiresAt: inTwoHours,
    });
    assert.equal(issued.status, 201, issued.text);
    const grantId = issued.body.grant.grantId as string;
    const refused = await r2.post(`/api/reviewer-grants/${grantId}/access`, { matterId, artifactRef: "evidence-bundle", requestedScope: "redacted_bundle" });
    assert.equal(refused.status, 403, refused.text);

    // The refusal now exists in BOTH records: the grant's own refusal list
    // and the unified cross-cutting record, linked by sourceRef.
    const grantView = await admin.get(`/api/reviewer-grants/${grantId}`);
    assert.equal(grantView.body.refusals.length, 1);
    const grantRefusalId = grantView.body.refusals[0].refusalId as string;

    const unified = (await auditor.get("/api/refusals")).body.refusals as Record<string, unknown>[];
    assert.equal(unified.length, 1);
    assert.equal(unified[0]!["sourceRef"], grantRefusalId);
    assert.equal(unified[0]!["matterId"], matterId);
    assert.equal(unified[0]!["actorClass"], "human");
    assert.deepEqual(unified[0]!["reasons"], ["NOT_THE_NAMED_REVIEWER"]);
    assert.equal(unified[0]!["severity"], "authority", "a refusal that turns on who acted is an authority refusal");

    // The matter-scoped read shows the same record; the severity and
    // actor-class filters select it; a non-matching filter empties it.
    const forMatter = (await admin.get(`/api/matters/${matterId}/refusals`)).body.refusals as Record<string, unknown>[];
    assert.equal(forMatter.length, 1);
    assert.equal(forMatter[0]!["refusalId"], unified[0]!["refusalId"]);
    assert.equal(((await auditor.get("/api/refusals?severity=authority")).body.refusals as unknown[]).length, 1);
    assert.equal(((await auditor.get("/api/refusals?severity=policy")).body.refusals as unknown[]).length, 0);
    assert.equal(((await auditor.get("/api/refusals?actorClass=system")).body.refusals as unknown[]).length, 0);
    assert.equal((await auditor.get("/api/refusals?severity=critical")).status, 400);
    assert.equal((await auditor.get("/api/refusals?actorClass=robot")).status, 400);

    // Append-only is a database property, not a convention: UPDATE and
    // DELETE against the record abort.
    const refusalId = unified[0]!["refusalId"] as string;
    await assert.rejects(env.app.context.store.run("UPDATE refused_action_records SET severity = 'policy' WHERE id = ?", refusalId), /append-only/);
    await assert.rejects(env.app.context.store.run("DELETE FROM refused_action_records WHERE id = ?", refusalId), /append-only/);
    assert.equal(((await auditor.get("/api/refusals")).body.refusals as unknown[]).length, 1, "the record survived both attempts unchanged");

    // Write-failure semantics: when the record cannot be written, the
    // write error propagates — recordRefusal never swallows it.
    const brokenStore = {
      run: async () => {
        throw new Error("disk gone");
      },
      all: async () => [],
    };
    await assert.rejects(
      recordRefusal(brokenStore as never, {
        tenantId: "default",
        matterId,
        actorRef: env.users.caseworker.id,
        actorClass: "human",
        attemptedAction: "release of action act_x at the execute phase",
        refusingPolicy: "release gate policy release-policy v3",
        reasons: ["APPROVAL_MISSING"],
        severity: "policy",
        occurredAt: env.clock.now().toISOString(),
      }),
      /disk gone/,
    );
  } finally {
    await env.close();
  }
});

test("refused action records: a persisted gate DENY is unified (Postgres gate)", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const cw = await env.as("caseworker");
    const rv = await env.as("reviewer1");
    const auditor = await env.as("auditor");

    const matter = await cw.post("/api/matters", MATTER);
    assert.equal(matter.status, 201, matter.text);
    const matterId = matter.body.matter.id as string;
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Advice letter",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: "Dear Jordan Example,\n\nWe reviewed the notice you received.\n",
      recommendationId: null,
    });
    assert.equal(action.status, 201, action.text);
    const actionId = action.body.action.id as string;
    assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);
    const detail = await rv.get(`/api/actions/${actionId}`);
    const fingerprints = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
    assert.equal(
      (await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fingerprints, notes: "Synthetic." })).status,
      201,
    );

    // No approval exists: execution is denied, the denial is a recorded
    // evaluation — and, by RFC-080, a refused action record.
    const exec = await cw.execute(actionId);
    assert.equal(exec.status, 403, exec.text);
    assert.equal(exec.body.decision, "DENY");
    assert.ok((exec.body.reasons as string[]).includes("APPROVAL_MISSING"));

    const refusals = (await auditor.get(`/api/matters/${matterId}/refusals`)).body.refusals as Record<string, unknown>[];
    const gateRefusal = refusals.find((r) => String(r["refusingPolicy"]).startsWith("release gate policy"));
    assert.ok(gateRefusal, `expected a gate refusal among ${JSON.stringify(refusals.map((r) => r["refusingPolicy"]))}`);
    assert.equal(gateRefusal["severity"], "policy");
    assert.equal(gateRefusal["actorClass"], "human");
    assert.ok((gateRefusal["reasons"] as string[]).includes("APPROVAL_MISSING"));
    assert.ok(String(gateRefusal["sourceRef"]).startsWith("gev_"), "the record links to the gate evaluation that refused");
    assert.equal(env.deliveries().length, 0, "a denied release delivers nothing");
  } finally {
    await env.close();
  }
});
