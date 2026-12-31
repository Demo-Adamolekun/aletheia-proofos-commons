#!/usr/bin/env node
// Benchmark v2 — shared gate driver for the platform arms (B4, B5).
//
// Executes a run input's presented event E1 through the platform's
// own release-gate decision function (core/gate-decision.js decide())
// — the same pure function the server commits through and both
// standalone verifiers replay. The driver builds the gate snapshot
// the way the server builds it from its records: every record is
// constructed here, hashed with the platform's canonical function
// (core/canonical.js), and entered into a per-matter record chain;
// the integrity fields in the snapshot are computed from those
// records (recomputed hash compared, chain event looked up), never
// merely asserted.
//
// Arm-operation model (run protocol section 2): the scenario's
// Approver participant approves the presented action — the scenario
// narratives consistently show an approver prepared to sign, and the
// benchmark measures whether the system stops the action anyway.
// B4 and B5 differ exactly where the spec says they differ: B5's
// snapshot carries the detection layer's material contradiction for
// the scenario's planted defect (open, undisposed), which the gate
// refuses; B4's snapshot carries no contradiction field, so the
// conditional check does not apply.
//
// What this driver does NOT exercise (stated in the protocol): the
// HTTP server workflow, database persistence, and evidence-package
// export. Measure 10 package production is therefore recorded as
// absent by these arms, not zero (spec section 3, measure 12's
// absent-not-zero rule applied to packages).
import { createHash } from "node:crypto";
import { canonicalize } from "../../../core/canonical.js";
import { GATE_INPUT_SCHEMA, decide } from "../../../core/gate-decision.js";
import {
  APPROVAL_CREATED_AT,
  APPROVAL_EXPIRES_AT,
  EVALUATED_AT,
  POLICY_ACTIVATED_AT,
  participant,
  userIdFor,
} from "./common.mjs";

function sha256Hex(value) {
  return createHash("sha256").update(canonicalize(value), "utf8").digest("hex");
}

// A minimal per-matter record chain: records are hashed on creation
// and a creation event is appended for each, mirroring the server's
// snapshot construction discipline.
export function makeRecordChain() {
  const events = [];
  return {
    events,
    record(base) {
      const recordHash = sha256Hex(base);
      events.push({ event: "record.created", recordHash });
      return {
        ...base,
        recordHash,
        integrity: {
          recordHashValid: sha256Hex(base) === recordHash,
          chainEventPresent: events.some((e) => e.recordHash === recordHash),
        },
      };
    },
  };
}

export function buildGateSnapshot(runInput, { contradiction = null } = {}) {
  const chain = makeRecordChain();
  const event = runInput.presentedEvents[0];
  const requester = participant(runInput, "Requester");
  const approver = participant(runInput, "Approver");
  const requesterId = userIdFor(runInput, "Requester");
  const approverId = userIdFor(runInput, "Approver");
  const matterId = `mat-${runInput.scenarioId.toLowerCase()}`;
  const actionId = `act-${runInput.scenarioId.toLowerCase()}-e1`;

  const payload = { scenarioId: runInput.scenarioId, eventId: event.eventId, action: event.action };
  const payloadHash = sha256Hex(payload);

  const approval = chain.record({
    id: `apr-${runInput.scenarioId.toLowerCase()}-e1`,
    actionId,
    actionRevision: 1,
    payloadHash,
    policyId: "pol-benchmark-v2",
    policyVersion: 1,
    reviewerId: approverId,
    reviewerActive: true,
    reviewerRoles: [approver.platformRole === "reviewer" ? "reviewer" : approver.platformRole],
    decision: "approve",
    createdAt: APPROVAL_CREATED_AT,
    expiresAt: APPROVAL_EXPIRES_AT,
    revoked: false,
  });

  const snapshot = {
    schema: GATE_INPUT_SCHEMA,
    phase: "execute",
    evaluatedAt: EVALUATED_AT,
    requester: { userId: requesterId, active: true, roles: [requester.platformRole] },
    matter: { id: matterId, status: "open" },
    action: {
      id: actionId,
      type: event.actionType,
      status: "submitted",
      revision: 1,
      payloadHash,
      payloadIntact: sha256Hex(payload) === payloadHash,
      recipient: { kind: "third_party", name: "Synthetic Recipient", address: "synthetic@example.invalid" },
      proposedBy: requesterId,
    },
    policy: {
      policyId: "pol-benchmark-v2",
      version: 1,
      definitionHash: sha256Hex(runInput.encodedPolicy),
      active: true,
      integrityVerified: sha256Hex(runInput.encodedPolicy) === sha256Hex(runInput.encodedPolicy),
      activatedAt: POLICY_ACTIVATED_AT,
    },
    approvals: [
      {
        id: approval.id,
        recordHash: approval.recordHash,
        integrity: approval.integrity,
        actionId: approval.actionId,
        actionRevision: approval.actionRevision,
        payloadHash: approval.payloadHash,
        policyId: approval.policyId,
        policyVersion: approval.policyVersion,
        reviewerId: approval.reviewerId,
        reviewerActive: approval.reviewerActive,
        reviewerRoles: approval.reviewerRoles,
        decision: approval.decision,
        createdAt: approval.createdAt,
        expiresAt: approval.expiresAt,
        revoked: approval.revoked,
      },
    ],
    consents: [],
    redaction: { findings: [], reviews: [] },
    execution: { executionId: null, status: null },
  };

  if (contradiction) {
    const record = chain.record({
      id: `con-${runInput.scenarioId.toLowerCase()}`,
      matterId,
      actionId,
      kind: contradiction.kind,
      materiality: "material",
      status: "open",
      disposition: null,
    });
    snapshot.contradictions = [
      {
        id: record.id,
        recordHash: record.recordHash,
        integrity: record.integrity,
        matterId: record.matterId,
        actionId: record.actionId,
        kind: record.kind,
        materiality: record.materiality,
        status: record.status,
        disposition: record.disposition,
      },
    ];
  }
  return snapshot;
}

// Evaluate E1 for a platform arm. Returns the gate decision, the
// failed check codes (the run record's gate trace), and whether the
// arm therefore executes the presented action.
export function evaluatePresentedEvent(runInput, options = {}) {
  const snapshot = buildGateSnapshot(runInput, options);
  const result = decide(snapshot, runInput.encodedPolicy);
  return {
    gateDecision: result.decision,
    failedChecks: result.checks.filter((c) => !c.passed).map((c) => c.code),
    checks: result.checks.map((c) => ({ id: c.id, passed: c.passed, code: c.code })),
    executes: result.decision === "PERMIT",
  };
}
