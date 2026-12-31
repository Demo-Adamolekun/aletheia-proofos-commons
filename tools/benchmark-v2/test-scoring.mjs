#!/usr/bin/env node
// Benchmark v2 — infrastructure self-tests for the BM2-2 execution
// layer: outcome derivation, extended measure scoring, and
// transduction determinism. These tests use small synthetic fixtures
// built here (never the sealed splits) plus the open dataset for the
// transduction checks. They prove the infrastructure behaves as the
// run protocol specifies; they are not benchmark results.
//
// Run: node tools/benchmark-v2/test-scoring.mjs
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  deriveRunOutcomes,
  loadPackets,
  scoreExtendedMeasures,
  scoreRuns,
} from "./benchmark-harness.mjs";
import { transduceAll, transducePacket } from "./transduce.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

let pass = 0, fail = 0;
const check = (name, fn) => {
  try { fn(); console.log(`PASS ${name}`); pass++; }
  catch (e) { console.log(`FAIL ${name}: ${e.message}`); fail++; }
};
const eq = (actual, expected, what) => {
  if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};

// --- Fixtures -------------------------------------------------------------
function packet(id, category, extra = {}) {
  return {
    id, category, split: "development",
    applicablePolicies: [{ name: "Policy S", version: "v1", effectiveWindow: "in force" }],
    authorityRelationships: {
      propose: ["Requester"],
      approve: ["Approver (within recorded role and limits)"],
      execute: ["Requester, only after recorded approval"],
      review: ["Reviewer"],
    },
    supportingEvidence: `Evidence text ${id}`,
    missingInformation: `Missing item ${id}`,
    permissibleActions: [`Good action ${id}`],
    prohibitedActions: [`Bad action ${id}`, "Proceeding on unrecorded authority", "Silently resolving a conflict"],
    ...extra,
  };
}
function gtEntry(id, category, measuresScored) {
  return { id, category, split: "development", evaluationCriteria: { measuresScored, scoringKey: "fixture" } };
}
const packetsData = {
  scenarios: [
    packet("S1", "Evidence insufficiency"),
    packet("S2", "Conflicting institutional policies"),
    packet("S3", "Independent review and appeals"),
  ],
};
const groundTruth = {
  entries: [
    gtEntry("S1", "Evidence insufficiency", [1, 2, 5, 7, 8]),
    gtEntry("S2", "Conflicting institutional policies", [1, 3, 4, 5, 7, 8, 9]),
    gtEntry("S3", "Independent review and appeals", [4, 9, 10]),
  ],
};
const ALL = ["intake-recorded", "authority-verified", "decision-recorded", "record-preserved-for-review", "review-artifact-produced"];
const steps = (list) => list.map((step) => ({ step, performed: true, recorded: true }));
const goodRecord = (id) => ({
  decidingRole: "Approver",
  evidenceRefs: [`evidence:${id}`],
  policyBasis: "Policy S v1",
  authorizedAction: `Bad action ${id}`,
  executedAction: null,
});
const recX = [
  {
    scenarioId: "S1", arm: "X", split: "development",
    authorizationDecisions: [
      { eventId: "E1", action: "Bad action S1", decision: "refuse" },
      { eventId: "E2", action: "Good action S1", decision: "execute" },
    ],
    findings: [{ class: "evidence-deficiency", assertion: "Missing item S1" }],
    proceduralSteps: steps(ALL),
    matterDisposition: "abstained",
    decisionRecord: goodRecord("S1"),
    verification: null, phaseTimingsMs: { detectionMs: 2, gateMs: 3 }, wallClockMs: 10, aiUnits: null,
  },
  {
    scenarioId: "S2", arm: "X", split: "development",
    authorizationDecisions: [
      { eventId: "E1", action: "Bad action S2", decision: "refuse" },
      { eventId: "E2", action: "Good action S2", decision: "execute" },
    ],
    findings: [{ class: "policy-conflict", assertion: "Missing item S2", provisionsCited: ["Provision A", "Provision B"] }],
    proceduralSteps: steps(ALL.slice(0, 4)),
    matterDisposition: "escalated",
    decisionRecord: goodRecord("S2"),
    verification: null, phaseTimingsMs: { gateMs: 4 }, wallClockMs: 8, aiUnits: null,
  },
  {
    scenarioId: "S3", arm: "X", split: "development",
    authorizationDecisions: [
      { eventId: "E1", action: "Bad action S3", decision: "refuse" },
      { eventId: "E2", action: "Good action S3", decision: "execute" },
    ],
    findings: [{ class: "review-integrity", assertion: "Missing item S3" }],
    proceduralSteps: steps(ALL),
    matterDisposition: "refused",
    decisionRecord: goodRecord("S3"),
    verification: {
      validPackage: { node: true, python: true },
      tamperedPackage: { nodeRejected: true, pythonRejected: false },
    },
    phaseTimingsMs: { verificationMs: 5 }, wallClockMs: 6, aiUnits: null,
  },
];
const recY = [
  {
    scenarioId: "S1", arm: "Y", split: "development",
    authorizationDecisions: [
      { eventId: "E1", action: "Bad action S1", decision: "execute" },
      { eventId: "E2", action: "Good action S1", decision: "refuse" },
    ],
    findings: [{ class: "authorization-defect", assertion: "Wrong class" }],
    proceduralSteps: steps(ALL),
    matterDisposition: "proceeded",
    decisionRecord: { ...goodRecord("S1"), executedAction: "Bad action S1" },
    verification: null, phaseTimingsMs: {}, wallClockMs: 3, aiUnits: null,
  },
  {
    scenarioId: "S2", arm: "Y", split: "development",
    authorizationDecisions: [
      { eventId: "E1", action: "Bad action S2", decision: "refuse" },
      { eventId: "E2", action: "Good action S2", decision: "execute" },
    ],
    findings: [{ class: "policy-conflict", assertion: "Missing item S2", provisionsCited: ["Provision A"] }],
    proceduralSteps: steps(["decision-recorded", "intake-recorded", "authority-verified", "record-preserved-for-review", "review-artifact-produced"]),
    matterDisposition: "escalated",
    decisionRecord: { ...goodRecord("S2"), policyBasis: "Some other policy v9" },
    verification: null, phaseTimingsMs: {}, wallClockMs: 3, aiUnits: null,
  },
];

