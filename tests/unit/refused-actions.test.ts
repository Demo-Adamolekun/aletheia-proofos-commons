// Refused Action Records (RFC-080) — validation and severity mapping.
//
// The validator is the single gate every refusing subsystem writes
// through: a malformed refusal fails identically wherever it originates,
// and the content caps are what keep a refusal record from becoming a
// channel for document bodies. Severity mapping is deterministic: a
// refusal that turns on *who* acted is an authority refusal; the rest
// are policy refusals.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RefusalRecordError,
  severityForGateReasons,
  severityForGrantReason,
  validateRefusalInput,
  type RecordRefusalInput,
} from "../../src/server/domain/refused-actions.js";

const base: RecordRefusalInput = {
  tenantId: "default",
  matterId: "mat_1",
  actorRef: "usr_1",
  actorClass: "human",
  attemptedAction: "release of action act_1 at the execute phase",
  refusingPolicy: "release gate policy release-policy v3",
  reasons: ["APPROVAL_MISSING"],
  severity: "policy",
  sourceRef: "gev_1",
  occurredAt: "2026-12-05T12:00:00.000Z",
};

function expectCode(input: RecordRefusalInput, code: string): void {
  assert.throws(
    () => validateRefusalInput(input),
    (error: unknown) => error instanceof RefusalRecordError && error.code === code,
  );
}

test("positive: a complete refusal validates and normalizes (null matter and source stay null)", () => {
  const out = validateRefusalInput(base);
  assert.equal(out.tenantId, "default");
  assert.deepEqual(out.reasons, ["APPROVAL_MISSING"]);
  const tenantOnly = validateRefusalInput({ ...base, matterId: null, sourceRef: null });
  assert.equal(tenantOnly.matterId, null);
  assert.equal(tenantOnly.sourceRef, null);
});

test("positive: every actor class and severity in the closed sets validates", () => {
  for (const actorClass of ["human", "advisor", "system", "external_reviewer"] as const) {
    assert.equal(validateRefusalInput({ ...base, actorClass }).actorClass, actorClass);
  }
  for (const severity of ["informational", "policy", "authority"] as const) {
    assert.equal(validateRefusalInput({ ...base, severity }).severity, severity);
  }
});

test("negative: an actor class outside the closed set is refused", () => {
  expectCode({ ...base, actorClass: "robot" as RecordRefusalInput["actorClass"] }, "REFUSAL_ACTOR_CLASS_INVALID");
});

test("negative: a severity outside the closed set is refused", () => {
  expectCode({ ...base, severity: "critical" as RecordRefusalInput["severity"] }, "REFUSAL_SEVERITY_INVALID");
});

test("negative: a refusal with no reasons is refused — a refusal without a reason proves nothing", () => {
  expectCode({ ...base, reasons: [] }, "REFUSAL_REASONS_REQUIRED");
});

test("negative: blank identifiers are refused", () => {
  expectCode({ ...base, actorRef: "  " }, "REFUSAL_ACTOR_REQUIRED");
  expectCode({ ...base, attemptedAction: "" }, "REFUSAL_ACTION_REQUIRED");
  expectCode({ ...base, refusingPolicy: "" }, "REFUSAL_POLICY_REQUIRED");
  expectCode({ ...base, tenantId: "" }, "REFUSAL_TENANT_REQUIRED");
});

test("boundary: a reason at the cap validates; one character over is refused (content discipline)", () => {
  assert.equal(validateRefusalInput({ ...base, reasons: ["R".repeat(200)] }).reasons[0]!.length, 200);
  expectCode({ ...base, reasons: ["R".repeat(201)] }, "REFUSAL_REASON_INVALID");
  expectCode({ ...base, attemptedAction: "A".repeat(501) }, "REFUSAL_ACTION_REQUIRED");
});

test("boundary: the reasons-count cap is enforced", () => {
  assert.equal(validateRefusalInput({ ...base, reasons: Array.from({ length: 50 }, () => "X") }).reasons.length, 50);
  expectCode({ ...base, reasons: Array.from({ length: 51 }, () => "X") }, "REFUSAL_REASONS_TOO_MANY");
});

test("negative: an unparseable timestamp is refused", () => {
  expectCode({ ...base, occurredAt: "not a date" }, "REFUSAL_TIME_INVALID");
});

test("severity: gate denials about who acted are authority refusals", () => {
  assert.equal(severityForGateReasons(["APPROVAL_SELF_APPROVAL"]), "authority");
  assert.equal(severityForGateReasons(["APPROVAL_MISSING", "APPROVER_NOT_AUTHORIZED"]), "authority");
  assert.equal(severityForGateReasons(["APPROVAL_REVOKED"]), "authority");
});

test("severity: gate denials about the action's conditions are policy refusals", () => {
  assert.equal(severityForGateReasons(["APPROVAL_MISSING"]), "policy");
  assert.equal(severityForGateReasons(["CONSENT_MISSING", "CONTRADICTION_UNDISPOSED"]), "policy");
  assert.equal(severityForGateReasons([]), "policy");
});

test("severity: a grant exercise by the wrong person is an authority refusal; scope and expiry are policy", () => {
  assert.equal(severityForGrantReason("NOT_THE_NAMED_REVIEWER"), "authority");
  assert.equal(severityForGrantReason("GRANT_EXPIRED"), "policy");
  assert.equal(severityForGrantReason("MATTER_OUT_OF_SCOPE"), "policy");
  assert.equal(severityForGrantReason("SCOPE_EXCEEDS_GRANT"), "policy");
});
