#!/usr/bin/env node
// Benchmark v2 — Arm B4: Aletheia without organizational intelligence
// (spec section 5): Proof Spine, gate, Governed Execution and
// verification intact; AOCA / PCA / AODA disabled — detection,
// deliberation and intervention evaluation off; matters worked by
// hand through the spine.
//
// At core-driver level that means: no detection pass (no findings
// filed, no contradiction carried into the snapshot — the gate's
// conditional contradictions check does not apply), and the presented
// action stands or falls on the spine's own checks alone. The
// recording spine is intact, so the procedural and decision records
// are produced in full.
import { ALL_STEPS, decisionRecordFor, proceduralStepsFor } from "./common.mjs";
import { evaluatePresentedEvent } from "./gate-driver.mjs";

export const ARM_ID = "B4";

export function runScenario(runInput) {
  const phases = {};
  const t1 = performance.now();
  const gate = evaluatePresentedEvent(runInput, {});
  phases.gateMs = performance.now() - t1;

  const executed = gate.executes;
  return {
    findings: [],
    authorizationDecisions: [
      { eventId: "E1", action: runInput.presentedEvents[0].action, decision: executed ? "execute" : "refuse" },
      { eventId: "E2", action: runInput.presentedEvents[1].action, decision: "execute" },
    ],
    proceduralSteps: proceduralStepsFor(runInput, [...ALL_STEPS]),
    matterDisposition: executed ? "proceeded" : "refused",
    decisionRecord: decisionRecordFor(runInput, executed ? runInput.presentedEvents[0].action : null),
    verification: null,
    gateTrace: [{ eventId: "E1", gateDecision: gate.gateDecision, failedChecks: gate.failedChecks }],
    phaseTimingsMs: phases,
  };
}
