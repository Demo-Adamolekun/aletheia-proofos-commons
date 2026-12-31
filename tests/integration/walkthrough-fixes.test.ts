// Regression tests for the 2026-12-30 teaching-walkthrough findings
// (Muse's own rehearsal run on the public demo, in the evaluation
// packet's order — not an evaluation):
//
//   Finding 1 — after a recorded release attempt, the matter's Evidence
//   tab read "No release has been attempted." The tab's data source is
//   GET /api/matters/:id/evaluations; this test pins that an attempt the
//   gate refuses ALWAYS lands in that source as a persisted, signed DENY
//   evaluation, in the exact walkthrough configuration (caseworker,
//   third-party release, no approval, no redaction review, no consent).
//
//   Finding 3 — the refusal must name the failing gate checks (here
//   APPROVAL_MISSING) in the execute response itself, in `reasons` and
//   in the named `checks` list the preview also computes.
//
//   Finding 2 (server half) — the Evidence tab's export control was
//   silently absent for the caseworker because the role lacks
//   evidence.export. The endpoint's refusal is the named one the tab now
//   surfaces on attempt: 403 FORBIDDEN for a non-holder, 200 for a
//   holder (reviewer), with no change to who may actually export.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function pgGuard(t: { skip: (message: string) => void }): void {
  if (!PG_URL) t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
}

describe("walkthrough findings 1 + 3: a refused release is recorded and names its checks", () => {
  test("caseworker executes an unapproved third-party release: DENY names APPROVAL_MISSING and the Evidence tab's source lists it", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const cw = await env.as("caseworker");
      const m = await cw.post("/api/matters", { title: "SYNTHETIC: Licensing Dispute", category: "consumer", clientName: "Walkthrough Client", description: "Synthetic walkthrough regression matter.", isSynthetic: true });
      assert.equal(m.status, 201, m.text);
      const matterId = m.body.matter.id as string;
      const recipient = { kind: "third_party", name: "Walkthrough Third Party", address: "thirdparty@example.invalid" };
      const a = await cw.post(`/api/matters/${matterId}/actions`, { type: "release_records_to_third_party", title: "Release score report records to third party — walkthrough T1", recipient, content: "Score report records. Synthetic.", recommendationId: null });
      assert.equal(a.status, 201, a.text);
      const actionId = a.body.action.id as string;
      assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);

      // The preview and the execute response name the same failing checks.
      const preview = await cw.get(`/api/actions/${actionId}/gate-preview`);
      assert.equal(preview.status, 200, preview.text);
      assert.equal(preview.body.decision, "DENY");

      const res = await cw.execute(actionId);
      assert.equal(res.status, 403, res.text);
      assert.equal(res.body.decision, "DENY");
      assert.ok(res.body.reasons.includes("APPROVAL_MISSING"), `expected APPROVAL_MISSING in ${JSON.stringify(res.body.reasons)}`);
      const approvalsCheck = (res.body.checks as { id: string; passed: boolean; code: string }[]).find((c) => c.id === "approvals");
      assert.ok(approvalsCheck, "the execute response carries the named checks list");
      assert.equal(approvalsCheck.passed, false);
      assert.equal(approvalsCheck.code, "APPROVAL_MISSING");
      const previewApprovals = (preview.body.checks as { id: string; code: string }[]).find((c) => c.id === "approvals");
      assert.equal(previewApprovals?.code, approvalsCheck.code, "execute names the same failing check the preview computes");

      // Finding 1: the attempt is in the Evidence tab's data source.
      const evals = await cw.get(`/api/matters/${matterId}/evaluations`);
      assert.equal(evals.status, 200, evals.text);
      assert.equal(evals.body.evaluations.length, 1, "the refused attempt is recorded as an evaluation");
      assert.equal(evals.body.evaluations[0].payload.decision, "DENY");
      assert.equal(evals.body.evaluations[0].payload.evaluationId, res.body.evaluationId);
      assert.ok(evals.body.evaluations[0].payload.reasons.includes("APPROVAL_MISSING"));
    } finally {
      await env.close();
    }
  });
});

describe("walkthrough finding 2: evidence export refuses by name, never silently", () => {
  test("caseworker (no evidence.export) gets the named 403; reviewer (holder) exports", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const cw = await env.as("caseworker");
      const m = await cw.post("/api/matters", { title: "SYNTHETIC export refusal", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true });
      assert.equal(m.status, 201, m.text);
      const matterId = m.body.matter.id as string;

      const refused = await cw.get(`/api/matters/${matterId}/evidence-package?mode=full`);
      assert.equal(refused.status, 403, refused.text);
      assert.equal(refused.body.error.code, "FORBIDDEN");
      assert.match(refused.body.error.message, /does not permit/);

      const rv = await env.as("reviewer1");
      const allowed = await rv.get(`/api/matters/${matterId}/evidence-package?mode=full`);
      assert.equal(allowed.status, 200, allowed.text);
      assert.ok(allowed.body.manifest, "the holder's export is the signed package");
    } finally {
      await env.close();
    }
  });
});
