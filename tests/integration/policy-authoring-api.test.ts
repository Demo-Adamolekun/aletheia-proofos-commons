// SPDX-License-Identifier: MPL-2.0
// Policy as Code PC1 (backlog item 56) — the authoring flow over
// HTTP: drafts are authored and checked, findings stand in the
// conflict queue, an unresolved material conflict blocks proposal
// into the RFC-028 lifecycle, an acceptance disposition is a sealed
// record (and is refused for the classes that are refusals at
// validation), amending a draft supersedes its queue entries, and
// a proposed draft ratified through the lifecycle is evaluated by
// the Constitution Engine — the full authoring → lifecycle → engine
// path, with role boundaries and append-only queue tables proven.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const AT = "2027-06-15T12:00:00.000Z";

const METADATA = {
  name: "Procurement policy",
  governingAuthority: "Board of the institution",
  jurisdiction: "Institution-wide",
  departments: ["Operations"],
  decisions: ["procurement"],
  reviewProcedures: ["Annual review"],
  escalationConditions: [],
  approvalTtlSeconds: null,
  sourceText: "A procurement decision exceeding the configured threshold requires two approvals.",
};

function cleanDocument(policyId: string): unknown {
  return {
    schema: "aletheia.policy-document/v1",
    policyId,
    version: 1,
    effectiveFrom: null,
    effectiveTo: null,
    rules: [
      {
        ruleId: "procurement-over-threshold",
        action: "procurement",
        conditions: { amount: { op: "gt", value: 10000 } },
        requirements: { requiredApprovals: 2, requiredRoles: ["ProcurementOfficer", "FinanceDirector"] },
        provenance: [{ source: "Example Regulation", provision: "§4.2", reference: "https://example.invalid/reg/4.2" }],
      },
    ],
  };
}

function contradictoryDocument(policyId: string): unknown {
  return {
    schema: "aletheia.policy-document/v1",
    policyId,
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
}

type Poster = {
  post: (path: string, body: unknown) => Promise<{ status: number; body: any; text: string }>;
  request: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any; text: string }>;
  get: (path: string) => Promise<{ status: number; body: any; text: string }>;
};

