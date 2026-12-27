// SPDX-License-Identifier: MPL-2.0
// Policy as Code PC3 API (POLICY-AS-CODE-SPEC §§4–5, §8) — the
// seven-state face over HTTP against the store-backed engine:
// a recorded evaluation presents in the seven-state vocabulary
// under constitution.read; a DRAFT policy document is simulated
// against synthetic scenarios under constitution.evaluate without
// taking effect, and its sealed report is retrievable (a tampered
// row fails closed); a translation proposal is recorded under
// constitution.manage with computed coverage and ambiguity records,
// validation is refused while an ambiguity is undispositioned and
// recorded once every ambiguity is dispositioned, and the
// validated proposal is still inert — the engine resolves no
// document for it until the RFC-028 lifecycle ratifies one.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const CLAUSE = "policy-documents.POL001";
const AT = "2027-06-15T12:00:00.000Z";

const DOCUMENT = {
  schema: "aletheia.policy-document/v1",
  policyId: "POL001",
  version: 1,
  effectiveFrom: null,
  effectiveTo: null,
  rules: [
    {
      ruleId: "high-risk-dual-approval",
      action: "financialTransaction",
      conditions: { riskClass: "high" },
      requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
      provenance: [{ source: "Example Regulation", provision: "§4.2", reference: "https://example.invalid/reg/4.2" }],
    },
  ],
};

const DRAFT_V2 = {
  schema: "aletheia.policy-document/v1",
  policyId: "POL001",
  version: 2,
  effectiveFrom: null,
  effectiveTo: null,
  rules: [
    {
      ruleId: "high-risk-dual-approval",
      action: "financialTransaction",
      conditions: { riskClass: "high" },
      requirements: { requiredApprovals: 3, requiredRoles: ["ComplianceOfficer", "FinanceDirector", "RiskOfficer"] },
    },
  ],
};

type Poster = { post: (path: string, body: unknown) => Promise<{ status: number; body: any; text: string }> };

async function ratifyDocument(admin: Poster, admin2: Poster, clauseId: string, document: unknown): Promise<void> {
  const created = await admin.post("/api/constitution/proposals", {
    clauseId,
    proposedText: JSON.stringify(document),
    changeReason: "SYNTHETIC policy document exercise.",
    advisoryOrigin: { originKind: "human", originRef: "board-minute-2026-06", debateRecordId: null },
  });
  assert.equal(created.status, 201, created.text);
  const proposalId = created.body.proposal.id as string;
  assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/shadow-review`, { reviewRef: "sr-pc3" })).status, 200);
  assert.equal(
    (await admin.post(`/api/constitution/proposals/${proposalId}/commit`, { commitRef: "c-pc3", dissent: [], rollbackConditions: [{ kind: "time_bound", detail: "Reassess after 90 days" }] })).status,
    200,
  );
  assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/verification`, { verificationRef: "v-pc3", passed: true })).status, 200);
  const ratified = await admin2.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Ratified for the PC3 exercise." });
  assert.equal(ratified.status, 200, ratified.text);
}

const ONE_APPROVAL = {
  action: "financialTransaction",
  attributes: { riskClass: "high" },
  approvals: [{ actorId: "officer-1", roles: ["ComplianceOfficer"] }],
  evidenceKinds: [],
  checks: {},
};

test("PC3: presentation of a recorded evaluation, role boundaries, and the closed schema", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");
    const anon = env.client();
    await ratifyDocument(admin, admin2, CLAUSE, DOCUMENT);

    const evaluated = await cw.post("/api/constitution-engine/evaluate", { policyId: "POL001", context: ONE_APPROVAL, atInstant: AT });
    assert.equal(evaluated.status, 201, evaluated.text);
    const evaluationId = evaluated.body.evaluation.id as string;

    const presented = await auditor.get(`/api/constitution-engine/evaluations/${evaluationId}/presentation`);
    assert.equal(presented.status, 200, presented.text);
    assert.equal(presented.body.presentation.state, "ADDITIONAL_AUTHORIZATION_REQUIRED");
    assert.equal(presented.body.presentation.permits, false);
    assert.equal(presented.body.presentation.outcome, "DENY");
    assert.match(presented.body.presentation.notice, /not a definitive determination of legal compliance/);
    assert.ok(presented.body.presentation.explanation.unresolved.some((u: any) => u.kind === "authorization"));

    // Reads require constitution.read: the caseworker (evaluate but
    // not read) is refused; anonymous is refused.
    assert.equal((await cw.get(`/api/constitution-engine/evaluations/${evaluationId}/presentation`)).status, 403);
    assert.equal((await anon.get(`/api/constitution-engine/evaluations/${evaluationId}/presentation`)).status, 401);
    assert.equal((await auditor.get(`/api/constitution-engine/evaluations/PEV-MISSING/presentation`)).status, 404);
  } finally {
    await env.close();
  }
});

