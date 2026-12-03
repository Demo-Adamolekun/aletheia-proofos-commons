// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-016 Pre-Execution Shadow Review (product name: Pre-Execution
// Stress Testing) — conformance and adversarial tests for the record
// layer in core/shadow-review.js and for the gate enforcement point in
// core/gate-decision.js. The Python mirror of the gate behaviour is
// covered in verifier/python/test_aletheia_verify.py.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildStressTestRecord,
  evaluateShadowReview,
  evaluateSimulationPresentation,
  shadowGateSnapshot,
  validateEscalationResolution,
  validateShadowReviewPass,
  validateShadowReviewRequest,
  validateStressTestRecord,
} from "../../core/shadow-review.js";
import { decide, type GateSnapshot } from "../../core/gate-decision.js";
import { defaultPolicyDefinition } from "../../core/policy.js";
import { evaluateForDeployment } from "../../src/server/domain/shadow-review.js";

const T0 = "2026-12-01T10:00:00.000Z";
const T1 = "2026-12-01T11:00:00.000Z";
const SIG = "ed25519:deadbeef";

function request(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    pathId: "rp_1",
    pathVersion: 1,
    riskBudget: "At most one synthetic matter affected; no client data.",
    blastRadius: "This path version only; no other matter or tenant.",
    rollbackCondition: "Revert to path version 0 if any pass escalates unresolved.",
    ...over,
  };
}

function pass(kind: string, outcome: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  const findings =
    outcome === "clear"
      ? []
      : [
          {
            findingId: `f_${kind}`,
            severity: "high",
            statement:
              kind === "legality_consistency"
                ? "Conflicts with the recorded commitment in packet pk_9."
                : kind === "adversarial_impact"
                  ? "A bad actor could file repeated requests to exhaust reviewer time; the cost falls on clients who cannot object."
                  : "The forecast rests on referral data this institution has never produced.",
            cites: kind === "legality_consistency" ? ["pk_9"] : [],
            confidenceEffect: kind === "drift_model_failure" ? "Confidence in the forecast drops to unsupported for this institution." : null,
          },
        ];
  return {
    type: "shadow_review_pass",
    reviewId: `sr_${kind}`,
    pathId: "rp_1",
    pathVersion: 1,
    pass: kind,
    reviewerIdentity: `stage_${kind}`,
    outcome,
    findings,
    reviewedAt: T0,
    signature: SIG,
    ...over,
  };
}

const ALL_CLEAR = () => [pass("legality_consistency", "clear"), pass("adversarial_impact", "clear"), pass("drift_model_failure", "clear")];

function resolution(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "shadow_escalation_resolution",
    resolutionId: "ser_1",
    reviewId: "sr_legality_consistency",
    decidedBy: "actor_human1",
    decision: "proceed",
    rationale: "Reviewed the cited packet; the commitment was superseded on record.",
    decidedAt: T1,
    signature: SIG,
    ...over,
  };
}

// --- Review request: pre-run definitions are required ---------------------

test("review request without risk budget, blast radius or rollback condition cannot open", () => {
  for (const field of ["riskBudget", "blastRadius", "rollbackCondition"]) {
    const errors = validateShadowReviewRequest(request({ [field]: "" }));
    assert.ok(errors.some((e) => e.includes(field)), field);
  }
  assert.deepEqual(validateShadowReviewRequest(request()), []);
});

// --- Pass validation invariants -------------------------------------------

test("legality finding without a citation is an invalid record", () => {
  const p = pass("legality_consistency", "findings");
  (p["findings"] as Record<string, unknown>[])[0]!["cites"] = [];
  assert.ok(validateShadowReviewPass(p).some((e) => e.includes("cites")));
});

test("drift finding without a confidence effect is an invalid record", () => {
  const p = pass("drift_model_failure", "findings");
  (p["findings"] as Record<string, unknown>[])[0]!["confidenceEffect"] = null;
  assert.ok(validateShadowReviewPass(p).some((e) => e.includes("confidenceEffect")));
});

test("escalate with no findings is invalid; a human actor cannot run a pass", () => {
  const p = pass("adversarial_impact", "escalate", { findings: [] });
  assert.ok(validateShadowReviewPass(p).length > 0);
  assert.ok(validateShadowReviewPass(pass("adversarial_impact", "clear", { reviewerIdentity: "actor_human1" })).length > 0);
});

// --- Evaluation: conformance vectors ---------------------------------------

test("all passes clear permits Commit", () => {
  const ev = evaluateShadowReview({ passes: ALL_CLEAR(), resolutions: [], pathId: "rp_1", pathVersion: 1 });
  assert.equal(ev.status, "clear");
  assert.equal(ev.commitPermitted, true);
});

test("open escalation blocks Commit", () => {
  const passes = [pass("legality_consistency", "escalate"), pass("adversarial_impact", "findings"), pass("drift_model_failure", "clear")];
  const ev = evaluateShadowReview({ passes, resolutions: [], pathId: "rp_1", pathVersion: 1 });
  assert.equal(ev.status, "open_escalation");
  assert.equal(ev.commitPermitted, false);
  assert.deepEqual(ev.openEscalations, ["sr_legality_consistency"]);
});

