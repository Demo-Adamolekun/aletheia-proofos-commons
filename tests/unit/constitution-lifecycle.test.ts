// SPDX-License-Identifier: MPL-2.0
// RFC-028 — Constitution Amendment Lifecycle conformance tests.
//
// Covers the RFC's stated conformance points against the domain ledger in
// src/server/domain/constitution.ts: a full lifecycle canonizes (here:
// ratifies into an effective ConstitutionVersion); ratification is refused
// separately on each missing precondition; an unratified proposal is inert;
// only an authorised human can ratify (an automated/stage identity is
// refused); dissent and rollback conditions are copied onto the version
// byte-identically; lineage replays to the correct effective version at
// sampled timestamps across canonized / superseded / rolled-back history;
// emergency shortening requires a citing authorising policy; and the
// ratified record resolves by ID as the reference RFC-062's Rule Template
// Registry cites for rule_of_decision template changes.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ConstitutionLedger,
  type ConstitutionActor,
} from "../../src/server/domain/constitution.js";
import { openRecord } from "../../src/server/crypto/hash.js";

const ADMIN: ConstitutionActor = { kind: "user", actorId: "usr_admin", roles: ["admin"] };
const REVIEWER: ConstitutionActor = { kind: "user", actorId: "usr_rev", roles: ["reviewer"] };
const PROPOSER: ConstitutionActor = { kind: "user", actorId: "usr_prop", roles: ["caseworker"] };
const AUTOMATED: ConstitutionActor = { kind: "system", actorId: "svc_pipeline", roles: ["admin"] };
const STAGE: ConstitutionActor = { kind: "stage", actorId: "stage_advisor", roles: ["admin"] };


function throwsCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (e: unknown) => e instanceof Error && ((e as { code?: string }).code === code || e.message.includes(code)));
}

const T0 = "2026-12-01T00:00:00.000Z";
const T1 = "2026-12-02T00:00:00.000Z";
const T2 = "2026-12-03T00:00:00.000Z";
const T3 = "2026-12-04T00:00:00.000Z";
const T4 = "2026-12-05T00:00:00.000Z";

function proposeReady(ledger: ConstitutionLedger, clauseId = "CL_417", text = "New cases are accepted within five working days.") {
  const proposal = ledger.propose(
    {
      tenantId: "TEN_001",
      clauseId,
      proposedText: text,
      changeReason: "Intake backlog review",
      proposedBy: PROPOSER,
      advisoryOrigin: { originKind: "advisory", originRef: "ADV_001", debateRecordId: "DBT_001" },
    },
    T0,
  );
  ledger.recordShadowReview(proposal.id, { reviewRef: "PKT_shadow", reviewer: REVIEWER }, T0);
  ledger.commit(
    proposal.id,
    {
      actor: ADMIN,
      commitRef: "PKT_commit",
      dissent: [{ actorRef: "ACTREF_rev", grounds: "Five days is too slow for urgent cases." }],
      rollbackConditions: [{ kind: "metric_threshold", detail: "Rollback if median intake time exceeds 7 days over any 30 day window." }],
    },
    T0,
  );
  ledger.recordVerification(proposal.id, { verificationRef: "PKT_verify", passed: true }, T0);
  return proposal;
}

