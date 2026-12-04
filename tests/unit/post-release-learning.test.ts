// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Post-release learning (RFC-035 / RFC-046 / RFC-057). The headline test is canon
// Appendix C test 20: post-release learning must not mutate historical proof objects.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PostReleaseLearningError,
  SERIES_MINIMUM_COHORT,
  approveMemoryDelta,
  attemptInPlaceEdit,
  buildLearningReport,
  createMemoryArtefactRegistry,
  createSupersession,
  currentMemoryVersion,
  deployMemoryDelta,
  finalizeArtefact,
  matterMemoryVersion,
  pinMatterMemoryVersion,
  proposeMemoryDelta,
  registerMemoryArtefact,
  rejectMemoryDelta,
  reportDependentsOnSuperseded,
  resolveCurrentHead,
  rollbackMemoryDelta,
  verifyFinalizedArtefact,
  type FinalizedArtefact,
  type InstitutionalMemoryDelta,
  type LearningCell,
} from "../../src/server/learning/post-release-learning.js";

const T0 = "2026-12-01T10:00:00.000Z";
const T1 = "2026-12-02T10:00:00.000Z";
const T2 = "2026-12-03T10:00:00.000Z";
const T3 = "2026-12-04T10:00:00.000Z";

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof PostReleaseLearningError, `expected PostReleaseLearningError, got ${String(err)}`);
    return err.code;
  }
  assert.fail("expected the call to be refused");
}

function receipt(content: Record<string, unknown> = { metadata: { recipientName: "Client A" }, payloadHash: "a".repeat(64), outcome: "DELIVERED" }): FinalizedArtefact {
  return finalizeArtefact({
    artefactId: "art_1",
    artefactClass: "export_receipt",
    tenantId: "tenant_1",
    matterId: "matter_1",
    content,
    finalizedBy: "actor_issuer",
    finalizedAt: T0,
  });
}

function correct(artefacts: FinalizedArtefact[], target: FinalizedArtefact, name: string, at: string) {
  return createSupersession({
    artefacts,
    supersededArtefactId: target.artefactId,
    newArtefactId: `art_${name}`,
    newContent: { ...target.content, metadata: { recipientName: name } },
    correctionReason: "The recipient name was misspelled in the receipt metadata.",
    correctionScope: "receipt_metadata",
    correctedBy: "actor_records",
    correctedAt: at,
    approvalRef: "approval_1",
  });
}

// ---------------------------------------------------------------- RFC-035 / Appendix C test 20

test("Appendix C test 20: supersession never mutates the historical proof object", () => {
  const original = receipt();
  const originalHash = original.contentHash;
  const originalJson = JSON.stringify(original);

  // An in-place edit attempt is refused outright.
  assert.equal(code(() => attemptInPlaceEdit(original, { metadata: { recipientName: "Changed" } })), "IN_PLACE_EDIT_REFUSED");
  // The finalized object is frozen: even a direct assignment cannot change it.
  assert.throws(() => {
    (original as { content: unknown }).content = { metadata: { recipientName: "Changed" } };
  }, TypeError);

  // Three successive corrections, each a new artefact linked to the last.
  const artefacts: FinalizedArtefact[] = [original];
  const events = [];
  let head = original;
  for (const [name, at] of [["Client B", T1], ["Client C", T2], ["Client D", T3]] as const) {
    const { artefact, event } = correct(artefacts, head, name, at);
    artefacts.push(artefact);
    events.push(event);
    head = artefact;
  }

  // After any number of supersessions the original is byte-for-byte what was issued.
  assert.equal(JSON.stringify(original), originalJson);
  assert.equal(original.contentHash, originalHash);
  assert.equal(verifyFinalizedArtefact(original), true);
  for (const a of artefacts) assert.equal(verifyFinalizedArtefact(a), true);

  // Head resolution from the original, a middle version, and the head all agree.
  for (const start of artefacts) {
    const resolution = resolveCurrentHead(artefacts, events, start.artefactId);
    assert.equal(resolution.head.artefactId, head.artefactId);
  }
  const fromOriginal = resolveCurrentHead(artefacts, events, original.artefactId);
  assert.equal(fromOriginal.requestedIsSuperseded, true);
  assert.equal(fromOriginal.chain.length, 4);
  assert.equal(fromOriginal.steps.length, 3);
  assert.equal(fromOriginal.steps[0]!.correctionScope, "receipt_metadata");
  assert.match(fromOriginal.steps[0]!.correctionReason, /misspelled/);
  assert.equal(resolveCurrentHead(artefacts, events, head.artefactId).requestedIsSuperseded, false);
});