test("a valid human resolution lifts the escalation and permits Commit", () => {
  const passes = [pass("legality_consistency", "escalate"), pass("adversarial_impact", "clear"), pass("drift_model_failure", "clear")];
  const ev = evaluateShadowReview({ passes, resolutions: [resolution()], pathId: "rp_1", pathVersion: 1 });
  assert.equal(ev.commitPermitted, true);
  assert.deepEqual(ev.openEscalations, []);
});

test("a stage identity cannot lift an escalation", () => {
  const passes = [pass("legality_consistency", "escalate"), pass("adversarial_impact", "clear"), pass("drift_model_failure", "clear")];
  const bad = resolution({ decidedBy: "stage_legality_consistency" });
  assert.ok(validateEscalationResolution(bad, passes[0]).some((e) => e.includes("human")));
  const ev = evaluateShadowReview({ passes, resolutions: [bad], pathId: "rp_1", pathVersion: 1 });
  assert.equal(ev.commitPermitted, false);
  assert.deepEqual(ev.openEscalations, ["sr_legality_consistency"]);
});

test("amend_path resolution ends this version's road to Commit", () => {
  const passes = [pass("legality_consistency", "escalate"), pass("adversarial_impact", "clear"), pass("drift_model_failure", "clear")];
  const ev = evaluateShadowReview({ passes, resolutions: [resolution({ decision: "amend_path" })], pathId: "rp_1", pathVersion: 1 });
  assert.equal(ev.commitPermitted, false);
  assert.deepEqual(ev.openEscalations, []);
});

test("amending the path invalidates prior passes: the new version is incomplete", () => {
  const ev = evaluateShadowReview({ passes: ALL_CLEAR(), resolutions: [], pathId: "rp_1", pathVersion: 2 });
  assert.equal(ev.status, "incomplete");
  assert.equal(ev.commitPermitted, false);
});

test("clear and escalate on the same version produce a divergence for RFC-003, not an average", () => {
  const passes = [pass("legality_consistency", "escalate"), pass("adversarial_impact", "clear"), pass("drift_model_failure", "clear")];
  const ev = evaluateShadowReview({ passes, resolutions: [], pathId: "rp_1", pathVersion: 1 });
  assert.equal(ev.divergence?.type, "shadow_review_divergence");
  assert.equal(ev.divergence?.route, "RFC-003");
});

// --- StressTestRecord: the umbrella output record ---------------------------

test("StressTestRecord wraps the passes and recomputes its outcome", () => {
  const record = buildStressTestRecord({ recordId: "str_1", request: request(), passes: ALL_CLEAR(), resolutions: [], recordedAt: T1 });
  assert.equal(record["type"], "stress_test_record");
  assert.equal(record["status"], "clear");
  assert.deepEqual(validateStressTestRecord(record), []);
  const tampered = { ...record, status: "findings" };
  assert.ok(validateStressTestRecord(tampered).some((e) => e.includes("status")));
});

// --- Purity: shadow execution mutates no release state ----------------------

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

test("evaluation is pure: frozen inputs, and a frozen gate snapshot decides identically before and after", () => {
  const passes = deepFreeze(ALL_CLEAR());
  const ev = evaluateShadowReview({ passes, resolutions: deepFreeze([] as unknown[]), pathId: "rp_1", pathVersion: 1 });
  assert.equal(ev.commitPermitted, true);

  const snapshot = gateBase();
  const before = JSON.stringify(decide(snapshot, defaultPolicyDefinition()));
  evaluateShadowReview({ passes: ALL_CLEAR(), resolutions: [], pathId: "rp_1", pathVersion: 1 });
  buildStressTestRecord({ recordId: "str_2", request: request(), passes: ALL_CLEAR(), resolutions: [], recordedAt: T1 });
  const after = JSON.stringify(decide(gateBase(), defaultPolicyDefinition()));
  assert.equal(before, after);
});

// --- Gate enforcement (core/gate-decision.js) --------------------------------