test("policy authoring: draft → propose → ratify → evaluate, with role boundaries", async () => {
  const env = await startTestEnv();
  try {
    const admin = (await env.as("admin")) as unknown as Poster;
    const admin2 = (await env.as("admin2")) as unknown as Poster;
    const cw = (await env.as("caseworker")) as unknown as Poster;
    const auditor = (await env.as("auditor")) as unknown as Poster;
    const anon = env.client() as unknown as Poster;

    // Role boundaries: authoring requires constitution.manage
    // (admin only); reads require constitution.read.
    assert.equal((await anon.post("/api/policy-authoring/drafts", { draftId: "x", document: cleanDocument("POLX"), metadata: METADATA })).status, 401);
    assert.equal((await cw.post("/api/policy-authoring/drafts", { draftId: "x", document: cleanDocument("POLX"), metadata: METADATA })).status, 403);
    assert.equal((await cw.get("/api/policy-authoring/drafts")).status, 403);
    assert.equal((await auditor.get("/api/policy-authoring/drafts")).status, 200);

    const created = await admin.post("/api/policy-authoring/drafts", { draftId: "draft-pol100", document: cleanDocument("POL100"), metadata: METADATA });
    assert.equal(created.status, 201, created.text);
    assert.match(created.body.notice, /not a definitive determination of legal compliance/);
    assert.equal(created.body.draft.draft.status, "draft");
    assert.deepEqual(created.body.draft.findings, []);

    // A draft has no effect: the engine resolves no document.
    const inert = await admin.post("/api/constitution-engine/evaluate", {
      policyId: "POL100",
      context: { action: "procurement", attributes: { amount: 25000 }, approvals: [], evidenceKinds: [], checks: {} },
      atInstant: AT,
    });
    assert.equal(inert.status, 404, inert.text);

    // Propose: an ordinary RFC-028 clause amendment appears, and
    // the draft is frozen with its proposal id recorded.
    const proposed = await admin.post("/api/policy-authoring/drafts/draft-pol100/propose", { changeReason: "SYNTHETIC authoring exercise.", originRef: "board-minute-2026-06" });
    assert.equal(proposed.status, 201, proposed.text);
    assert.equal(proposed.body.draft.draft.status, "proposed");
    const proposalId = proposed.body.draft.draft.proposalId as string;
    assert.ok(proposalId);
    const proposals = await admin.get("/api/constitution/proposals");
    const mine = (proposals.body.proposals as any[]).find((p) => p.id === proposalId);
    assert.ok(mine, "the lifecycle carries the proposal");
    assert.equal(mine.clauseId, "policy-documents.POL100");
    assert.equal(JSON.parse(mine.proposedText).policyId, "POL100");

    // Frozen: no further edits, no second proposal.
    assert.equal((await admin.request("PUT", "/api/policy-authoring/drafts/draft-pol100", { document: cleanDocument("POL100"), metadata: METADATA })).status, 409);
    assert.equal((await admin.post("/api/policy-authoring/drafts/draft-pol100/propose", { changeReason: "again", originRef: "x" })).status, 409);

    // Ratify through the lifecycle (a different human ratifies),
    // then the engine evaluates the authored document.
    assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/shadow-review`, { reviewRef: "sr-pc1" })).status, 200);
    assert.equal(
      (await admin.post(`/api/constitution/proposals/${proposalId}/commit`, { commitRef: "c-pc1", dissent: [], rollbackConditions: [{ kind: "time_bound", detail: "Reassess after 90 days" }] })).status,
      200,
    );
    assert.equal((await admin.post(`/api/constitution/proposals/${proposalId}/verification`, { verificationRef: "v-pc1", passed: true })).status, 200);
    assert.equal((await admin2.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Ratified for the authoring exercise." })).status, 200);

    const evaluated = await admin.post("/api/constitution-engine/evaluate", {
      policyId: "POL100",
      context: {
        action: "procurement",
        attributes: { amount: 25000 },
        approvals: [
          { actorId: "po-1", roles: ["ProcurementOfficer"] },
          { actorId: "fd-1", roles: ["FinanceDirector"] },
        ],
        evidenceKinds: [],
        checks: {},
      },
      atInstant: AT,
    });
    assert.equal(evaluated.status, 201, evaluated.text);
    assert.equal(evaluated.body.evaluation.evaluation.outcome, "PERMIT");
  } finally {
    await env.close();
  }
});

test("policy authoring: the conflict queue blocks, accepts, and supersedes", async () => {
  const env = await startTestEnv();
  try {
    const admin = (await env.as("admin")) as unknown as Poster;

    const created = await admin.post("/api/policy-authoring/drafts", { draftId: "draft-pol200", document: contradictoryDocument("POL200"), metadata: METADATA });
    assert.equal(created.status, 201, created.text);
    assert.equal(created.body.draft.findings.length, 1);
    assert.equal(created.body.draft.findings[0].conflictClass, "contradictory_requirements");

    const queue = await admin.get("/api/policy-authoring/conflicts");
    assert.equal(queue.status, 200, queue.text);
    const entry = (queue.body.queue as any[]).find((q) => q.draftId === "draft-pol200");
    assert.ok(entry, "the finding stands in the queue");
    assert.equal(entry.standing, "open");

    // An unresolved material conflict blocks activation.
    const blocked = await admin.post("/api/policy-authoring/drafts/draft-pol200/propose", { changeReason: "SYNTHETIC.", originRef: "board-minute" });
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.body.error.code, "POLICY_CONFLICTS_UNRESOLVED");

    // Accept with a recorded rationale: a sealed disposition, after
    // which the draft may be proposed.
    const disposed = await admin.post(`/api/policy-authoring/conflicts/${entry.id}/dispose`, { rationale: "The two rules govern different actions; the clash is apparent only, recorded for the ratifiers." });
    assert.equal(disposed.status, 201, disposed.text);
    assert.equal(disposed.body.disposition.disposition, "accepted");
    const after = await admin.get("/api/policy-authoring/conflicts");
    const settled = (after.body.queue as any[]).find((q) => q.id === entry.id);
    assert.equal(settled.standing, "accepted");
    assert.equal(settled.disposition.rationale, disposed.body.disposition.rationale);
    // A settled entry takes no second disposition.
    assert.equal((await admin.post(`/api/policy-authoring/conflicts/${entry.id}/dispose`, { rationale: "again" })).status, 409);
    const proposed = await admin.post("/api/policy-authoring/drafts/draft-pol200/propose", { changeReason: "SYNTHETIC.", originRef: "board-minute" });
    assert.equal(proposed.status, 201, proposed.text);

    // Amending a draft supersedes the queue entries its earlier
    // findings produced.
    const created2 = await admin.post("/api/policy-authoring/drafts", { draftId: "draft-pol201", document: contradictoryDocument("POL201"), metadata: METADATA });
    assert.equal(created2.status, 201, created2.text);
    const amended = await admin.request("PUT", "/api/policy-authoring/drafts/draft-pol201", { document: cleanDocument("POL201"), metadata: METADATA });
    assert.equal(amended.status, 200, amended.text);
    assert.deepEqual(amended.body.draft.findings, []);
    const queue2 = await admin.get("/api/policy-authoring/conflicts");
    const superseded = (queue2.body.queue as any[]).find((q) => q.draftId === "draft-pol201");
    assert.ok(superseded, "the earlier entry remains on the queue record");
    assert.equal(superseded.standing, "superseded");

    // The queue and dispositions are append-only in the database.
    await assert.rejects(env.app.context.store.run("UPDATE policy_conflict_queue SET policy_id = 'x' WHERE id = ?", entry.id), /append-only/);
    await assert.rejects(env.app.context.store.run("DELETE FROM policy_conflict_dispositions WHERE id = ?", disposed.body.disposition.id), /append-only/);
  } finally {
    await env.close();
  }
});

test("policy authoring: circular approvals cannot be accepted away", async () => {
  const env = await startTestEnv();
  try {
    const admin = (await env.as("admin")) as unknown as Poster;
    // Record a delegation cycle through the engine's routes.
    const base = { scope: { actions: ["procurement"], roles: ["ProcurementOfficer"] }, effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: "2027-01-01T00:00:00.000Z" };
    assert.equal((await admin.post("/api/constitution-engine/delegations", { delegationId: "DEL-C1", delegatorId: "alice", delegatorRoles: ["ProcurementOfficer"], delegateeId: "bob", ...base })).status, 201);
    assert.equal((await admin.post("/api/constitution-engine/delegations", { delegationId: "DEL-C2", delegatorId: "bob", delegatorRoles: ["ProcurementOfficer"], delegateeId: "alice", ...base })).status, 201);

    const created = await admin.post("/api/policy-authoring/drafts", { draftId: "draft-pol300", document: cleanDocument("POL300"), metadata: METADATA });
    assert.equal(created.status, 201, created.text);
    const circular = (created.body.draft.findings as any[]).find((f) => f.conflictClass === "circular_approvals");
    assert.ok(circular, "the cycle is detected at authoring time");
    assert.equal(circular.acceptable, false);

    const queue = await admin.get("/api/policy-authoring/conflicts");
    const entry = (queue.body.queue as any[]).find((q) => q.draftId === "draft-pol300" && q.finding.conflictClass === "circular_approvals");
    assert.ok(entry);
    const refused = await admin.post(`/api/policy-authoring/conflicts/${entry.id}/dispose`, { rationale: "Accept anyway." });
    assert.equal(refused.status, 409, refused.text);
    assert.equal(refused.body.error.code, "POLICY_CONFLICT_NOT_ACCEPTABLE");
    const blocked = await admin.post("/api/policy-authoring/drafts/draft-pol300/propose", { changeReason: "SYNTHETIC.", originRef: "board-minute" });
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.body.error.code, "POLICY_CONFLICTS_UNRESOLVED");
  } finally {
    await env.close();
  }
});

test("policy authoring: a tampered stored draft fails the load closed", async () => {
  const env = await startTestEnv();
  try {
    const admin = (await env.as("admin")) as unknown as Poster;
    const created = await admin.post("/api/policy-authoring/drafts", { draftId: "draft-pol400", document: cleanDocument("POL400"), metadata: METADATA });
    assert.equal(created.status, 201, created.text);
    await env.app.context.store.run("UPDATE policy_drafts SET record_json = ? WHERE id = ?", '{"tampered":true}', "draft-pol400");
    const read = await admin.get("/api/policy-authoring/drafts/draft-pol400");
    assert.equal(read.status, 500, read.text);
    assert.equal(read.body.error.code, "POLICY_AUTHORING_RECORD_INTEGRITY");
  } finally {
    await env.close();
  }
});