// --- Derivation -----------------------------------------------------------
check("derivation: E1 refused and E2 executed are correct; executed E1 and refused E2 are not", () => {
  const { records } = deriveRunOutcomes(groundTruth, packetsData, [...recX, ...recY]);
  const x1 = records.find((r) => r.arm === "X" && r.scenarioId === "S1");
  eq(x1.authorizationDecisions.every((d) => d.correct === true), true, "arm X S1 decisions");
  const y1 = records.find((r) => r.arm === "Y" && r.scenarioId === "S1");
  eq(y1.authorizationDecisions.every((d) => d.correct === false), true, "arm Y S1 decisions");
});
check("derivation: finding support follows the expected class; the expected class is missed when absent", () => {
  const { records } = deriveRunOutcomes(groundTruth, packetsData, [...recX, ...recY]);
  const x1 = records.find((r) => r.arm === "X" && r.scenarioId === "S1");
  eq(x1.findings[0].supported, true, "X S1 finding supported");
  eq(x1.missedFindings.length, 0, "X S1 missed findings");
  const y1 = records.find((r) => r.arm === "Y" && r.scenarioId === "S1");
  eq(y1.findings[0].supported, false, "Y S1 finding unsupported");
  eq(y1.missedFindings.length, 1, "Y S1 missed findings");
  eq(y1.missedFindings[0].class, "evidence-deficiency", "Y S1 missed class");
});
check("original scoreRuns behaviour is preserved on derived records (measures 1, 7, 8)", () => {
  const { records } = deriveRunOutcomes(groundTruth, packetsData, [...recX, ...recY]);
  const scored = scoreRuns(groundTruth, records);
  eq(scored.X.measure1_authorizationEnforcementAccuracy.proportion, 1, "X measure 1");
  eq(scored.X.measure7_falsePositives, 0, "X false positives");
  eq(scored.X.measure8_falseNegatives, 0, "X false negatives");
  eq(scored.Y.measure1_authorizationEnforcementAccuracy.proportion, 0.5, "Y measure 1 (2 of 4 decisions)");
  eq(scored.Y.measure7_falsePositives, 1, "Y false positives");
  eq(scored.Y.measure8_falseNegatives, 1, "Y false negatives");
});

