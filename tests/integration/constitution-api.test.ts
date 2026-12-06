// Constitution Amendment Lifecycle API (RFC-028).
//
// The whole lifecycle over HTTP, against the store-backed ledger:
// propose (inert) → shadow review → human commit with dissent and
// rollback conditions → verification → ratification by a DIFFERENT
// authorised human → the clause version in effect → a second amendment
// superseding it → rollback restoring the first. Every refusal the
// ledger is specified to make is exercised: premature ratification,
// self-ratification, a commit with no rollback conditions, conditions
// that name nothing checkable, a failed verification, and a second
// rollback of the same version. Persistence is proven structurally:
// every request rehydrates the ledger from sealed store rows, so the
// flow only works if each transition was actually persisted — and the
// closing checks confirm the version rows refuse UPDATE in the database.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const CLAUSE = "intake.eligibility.standard";

function proposalBody(text: string) {
  return {
    clauseId: CLAUSE,
    proposedText: text,
    changeReason: "SYNTHETIC lifecycle exercise.",
    advisoryOrigin: { originKind: "human", originRef: "board-minute-2026-11", debateRecordId: null },
  };
}

type Poster = { post: (path: string, body: unknown) => Promise<{ status: number; body: any; text: string }> };

async function advanceToVerified(admin: Poster, proposalId: string): Promise<void> {
  const shadow = await admin.post(`/api/constitution/proposals/${proposalId}/shadow-review`, { reviewRef: "shadow-review-2026-11" });
  assert.equal(shadow.status, 200, shadow.text);
  const commit = await admin.post(`/api/constitution/proposals/${proposalId}/commit`, {
    commitRef: "commit-2026-11",
    dissent: [{ actorRef: "board-member-2", grounds: "Prefers the narrower wording." }],
    rollbackConditions: [{ kind: "time_bound", detail: "Reassess after 90 days" }],
  });
  assert.equal(commit.status, 200, commit.text);
  const verification = await admin.post(`/api/constitution/proposals/${proposalId}/verification`, { verificationRef: "verification-2026-11", passed: true });
  assert.equal(verification.status, 200, verification.text);
}

test("constitution lifecycle: propose → ratify → supersede → rollback, with every specified refusal", async () => {
  const env = await startTestEnv();
  try {
    const anon = env.client();
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");

    // Permissions: the constitution is governance material — read is
    // admin + auditor, management is admin only.
    assert.equal((await anon.get("/api/constitution/proposals")).status, 401);
    assert.equal((await cw.get("/api/constitution/proposals")).status, 403);
    assert.equal((await cw.post("/api/constitution/proposals", proposalBody("x"))).status, 403);
    assert.equal((await auditor.post("/api/constitution/proposals", proposalBody("x"))).status, 403);
    assert.equal((await auditor.get("/api/constitution/proposals")).status, 200);

    // Propose: the record exists and is inert — no version is in effect.
    const created = await admin.post("/api/constitution/proposals", proposalBody("Eligibility is assessed on the documents listed in Schedule A."));
    assert.equal(created.status, 201, created.text);
    const proposalId = created.body.proposal.id as string;
    assert.equal(created.body.proposal.status, "proposed");
    const emptyHistory = await admin.get(`/api/constitution/clauses/${CLAUSE}/history`);
    assert.equal(emptyHistory.status, 200, emptyHistory.text);
    assert.equal(emptyHistory.body.effective, null);

    // Premature ratification is refused, naming the missing shadow review.
    const premature = await admin2.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Looks fine." });
    assert.equal(premature.status, 409, premature.text);
    assert.equal(premature.body.error.code, "SHADOW_REVIEW_REQUIRED");

    // Commit before shadow review is likewise refused.
    const earlyCommit = await admin.post(`/api/constitution/proposals/${proposalId}/commit`, {
      commitRef: "commit-early",
      dissent: [],
      rollbackConditions: [{ kind: "time_bound", detail: "Reassess after 30 days" }],
    });
    assert.equal(earlyCommit.status, 409, earlyCommit.text);
    assert.equal(earlyCommit.body.error.code, "SHADOW_REVIEW_REQUIRED");

    await advanceToVerified(admin, proposalId);

    // The proposer cannot ratify their own amendment.
    const selfRatify = await admin.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "My own proposal." });
    assert.equal(selfRatify.status, 409, selfRatify.text);
    assert.equal(selfRatify.body.error.code, "SELF_RATIFICATION_NOT_PERMITTED");

    // A different authorised human ratifies: version 1 takes effect.
    const ratified = await admin2.post(`/api/constitution/proposals/${proposalId}/ratify`, { rationale: "Reviewed against the shadow review and the verification record." });
    assert.equal(ratified.status, 200, ratified.text);
    assert.equal(ratified.body.version.version, 1);
    const version1Id = ratified.body.version.id as string;

    const history1 = await admin.get(`/api/constitution/clauses/${CLAUSE}/history`);
    assert.equal(history1.body.effective.id, version1Id);
    assert.equal(history1.body.history.length, 1);

    // RFC-062's interface: a ratified version id resolves; a proposal id
    // never does.
    const resolved = await admin.get(`/api/constitution/amendments/${version1Id}`);
    assert.equal(resolved.status, 200, resolved.text);
    assert.equal(resolved.body.amendment.version, 1);
    assert.equal((await admin.get(`/api/constitution/amendments/${proposalId}`)).status, 404);

    // A second amendment supersedes the first.
    const created2 = await admin.post("/api/constitution/proposals", proposalBody("Eligibility is assessed on the documents listed in Schedule A and B."));
    assert.equal(created2.status, 201, created2.text);
    const proposal2Id = created2.body.proposal.id as string;
    await advanceToVerified(admin, proposal2Id);
    const ratified2 = await admin2.post(`/api/constitution/proposals/${proposal2Id}/ratify`, { rationale: "Schedule B documents are now collected at intake." });
    assert.equal(ratified2.status, 200, ratified2.text);
    assert.equal(ratified2.body.version.version, 2);
    const version2Id = ratified2.body.version.id as string;
    const history2 = await admin.get(`/api/constitution/clauses/${CLAUSE}/history`);
    assert.equal(history2.body.effective.id, version2Id);
    assert.equal(history2.body.history.length, 2);
    assert.notEqual(history2.body.history[0].effectiveTo, null);

    // Rollback of version 2 restores version 1 — recorded as a marker,
    // and a second rollback of the same version is refused.
    const rolled = await admin.post(`/api/constitution/versions/${version2Id}/rollback`, {
      conditionFired: "time_bound: reassessment at 90 days found Schedule B collection unreliable",
      restored: ["Schedule A eligibility standard"],
      notRestored: ["Two intake decisions taken under version 2"],
    });
    assert.equal(rolled.status, 200, rolled.text);
    const history3 = await admin.get(`/api/constitution/clauses/${CLAUSE}/history`);
    assert.equal(history3.body.effective.id, version1Id);
    const again = await admin.post(`/api/constitution/versions/${version2Id}/rollback`, { conditionFired: "again", restored: [], notRestored: [] });
    assert.equal(again.status, 409, again.text);
    assert.equal(again.body.error.code, "ALREADY_ROLLED_BACK");

    // Rejection: a fresh proposal rejected by the second admin carries
    // its ratification event in the supervision record section.
    const created3 = await admin.post("/api/constitution/proposals", { ...proposalBody("A third wording."), clauseId: "intake.other" });
    const proposal3Id = created3.body.proposal.id as string;
    const rejected = await admin2.post(`/api/constitution/proposals/${proposal3Id}/reject`, { rationale: "Duplicates an existing clause." });
    assert.equal(rejected.status, 200, rejected.text);
    const detail3 = await admin.get(`/api/constitution/proposals/${proposal3Id}`);
    assert.equal(detail3.body.proposal.status, "rejected");
    assert.equal(detail3.body.ratificationEvents.length, 1);
    assert.equal(detail3.body.ratificationEvents[0].decision, "reject");

    // The database itself refuses to rewrite a ratified version.
    await assert.rejects(
      env.app.context.store.run("UPDATE constitution_versions SET record_json = '{}' WHERE id = ?", version1Id),
      /immutable|append-only/,
    );
    await assert.rejects(
      env.app.context.store.run("DELETE FROM constitution_ratifications WHERE proposal_id = ?", proposalId),
      /append-only/,
    );
  } finally {
    await env.close();
  }
});

