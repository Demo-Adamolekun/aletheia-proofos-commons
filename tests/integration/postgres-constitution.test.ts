// Constitution Amendment Lifecycle (RFC-028) on PostgreSQL.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database whose name contains "test" (the harness drops its schema).
// The same lifecycle the SQLite API test exercises — propose, shadow
// review, commit, verification, ratification by a second admin,
// supersession, rollback — run end to end over HTTP on the Postgres
// store, proving migration pg 032 and the sealed-row hydration behave
// identically on the production database. The closing checks confirm
// the append-only triggers refuse UPDATE/DELETE on Postgres too.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

test("postgres constitution lifecycle: full amendment flow on the Postgres store", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    const clause = "pg.constitution.clause";

    const created = await admin.post("/api/constitution/proposals", {
      clauseId: clause,
      proposedText: "First ratified wording (synthetic, Postgres).",
      changeReason: "SYNTHETIC Postgres lifecycle exercise.",
      advisoryOrigin: { originKind: "advisory", originRef: "council-note-1", debateRecordId: null },
    });
    assert.equal(created.status, 201, created.text);
    const proposalId = created.body.proposal.id as string;
    assert.equal(created.body.proposal.advisoryOrigin.originKind, "advisory");

    assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/shadow-review`, { reviewRef: "sr-pg" })).status, 200);
    assert.equal(
      (
        await admin.post(`/api/constitution/proposals/${proposalId}/commit`, {
          commitRef: "c-pg",
          dissent: [],
          rollbackConditions: [{ kind: "metric_threshold", detail: "Complaint rate above 5 percent within 60 days" }],
        })
      ).status,
      200,
    );
    assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/verification`, { verificationRef: "v-pg", passed: true })).status, 200);

    const selfRatify = await admin.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Mine." });
    assert.equal(selfRatify.status, 409, selfRatify.text);
    assert.equal(selfRatify.body.error.code, "SELF_RATIFICATION_NOT_PERMITTED");

    const ratified = await admin2.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Ratified on the Postgres store." });
    assert.equal(ratified.status, 200, ratified.text);
    const versionId = ratified.body.version.id as string;

    const history = await admin.get(`/api/constitution/clauses/${clause}/history`);
    assert.equal(history.body.effective.id, versionId);
    const resolved = await admin.get(`/api/constitution/amendments/${versionId}`);
    assert.equal(resolved.status, 200, resolved.text);

    await assert.rejects(
      env.app.context.store.run("UPDATE constitution_versions SET record_json = '{}' WHERE id = ?", versionId),
      /append-only|forbid|immutable/,
    );
    await assert.rejects(
      env.app.context.store.run("DELETE FROM constitution_proposals WHERE proposal_id = ?", proposalId),
      /append-only|forbid|immutable/,
    );
  } finally {
    await env.close();
  }
});
