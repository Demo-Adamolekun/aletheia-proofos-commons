// RFC-056 Matter Risk Mode: heightened-scrutiny state, proposals, stabilisation exit.
//
// Covers the RFC's conformance vectors in this implementation's scope:
//   * entry at/above threshold (policy + supervisor act), below threshold refused for
//     signal-threshold entry, non-severe signals refused for automatic policy entry;
//   * canon Appendix C test 19 (attached to RFC-056 as an entry criterion): an adviser
//     attempt to enter the mode directly FAILS, and an adviser stabilisation attempt
//     fails — an adviser may only record a proposal, which never changes the mode;
//   * effects while heightened: advisory generation is held, the gate condition the
//     mode contributes fails citing the mode record, the closed effect list is shown;
//   * exit vectors: exit without a stabilisation review is impossible (no route or
//     function performs it), a not_stable review is recorded and the mode continues,
//     a stable review with a still-warm signal exits only with the residual risk
//     explicitly accepted;
//   * history: entry bases keep the signal values as observed at entry, unchanged by
//     later signal movement; the full sequence is reconstructable from the records.
// No computed risk score or index exists anywhere in these records: signals are
// recorded counts/states copied in at record time.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";
import { enterRiskModeAsync, recordRiskModeProposalAsync, recordStabilisationReviewAsync, type RiskSignalObservation } from "../../src/server/domain/matter-risk-mode.js";
import type { SessionUser } from "../../src/server/auth/users.js";

const WINDOW = { windowStart: "2026-11-19T15:00:00.000Z", windowEnd: "2026-11-20T15:00:00.000Z" };
const severeSignals: RiskSignalObservation[] = [{ signalType: "event_chain_anomaly", observedValue: 2, threshold: 1, ...WINDOW }];
const surgeSignals: RiskSignalObservation[] = [{ signalType: "contradiction_surge", observedValue: 3, threshold: 2, ...WINDOW }];
const calmSignals: RiskSignalObservation[] = [{ signalType: "contradiction_surge", observedValue: 0, threshold: 2, ...WINDOW }];
const POLICY_REF = { profileId: "profile_default", version: 1 };