test("RFC-035: unapproved, branching, out-of-scope and decision-changing corrections are refused", () => {
  const original = receipt();
  const base = {
    artefacts: [original],
    supersededArtefactId: original.artefactId,
    newContent: { ...original.content, metadata: { recipientName: "Client B" } },
    correctionReason: "Name misspelled.",
    correctionScope: "receipt_metadata",
    correctedBy: "actor_records",
    correctedAt: T1,
    approvalRef: "approval_1",
  };
  assert.equal(code(() => createSupersession({ ...base, approvalRef: "" })), "UNAPPROVED_SUPERSESSION");
  assert.equal(code(() => createSupersession({ ...base, correctionScope: "summary_count" })), "UNKNOWN_CORRECTION_SCOPE");
  assert.equal(code(() => createSupersession({ ...base, newContent: { ...original.content } })), "EMPTY_CORRECTION");
  // Declared as metadata, actually changes the transport: the computed diff exceeds the scope.
  assert.equal(
    code(() => createSupersession({ ...base, newContent: { ...original.content, metadata: { recipientName: "Client B" }, transport: { kind: "email", target: "other@example.invalid" } } })),
    "CORRECTION_EXCEEDS_SCOPE",
  );
  // A "correction" that changes the outcome is a new decision, not a correction.
  assert.equal(
    code(() => createSupersession({ ...base, correctionScope: "transport_detail", newContent: { ...original.content, outcome: "FAILED" } })),
    "DECISION_CHANGE_NOT_A_CORRECTION",
  );
  // Branch: a second correction against a version that already has a successor.
  const { artefact } = createSupersession(base);
  assert.equal(code(() => createSupersession({ ...base, artefacts: [original, artefact] })), "SUPERSESSION_BRANCH");
});

test("RFC-035: dependents on a superseded version are reported, never silently re-pointed", () => {
  const original = receipt();
  const { artefact } = correct([original], original, "Client B", T1);
  const report = reportDependentsOnSuperseded([original, artefact], [
    { dependentId: "attestation_1", artefactId: original.artefactId, artefactHash: original.contentHash },
    { dependentId: "attestation_2", artefactId: artefact.artefactId, artefactHash: artefact.contentHash },
  ]);
  assert.deepEqual(report[0]!, { dependentId: "attestation_1", artefactId: original.artefactId, status: "references_superseded", currentHeadId: artefact.artefactId });
  assert.equal(report[1]!.status, "current");
});

// ---------------------------------------------------------------- RFC-046

const FLOOR = { minMatters: 10, minContributors: 3 };
const COUNTS = { matters: 12, editorialOperations: 30, editDeltas: 9, lowConfidencePaths: 0, blockedExports: 1 };

function cell(overrides: Partial<LearningCell> = {}): LearningCell {
  return {
    signalType: "planner_overreach_pattern",
    matterCount: 12,
    contributorCount: 4,
    sourceCounts: COUNTS,
    bandDistributions: { readiness: { ready: 7, not_ready: 5 } },
    ...overrides,
  };
}

function report(cells: LearningCell[]) {
  return buildLearningReport({ tenantId: "tenant_1", periodStart: "2026-10-01", periodEnd: "2026-12-31", cohortFloor: FLOOR, cells, generatedAt: T3 });
}

test("RFC-046: below-floor cells are suppressed by type only, with no partial counts leaked", () => {
  const r = report([cell(), cell({ signalType: "correction_cluster", matterCount: 4 })]);
  assert.equal(r.signals.length, 1);
  assert.equal(r.signals[0]!.signalType, "planner_overreach_pattern");
  assert.deepEqual(r.suppressedCells, ["correction_cluster"]);
  assert.equal(JSON.stringify(r).includes('"matters":4'), false);
  // Contributor floor: enough matters, too few distinct contributors — still suppressed.
  const r2 = report([cell({ contributorCount: 2 })]);
  assert.equal(r2.signals.length, 0);
  assert.deepEqual(r2.suppressedCells, ["planner_overreach_pattern"]);
  // Exactly at the floor computes.
  const r3 = report([cell({ matterCount: FLOOR.minMatters, contributorCount: FLOOR.minContributors })]);
  assert.equal(r3.signals.length, 1);
  assert.equal(r3.signals[0]!.severity, "watch");
});

test("RFC-046: floors below the series minimum, person keys, and unrecorded gate outcomes are refused", () => {
  assert.equal(
    code(() => buildLearningReport({ tenantId: "tenant_1", periodStart: "2026-10-01", periodEnd: "2026-12-31", cohortFloor: { minMatters: SERIES_MINIMUM_COHORT.minMatters - 1, minContributors: 3 }, cells: [cell()], generatedAt: T3 })),
    "COHORT_FLOOR_BELOW_SERIES_MINIMUM",
  );
  const withPersonKey = { ...cell(), reviewerId: "actor_1" } as unknown as LearningCell;
  assert.equal(code(() => report([withPersonKey])), "PERSON_KEY_FORBIDDEN");
  assert.equal(code(() => report([cell({ signalType: "gate_false_negative", outcomeRecorded: false })])), "GATE_OUTCOME_NOT_RECORDED");
  const recorded = report([cell({ signalType: "gate_false_negative", outcomeRecorded: true })]);
  assert.equal(recorded.signals[0]!.signalType, "gate_false_negative");
});

