// SPDX-License-Identifier: MPL-2.0
// Constitution Engine API (directive Step 4) — the full flow over
// HTTP against the store-backed engine: a policy document proposed
// as a clause amendment is inert (evaluation resolves no document),
// ratification through the RFC-028 lifecycle brings it into effect,
// evaluation leaves a sealed record that is retrievable with its
// hashes intact, exceptions and delegations recorded through the
// engine's routes change later evaluations, role boundaries hold
// (constitution.evaluate for evaluation, constitution.manage for
// exception/delegation authoring, constitution.read for reads), and
// a tampered stored row fails the load closed.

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
      exceptions: ["EXC-API-1"],
      provenance: [{ source: "Example Regulation", provision: "§4.2", reference: "https://example.invalid/reg/4.2" }],
    },
  ],
};

type Poster = { post: (path: string, body: unknown) => Promise<{ status: number; body: any; text: string }> };

async function ratifyDocument(admin: Poster, admin2: Poster, clauseId: string, document: unknown): Promise<string> {
  const created = await admin.post("/api/constitution/proposals", {
    clauseId,
    proposedText: JSON.stringify(document),
    changeReason: "SYNTHETIC policy document exercise.",
    advisoryOrigin: { originKind: "human", originRef: "board-minute-2026-06", debateRecordId: null },
  });
  assert.equal(created.status, 201, created.text);
  const proposalId = created.body.proposal.id as string;
  assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/shadow-review`, { reviewRef: "sr-engine" })).status, 200);
  assert.equal(
    (await admin.post(`/api/constitution/proposals/${proposalId}/commit`, { commitRef: "c-engine", dissent: [], rollbackConditions: [{ kind: "time_bound", detail: "Reassess after 90 days" }] })).status,
    200,
  );
  assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/verification`, { verificationRef: "v-engine", passed: true })).status, 200);
  const ratified = await admin2.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Ratified for the engine exercise." });
  assert.equal(ratified.status, 200, ratified.text);
  return ratified.body.version.id as string;
}

const PERMIT_CONTEXT = {
  action: "financialTransaction",
  attributes: { riskClass: "high" },
  approvals: [
    { actorId: "officer-1", roles: ["ComplianceOfficer"] },
    { actorId: "director-1", roles: ["FinanceDirector"] },
  ],
  evidenceKinds: [],
  checks: {},
};