test("PC3: simulation runs against a draft that never takes effect; the report is sealed", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");
    await ratifyDocument(admin, admin2, CLAUSE, DOCUMENT);

    const scenarios = [
      { id: "S1", context: ONE_APPROVAL, recordedTimeline: { approvals: 1, elapsedSeconds: 300 } },
      {
        id: "S2",
        context: {
          action: "financialTransaction",
          attributes: { riskClass: "high" },
          approvals: [
            { actorId: "officer-1", roles: ["ComplianceOfficer"] },
            { actorId: "director-1", roles: ["FinanceDirector"] },
            { actorId: "risk-1", roles: ["RiskOfficer"] },
          ],
          evidenceKinds: [],
          checks: {},
        },
      },
    ];
    const simulated = await cw.post("/api/constitution-engine/simulations", { draftDocument: DRAFT_V2, scenarios, atInstant: AT });
    assert.equal(simulated.status, 201, simulated.text);
    const report = simulated.body.report;
    assert.equal(report.report.baseline.version, 1);
    assert.equal(report.report.draftVersion, 2);
    const s1 = report.report.results.find((r: any) => r.scenarioId === "S1");
    assert.equal(s1.addedApprovals, 1);
    assert.deepEqual(s1.addedRoles, ["RiskOfficer"]);
    assert.ok(report.report.missingAuthority.some((m: any) => m.scenarioId === "S1" && m.role === "RiskOfficer"));
    const bottleneck = report.report.bottlenecks.find((b: any) => b.scenarioId === "S1");
    assert.equal(bottleneck.latencyDeltaSeconds, 300);
    const reportId = report.id as string;

    // The draft was simulated, not ratified: the engine still
    // resolves only v1, and a v1-shaped context still permits.
    const docs = await admin.get("/api/constitution-engine/documents");
    assert.equal(docs.body.documents[0].effective.document.version, 1);
    const evaluated = await cw.post("/api/constitution-engine/evaluate", {
      policyId: "POL001",
      context: { ...ONE_APPROVAL, approvals: [...ONE_APPROVAL.approvals, { actorId: "director-1", roles: ["FinanceDirector"] }] },
      atInstant: AT,
    });
    assert.equal(evaluated.body.evaluation.evaluation.outcome, "PERMIT");
    assert.equal(evaluated.body.evaluation.evaluation.documentVersion, 1);

    // The sealed report is retrievable under constitution.read.
    const fetched = await auditor.get(`/api/constitution-engine/simulations/${reportId}`);
    assert.equal(fetched.status, 200, fetched.text);
    assert.equal(fetched.body.report.report.reportContentHash, report.report.reportContentHash);
    assert.equal((await cw.get(`/api/constitution-engine/simulations/${reportId}`)).status, 403);

    // No coercion: an unknown field on the simulation route is
    // refused by the closed request schema, and simulation requires
    // constitution.evaluate (the auditor does not hold it).
    const forced = await cw.post("/api/constitution-engine/simulations", { draftDocument: DRAFT_V2, scenarios, atInstant: AT, forceOutcome: "PERMIT" });
    assert.equal(forced.status, 400, forced.text);
    assert.equal((await auditor.post("/api/constitution-engine/simulations", { draftDocument: DRAFT_V2, scenarios, atInstant: AT })).status, 403);

    // A tampered stored report fails the read closed.
    await env.app.context.store.run("DROP TRIGGER policy_simulation_reports_no_update");
    await env.app.context.store.run("UPDATE policy_simulation_reports SET record_json = ? WHERE id = ?", '{"tampered":true}', reportId);
    const tampered = await auditor.get(`/api/constitution-engine/simulations/${reportId}`);
    assert.equal(tampered.status, 500, tampered.text);
    assert.equal(tampered.body.error.code, "POLICY_RECORD_INTEGRITY");
  } finally {
    await env.close();
  }
});