test("RFC-046: benchmarks are distributions of counts and states — no computed score anywhere", () => {
  const r = report([cell(), cell({ signalType: "correction_cluster", bandDistributions: { readiness: { ready: 3, not_ready: 2 } } })]);
  assert.deepEqual(r.benchmarks.bandDistributions, { readiness: { ready: 10, not_ready: 7 } });
  const serialized = JSON.stringify(r).toLowerCase();
  assert.equal(serialized.includes("score"), false);
  assert.equal(serialized.includes("index"), false);
  // Determinism: identical inputs yield an identical report (apart from the generated id).
  const again = report([cell(), cell({ signalType: "correction_cluster", bandDistributions: { readiness: { ready: 3, not_ready: 2 } } })]);
  assert.deepEqual({ ...again, reportId: r.reportId }, r);
});

// ---------------------------------------------------------------- RFC-057

const V1 = "sha256:" + "1".repeat(64);
const V2 = "sha256:" + "2".repeat(64);
const SIGNALS = [{ signalId: "signal_1", createdAt: T0 }];

function propose(registry: ReturnType<typeof createMemoryArtefactRegistry>, overrides: Record<string, unknown> = {}): InstitutionalMemoryDelta {
  return proposeMemoryDelta({
    tenantId: "tenant_1",
    registry,
    artefactId: "artefact_tpl",
    artefactKind: "template",
    afterHash: V2,
    deltaType: "template_improvement",
    evidenceSignalIds: ["signal_1"],
    knownSignals: SIGNALS,
    evidenceMatterCount: 12,
    evidenceStatement: "Corrections concentrated on the notice template across twelve matters.",
    expectedEffect: { measure: "correction_cluster count for the notice template", direction: "decrease", reviewAfterMatters: 50 },
    proposedByActorId: "actor_owner",
    proposedAt: T1,
    priorDeltas: [],
    ...overrides,
  });
}

test("RFC-057: the governed lifecycle moves the current-version pointer and rollback restores it", () => {
  const registry = createMemoryArtefactRegistry();
  registerMemoryArtefact(registry, "artefact_tpl", V1);
  pinMatterMemoryVersion(registry, "matter_in_flight", "artefact_tpl");

  const delta = propose(registry);
  assert.equal(delta.state, "proposed");
  assert.equal(delta.artefact.beforeHash, V1);
  // Self-approval is refused; a separate approver succeeds.
  assert.equal(code(() => approveMemoryDelta(delta, "actor_owner")), "SELF_APPROVAL_REFUSED");
  const approved = approveMemoryDelta(delta, "actor_reviewer");
  // Deployment before approval is impossible to reach: an unapproved delta refuses.
  assert.equal(code(() => deployMemoryDelta(delta, registry, T2)), "DELTA_NOT_APPROVED");
  const deployed = deployMemoryDelta(approved, registry, T2);
  assert.equal(deployed.state, "deployed");
  assert.equal(currentMemoryVersion(registry, "artefact_tpl"), V2);
  // A matter already in flight keeps the version it started under.
  assert.equal(matterMemoryVersion(registry, "matter_in_flight", "artefact_tpl"), V1);
  // A new matter pins the deployed version.
  assert.equal(pinMatterMemoryVersion(registry, "matter_new", "artefact_tpl"), V2);

  const rolledBack = rollbackMemoryDelta(deployed, registry, "The expected reduction did not materialise.");
  assert.equal(rolledBack.state, "rolled_back");
  assert.equal(currentMemoryVersion(registry, "artefact_tpl"), V1);
  // Every version is retained: the artefact's history is fully reconstructable.
  assert.deepEqual(registry.versions["artefact_tpl"], [V1, V2, V1]);
});

test("RFC-057: unresolvable or later evidence, rule-of-decision deltas, and silent resurrection are refused", () => {
  const registry = createMemoryArtefactRegistry();
  registerMemoryArtefact(registry, "artefact_tpl", V1);
  assert.equal(code(() => propose(registry, { evidenceSignalIds: ["signal_missing"] })), "EVIDENCE_DOES_NOT_RESOLVE");
  assert.equal(code(() => propose(registry, { knownSignals: [{ signalId: "signal_1", createdAt: T3 }] })), "EVIDENCE_AFTER_PROPOSAL");
  assert.equal(code(() => propose(registry, { deltaType: "policy_update" })), "RULE_OF_DECISION_OUT_OF_SCOPE");

  const deployed = deployMemoryDelta(approveMemoryDelta(propose(registry), "actor_reviewer"), registry, T2);
  const rolledBack = rollbackMemoryDelta(deployed, registry, "Regression appeared.");
  // Re-proposing the same rolled-back change without citing the rollback is refused…
  assert.equal(code(() => propose(registry, { priorDeltas: [rolledBack] })), "REPROPOSAL_MUST_CITE_ROLLBACK");
  // …and succeeds when the rollback is cited.
  const reproposed = propose(registry, { priorDeltas: [rolledBack], citesRollbackOfDeltaId: rolledBack.deltaId });
  assert.equal(reproposed.citesRollbackOfDeltaId, rolledBack.deltaId);
  // Rejection is a recorded terminal branch that never moves the pointer.
  const rejected = rejectMemoryDelta(reproposed);
  assert.equal(rejected.state, "rejected");
  assert.equal(currentMemoryVersion(registry, "artefact_tpl"), V1);
});