test("constitution engine: inert before ratification, evaluates after, records are sealed and retrievable", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    const cw = await env.as("caseworker");
    const reviewer = await env.as("reviewer1");
    const auditor = await env.as("auditor");
    const anon = env.client();

    // Propose the document as a clause amendment: it exists as a
    // proposal and is inert — the engine resolves no document.
    const created = await admin.post("/api/constitution/proposals", {
      clauseId: CLAUSE,
      proposedText: JSON.stringify(DOCUMENT),
      changeReason: "SYNTHETIC policy document exercise.",
      advisoryOrigin: { originKind: "human", originRef: "board-minute-2026-06", debateRecordId: null },
    });
    assert.equal(created.status, 201, created.text);
    const proposalId = created.body.proposal.id as string;

    const inert = await admin.post("/api/constitution-engine/evaluate", { policyId: "POL001", context: PERMIT_CONTEXT, atInstant: AT });
    assert.equal(inert.status, 404, inert.text);
    assert.equal(inert.body.error.code, "POLICY_DOCUMENT_NOT_IN_EFFECT");
    const emptyDocs = await admin.get("/api/constitution-engine/documents");
    assert.equal(emptyDocs.status, 200, emptyDocs.text);
    assert.deepEqual(emptyDocs.body.documents, []);

    // Role boundaries: evaluation requires constitution.evaluate
    // (caseworker and reviewer hold it; the auditor does not), and
    // reads require constitution.read.
    assert.equal((await anon.post("/api/constitution-engine/evaluate", { policyId: "POL001", context: PERMIT_CONTEXT })).status, 401);
    assert.equal((await auditor.post("/api/constitution-engine/evaluate", { policyId: "POL001", context: PERMIT_CONTEXT })).status, 403);
    assert.equal((await cw.get("/api/constitution-engine/documents")).status, 403);

    // Ratify through the lifecycle: the document takes effect.
    assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/shadow-review`, { reviewRef: "sr-engine" })).status, 200);
    assert.equal(
      (await admin.post(`/api/constitution/proposals/${proposalId}/commit`, { commitRef: "c-engine", dissent: [], rollbackConditions: [{ kind: "time_bound", detail: "Reassess after 90 days" }] })).status,
      200,
    );
    assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/verification`, { verificationRef: "v-engine", passed: true })).status, 200);
    const ratified = await admin2.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Ratified for the engine exercise." });
    assert.equal(ratified.status, 200, ratified.text);
    const constitutionVersionId = ratified.body.version.id as string;

    const docs = await admin.get("/api/constitution-engine/documents");
    assert.equal(docs.body.documents.length, 1);
    assert.equal(docs.body.documents[0].policyId, "POL001");
    assert.equal(docs.body.documents[0].effective.constitutionVersionId, constitutionVersionId);
    assert.equal(docs.body.documents[0].effective.adoptionRef, `rfc028:${constitutionVersionId}`);

    // Evaluate over HTTP: PERMIT, with provenance cited in the trace.
    const evaluated = await cw.post("/api/constitution-engine/evaluate", { policyId: "POL001", context: PERMIT_CONTEXT, atInstant: AT });
    assert.equal(evaluated.status, 201, evaluated.text);
    const record = evaluated.body.evaluation;
    assert.equal(record.evaluation.outcome, "PERMIT");
    assert.equal(record.evaluation.constitutionVersionId, constitutionVersionId);
    assert.equal(record.evaluation.trace[0].provenance[0].provision, "§4.2");
    const evaluationId = record.id as string;

    // The record is retrievable and its evaluated content verifies.
    const fetched = await auditor.get(`/api/constitution-engine/evaluations/${evaluationId}`);
    assert.equal(fetched.status, 200, fetched.text);
    assert.equal(fetched.body.evaluation.evaluation.evaluatedContentHash, record.evaluation.evaluatedContentHash);

    // A reviewer may evaluate too (constitution.evaluate).
    const denied = await reviewer.post("/api/constitution-engine/evaluate", {
      policyId: "POL001",
      context: { ...PERMIT_CONTEXT, approvals: [PERMIT_CONTEXT.approvals[0]] },
      atInstant: AT,
    });
    assert.equal(denied.status, 201, denied.text);
    assert.equal(denied.body.evaluation.evaluation.outcome, "DENY");

    // No coercion: an unknown field, and an authorization-assertion
    // field, are both refused by the closed request schema.
    const forced = await cw.post("/api/constitution-engine/evaluate", { policyId: "POL001", context: PERMIT_CONTEXT, atInstant: AT, forceOutcome: "PERMIT" });
    assert.equal(forced.status, 400, forced.text);
    const asserted = await cw.post("/api/constitution-engine/evaluate", { policyId: "POL001", context: PERMIT_CONTEXT, atInstant: AT, permit: true });
    assert.equal(asserted.status, 400, asserted.text);
    assert.equal(asserted.body.error.code, "AUTHORIZATION_ASSERTION_REJECTED");

    // Exceptions: authoring requires constitution.manage. A live
    // exception named by the rule changes the outcome.
    const excBody = {
      exceptionId: "EXC-API-1",
      policyId: "POL001",
      scope: { kind: "rule", ruleId: "high-risk-dual-approval" },
      exceptedRequirements: ["requiredApprovals", "requiredRoles:FinanceDirector"],
      authorization: { authorizedBy: "board-secretary", rationale: "Recorded board authorization.", recordedAt: "2027-01-01T00:00:00.000Z" },
      expiresAt: "2027-12-31T00:00:00.000Z",
    };
    assert.equal((await cw.post("/api/constitution-engine/exceptions", excBody)).status, 403);
    const exc = await admin.post("/api/constitution-engine/exceptions", excBody);
    assert.equal(exc.status, 201, exc.text);
    const excepted = await cw.post("/api/constitution-engine/evaluate", {
      policyId: "POL001",
      context: { ...PERMIT_CONTEXT, approvals: [PERMIT_CONTEXT.approvals[0]] },
      atInstant: AT,
    });
    assert.equal(excepted.status, 201, excepted.text);
    assert.equal(excepted.body.evaluation.evaluation.outcome, "PERMIT");
    assert.deepEqual(excepted.body.evaluation.evaluation.trace[0].exceptionsApplied, ["EXC-API-1"]);

    // Delegations: authoring requires constitution.manage; a
    // self-delegation is refused outright.
    const delBody = {
      delegationId: "DEL-API-1",
      delegatorId: "director-1",
      delegatorRoles: ["FinanceDirector"],
      delegateeId: "deputy-1",
      scope: { actions: ["financialTransaction"], roles: ["FinanceDirector"] },
      effectiveFrom: "2027-01-01T00:00:00.000Z",
      effectiveTo: "2027-12-31T00:00:00.000Z",
      viaDelegationId: null,
    };
    assert.equal((await cw.post("/api/constitution-engine/delegations", delBody)).status, 403);
    const selfDel = await admin.post("/api/constitution-engine/delegations", { ...delBody, delegationId: "DEL-API-SELF", delegateeId: "director-1" });
    assert.equal(selfDel.status, 409, selfDel.text);
    assert.equal(selfDel.body.error.code, "SELF_DELEGATION_NOT_PERMITTED");
    const del = await admin.post("/api/constitution-engine/delegations", delBody);
    assert.equal(del.status, 201, del.text);
    const delegated = await cw.post("/api/constitution-engine/evaluate", {
      policyId: "POL001",
      context: { ...PERMIT_CONTEXT, approvals: [PERMIT_CONTEXT.approvals[0], { actorId: "deputy-1", roles: [] }] },
      atInstant: AT,
    });
    assert.equal(delegated.status, 201, delegated.text);
    assert.equal(delegated.body.evaluation.evaluation.outcome, "PERMIT");
    assert.ok(delegated.body.evaluation.evaluation.trace[0].delegationsApplied.includes("DEL-API-1"));

    // The database itself refuses to rewrite an evaluation.
    await assert.rejects(env.app.context.store.run("UPDATE policy_evaluations SET outcome = 'PERMIT' WHERE id = ?", evaluationId), /append-only/);
    await assert.rejects(env.app.context.store.run("DELETE FROM policy_documents WHERE id = ?", constitutionVersionId), /append-only/);
  } finally {
    await env.close();
  }
});

test("constitution engine: a tampered stored evaluation fails the load closed", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    await ratifyDocument(admin, admin2, "policy-documents.POL009", { ...DOCUMENT, policyId: "POL009" });
    const evaluated = await admin.post("/api/constitution-engine/evaluate", { policyId: "POL009", context: PERMIT_CONTEXT, atInstant: AT });
    assert.equal(evaluated.status, 201, evaluated.text);
    const evaluationId = evaluated.body.evaluation.id as string;

    // Rewrite the sealed record_json directly in the database file,
    // bypassing the append-only triggers by dropping them in this
    // disposable test database: the hash check, not the trigger, is
    // what must refuse the read.
    await env.app.context.store.run("DROP TRIGGER policy_evaluations_no_update");
    await env.app.context.store.run("UPDATE policy_evaluations SET record_json = ? WHERE id = ?", '{"tampered":true}', evaluationId);
    const fetched = await admin.get(`/api/constitution-engine/evaluations/${evaluationId}`);
    assert.equal(fetched.status, 500, fetched.text);
    assert.equal(fetched.body.error.code, "POLICY_RECORD_INTEGRITY");
  } finally {
    await env.close();
  }
});