test("PC3: translation proposal, ambiguity-gated validation, and continued inertness", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");

    const ruleBlock = [
      "```aletheia-policy-rule",
      JSON.stringify({
        ruleId: "pol200-dual-approval",
        action: "financialTransaction",
        conditions: { riskClass: "high" },
        requirements: { requiredApprovals: 2, requiredRoles: ["ComplianceOfficer", "FinanceDirector"] },
      }),
      "```",
    ].join("\n");
    const provisions = [
      { id: "P-1", text: `High-risk financial transactions require two approvals. ${ruleBlock}` },
      { id: "P-2", text: "This provision is narrative only and carries no rule block." },
      { id: "P-3", text: "```aletheia-policy-rule\n{not json\n```" },
    ];

    // Authoring requires constitution.manage.
    assert.equal((await cw.post("/api/constitution-engine/translations", { policyId: "POL200", version: 1, provisions })).status, 403);
    const created = await admin.post("/api/constitution-engine/translations", { policyId: "POL200", version: 1, provisions });
    assert.equal(created.status, 201, created.text);
    const proposal = created.body.proposal;
    const proposalId = proposal.id as string;
    assert.deepEqual(proposal.proposal.untranslatedProvisionIds, ["P-2", "P-3"]);
    assert.deepEqual(proposal.proposal.unsourcedRuleIds, []);
    assert.equal(proposal.proposal.ambiguities.length, 1);
    assert.equal(proposal.proposal.ambiguities[0].provisionId, "P-3");
    assert.equal(proposal.proposal.draftDocument.rules[0].ruleId, "pol200-dual-approval");
    assert.equal(proposal.proposal.translatorSource.isAiModel, false);

    // The proposal is a draft: the engine resolves no document for
    // POL200, validated or not.
    const inert = await admin.post("/api/constitution-engine/evaluate", { policyId: "POL200", context: ONE_APPROVAL, atInstant: AT });
    assert.equal(inert.status, 404, inert.text);

    // Validation is refused while the ambiguity is undispositioned.
    const refused = await admin.post(`/api/constitution-engine/translations/${proposalId}/validate`, { note: "Reviewed provision by provision." });
    assert.equal(refused.status, 400, refused.text);
    assert.equal(refused.body.error.code, "POLICY_TRANSLATION_AMBIGUITIES_UNDISPOSITIONED");

    const ambiguityId = proposal.proposal.ambiguities[0].id as string;
    const validated = await admin.post(`/api/constitution-engine/translations/${proposalId}/validate`, {
      note: "Reviewed provision by provision against the source text.",
      ambiguityDispositions: [{ ambiguityId, disposition: "Referred to the policy owner; the provision is to be redrafted with a readable rule block." }],
    });
    assert.equal(validated.status, 201, validated.text);
    assert.equal(validated.body.validation.proposalId, proposalId);
    assert.ok(validated.body.validation.validatorId);

    // A proposal is validated at most once.
    const again = await admin.post(`/api/constitution-engine/translations/${proposalId}/validate`, {
      note: "Second validation attempt.",
      ambiguityDispositions: [{ ambiguityId, disposition: "Again." }],
    });
    assert.equal(again.status, 409, again.text);
    assert.equal(again.body.error.code, "POLICY_TRANSLATION_ALREADY_VALIDATED");

    // Readable under constitution.read, with the validation attached;
    // still inert afterwards.
    const fetched = await auditor.get(`/api/constitution-engine/translations/${proposalId}`);
    assert.equal(fetched.status, 200, fetched.text);
    assert.equal(fetched.body.validation.id, validated.body.validation.id);
    const stillInert = await admin.post("/api/constitution-engine/evaluate", { policyId: "POL200", context: ONE_APPROVAL, atInstant: AT });
    assert.equal(stillInert.status, 404, stillInert.text);

    // The database itself refuses to rewrite a proposal or a report.
    await assert.rejects(env.app.context.store.run("UPDATE policy_translation_proposals SET record_json = '{}' WHERE id = ?", proposalId), /append-only/);
    await assert.rejects(env.app.context.store.run("DELETE FROM policy_translation_validations WHERE proposal_id = ?", proposalId), /append-only/);
  } finally {
    await env.close();
  }
});
