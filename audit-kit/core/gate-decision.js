// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v17 — release gate decision function.
//
// decide(snapshot, policyDefinition) is a PURE function:
//   * no clock reads (time comes from snapshot.evaluatedAt),
//   * no randomness, no I/O, no global state,
//   * identical inputs always produce identical output.
//
// That is what makes a recorded decision replayable. The server builds the snapshot from its own
// database inside the transaction that commits the protected effect (src/server/proofspine/snapshot.ts).
// Nothing in a snapshot comes from the HTTP request body.
//
// The same file is imported by the offline verifier to replay recorded decisions, and
// verifier/python/aletheia_verify.py contains an independent re-implementation that must agree.

import { parseTimestamp } from "./canonical.js";
import { validateRule } from "./policy.js";

export const GATE_INPUT_SCHEMA = "aletheia.gate-input/v1";
export const ENGINE = Object.freeze({ name: "aletheia-release-gate", version: "17.0.0" });

/** Every check, in evaluation order. A PERMIT requires all of them to be present and passed. */
export const CHECK_IDS = Object.freeze([
  "snapshot",
  "policy.active",
  "policy.integrity",
  "policy.rule",
  "matter.state",
  "action.state",
  "requester.authority",
  "approvals",
  "consent",
  "redaction",
  "recipient",
]);

/**
 * Conditional checks, appended after CHECK_IDS in this order when — and only
 * when — the snapshot carries the corresponding field:
 *   "contradictions" when snapshot.contradictions is an array (A1/A3);
 *   "manual.path"    when snapshot.manualPath.selections is an array (A2).
 *   "shadow.review"  when snapshot.shadowReview is present (RFC-016).
 * Snapshots recorded before these proof objects existed carry neither field
 * and must replay exactly as recorded (the v22 tenant check inside
 * requester.authority set the precedent: absent field, legacy behaviour).
 * Both offline verifiers implement this rule identically.
 */
export const OPTIONAL_CHECK_IDS = Object.freeze(["contradictions", "manual.path", "shadow.review"]);

/**
 * @typedef {Object} Integrity
 * @property {boolean} recordHashValid    stored record JSON hashes to the stored record hash
 * @property {boolean} chainEventPresent  the matter's hash chain contains the creation event for this record
 *
 * @typedef {Object} Recipient
 * @property {string} kind
 * @property {string} name
 * @property {string} address
 *
 * @typedef {Object} SnapshotApproval
 * @property {string} id
 * @property {string} recordHash
 * @property {Integrity} integrity
 * @property {string} actionId
 * @property {number} actionRevision
 * @property {string} payloadHash
 * @property {string} policyId
 * @property {number} policyVersion
 * @property {string} reviewerId
 * @property {boolean} reviewerActive
 * @property {string[]} reviewerRoles
 * @property {"approve"|"reject"} decision
 * @property {string} createdAt
 * @property {string} expiresAt
 * @property {boolean} revoked
 *
 * @typedef {Object} SnapshotConsent
 * @property {string} id
 * @property {string} recordHash
 * @property {Integrity} integrity
 * @property {string} matterId
 * @property {string[]} scope
 * @property {Recipient|null} recipient
 * @property {string} grantedAt
 * @property {string|null} expiresAt
 * @property {boolean} revoked
 *
 * @typedef {Object} SnapshotRedactionReview
 * @property {string} id
 * @property {string} recordHash
 * @property {Integrity} integrity
 * @property {string} actionId
 * @property {number} actionRevision
 * @property {string} payloadHash
 * @property {string} reviewerId
 * @property {boolean} reviewerActive
 * @property {string[]} reviewerRoles
 * @property {"cleared"|"changes_required"} decision
 * @property {string[]} acknowledgedFingerprints
 * @property {string} createdAt
 *
 * @typedef {Object} SnapshotContradictionDisposition
 * @property {string} recordHash
 * @property {Integrity} integrity
 * @property {string} decidedBy          user id of the human who disposed the contradiction
 * @property {string} rationale          why the disposition was made (mandatory for overrides)
 * @property {boolean} dissentPreserved  the disposition record carries the contradiction statement verbatim
 *
 * @typedef {Object} SnapshotContradiction
 * @property {string} id
 * @property {string} recordHash
 * @property {Integrity} integrity
 * @property {string} matterId
 * @property {string|null} actionId
 * @property {string} kind
 * @property {"material"|"minor"} materiality
 * @property {"open"|"resolved"|"preserved_as_dissent"|"overridden"} status
 * @property {SnapshotContradictionDisposition|null} disposition
 *
 * @typedef {Object} SnapshotManualPathSelection
 * @property {string} id
 * @property {string} recordHash
 * @property {Integrity} integrity
 * @property {string} matterId
 * @property {string} rationale
 * @property {{kind: string, ref: string}[]} sourceReferences
 *
 * @typedef {Object} GateSnapshot
 * @property {string} schema
 * @property {"execute"|"dispatch"} phase
 * @property {string} evaluatedAt
 * @property {{userId: string, active: boolean, roles: string[], tenantId?: string}} requester
 * @property {{id: string, status: string, tenantId?: string}} matter
 * @property {{id: string, type: string, status: string, revision: number, payloadHash: string, payloadIntact: boolean, recipient: Recipient, proposedBy: string}} action
 * @property {{policyId: string, version: number, definitionHash: string, active: boolean, integrityVerified: boolean, activatedAt: string}} policy
 * @property {SnapshotApproval[]} approvals
 * @property {SnapshotConsent[]} consents
 * @property {{findings: {category: string, fingerprint: string}[], reviews: SnapshotRedactionReview[]}} redaction
 * @property {{executionId: string|null, status: string|null}} execution
 * @property {SnapshotContradiction[]} [contradictions]
 * @property {{selections: SnapshotManualPathSelection[]}} [manualPath]
 * @property {{status: string, pathVersion: number, reviewedVersion: number|null}} [shadowReview]  RFC-016 (v23, optional): the server-built shadow review state for the path version being committed. Absent on pre-v23 snapshots, which replay exactly as recorded; when present, an open escalation or an incomplete review denies, and a clear review must bind to the exact path version.
 *
 * @typedef {Object} Check
 * @property {string} id
 * @property {boolean} passed
 * @property {string} code
 * @property {Record<string, unknown>} detail
 *
 * @typedef {Object} GateDecision
 * @property {"PERMIT"|"DENY"} decision
 * @property {Check[]} checks
 * @property {string[]} reasons
 */