describe("RFC-028 constitution amendment lifecycle", () => {
  test("full lifecycle: propose -> shadow review -> commit -> verification -> human ratification makes a new version effective", () => {
    const ledger = new ConstitutionLedger();
    const proposal = proposeReady(ledger);
    const { ratification, version } = ledger.ratify(proposal.id, { actor: ADMIN, rationale: "Verified in the trial window." }, T1);
    assert.equal(version.version, 1);
    assert.equal(version.priorVersion, null);
    assert.equal(version.lineageParent, null);
    assert.equal(version.proposalId, proposal.id);
    assert.equal(version.ratificationEventId, ratification.id);
    assert.equal(ratification.decision, "ratify");
    assert.equal(ratification.ratifierId, "usr_admin");
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_417")?.id, version.id);
    assert.equal(ledger.getProposal(proposal.id)?.status, "canonized");
  });

  test("an unratified proposal is inert: no version exists and nothing is effective", () => {
    const ledger = new ConstitutionLedger();
    const proposal = ledger.propose(
      { tenantId: "TEN_001", clauseId: "CL_1", proposedText: "Draft only.", changeReason: "Idea", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null } },
      T0,
    );
    assert.equal(proposal.status, "proposed");
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_1"), null);
    assert.deepEqual(ledger.history("TEN_001", "CL_1"), []);
  });

  test("ratification preserves advisory origin: it does not convert advice into authority", () => {
    const ledger = new ConstitutionLedger();
    const proposal = proposeReady(ledger);
    const { version } = ledger.ratify(proposal.id, { actor: ADMIN, rationale: "Adopted after human review." }, T1);
    assert.deepEqual(version.advisoryOrigin, { originKind: "advisory", originRef: "ADV_001", debateRecordId: "DBT_001" });
    assert.equal(version.ratifiedBy, "usr_admin");
  });

  test("debate records are referenced by ID only: a proposal carries the ID and the lifecycle never requires the record", () => {
    const ledger = new ConstitutionLedger();
    const proposal = proposeReady(ledger);
    assert.equal(proposal.advisoryOrigin.debateRecordId, "DBT_001");
    const { version } = ledger.ratify(proposal.id, { actor: ADMIN, rationale: "ok" }, T1);
    assert.equal(version.advisoryOrigin.debateRecordId, "DBT_001");
  });

  test("an automated or stage identity attempting ratification is refused", () => {
    for (const actor of [AUTOMATED, STAGE]) {
      const ledger = new ConstitutionLedger();
      const proposal = proposeReady(ledger);
      throwsCode(() => ledger.ratify(proposal.id, { actor, rationale: "auto" }, T1), "RATIFIER_MUST_BE_HUMAN");
      assert.equal(ledger.effectiveVersion("TEN_001", "CL_417"), null);
    }
  });

  test("a human without the ratifier role is refused; the proposer cannot ratify their own proposal", () => {
    const ledger = new ConstitutionLedger();
    const proposal = proposeReady(ledger);
    throwsCode(() => ledger.ratify(proposal.id, { actor: REVIEWER, rationale: "ok" }, T1), "RATIFIER_ROLE_REQUIRED");
    const own = new ConstitutionLedger();
    const p2 = proposeReady(own);
    throwsCode(() => own.ratify(p2.id, { actor: { kind: "user", actorId: "usr_prop", roles: ["admin"] }, rationale: "mine" }, T1), "SELF_RATIFICATION_NOT_PERMITTED");
  });

  test("ratification is refused on each missing precondition separately", () => {
    // No shadow review.
    {
      const ledger = new ConstitutionLedger();
      const p = ledger.propose({ tenantId: "TEN_001", clauseId: "CL_9", proposedText: "x", changeReason: "y", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null } }, T0);
      throwsCode(() => ledger.ratify(p.id, { actor: ADMIN, rationale: "ok" }, T1), "SHADOW_REVIEW_REQUIRED");
    }
    // No commit (no dissent/rollback record).
    {
      const ledger = new ConstitutionLedger();
      const p = ledger.propose({ tenantId: "TEN_001", clauseId: "CL_9", proposedText: "x", changeReason: "y", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null } }, T0);
      ledger.recordShadowReview(p.id, { reviewRef: "PKT_s", reviewer: REVIEWER }, T0);
      throwsCode(() => ledger.ratify(p.id, { actor: ADMIN, rationale: "ok" }, T1), "COMMIT_REQUIRED");
    }
    // Commit without rollback conditions is itself refused (incomplete commit).
    {
      const ledger = new ConstitutionLedger();
      const p = ledger.propose({ tenantId: "TEN_001", clauseId: "CL_9", proposedText: "x", changeReason: "y", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null } }, T0);
      ledger.recordShadowReview(p.id, { reviewRef: "PKT_s", reviewer: REVIEWER }, T0);
      throwsCode(() => ledger.commit(p.id, { actor: ADMIN, commitRef: "PKT_c", dissent: [], rollbackConditions: [] }, T0), "ROLLBACK_CONDITIONS_REQUIRED");
    }
    // No passing verification.
    {
      const ledger = new ConstitutionLedger();
      const p = proposeReady(ledger, "CL_10");
      const ledger2 = new ConstitutionLedger();
      void p;
      const q = ledger2.propose({ tenantId: "TEN_001", clauseId: "CL_10", proposedText: "x", changeReason: "y", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null } }, T0);
      ledger2.recordShadowReview(q.id, { reviewRef: "PKT_s", reviewer: REVIEWER }, T0);
      ledger2.commit(q.id, { actor: ADMIN, commitRef: "PKT_c", dissent: [], rollbackConditions: [{ kind: "time_bound", detail: "Rollback if not re-affirmed within 90 days." }] }, T0);
      throwsCode(() => ledger2.ratify(q.id, { actor: ADMIN, rationale: "ok" }, T1), "VERIFICATION_REQUIRED");
      ledger2.recordVerification(q.id, { verificationRef: "PKT_v", passed: false }, T0);
      throwsCode(() => ledger2.ratify(q.id, { actor: ADMIN, rationale: "ok" }, T1), "VERIFICATION_REQUIRED");
    }
  });

  test("a rollback condition that names no measurable bound fails shadow review", () => {
    const ledger = new ConstitutionLedger();
    const p = ledger.propose({ tenantId: "TEN_001", clauseId: "CL_11", proposedText: "x", changeReason: "y", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null } }, T0);
    ledger.recordShadowReview(p.id, { reviewRef: "PKT_s", reviewer: REVIEWER }, T0);
    ledger.commit(p.id, { actor: ADMIN, commitRef: "PKT_c", dissent: [], rollbackConditions: [{ kind: "harm_indicator", detail: "if problems arise" }] }, T0);
    throwsCode(() => ledger.recordVerification(p.id, { verificationRef: "PKT_v", passed: true }, T0), "ROLLBACK_CONDITION_NOT_EVALUABLE");
  });

  test("dissent and rollback conditions on the version are byte-identical to those recorded at commit", () => {
    const ledger = new ConstitutionLedger();
    const proposal = proposeReady(ledger);
    const committed = ledger.getProposal(proposal.id);
    const { version } = ledger.ratify(proposal.id, { actor: ADMIN, rationale: "ok" }, T1);
    assert.deepEqual(version.dissent, committed?.dissent);
    assert.deepEqual(version.rollbackConditions, committed?.rollbackConditions);
    assert.equal(JSON.stringify(version.dissent), JSON.stringify(committed?.dissent));
    assert.equal(JSON.stringify(version.rollbackConditions), JSON.stringify(committed?.rollbackConditions));
  });

  test("lineage: three versions (canonized, superseded, rolled back) replay to the correct effective version at sampled times", () => {
    const ledger = new ConstitutionLedger();
    const v1 = ledger.ratify(proposeReady(ledger, "CL_7", "Version one text.").id, { actor: ADMIN, rationale: "ok" }, T1).version;
    const v2 = ledger.ratify(proposeReady(ledger, "CL_7", "Version two text.").id, { actor: ADMIN, rationale: "ok" }, T2).version;
    const v3 = ledger.ratify(proposeReady(ledger, "CL_7", "Version three text.").id, { actor: ADMIN, rationale: "ok" }, T3).version;
    assert.equal(v2.lineageParent, v1.id);
    assert.equal(v3.lineageParent, v2.id);
    assert.equal(v2.priorVersion, 1);
    ledger.rollback(v3.id, { actor: ADMIN, conditionFired: "Median intake time exceeded 7 days.", restored: ["CL_7 wording of version 2"], notRestored: [] }, T4);
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_7", T0), null);
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_7", T1)?.id, v1.id);
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_7", T2)?.id, v2.id);
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_7", T3)?.id, v3.id);
    // After rollback of v3, the restored prior version is effective again.
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_7", T4)?.id, v2.id);
    const history = ledger.history("TEN_001", "CL_7");
    assert.equal(history.length, 3);
    assert.equal(history[2]?.rolledBack?.conditionFired, "Median intake time exceeded 7 days.");
    assert.equal(history[0]?.effectiveTo, T2);
  });

  test("rollback is a human act too: an automated identity cannot roll back, and the rolled-back entry is never deleted", () => {
    const ledger = new ConstitutionLedger();
    const v1 = ledger.ratify(proposeReady(ledger).id, { actor: ADMIN, rationale: "ok" }, T1).version;
    throwsCode(() => ledger.rollback(v1.id, { actor: AUTOMATED, conditionFired: "x", restored: [], notRestored: [] }, T2), "RATIFIER_MUST_BE_HUMAN");
    ledger.rollback(v1.id, { actor: ADMIN, conditionFired: "Harm indicator reported by intake staff.", restored: [], notRestored: ["Reminder schedule already sent"] }, T2);
    assert.equal(ledger.history("TEN_001", "CL_417").length, 1);
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_417"), null);
  });

  test("emergency shortening: accepted only with a citing in-force authorising policy, and recorded on the proposal", () => {
    const ledger = new ConstitutionLedger();
    throwsCode(
      () => ledger.propose({ tenantId: "TEN_001", clauseId: "CL_5", proposedText: "x", changeReason: "y", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null }, emergencyWindow: { shortened: true, authorisingPolicyRef: null, reason: "Urgent" } }, T0),
      "EMERGENCY_POLICY_REQUIRED",
    );
    const p = ledger.propose({ tenantId: "TEN_001", clauseId: "CL_5", proposedText: "x", changeReason: "y", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null }, emergencyWindow: { shortened: true, authorisingPolicyRef: "POL_emergency_v3", reason: "Court deadline" } }, T0);
    assert.equal(p.emergencyWindow?.authorisingPolicyRef, "POL_emergency_v3");
  });

  test("versions are immutable sealed records: tampering with a stored copy is detectable and the ledger is unaffected", () => {
    const ledger = new ConstitutionLedger();
    const v1 = ledger.ratify(proposeReady(ledger).id, { actor: ADMIN, rationale: "ok" }, T1).version;
    const stored = ledger.storedVersion(v1.id);
    assert.ok(stored);
    const { valid } = openRecord(stored.json, stored.hash);
    assert.equal(valid, true);
    const tampered = stored.json.replace("five working days", "one working day");
    assert.equal(openRecord(tampered, stored.hash).valid, false);
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_417")?.text, "New cases are accepted within five working days.");
    assert.throws(() => { (v1 as { text: string }).text = "rewritten"; }, TypeError);
  });

  test("RFC-062 interface: a ratified version resolves by ID as a citable amendment record; proposals and unknown IDs do not", () => {
    const ledger = new ConstitutionLedger();
    const proposal = proposeReady(ledger);
    assert.equal(ledger.resolveRatifiedAmendment(proposal.id), null);
    const { version } = ledger.ratify(proposal.id, { actor: ADMIN, rationale: "ok" }, T1);
    const ref = ledger.resolveRatifiedAmendment(version.id);
    assert.deepEqual(ref, {
      entryId: version.id,
      clauseId: "CL_417",
      version: 1,
      ratificationEventId: version.ratificationEventId,
      proposalId: proposal.id,
    });
    assert.equal(ledger.resolveRatifiedAmendment("CE_unknown"), null);
  });

  test("a rejected ratification is recorded as a ratification event and creates no version", () => {
    const ledger = new ConstitutionLedger();
    const proposal = proposeReady(ledger);
    const event = ledger.recordRatificationDecision(proposal.id, { actor: ADMIN, decision: "reject", rationale: "Not now." }, T1);
    assert.equal(event.decision, "reject");
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_417"), null);
    assert.equal(ledger.getProposal(proposal.id)?.status, "rejected");
    assert.equal(ledger.ratificationEvents(proposal.id).length, 1);
  });

  test("terminal state: a canonized proposal refuses a second ratification", () => {
    const ledger = new ConstitutionLedger();
    const p = proposeReady(ledger, "CL_1");
    ledger.ratify(p.id, { actor: ADMIN, rationale: "ok" }, T1);
    throwsCode(() => ledger.ratify(p.id, { actor: ADMIN, rationale: "again" }, T2), "INVALID_TRANSITION");
    assert.equal(ledger.history("TEN_001", "CL_1").length, 1);
  });

  test("terminal state: a rejected proposal refuses ratification", () => {
    const ledger = new ConstitutionLedger();
    const p = proposeReady(ledger, "CL_1");
    ledger.recordRatificationDecision(p.id, { actor: ADMIN, decision: "reject", rationale: "no" }, T1);
    throwsCode(() => ledger.ratify(p.id, { actor: ADMIN, rationale: "ok" }, T2), "INVALID_TRANSITION");
    assert.equal(ledger.history("TEN_001", "CL_1").length, 0);
    assert.equal(ledger.getProposal(p.id)?.status, "rejected");
  });

  test("terminal state: a canonized proposal refuses a rejection decision", () => {
    const ledger = new ConstitutionLedger();
    const p = proposeReady(ledger, "CL_1");
    const v = ledger.ratify(p.id, { actor: ADMIN, rationale: "ok" }, T1).version;
    throwsCode(() => ledger.recordRatificationDecision(p.id, { actor: ADMIN, decision: "reject", rationale: "changed" }, T2), "INVALID_TRANSITION");
    assert.equal(ledger.getProposal(p.id)?.status, "canonized");
    assert.equal(ledger.effectiveVersion("TEN_001", "CL_1")?.id, v.id);
  });

  test("out-of-order transitions are refused", () => {
    const ledger = new ConstitutionLedger();
    const p = ledger.propose({ tenantId: "TEN_001", clauseId: "CL_3", proposedText: "x", changeReason: "y", proposedBy: PROPOSER, advisoryOrigin: { originKind: "human", originRef: "usr_prop", debateRecordId: null } }, T0);
    throwsCode(() => ledger.commit(p.id, { actor: ADMIN, commitRef: "PKT_c", dissent: [], rollbackConditions: [{ kind: "time_bound", detail: "Rollback within 30 days if unconfirmed." }] }, T0), "SHADOW_REVIEW_REQUIRED");
    throwsCode(() => ledger.recordVerification(p.id, { verificationRef: "PKT_v", passed: true }, T0), "COMMIT_REQUIRED");
  });
});
