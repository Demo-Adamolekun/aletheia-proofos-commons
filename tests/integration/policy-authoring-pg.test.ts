// SPDX-License-Identifier: MPL-2.0
// Policy as Code PC1 (backlog item 56) on PostgreSQL.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database whose name contains "test" (the harness drops its
// schema). The happy path — author a draft, read its findings in
// the conflict queue, propose it into the RFC-028 lifecycle — plus
// the append-only trigger refusals on the queue and dispositions
// tables, proving migration pg 043 and the sealed-row hydration
// behave identically on the production database.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

const METADATA = {
  name: "Procurement policy (Postgres)",
  governingAuthority: "Board of the institution",
  jurisdiction: "Institution-wide",
  departments: ["Operations"],
  decisions: ["procurement"],
  reviewProcedures: ["Annual review"],
  escalationConditions: [],
  approvalTtlSeconds: null,
  sourceText: "Original policy text.",
};

const DOCUMENT = {
  schema: "aletheia.policy-document/v1",
  policyId: "POLPG100",
  version: 1,
  effectiveFrom: null,
  effectiveTo: null,
  rules: [
    {
      ruleId: "needs-check",
      action: "procurement",
      conditions: {},
      requirements: { requiredApprovals: 0, requiredChecks: ["identityVerified"] },
    },
    {
      ruleId: "forbids-check",
      action: "release",
      conditions: {},
      requirements: { requiredApprovals: 0, forbiddenChecks: ["identityVerified"] },
    },
  ],
};

test("postgres policy authoring: draft, queue, disposition, and append-only triggers", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const admin = await env.as("admin");
    const created = await admin.post("/api/policy-authoring/drafts", { draftId: "draft-pg100", document: DOCUMENT, metadata: METADATA });
    assert.equal(created.status, 201, created.text);
    assert.equal(created.body.draft.findings.length, 1);
    assert.equal(created.body.draft.findings[0].conflictClass, "contradictory_requirements");

    const queue = await admin.get("/api/policy-authoring/conflicts");
    assert.equal(queue.status, 200, queue.text);
    const entry = (queue.body.queue as any[]).find((q) => q.draftId === "draft-pg100");
    assert.ok(entry);
    assert.equal(entry.standing, "open");

    const disposed = await admin.post(`/api/policy-authoring/conflicts/${entry.id}/dispose`, { rationale: "Apparent only; recorded for the ratifiers." });
    assert.equal(disposed.status, 201, disposed.text);

    const proposed = await admin.post("/api/policy-authoring/drafts/draft-pg100/propose", { changeReason: "SYNTHETIC Postgres authoring exercise.", originRef: "board-minute-pg" });
    assert.equal(proposed.status, 201, proposed.text);
    assert.equal(proposed.body.draft.draft.status, "proposed");

    await assert.rejects(env.app.context.store.run("UPDATE policy_conflict_queue SET policy_id = 'x' WHERE id = ?", entry.id), /append-only|forbid/i);
    await assert.rejects(env.app.context.store.run("DELETE FROM policy_conflict_dispositions WHERE id = ?", disposed.body.disposition.id), /append-only|forbid/i);
  } finally {
    await env.close();
  }
});
