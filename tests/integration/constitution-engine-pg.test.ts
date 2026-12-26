// SPDX-License-Identifier: MPL-2.0
// Constitution Engine (directive Step 4) on PostgreSQL.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database whose name contains "test" (the harness drops its
// schema). The happy path — propose a policy document, ratify it
// through the RFC-028 lifecycle, evaluate over HTTP — plus the
// append-only trigger refusals on the engine's tables, proving
// migration pg 039 and the sealed-row hydration behave identically
// on the production database.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const AT = "2027-06-15T12:00:00.000Z";

test("postgres constitution engine: ratify a policy document and evaluate on the Postgres store", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    const document = {
      schema: "aletheia.policy-document/v1",
      policyId: "POLPG1",
      version: 1,
      effectiveFrom: null,
      effectiveTo: null,
      rules: [
        {
          ruleId: "pg-dual-approval",
          action: "financialTransaction",
          conditions: { riskClass: "high" },
          requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
        },
      ],
    };
    const created = await admin.post("/api/constitution/proposals", {
      clauseId: "policy-documents.POLPG1",
      proposedText: JSON.stringify(document),
      changeReason: "SYNTHETIC Postgres policy document exercise.",
      advisoryOrigin: { originKind: "human", originRef: "board-minute-pg", debateRecordId: null },
    });
    assert.equal(created.status, 201, created.text);
    const proposalId = created.body.proposal.id as string;

    const inert = await admin.post("/api/constitution-engine/evaluate", { policyId: "POLPG1", context: { action: "financialTransaction", attributes: { riskClass: "high" }, approvals: [], evidenceKinds: [], checks: {} }, atInstant: AT });
    assert.equal(inert.status, 404, inert.text);

    assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/shadow-review`, { reviewRef: "sr-pg-engine" })).status, 200);
    assert.equal(
      (await admin.post(`/api/constitution/proposals/${proposalId}/commit`, { commitRef: "c-pg-engine", dissent: [], rollbackConditions: [{ kind: "time_bound", detail: "Reassess after 90 days" }] })).status,
      200,
    );
    assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/verification`, { verificationRef: "v-pg-engine", passed: true })).status, 200);
    const ratified = await admin2.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Ratified on the Postgres store." });
    assert.equal(ratified.status, 200, ratified.text);

    const evaluated = await admin.post("/api/constitution-engine/evaluate", {
      policyId: "POLPG1",
      context: {
        action: "financialTransaction",
        attributes: { riskClass: "high" },
        approvals: [
          { actorId: "officer-1", roles: ["ComplianceOfficer"] },
          { actorId: "director-1", roles: ["FinanceDirector"] },
        ],
        evidenceKinds: [],
        checks: {},
      },
      atInstant: AT,
    });
    assert.equal(evaluated.status, 201, evaluated.text);
    assert.equal(evaluated.body.evaluation.evaluation.outcome, "PERMIT");
    const evaluationId = evaluated.body.evaluation.id as string;

    const exc = await admin.post("/api/constitution-engine/exceptions", {
      exceptionId: "EXC-PG-1",
      policyId: "POLPG1",
      scope: { kind: "document" },
      exceptedRequirements: ["requiredApprovals"],
      authorization: { authorizedBy: "board-secretary", rationale: "Recorded board authorization.", recordedAt: "2027-01-01T00:00:00.000Z" },
      expiresAt: "2027-12-31T00:00:00.000Z",
    });
    assert.equal(exc.status, 201, exc.text);

    await assert.rejects(env.app.context.store.run("UPDATE policy_evaluations SET outcome = 'DENY' WHERE id = ?", evaluationId), /append-only|forbid|immutable/);
    await assert.rejects(env.app.context.store.run("DELETE FROM policy_documents WHERE policy_id = ?", "POLPG1"), /append-only|forbid|immutable/);
    await assert.rejects(env.app.context.store.run("DELETE FROM policy_exceptions WHERE id = ?", "EXC-PG-1"), /append-only|forbid|immutable/);
  } finally {
    await env.close();
  }
});