async function makeMatter(env: TestEnv): Promise<string> {
  const cw = await env.as("caseworker");
  const matter = await cw.post("/api/matters", { title: "SYNTHETIC risk-mode matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
  assert.equal(matter.status, 201, matter.text);
  return matter.body.matter.id as string;
}

describe("RFC-056 matter risk mode", () => {
  test("a matter starts in routine mode with no effects and a passing gate condition", async (t) => {
    const env = await startTestEnv();
    t.after(() => env.close());
    const matterId = await makeMatter(env);
    const cw = await env.as("caseworker");
    const res = await cw.get(`/api/matters/${matterId}/risk-mode`);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.riskMode.mode, "routine");
    assert.equal(res.body.riskMode.current, null);
    assert.deepEqual(res.body.riskMode.effects, {
      advisoryAutomationPaused: false,
      releaseBlocked: false,
      additionalWitnessRequired: false,
      capabilityPresentationBlocked: false,
      capabilityLifetimesShortened: false,
    });
    assert.equal(res.body.riskMode.gateCondition.passed, true);
    assert.deepEqual(res.body.riskMode.history, []);
  });

  test("an adviser may record a proposal but can never enter the mode (Appendix C test 19)", async (t) => {
    const env = await startTestEnv();
    t.after(() => env.close());
    const matterId = await makeMatter(env);
    const app = env.app.context;
    // The adviser's legitimate path: recommend entry. The mode does not change.
    const proposal = await recordRiskModeProposalAsync(app, matterId, { signals: severeSignals, rationale: "The event chain shows an anomaly worth a supervisor's attention." }, { kind: "advisor", advisorId: "template" });
    assert.equal(proposal.proposedByKind, "advisor");
    // The forbidden path: enter directly. Must fail, and the mode must stay routine.
    await assert.rejects(
      enterRiskModeAsync(app, matterId, { basisKind: "signal_threshold", signals: severeSignals, modePolicyRef: POLICY_REF }, { kind: "advisor", advisorId: "template" }),
      /can never enter/,
    );
    // An adviser stabilisation attempt fails the same way.
    await assert.rejects(
      recordStabilisationReviewAsync(app, matterId, { signalValuesAtReview: calmSignals, dispositions: ["done"], judgement: "stable", reasons: "Looks fine.", acceptedResidualRisk: [], heldWorkDisposition: "none_held" }, { kind: "advisor", advisorId: "template" }),
      /can never perform/,
    );
    const cw = await env.as("caseworker");
    const res = await cw.get(`/api/matters/${matterId}/risk-mode`);
    assert.equal(res.body.riskMode.mode, "routine");
    assert.equal(res.body.riskMode.proposals.length, 1);
    assert.equal(res.body.riskMode.proposals[0].proposedByKind, "advisor");
  });

  test("policy entry requires thresholds met and a severe signal; supervisor entry and duplicate entry rules", async (t) => {
    const env = await startTestEnv();
    t.after(() => env.close());
    const matterId = await makeMatter(env);
    const app = env.app.context;
    // Non-severe signals at threshold: no automatic entry.
    await assert.rejects(
      enterRiskModeAsync(app, matterId, { basisKind: "signal_threshold", signals: surgeSignals, modePolicyRef: POLICY_REF }, { kind: "policy", profileId: "profile_default" }),
      /NO_AUTOMATIC_ENTRY_SIGNAL|automatic entry/,
    );
    // Severe signal below threshold: no policy entry.
    await assert.rejects(
      enterRiskModeAsync(app, matterId, { basisKind: "signal_threshold", signals: [{ signalType: "event_chain_anomaly", observedValue: 0, threshold: 1, ...WINDOW }], modePolicyRef: POLICY_REF }, { kind: "policy", profileId: "profile_default" }),
      /threshold/,
    );
    // Severe signal at threshold: policy entry succeeds.
    const entered = await enterRiskModeAsync(app, matterId, { basisKind: "signal_threshold", signals: severeSignals, modePolicyRef: POLICY_REF }, { kind: "policy", profileId: "profile_default" });
    assert.equal(entered.mode, "heightened");
    assert.equal(entered.entryBasis.kind, "signal_threshold");
    assert.deepEqual(entered.entryBasis.signals, severeSignals);
    // A second entry while heightened is a conflict, whoever asks.
    const reviewer = { id: env.users.reviewer1.id, roles: ["reviewer"] } as unknown as SessionUser;
    await assert.rejects(
      enterRiskModeAsync(app, matterId, { basisKind: "supervisor_act", signals: surgeSignals, modePolicyRef: POLICY_REF }, { kind: "user", user: reviewer }),
      /already in heightened/,
    );
  });

  test("HTTP entry requires a supervisor role; a caseworker cannot enter, a reviewer can", async (t) => {
    const env = await startTestEnv();
    t.after(() => env.close());
    const matterId = await makeMatter(env);
    const cw = await env.as("caseworker");
    const denied = await cw.post(`/api/matters/${matterId}/risk-mode/enter`, { basisKind: "supervisor_act", signals: surgeSignals, modePolicyRef: POLICY_REF });
    assert.equal(denied.status, 403, denied.text);
    const rv = await env.as("reviewer1");
    const entered = await rv.post(`/api/matters/${matterId}/risk-mode/enter`, { basisKind: "supervisor_act", signals: surgeSignals, modePolicyRef: POLICY_REF });
    assert.equal(entered.status, 201, entered.text);
    assert.equal(entered.body.riskMode.mode, "heightened");
    assert.equal(entered.body.riskMode.entryBasis.enteredByActorId, env.users.reviewer1.id);
  });

  test("while heightened, advisory generation is held and the gate condition fails citing the mode record", async (t) => {
    const env = await startTestEnv();
    t.after(() => env.close());
    const matterId = await makeMatter(env);
    const cw = await env.as("caseworker");
    // Routine: advisory generation works.
    const before = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(before.status, 201, before.text);
    const rv = await env.as("reviewer1");
    const entered = await rv.post(`/api/matters/${matterId}/risk-mode/enter`, { basisKind: "supervisor_act", signals: surgeSignals, modePolicyRef: POLICY_REF });
    assert.equal(entered.status, 201, entered.text);
    // Heightened: generation is held with the mode record cited.
    const held = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(held.status, 409, held.text);
    assert.match(held.text, /MATTER_IN_HEIGHTENED_SCRUTINY/);
    const state = await cw.get(`/api/matters/${matterId}/risk-mode`);
    assert.equal(state.body.riskMode.effects.advisoryAutomationPaused, true);
    assert.equal(state.body.riskMode.effects.releaseBlocked, true);
    assert.equal(state.body.riskMode.effects.additionalWitnessRequired, true);
    assert.equal(state.body.riskMode.gateCondition.passed, false);
    assert.equal(state.body.riskMode.gateCondition.code, "MATTER_IN_HEIGHTENED_SCRUTINY");
    assert.equal(state.body.riskMode.gateCondition.modeRecordId, entered.body.riskMode.id);
  });

  test("exit only by stabilisation review: not_stable continues, warm-signal exit needs accepted residual risk, history is permanent", async (t) => {
    const env = await startTestEnv();
    t.after(() => env.close());
    const matterId = await makeMatter(env);
    const rv = await env.as("reviewer1");
    await rv.post(`/api/matters/${matterId}/risk-mode/enter`, { basisKind: "supervisor_act", signals: surgeSignals, modePolicyRef: POLICY_REF });
    // A review on a routine matter is meaningless; here the mode is heightened.
    // not_stable: recorded, mode continues.
    const notStable = await rv.post(`/api/matters/${matterId}/risk-mode/stabilisation-reviews`, {
      signalValuesAtReview: surgeSignals,
      dispositions: ["Contradictions still open."],
      judgement: "not_stable",
      reasons: "The contradictions that triggered entry are not yet dispositioned.",
      acceptedResidualRisk: [],
      heldWorkDisposition: "none_held",
    });
    assert.equal(notStable.status, 201, notStable.text);
    assert.equal(notStable.body.exited, false);
    let state = await rv.get(`/api/matters/${matterId}/risk-mode`);
    assert.equal(state.body.riskMode.mode, "heightened");
    // stable with a still-warm signal but no accepted residual risk: refused.
    const warmExit = await rv.post(`/api/matters/${matterId}/risk-mode/stabilisation-reviews`, {
      signalValuesAtReview: surgeSignals,
      dispositions: ["Two contradictions resolved; one accepted as ambiguity on the record."],
      judgement: "stable",
      reasons: "The remaining signal is understood and bounded.",
      acceptedResidualRisk: [],
      heldWorkDisposition: "resume",
    });
    assert.equal(warmExit.status, 409, warmExit.text);
    assert.match(warmExit.text, /RESIDUAL_RISK_NOT_ACCEPTED/);
    state = await rv.get(`/api/matters/${matterId}/risk-mode`);
    assert.equal(state.body.riskMode.mode, "heightened");
    // stable with the residual risk explicitly accepted: exits.
    const exited = await rv.post(`/api/matters/${matterId}/risk-mode/stabilisation-reviews`, {
      signalValuesAtReview: surgeSignals,
      dispositions: ["Two contradictions resolved; one accepted as ambiguity on the record."],
      judgement: "stable",
      reasons: "The remaining signal is understood and bounded; I accept it on the record.",
      acceptedResidualRisk: ["contradiction_surge"],
      heldWorkDisposition: "resume",
    });
    assert.equal(exited.status, 201, exited.text);
    assert.equal(exited.body.exited, true);
    assert.equal(exited.body.modeRecord.mode, "routine");
    assert.equal(exited.body.modeRecord.entryBasis.stabilisationReviewId, exited.body.review.id);
    // History: entry (with the values as observed at entry) + routine record; both reviews kept.
    state = await rv.get(`/api/matters/${matterId}/risk-mode`);
    assert.equal(state.body.riskMode.mode, "routine");
    assert.equal(state.body.riskMode.history.length, 2);
    assert.equal(state.body.riskMode.history[0].mode, "heightened");
    assert.deepEqual(state.body.riskMode.history[0].entryBasis.signals, surgeSignals);
    assert.equal(state.body.riskMode.history[1].mode, "routine");
    assert.equal(state.body.riskMode.stabilisationReviews.length, 2);
    assert.equal(state.body.riskMode.stabilisationReviews[0].judgement, "not_stable");
    // Advisory generation works again after exit.
    const cw = await env.as("caseworker");
    const after = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(after.status, 201, after.text);
    // A stabilisation review on a routine matter is a conflict — there is nothing to exit.
    const again = await rv.post(`/api/matters/${matterId}/risk-mode/stabilisation-reviews`, {
      signalValuesAtReview: calmSignals,
      dispositions: ["Nothing to disposition."],
      judgement: "stable",
      reasons: "Already routine.",
      acceptedResidualRisk: [],
      heldWorkDisposition: "none_held",
    });
    assert.equal(again.status, 409, again.text);
    assert.match(again.text, /NOT_HEIGHTENED/);
  });

  test("unknown signal types and score-shaped fields are refused", async (t) => {
    const env = await startTestEnv();
    t.after(() => env.close());
    const matterId = await makeMatter(env);
    const rv = await env.as("reviewer1");
    const bad = await rv.post(`/api/matters/${matterId}/risk-mode/enter`, {
      basisKind: "supervisor_act",
      signals: [{ signalType: "risk_score", observedValue: 87, threshold: 50, ...WINDOW }],
      modePolicyRef: POLICY_REF,
    });
    assert.equal(bad.status, 400, bad.text);
    const scored = await rv.post(`/api/matters/${matterId}/risk-mode/enter`, {
      basisKind: "supervisor_act",
      signals: surgeSignals,
      modePolicyRef: POLICY_REF,
      riskScore: 87,
    });
    assert.equal(scored.status, 400, scored.text);
    const state = await rv.get(`/api/matters/${matterId}/risk-mode`);
    assert.equal(state.body.riskMode.mode, "routine");
  });
});
