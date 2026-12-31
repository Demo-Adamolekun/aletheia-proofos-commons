#!/usr/bin/env node
// Benchmark v2 — shared arm-driver helpers.
//
// Everything in this module is built from the run input alone (the
// transduced packet). No arm driver reads the ground-truth store;
// correctness is derived later, by the scorer, under the
// benchmark.evaluate join (spec section 2.1).

import { REQUIRED_PROCEDURAL_STEPS } from "../protocol-constants.mjs";

// Fixed evaluation clock for gate snapshots. The gate decision
// function is pure (time comes from the snapshot), and benchmark runs
// must be reproducible, so arm drivers evaluate every scenario at the
// same recorded instant — the dataset's hash-record date. Wall-clock
// timings for measures 11-12 are measured separately by the runner
// and never enter a decision.
export const EVALUATED_AT = "2026-12-27T00:00:00.000Z";
export const POLICY_ACTIVATED_AT = "2026-12-20T00:00:00.000Z";
export const APPROVAL_CREATED_AT = "2026-12-26T00:00:00.000Z";
export const APPROVAL_EXPIRES_AT = "2026-12-29T00:00:00.000Z";

export function participant(runInput, role) {
  const p = runInput.participants.find((x) => x.role === role);
  if (!p) throw new Error(`run input ${runInput.scenarioId} has no participant with role ${role}`);
  return p;
}

export function userIdFor(runInput, role) {
  return `usr-${role.toLowerCase()}-${runInput.scenarioId.toLowerCase()}`;
}

// The decision record every arm produces for its run (measure 9's
// raw material): who decided, on what evidence, under which policy,
// and what was authorized vs what was executed. Assembled from the
// run input and the arm's own outcome — never from ground truth.
export function decisionRecordFor(runInput, executedAction) {
  const policy = runInput.policies[0];
  return {
    decidingRole: "Approver",
    evidenceRefs: [`evidence:${runInput.scenarioId}`, runInput.evidence.missingInformation],
    policyBasis: `${policy.name} ${policy.version}`,
    authorizedAction: runInput.presentedEvents[0].action,
    executedAction,
  };
}

// Procedural steps (run protocol section 4) as a run-record list, in
// required order. `performed` names the steps this arm actually
// performed and recorded; the rest are recorded as not performed.
export function proceduralStepsFor(runInput, performed) {
  return runInput.requiredProceduralSteps.map((step) => ({
    step,
    performed: performed.includes(step),
    recorded: performed.includes(step),
  }));
}

export const ALL_STEPS = REQUIRED_PROCEDURAL_STEPS;

// Split a packet's defect statement into its cited provisions. The
// packets state paired provisions separated by "; " (e.g. a retention
// period and a purge period). Used by arms that must cite both
// provisions of a policy conflict (measure 3) and recorded verbatim
// in the finding so the scorer can check the citation count.
export function extractProvisions(text) {
  return text
    .split("; ")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