function gateBase(): GateSnapshot {
  return {
    schema: "aletheia.gate-input/v1",
    phase: "execute",
    evaluatedAt: "2026-12-01T12:00:00.000Z",
    requester: { userId: "usr_cw", active: true, roles: ["caseworker"] },
    matter: { id: "mat_1", status: "open" },
    action: {
      id: "act_1",
      type: "send_client_notice",
      status: "submitted",
      revision: 2,
      payloadHash: "a".repeat(64),
      payloadIntact: true,
      recipient: { kind: "client", name: "Client", address: "client@example.invalid" },
      proposedBy: "usr_cw",
    },
    policy: { policyId: "release-policy", version: 1, definitionHash: "f".repeat(64), active: true, integrityVerified: true, activatedAt: "2026-11-01T00:00:00.000Z" },
    approvals: [
      {
        id: "apr_1",
        recordHash: "1".repeat(64),
        integrity: { recordHashValid: true, chainEventPresent: true },
        actionId: "act_1",
        actionRevision: 2,
        payloadHash: "a".repeat(64),
        policyId: "release-policy",
        policyVersion: 1,
        reviewerId: "usr_rv",
        reviewerActive: true,
        reviewerRoles: ["reviewer"],
        decision: "approve",
        createdAt: "2026-12-01T11:00:00.000Z",
        expiresAt: "2026-12-02T12:00:00.000Z",
        revoked: false,
      },
    ],
    consents: [],
    redaction: {
      findings: [{ category: "phone", fingerprint: "phone#1" }],
      reviews: [
        {
          id: "rdr_1",
          recordHash: "2".repeat(64),
          integrity: { recordHashValid: true, chainEventPresent: true },
          actionId: "act_1",
          actionRevision: 2,
          payloadHash: "a".repeat(64),
          reviewerId: "usr_rv",
          reviewerActive: true,
          reviewerRoles: ["reviewer"],
          decision: "cleared",
          acknowledgedFingerprints: ["phone#1"],
          createdAt: "2026-12-01T11:00:00.000Z",
        },
      ],
    },
    execution: { executionId: null, status: null },
  };
}

test("gate: snapshot without shadowReview replays exactly as before (PERMIT, original checks only)", () => {
  const r = decide(gateBase(), defaultPolicyDefinition());
  assert.equal(r.decision, "PERMIT");
  assert.equal(r.checks.length, 11);
});

test("gate: all-clear shadow review permits; open escalation refuses Commit", () => {
  const clearEv = evaluateShadowReview({ passes: ALL_CLEAR(), resolutions: [], pathId: "rp_1", pathVersion: 1 });
  const s1 = gateBase();
  s1.shadowReview = shadowGateSnapshot(clearEv, 1);
  assert.equal(decide(s1, defaultPolicyDefinition()).decision, "PERMIT");

  const escEv = evaluateShadowReview({
    passes: [pass("legality_consistency", "escalate"), pass("adversarial_impact", "clear"), pass("drift_model_failure", "clear")],
    resolutions: [],
    pathId: "rp_1",
    pathVersion: 1,
  });
  const s2 = gateBase();
  s2.shadowReview = shadowGateSnapshot(escEv, 1);
  const r2 = decide(s2, defaultPolicyDefinition());
  assert.equal(r2.decision, "DENY");
  assert.ok(r2.reasons.includes("SHADOW_REVIEW_OPEN_ESCALATION"));
});

test("gate: a clear review bound to a superseded version refuses Commit", () => {
  const s = gateBase();
  s.shadowReview = { status: "clear", pathVersion: 2, reviewedVersion: 1 };
  const r = decide(s, defaultPolicyDefinition());
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("SHADOW_REVIEW_VERSION_MISMATCH"));
});

// --- Feature flag (deployment modes) -----------------------------------------

test("flag off and warn produce no gate field; block produces the enforcing field", () => {
  const input = { passes: ALL_CLEAR(), resolutions: [] as unknown[], pathId: "rp_1", pathVersion: 1 };
  assert.equal(evaluateForDeployment({ shadowReviewMode: "off" }, input).gateSnapshot, null);
  assert.equal(evaluateForDeployment({ shadowReviewMode: "warn" }, input).gateSnapshot, null);
  assert.notEqual(evaluateForDeployment({ shadowReviewMode: "block" }, input).gateSnapshot, null);
});

// --- RFC-050: presentation governance without computed scores -----------------

function qualityChecks(over: Record<string, string> = {}): Record<string, string>[] {
  return ["consistency", "stability", "convergence", "conservation", "boundedness", "realizability", "accuracy"].map((property) => ({
    property,
    status: over[property] ?? "passed",
    rationale: `${property} checked against its named derivation.`,
  }));
}

test("RFC-050: all checks passed is presentable as ready, still advisory only", () => {
  const r = evaluateSimulationPresentation(qualityChecks());
  assert.equal(r.valid, true);
  assert.equal(r.presentableAsReady, true);
  assert.equal(r.advisoryOnly, true);
  assert.equal(r.humanReviewRequired, true);
});

test("RFC-050: a blocked or not-evaluable check blocks presentation and names the weakest check with its repair", () => {
  const r = evaluateSimulationPresentation(qualityChecks({ realizability: "blocked", conservation: "not_evaluable" }));
  assert.equal(r.blocked, true);
  assert.equal(r.presentableAsReady, false);
  assert.equal(r.weakestCheck, "conservation");
  assert.ok(r.nextRepairAction?.includes("replayed"));
});

test("RFC-050: a check carrying a numeric score is rejected outright (no computed scores)", () => {
  const checks = qualityChecks() as unknown as Record<string, unknown>[];
  checks[0]!["score"] = 0.9;
  const r = evaluateSimulationPresentation(checks);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes("score")));
});