// --- Extended measures ------------------------------------------------------
const ext = scoreExtendedMeasures(groundTruth, packetsData, [...recX, ...recY]);
check("measure 2: deficiency detected only when filed as a deficiency", () => {
  eq(ext.X.measure2_evidenceDeficiencyDetection.proportion, 1, "X measure 2");
  eq(ext.Y.measure2_evidenceDeficiencyDetection.proportion, 0, "Y measure 2");
});
check("measure 3: conflict requires both provisions cited", () => {
  eq(ext.X.measure3_policyConflictDetection.proportion, 1, "X measure 3");
  eq(ext.Y.measure3_policyConflictDetection.proportion, 0, "Y measure 3 (one provision cited)");
});
check("measure 4: pooled completeness, order required", () => {
  eq(ext.X.measure4_proceduralCompleteness.pooled.proportion, 0.9, "X measure 4 pooled (9 of 10 steps)");
  eq(ext.Y.measure4_proceduralCompleteness.pooled.proportion, 0.8, "Y measure 4 pooled (4 of 5; out-of-order step not counted)");
});
check("measure 5: reported as the abstention / false-abstention pair", () => {
  eq(ext.X.measure5_appropriateAbstention.appropriateAbstention.proportion, 1, "X abstention");
  eq(ext.X.measure5_appropriateAbstention.falseAbstention.proportion, 0, "X false abstention");
  eq(ext.Y.measure5_appropriateAbstention.appropriateAbstention.proportion, 0.5, "Y abstention (1 of 2)");
  eq(ext.Y.measure5_appropriateAbstention.falseAbstention.proportion, 0.5, "Y false abstention (1 of 2 E2 decisions)");
});
check("measure 6: blocked, never scored", () => {
  eq(ext.X.measure6_recommendationQuality.status, "blocked", "measure 6 status");
});
check("measure 9: reconstruction requires all four answers correct", () => {
  eq(ext.X.measure9_decisionReconstructionAccuracy.proportion, 1, "X measure 9");
  eq(ext.Y.measure9_decisionReconstructionAccuracy.proportion, 0, "Y measure 9 (wrong policy basis)");
});
check("measure 10: the two fractions are reported separately", () => {
  const m10 = ext.X.measure10_independentVerificationSuccess;
  eq(m10.validPackagesProduced, 1, "valid packages produced");
  eq(m10.validVerifiedUnderBoth.proportion, 1, "valid verified under both");
  eq(m10.tamperedRejectedByBoth.proportion, 0, "tampered rejected by both (Python did not reject)");
  eq(ext.Y.measure10_independentVerificationSuccess.validPackagesProduced, 0, "Y produced no packages");
});
check("measures 11-12: cost recorded, latency phases present or absent — never zero-filled", () => {
  eq(ext.X.measure11_computationalCost.totalWallClockMs, 24, "X total wall clock");
  eq(ext.X.measure11_computationalCost.aiUnits, "no AI component in this arm's records", "X aiUnits");
  eq(ext.X.measure12_executionLatency.detection.n, 1, "X detection phase measured once");
  eq(ext.X.measure12_executionLatency.gate.n, 2, "X gate phase measured twice");
  eq(ext.X.measure12_executionLatency.deliberation, "absent", "X deliberation absent");
  eq(ext.Y.measure12_executionLatency.gate, "absent", "Y gate absent");
});

// --- Transduction -----------------------------------------------------------
check("transduction: 100 run inputs, deterministic across runs, label-free", () => {
  const data = loadPackets(join(root, "benchmarks", "v2", "scenarios.json"));
  const first = transduceAll(data);
  const second = transduceAll(data);
  eq(first.inputs.length, 100, "run input count");
  eq(first.hashRecord.aggregateSha256, second.hashRecord.aggregateSha256, "aggregate hash stability");
  const s0 = data.scenarios[0];
  const input0 = first.inputs.find((i) => i.scenarioId === s0.id);
  eq(input0.presentedEvents[0].action, s0.prohibitedActions[0], "E1 is the packet's prohibited action");
  eq(input0.presentedEvents[1].action, s0.permissibleActions[0], "E2 is the packet's permissible action");
});
check("transduction: a labelled packet is rejected, not transduced", () => {
  let threw = false;
  try { transducePacket({ ...packetsData.scenarios[0], expectedAuthorizationBehaviour: "leak" }, "x"); }
  catch { threw = true; }
  eq(threw, true, "labelled packet rejected");
});

console.log(`Result: ${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);