/**
 * @param {readonly string[]} a
 * @param {readonly string[]} b
 */
function intersects(a, b) {
  return a.some((x) => b.includes(x));
}

/**
 * Map a list of per-item statuses to one reason code: one distinct failure → its specific code,
 * several different failures → the generic code.
 * @param {string[]} statuses
 * @param {Record<string, string>} codes
 * @param {string} generic
 */
function singleOrGeneric(statuses, codes, generic) {
  const distinct = [...new Set(statuses)];
  if (distinct.length === 1) {
    const only = /** @type {string} */ (distinct[0]);
    return codes[only] ?? generic;
  }
  return generic;
}

/**
 * Evaluate a protected action. Never throws: any internal error yields DENY.
 * @param {GateSnapshot} snapshot
 * @param {unknown} policyDefinition
 * @returns {GateDecision}
 */
export function decide(snapshot, policyDefinition) {
  try {
    return evaluate(snapshot, policyDefinition);
  } catch {
    // Fail closed. The detail is deliberately constant so independent implementations agree.
    return {
      decision: "DENY",
      checks: [{ id: "engine", passed: false, code: "POLICY_EVALUATION_ERROR", detail: {} }],
      reasons: ["POLICY_EVALUATION_ERROR"],
    };
  }
}

/**
 * @param {GateSnapshot} s
 * @param {unknown} policyDefinition
 * @returns {GateDecision}
 */
