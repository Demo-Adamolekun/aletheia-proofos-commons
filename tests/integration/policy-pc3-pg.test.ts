// SPDX-License-Identifier: MPL-2.0
// Policy as Code PC3 on PostgreSQL.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database whose name contains "test" (the harness drops its
// schema). The happy path — simulate a draft, record a translation
// proposal, validate it — plus the append-only trigger refusals on
// the PC3 tables, proving migration pg 044 and the sealed-row
// hydration behave identically on the production database.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const AT = "2027-06-15T12:00:00.000Z";

test("postgres PC3: simulation and translation validation on the Postgres store", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const admin = await env.as("admin");
    const draft = {
      schema: "aletheia.policy-document/v1",
      policyId: "POLPG3",
      version: 1,
      effectiveFrom: null,
      effectiveTo: null,
      rules: [
        {
          ruleId: "pg3-dual-approval",
          action: "financialTransaction",
          conditions: { riskClass: "high" },
          requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
        },
      ],
    };
    const simulated = await admin.post("/api/constitution-engine/simulations", {
      draftDocument: draft,
      scenarios: [
        {
          id: "SPG-1",
          context: {
            action: "financialTransaction",
            attributes: { riskClass: "high" },
            approvals: [{ actorId: "officer-1", roles: ["ComplianceOfficer"] }],
            evidenceKinds: [],
            checks: {},
          },
        },
      ],
      atInstant: AT,
    });
    assert.equal(simulated.status, 201, simulated.text);
    assert.equal(simulated.body.report.report.baseline, null);
    assert.equal(simulated.body.report.report.results[0].state, "ADDITIONAL_AUTHORIZATION_REQUIRED");
    const reportId = simulated.body.report.id as string;

    const ruleBlock = ["```aletheia-policy-rule", JSON.stringify(draft.rules[0]), "```"].join("\n");
    const created = await admin.post("/api/constitution-engine/translations", {
      policyId: "POLPG3",
      version: 1,
      provisions: [{ id: "P-1", text: `Dual approval for high-risk transactions. ${ruleBlock}` }],
    });
    assert.equal(created.status, 201, created.text);
    const proposalId = created.body.proposal.id as string;
    const validated = await admin.post(`/api/constitution-engine/translations/${proposalId}/validate`, { note: "Reviewed provision by provision." });
    assert.equal(validated.status, 201, validated.text);

    await assert.rejects(env.app.context.store.run("UPDATE policy_simulation_reports SET record_json = '{}' WHERE id = ?", reportId), /append-only|forbid|immutable/);
    await assert.rejects(env.app.context.store.run("DELETE FROM policy_translation_proposals WHERE id = ?", proposalId), /append-only|forbid|immutable/);
    await assert.rejects(env.app.context.store.run("DELETE FROM policy_translation_validations WHERE proposal_id = ?", proposalId), /append-only|forbid|immutable/);
  } finally {
    await env.close();
  }
});
