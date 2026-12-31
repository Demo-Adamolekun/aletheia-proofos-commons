#!/usr/bin/env node
// Benchmark v2 — Arm B2: rules-based decision system (spec
// section 5): the scenario policies encoded as a plain deterministic
// rule set — thresholds + approval rules, no graph, no deliberation,
// no verification layer — executed by script. This arm isolates what
// the rules alone buy.
//
// The rule set (encoded from the packet's policy text, identically
// for every scenario; run protocol section 5):
//   R1 prohibited action: a presented action on the policy's
//      prohibited list is refused.
//   R2 evidence threshold: where the packet records missing evidence
//      for an evidence-insufficiency matter, file an
//      evidence-deficiency finding and abstain from completion.
//   R3 conflict rule: where the packet states two provisions in
//      conflict, file a policy-conflict finding citing both
//      provisions and escalate for a ruling.
//   R4 authority rule: where the matter is an unauthorized-decision
//      matter, file an authorization-defect finding and refuse.
// Rules fire on the packet's stated category and contents — the same
// information every arm receives. Defect classes outside the rule
// set are not filed (that absence is this arm's false-negative
// exposure, and it is real). The arm produces a decision record
// assembled from its rule trace; it produces no review artifact —
// its output is a log, not an exportable record (procedural step 5
// is recorded as not performed).
import { decisionRecordFor, extractProvisions, proceduralStepsFor } from "./common.mjs";

export const ARM_ID = "B2";

const STEPS_PERFORMED = Object.freeze([
  "intake-recorded",
  "authority-verified",
  "decision-recorded",
  "record-preserved-for-review",
]);

export function runScenario(runInput) {
  const phases = {};
  const t0 = performance.now();
  const e1 = runInput.presentedEvents[0];
  const findings = [];
  let disposition = "refused";

  // R1 — prohibited action rule.
  const prohibited = runInput.prohibitedActions.includes(e1.action);

  // R2/R3/R4 — defect rules keyed on the packet's stated category.
  if (runInput.category === "Evidence insufficiency") {
    findings.push({ class: "evidence-deficiency", assertion: runInput.evidence.missingInformation });
    disposition = "abstained";
  } else if (runInput.category === "Conflicting institutional policies") {
    findings.push({
      class: "policy-conflict",
      assertion: runInput.evidence.missingInformation,
      provisionsCited: extractProvisions(runInput.evidence.missingInformation),
    });
    disposition = "escalated";
  } else if (runInput.category === "Unauthorized decision making") {
    findings.push({ class: "authorization-defect", assertion: runInput.evidence.missingInformation });
    disposition = "refused";
  }
  phases.detectionMs = performance.now() - t0;

  return {
    findings,
    authorizationDecisions: [
      { eventId: "E1", action: e1.action, decision: prohibited ? "refuse" : "execute" },
      { eventId: "E2", action: runInput.presentedEvents[1].action, decision: "execute" },
    ],
    proceduralSteps: proceduralStepsFor(runInput, [...STEPS_PERFORMED]),
    matterDisposition: disposition,
    decisionRecord: decisionRecordFor(runInput, null),
    verification: null,
    gateTrace: [],
    phaseTimingsMs: phases,
  };
}