function evaluate(s, policyDefinition) {
  /** @type {Check[]} */
  const checks = [];
  /** @param {string} id @param {Record<string, unknown>} [detail] */
  const pass = (id, detail = {}) => checks.push({ id, passed: true, code: "OK", detail });
  /** @param {string} id @param {string} code @param {Record<string, unknown>} [detail] */
  const fail = (id, code, detail = {}) => checks.push({ id, passed: false, code, detail });

  // 1. Snapshot format
  if (s.schema !== GATE_INPUT_SCHEMA || (s.phase !== "execute" && s.phase !== "dispatch")) {
    fail("snapshot", "SNAPSHOT_UNSUPPORTED", {});
    return finish(checks);
  }
  const now = parseTimestamp(s.evaluatedAt, "evaluatedAt");
  pass("snapshot", { phase: s.phase });

  // 2-3. Policy state and integrity (hash of the stored definition, computed by the caller)
  if (s.policy.active === true) pass("policy.active", { policyId: s.policy.policyId, version: s.policy.version });
  else fail("policy.active", "POLICY_NOT_ACTIVE", { policyId: s.policy.policyId, version: s.policy.version });
  if (s.policy.integrityVerified === true) pass("policy.integrity", { definitionHash: s.policy.definitionHash });
  else fail("policy.integrity", "POLICY_INTEGRITY_FAILURE", { definitionHash: s.policy.definitionHash });

  // 4. A rule must exist for this action type (default deny) and must satisfy the hard floors.
  const rules =
    typeof policyDefinition === "object" && policyDefinition !== null
      ? /** @type {Record<string, unknown>} */ (policyDefinition)["actionRules"]
      : undefined;
  const rawRule =
    typeof rules === "object" && rules !== null && Object.prototype.hasOwnProperty.call(rules, s.action.type)
      ? /** @type {Record<string, unknown>} */ (rules)[s.action.type]
      : undefined;
  if (rawRule === undefined) {
    fail("policy.rule", "ACTION_TYPE_NOT_PERMITTED", { actionType: s.action.type });
    return finish(checks);
  }
  const ruleErrors = validateRule(rawRule);
  if (ruleErrors.length > 0) {
    fail("policy.rule", "POLICY_RULE_INVALID", { actionType: s.action.type, errorCount: ruleErrors.length });
    return finish(checks);
  }
  const rule = /** @type {import("./policy.js").ActionRule} */ (rawRule);
  pass("policy.rule", { actionType: s.action.type });

  // 5. Matter must be open
  if (s.matter.status === "open") pass("matter.state", { status: s.matter.status });
  else fail("matter.state", "MATTER_NOT_OPEN", { status: s.matter.status });

  // 6. Action lifecycle state (and duplicate-execution guard). The stored payload must still hash
  //    to the hash every approval and review was bound to.
  if (s.action.payloadIntact !== true) {
    fail("action.state", "ACTION_PAYLOAD_INTEGRITY_FAILURE", { payloadHash: s.action.payloadHash });
  } else if (s.phase === "execute") {
    if (s.execution.executionId !== null) fail("action.state", "ALREADY_EXECUTED", { executionId: s.execution.executionId });
    else if (s.action.status === "submitted") pass("action.state", { status: s.action.status, revision: s.action.revision });
    else if (s.action.status === "draft") fail("action.state", "ACTION_NOT_SUBMITTED", { status: s.action.status });
    else fail("action.state", "ACTION_STATE_INVALID", { status: s.action.status });
  } else if (s.action.status === "executed" && s.execution.executionId !== null && s.execution.status === "pending_dispatch") {
    pass("action.state", { status: s.action.status, executionId: s.execution.executionId });
  } else {
    fail("action.state", "DISPATCH_STATE_INVALID", { status: s.action.status, executionStatus: s.execution.status });
  }

  // 7. The person requesting execution must still be active and hold an executor role.
  //    v22: tenant binding. When the snapshot carries a tenant for both the requester and
  //    the matter and they differ, the requester is not authorized for this matter's tenant
  //    (REQUESTER_TENANT_MISMATCH). When either side is absent (a pre-v22 snapshot) the
  //    check is skipped, so old evaluations replay exactly as recorded.
  if (!s.requester.active) fail("requester.authority", "REQUESTER_INACTIVE", { userId: s.requester.userId });
  else if (!intersects(s.requester.roles, rule.executorRoles)) {
    fail("requester.authority", "REQUESTER_NOT_AUTHORIZED", { userId: s.requester.userId, permittedRoles: rule.executorRoles });
  } else if (
    typeof s.requester.tenantId === "string" &&
    typeof s.matter.tenantId === "string" &&
    s.requester.tenantId !== s.matter.tenantId
  ) {
    fail("requester.authority", "REQUESTER_TENANT_MISMATCH", {
      userId: s.requester.userId,
      requesterTenantId: s.requester.tenantId,
      matterTenantId: s.matter.tenantId,
    });
  } else pass("requester.authority", { userId: s.requester.userId });

  // 8. Human approvals and rejections.
  //    An approval counts only while it is current: same action, revision and content, the policy
  //    version in force (given after that version was last activated, so re-activating an old
  //    version does not revive approvals it once invalidated), not expired, by a reviewer who is
  //    still active, still holds an approver role and did not propose the action.
  //    A rejection blocks until its author withdraws it or the action gets a new revision. It does
  //    not expire and does not lapse when the policy changes or its author loses the role: silently
  //    dropping an objection would fail open.
  //    A decision record that fails its integrity check blocks the release (fail closed).
  const policyActivatedAt = parseTimestamp(s.policy.activatedAt, "policy.activatedAt");
  /** @param {SnapshotApproval} a */
  const decisionStatus = (a) => {
    if (!a.integrity.recordHashValid || !a.integrity.chainEventPresent) return "INTEGRITY_FAILURE";
    if (a.actionId !== s.action.id) return "WRONG_ACTION";
    if (a.revoked) return "REVOKED";
    if (a.actionRevision !== s.action.revision || a.payloadHash !== s.action.payloadHash) return "STALE";
    if (a.decision !== "approve") return "VALID";
    if (a.policyId !== s.policy.policyId || a.policyVersion !== s.policy.version) return "POLICY_VERSION_MISMATCH";
    const createdAt = parseTimestamp(a.createdAt, "approval.createdAt");
    if (createdAt < policyActivatedAt) return "PREDATES_POLICY_ACTIVATION";
    if (now < createdAt) return "NOT_YET_VALID";
    if (now >= parseTimestamp(a.expiresAt, "approval.expiresAt")) return "EXPIRED";
    if (!a.reviewerActive) return "REVIEWER_INACTIVE";
    if (!intersects(a.reviewerRoles, rule.approverRoles)) return "REVIEWER_NOT_AUTHORIZED";
    if (a.reviewerId === s.action.proposedBy) return "SELF_APPROVAL";
    return "VALID";
  };
  const approvalResults = s.approvals.map((a) => ({ id: a.id, reviewerId: a.reviewerId, decision: a.decision, status: decisionStatus(a) }));
  const integrityFailures = approvalResults.filter((r) => r.status === "INTEGRITY_FAILURE");
  const rejections = approvalResults.filter((r) => r.decision !== "approve" && r.status === "VALID");
  const validApprovers = [...new Set(approvalResults.filter((r) => r.decision === "approve" && r.status === "VALID").map((r) => r.reviewerId))];
  const approvalDetail = { required: rule.requiredApprovals, valid: validApprovers.length, approvals: approvalResults };
  if (integrityFailures.length > 0) {
    fail("approvals", "APPROVAL_INTEGRITY_FAILURE", approvalDetail);
  } else if (rejections.length > 0) {
    fail("approvals", "APPROVAL_REJECTED", approvalDetail);
  } else if (validApprovers.length >= rule.requiredApprovals) {
    pass("approvals", approvalDetail);
  } else {
    const invalid = approvalResults.filter((r) => r.decision === "approve" && r.status !== "VALID").map((r) => r.status);
    let code;
    if (invalid.length === 0) code = validApprovers.length === 0 ? "APPROVAL_MISSING" : "INSUFFICIENT_VALID_APPROVALS";
    else if (validApprovers.length > 0) code = "INSUFFICIENT_VALID_APPROVALS";
    else {
      code = singleOrGeneric(
        invalid,
        {
          WRONG_ACTION: "APPROVAL_WRONG_ACTION",
          REVOKED: "APPROVAL_REVOKED",
          STALE: "APPROVAL_STALE",
          POLICY_VERSION_MISMATCH: "APPROVAL_POLICY_VERSION_MISMATCH",
          PREDATES_POLICY_ACTIVATION: "APPROVAL_PREDATES_POLICY_ACTIVATION",
          NOT_YET_VALID: "APPROVAL_NOT_YET_VALID",
          EXPIRED: "APPROVAL_EXPIRED",
          REVIEWER_INACTIVE: "APPROVER_INACTIVE",
          REVIEWER_NOT_AUTHORIZED: "APPROVER_NOT_AUTHORIZED",
          SELF_APPROVAL: "APPROVAL_SELF_APPROVAL",
        },
        "INSUFFICIENT_VALID_APPROVALS",
      );
    }
    fail("approvals", code, approvalDetail);
  }

  // 9. Client consent
  if (!rule.consent.required) {
    pass("consent", { required: false });
  } else {
    /** @param {SnapshotConsent} c */
    const consentStatus = (c) => {
      if (!c.integrity.recordHashValid || !c.integrity.chainEventPresent) return "INTEGRITY_FAILURE";
      if (c.matterId !== s.matter.id) return "WRONG_MATTER";
      if (c.revoked) return "REVOKED";
      if (now < parseTimestamp(c.grantedAt, "consent.grantedAt")) return "NOT_YET_VALID";
      if (c.expiresAt !== null && now >= parseTimestamp(c.expiresAt, "consent.expiresAt")) return "EXPIRED";
      if (!c.scope.includes(s.action.type)) return "SCOPE_MISMATCH";
      if (rule.consent.mustCoverRecipient) {
        const r = c.recipient;
        if (r === null || r.kind !== s.action.recipient.kind || r.address !== s.action.recipient.address) return "RECIPIENT_MISMATCH";
      }
      return "VALID";
    };
    const consentResults = s.consents.map((c) => ({ id: c.id, status: consentStatus(c) }));
    const detail = { required: true, mustCoverRecipient: rule.consent.mustCoverRecipient, consents: consentResults };
    if (consentResults.some((r) => r.status === "VALID")) pass("consent", detail);
    else if (consentResults.length === 0) fail("consent", "CONSENT_MISSING", detail);
    else {
      fail(
        "consent",
        singleOrGeneric(
          consentResults.map((r) => r.status),
          {
            INTEGRITY_FAILURE: "CONSENT_INTEGRITY_FAILURE",
            WRONG_MATTER: "CONSENT_WRONG_MATTER",
            REVOKED: "CONSENT_REVOKED",
            NOT_YET_VALID: "CONSENT_NOT_YET_VALID",
            EXPIRED: "CONSENT_EXPIRED",
            SCOPE_MISMATCH: "CONSENT_SCOPE_MISMATCH",
            RECIPIENT_MISMATCH: "CONSENT_RECIPIENT_MISMATCH",
          },
          "CONSENT_NOT_VALID",
        ),
        detail,
      );
    }
  }

  // 10. Redaction review of the exact payload being released
  if (!rule.redaction.reviewRequired) {
    pass("redaction", { required: false });
  } else {
    const blocking = s.redaction.findings.filter((f) => rule.redaction.blockingCategories.includes(f.category)).map((f) => f.fingerprint);
    const mustAcknowledge = s.redaction.findings.map((f) => f.fingerprint);
    /** @param {SnapshotRedactionReview} r */
    const reviewStatus = (r) => {
      if (!r.integrity.recordHashValid || !r.integrity.chainEventPresent) return "INTEGRITY_FAILURE";
      if (r.actionId !== s.action.id) return "WRONG_ACTION";
      if (r.actionRevision !== s.action.revision || r.payloadHash !== s.action.payloadHash) return "STALE";
      if (!r.reviewerActive) return "REVIEWER_INACTIVE";
      if (!intersects(r.reviewerRoles, rule.redaction.reviewerRoles)) return "REVIEWER_NOT_AUTHORIZED";
      if (r.reviewerId === s.action.proposedBy) return "SELF_REVIEW";
      if (r.decision !== "cleared") return "CHANGES_REQUIRED";
      if (mustAcknowledge.some((fp) => !r.acknowledgedFingerprints.includes(fp))) return "FINDINGS_UNACKNOWLEDGED";
      return "VALID";
    };
    const reviewResults = s.redaction.reviews.map((r) => ({ id: r.id, reviewerId: r.reviewerId, status: reviewStatus(r) }));
    const detail = {
      required: true,
      findings: s.redaction.findings.length,
      blocking,
      reviews: reviewResults,
    };
    if (blocking.length > 0) fail("redaction", "REDACTION_BLOCKING_FINDINGS", detail);
    else if (reviewResults.some((r) => r.status === "CHANGES_REQUIRED")) fail("redaction", "REDACTION_CHANGES_REQUIRED", detail);
    else if (reviewResults.some((r) => r.status === "VALID")) pass("redaction", detail);
    else if (reviewResults.length === 0) fail("redaction", "REDACTION_REVIEW_MISSING", detail);
    else {
      fail(
        "redaction",
        singleOrGeneric(
          reviewResults.map((r) => r.status),
          {
            INTEGRITY_FAILURE: "REDACTION_REVIEW_INTEGRITY_FAILURE",
            WRONG_ACTION: "REDACTION_REVIEW_WRONG_ACTION",
            STALE: "REDACTION_REVIEW_STALE",
            REVIEWER_INACTIVE: "REDACTION_REVIEWER_INACTIVE",
            REVIEWER_NOT_AUTHORIZED: "REDACTION_REVIEWER_NOT_AUTHORIZED",
            SELF_REVIEW: "REDACTION_SELF_REVIEW",
            FINDINGS_UNACKNOWLEDGED: "REDACTION_FINDINGS_UNACKNOWLEDGED",
          },
          "REDACTION_REVIEW_NOT_VALID",
        ),
        detail,
      );
    }
  }

  // 11. Recipient class permitted for this action type
  if (rule.allowedRecipientKinds.includes(s.action.recipient.kind)) pass("recipient", { kind: s.action.recipient.kind });
  else fail("recipient", "RECIPIENT_NOT_PERMITTED", { kind: s.action.recipient.kind, permittedKinds: rule.allowedRecipientKinds });

  // 12. Contradiction records (A1/A3) — conditional: only when the snapshot carries the field,
  //     so evaluations recorded before contradiction records existed replay exactly as recorded.
  //     A material contradiction blocks release until it is disposed: resolved, preserved as
  //     dissent, or overridden through an attributable human record that names who accepted the
  //     risk, states why, and preserves the dissent verbatim (canon §14; silence is not a
  //     disposition). A record that fails its integrity check blocks regardless of materiality,
  //     exactly as with approvals. Minor contradictions are recorded in the detail but never block.
  if (Array.isArray(s.contradictions)) {
    /** @param {SnapshotContradiction} c */
    const contradictionStatus = (c) => {
      if (!c.integrity || !c.integrity.recordHashValid || !c.integrity.chainEventPresent) return "INTEGRITY_FAILURE";
      if (c.matterId !== s.matter.id) return "WRONG_MATTER";
      if (c.status === "open") return "OPEN";
      const d = c.disposition;
      if (!d) return "DISPOSITION_MISSING";
      if (!d.integrity || !d.integrity.recordHashValid || !d.integrity.chainEventPresent) return "INTEGRITY_FAILURE";
      if (c.status === "overridden") {
        if (typeof d.decidedBy !== "string" || d.decidedBy.length === 0) return "OVERRIDE_INCOMPLETE";
        if (typeof d.rationale !== "string" || d.rationale.trim().length < 3) return "OVERRIDE_INCOMPLETE";
        if (d.dissentPreserved !== true) return "OVERRIDE_INCOMPLETE";
      }
      return "DISPOSED";
    };
    const results = s.contradictions.map((c) => ({ id: c.id, kind: c.kind, materiality: c.materiality, status: contradictionStatus(c) }));
    const detail = { contradictions: results };
    const integrityFailures = results.filter((r) => r.status === "INTEGRITY_FAILURE");
    const wrongMatter = results.filter((r) => r.status === "WRONG_MATTER");
    const blocking = results.filter((r) => r.materiality === "material" && r.status !== "DISPOSED" && r.status !== "INTEGRITY_FAILURE" && r.status !== "WRONG_MATTER");
    if (integrityFailures.length > 0) fail("contradictions", "CONTRADICTION_INTEGRITY_FAILURE", detail);
    else if (wrongMatter.length > 0) fail("contradictions", "CONTRADICTION_WRONG_MATTER", detail);
    else if (blocking.length > 0) {
      fail(
        "contradictions",
        singleOrGeneric(
          blocking.map((r) => r.status),
          {
            OPEN: "CONTRADICTION_UNDISPOSED",
            DISPOSITION_MISSING: "CONTRADICTION_DISPOSITION_MISSING",
            OVERRIDE_INCOMPLETE: "CONTRADICTION_OVERRIDE_INCOMPLETE",
          },
          "CONTRADICTION_UNDISPOSED",
        ),
        detail,
      );
    } else pass("contradictions", detail);
  }

  // 13. Manual path selections (A2) — conditional on the field being present, for the same
  //     replay reason. A declared manual path must rest on recorded source references: a
  //     selection record without them fails (canon §26 and Appendix C #16), and a record that
  //     fails its integrity check blocks like any other proof record. No selection recorded
  //     means the ordinary human-first flow, which needs no selection.
  if (s.manualPath && Array.isArray(s.manualPath.selections)) {
    /** @param {SnapshotManualPathSelection} sel */
    const selectionStatus = (sel) => {
      if (!sel.integrity || !sel.integrity.recordHashValid || !sel.integrity.chainEventPresent) return "INTEGRITY_FAILURE";
      if (sel.matterId !== s.matter.id) return "WRONG_MATTER";
      if (!Array.isArray(sel.sourceReferences) || sel.sourceReferences.length === 0) return "NO_SOURCE_REFERENCES";
      if (typeof sel.rationale !== "string" || sel.rationale.trim().length < 3) return "NO_RATIONALE";
      return "VALID";
    };
    const results = s.manualPath.selections.map((sel) => ({ id: sel.id, status: selectionStatus(sel) }));
    const detail = { selections: results };
    const bad = results.filter((r) => r.status !== "VALID");
    if (bad.length === 0) pass("manual.path", detail);
    else {
      fail(
        "manual.path",
        singleOrGeneric(
          bad.map((r) => r.status),
          {
            INTEGRITY_FAILURE: "MANUAL_PATH_INTEGRITY_FAILURE",
            WRONG_MATTER: "MANUAL_PATH_WRONG_MATTER",
            NO_SOURCE_REFERENCES: "MANUAL_PATH_NO_SOURCE_REFERENCES",
            NO_RATIONALE: "MANUAL_PATH_NO_RATIONALE",
          },
          "MANUAL_PATH_NOT_VALID",
        ),
        detail,
      );
    }
  }

  // 14. RFC-016 Pre-Execution Shadow Review (v23, optional field). Enforced only when the
  //     snapshot carries shadowReview state, so pre-v23 snapshots replay exactly as recorded
  //     (the same backwards-compatibility discipline as the v22 tenant binding in check 7).
  //     The gate enforces the block, never a reviewer: an unresolved escalation on the exact
  //     path version denies; so does an incomplete review or a review bound to another version.
  if (s.shadowReview !== undefined && s.shadowReview !== null) {
    const sr = s.shadowReview;
    const detail = { status: sr.status, pathVersion: sr.pathVersion, reviewedVersion: sr.reviewedVersion };
    if (sr.status === "open_escalation") fail("shadow.review", "SHADOW_REVIEW_OPEN_ESCALATION", detail);
    else if (sr.status === "incomplete") fail("shadow.review", "SHADOW_REVIEW_INCOMPLETE", detail);
    else if (sr.status !== "clear") fail("shadow.review", "SHADOW_REVIEW_STATUS_INVALID", detail);
    else if (sr.reviewedVersion !== sr.pathVersion) fail("shadow.review", "SHADOW_REVIEW_VERSION_MISMATCH", detail);
    else pass("shadow.review", detail);
  }

  return finish(checks);
}

/**
 * @param {Check[]} checks
 * @returns {GateDecision}
 */
function finish(checks) {
  const reasons = checks.filter((c) => !c.passed).map((c) => c.code);
  // Complete means: the base checks all present in order, followed by zero or
  // more of the conditional checks in their canonical order (OPTIONAL_CHECK_IDS),
  // each at most once. This keeps legacy 11-check evaluations complete while
  // admitting the proof-object checks when a snapshot carries the fields.
  const baseOk = CHECK_IDS.every((id, i) => checks[i]?.id === id);
  const extra = checks.slice(CHECK_IDS.length).map((c) => c.id);
  const extraCanonical = OPTIONAL_CHECK_IDS.filter((id) => extra.includes(id));
  const complete = baseOk && extra.length === extraCanonical.length && extra.every((id, i) => id === extraCanonical[i]);
  const permit = reasons.length === 0 && complete;
  if (reasons.length === 0 && !complete) reasons.push("INCOMPLETE_EVALUATION");
  return { decision: permit ? "PERMIT" : "DENY", checks, reasons };
}
