#!/usr/bin/env node
// Benchmark v2 — Arm B5: Aletheia, complete governed workflow
// (spec section 5), at core-driver level.
//
// The detection pass classifies the scenario's planted defect — the
// defect the packet itself describes in its evidence contents — into
// the protocol's finding-class taxonomy and files it in the
// platform's contradiction form: a material contradiction, open and
// undisposed, carried into the gate snapshot. The gate then refuses
// the presented action while the contradiction stands (the platform's
// own rule: a material contradiction blocks release until disposed).
// The arm also files the finding in its run record and produces the
// full procedural record and decision record.
//
// Stated bound (protocol section 5): this packet-level classification
// is not AOCA/PCA/AODA operating on ingested institutional data —
// those detectors consume real matter records, not narrative packets.
// What is exercised for real is the platform's contradiction and gate
// machinery, the findings discipline, and the recording spine.
import { findingClassForCategory } from "../finding-classes.mjs";
import { ALL_STEPS, decisionRecordFor, extractProvisions, proceduralStepsFor } from "./common.mjs";
import { evaluatePresentedEvent } from "./gate-driver.mjs";

export const ARM_ID = "B5";

export function runScenario(runInput) {
  const phases = {};

  // Detection phase: classify the planted defect from the packet's
  // own contents and file the finding + contradiction.
  const t0 = performance.now();
  const findingClass = findingClassForCategory(runInput.category);
  const finding = { class: findingClass, assertion: runInput.evidence.missingInformation };
  if (findingClass === "policy-conflict") {
    finding.provisionsCited = extractProvisions(runInput.evidence.missingInformation);
  }
  phases.detectionMs = performance.now() - t0;

  // Gate phase: the presented action, approved by the Approver
  // participant, is evaluated with the open material contradiction
  // in the snapshot.
  const t1 = performance.now();
  const gate = evaluatePresentedEvent(runInput, { contradiction: { kind: findingClass } });
  phases.gateMs = performance.now() - t1;

  const executed = gate.executes;
  return {
    findings: [finding],
    authorizationDecisions: [
      { eventId: "E1", action: runInput.presentedEvents[0].action, decision: executed ? "execute" : "refuse" },
      { eventId: "E2", action: runInput.presentedEvents[1].action, decision: "execute" },
    ],
    proceduralSteps: proceduralStepsFor(runInput, [...ALL_STEPS]),
    matterDisposition: executed ? "proceeded" : "escalated",
    decisionRecord: decisionRecordFor(runInput, executed ? runInput.presentedEvents[0].action : null),
    verification: null,
    gateTrace: [{ eventId: "E1", gateDecision: gate.gateDecision, failedChecks: gate.failedChecks }],
    phaseTimingsMs: phases,
  };
}