test("constitution lifecycle: commit and verification discipline", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");

    // A commit with no rollback conditions is incomplete and invalid.
    const created = await admin.post("/api/constitution/proposals", { ...proposalBody("Wording one."), clauseId: "discipline.one" });
    const id1 = created.body.proposal.id as string;
    await admin.post(`/api/constitution/proposals/${id1}/shadow-review`, { reviewRef: "sr-1" });
    const noConditions = await admin.post(`/api/constitution/proposals/${id1}/commit`, { commitRef: "c-1", dissent: [], rollbackConditions: [] });
    assert.equal(noConditions.status, 400, noConditions.text);
    assert.equal(noConditions.body.error.code, "ROLLBACK_CONDITIONS_REQUIRED");

    // A condition naming nothing checkable passes commit but fails the
    // pre-canonization evaluability check at verification.
    const created2 = await admin.post("/api/constitution/proposals", { ...proposalBody("Wording two."), clauseId: "discipline.two" });
    const id2 = created2.body.proposal.id as string;
    await admin.post(`/api/constitution/proposals/${id2}/shadow-review`, { reviewRef: "sr-2" });
    const vague = await admin.post(`/api/constitution/proposals/${id2}/commit`, {
      commitRef: "c-2",
      dissent: [],
      rollbackConditions: [{ kind: "harm_indicator", detail: "Roll back if it feels wrong" }],
    });
    assert.equal(vague.status, 200, vague.text);
    const vagueVerification = await admin.post(`/api/constitution/proposals/${id2}/verification`, { verificationRef: "v-2", passed: true });
    assert.equal(vagueVerification.status, 400, vagueVerification.text);
    assert.equal(vagueVerification.body.error.code, "ROLLBACK_CONDITION_NOT_EVALUABLE");

    // A failed verification blocks canonization even with every other
    // step in place.
    const created3 = await admin.post("/api/constitution/proposals", { ...proposalBody("Wording three."), clauseId: "discipline.three" });
    const id3 = created3.body.proposal.id as string;
    await admin.post(`/api/constitution/proposals/${id3}/shadow-review`, { reviewRef: "sr-3" });
    await admin.post(`/api/constitution/proposals/${id3}/commit`, {
      commitRef: "c-3",
      dissent: [],
      rollbackConditions: [{ kind: "metric_threshold", detail: "Error rate above 2 percent in the first 30 days" }],
    });
    const failed = await admin.post(`/api/constitution/proposals/${id3}/verification`, { verificationRef: "v-3", passed: false });
    assert.equal(failed.status, 200, failed.text);
    const blocked = await admin2.post(`/api/constitution/proposals/${id3}/ratify`, { rationale: "Proceed anyway." });
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.body.error.code, "VERIFICATION_REQUIRED");
  } finally {
    await env.close();
  }
});
