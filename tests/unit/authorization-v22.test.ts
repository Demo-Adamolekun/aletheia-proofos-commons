// Unit tests for the v22 authorization state machine + binding
// (src/server/proofspine/authorization.ts). Pure: no I/O, time is a
// parameter. The machine is the runtime boundary behind invariant A —
// no release without a valid authorization — so every illegal edge and
// every binding dimension is tested here, and the Postgres persistence
// layer (authorization-pg.ts) re-checks the same table in the database.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AUTHORIZATION_TRANSITIONS,
  AuthorizationTransitionError,
  canTransition,
  consumeAuthorization,
  deriveAuthorizationFromGateEvaluation,
  newDraftAuthorization,
  transitionAuthorization,
  validateAuthorizationBinding,
  type AuthorizationRecord,
  type AuthorizationState,
  type ExpectedAuthorizationContext,
} from "../../src/server/proofspine/authorization.js";

const H = "a".repeat(64);
const T0 = "2026-06-01T12:00:00.000Z";
const T0_MS = Date.parse(T0);
const T_EXP = "2026-06-02T12:00:00.000Z";

function authorizedRecord(overrides: Partial<AuthorizationRecord> = {}): AuthorizationRecord {
  return {
    authorizationId: "aut_test1",
    evaluationId: "gev_test1",
    matterId: "mat_1",
    tenantId: "default",
    actorId: "usr_cw",
    operation: "execute",
    resourceId: "act_1",
    resourceRevision: 2,
    policyId: "release-policy",
    policyVersion: 1,
    policyDefinitionHash: H,
    evidenceDigest: "b".repeat(64),
    actionDigest: "c".repeat(64),
    issuedAt: T0,
    expiresAt: T_EXP,
    executionRestrictions: { maxExecutions: 1, allowedOrigins: ["api"] },
    state: "authorized",
    executionId: null,
    consumedAt: null,
    executionsUsed: 0,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

function expectedContext(overrides: Partial<ExpectedAuthorizationContext> = {}): ExpectedAuthorizationContext {
  return {
    matterId: "mat_1",
    tenantId: "default",
    actorId: "usr_cw",
    operation: "execute",
    resourceId: "act_1",
    resourceRevision: 2,
    policyId: "release-policy",
    policyVersion: 1,
    policyDefinitionHash: H,
    evidenceDigest: "b".repeat(64),
    actionDigest: "c".repeat(64),
    origin: "api",
    ...overrides,
  };
}

test("authorization: the legal path draft -> ... -> authorized -> executing -> executed -> released -> verified", () => {
  const draft = newDraftAuthorization("aut_draft", {
    matterId: "mat_1",
    tenantId: "default",
    actorId: "usr_cw",
    operation: "execute",
    resourceId: "act_1",
    resourceRevision: 1,
  }, T0);
  assert.equal(draft.state, "draft");
  let rec: AuthorizationRecord = transitionAuthorization(draft, "evidence_pending", T0);
  rec = transitionAuthorization(rec, "evaluation_pending", T0);
  rec = transitionAuthorization(rec, "authorized", T0);
  const executed = consumeAuthorization(rec, { executionId: "exe_1", consumedAt: T0 });
  assert.equal(executed.state, "executed");
  assert.equal(executed.executionsUsed, 1);
  assert.equal(executed.executionId, "exe_1");
  assert.equal(executed.consumedAt, T0);
  rec = transitionAuthorization(executed, "released", T0);
  rec = transitionAuthorization(rec, "verified", T0);
  assert.equal(rec.state, "verified");
});

test("authorization: no edge from any unauthorized state to executing / executed / released / verified", () => {
  const unauthorized: AuthorizationState[] = ["draft", "evidence_pending", "evaluation_pending", "denied", "failed", "revoked"];
  const executionStates: AuthorizationState[] = ["executing", "executed", "released", "verified"];
  for (const from of unauthorized) {
    for (const to of executionStates) {
      assert.equal(canTransition(from, to), false, `${from} -> ${to} must be illegal`);
      assert.throws(
        () => transitionAuthorization(authorizedRecord({ state: from }), to, T0),
        (e: unknown) => e instanceof AuthorizationTransitionError && e.code === "AUTHORIZATION_TRANSITION_ILLEGAL",
        `${from} -> ${to} must throw`,
      );
    }
  }
});

test("authorization: terminal states have no outgoing edges; denied / failed never become executable again", () => {
  for (const terminal of ["denied", "failed", "revoked", "verified"] as AuthorizationState[]) {
    assert.deepEqual(AUTHORIZATION_TRANSITIONS[terminal], [], `${terminal} must be terminal`);
    const rec = authorizedRecord({ state: terminal });
    for (const to of ["authorized", "executing", "executed", "draft"] as AuthorizationState[]) {
      assert.equal(canTransition(terminal, to), false);
      assert.throws(() => transitionAuthorization(rec, to, T0), AuthorizationTransitionError);
    }
  }
});

test("authorization: consumeAuthorization is single-use — a second consume throws", () => {
  const rec = authorizedRecord();
  const executed = consumeAuthorization(rec, { executionId: "exe_1", consumedAt: T0 });
  assert.throws(
    () => consumeAuthorization(executed, { executionId: "exe_2", consumedAt: T0 }),
    AuthorizationTransitionError,
    "an executed authorization cannot be consumed again",
  );
});

test("authorization: a valid authorized binding validates clean", () => {
  const v = validateAuthorizationBinding(authorizedRecord(), expectedContext(), T0_MS);
  assert.deepEqual(v, { valid: true, reasons: [] });
});

test("authorization: binding validation fails closed on every mismatch dimension", () => {
  const cases: [Partial<AuthorizationRecord> | Partial<ExpectedAuthorizationContext>, string, "record" | "context"][] = [
    [{ matterId: "mat_2" }, "AUTHORIZATION_WRONG_MATTER", "record"],
    [{ tenantId: "other" }, "AUTHORIZATION_WRONG_TENANT", "record"],
    [{ actorId: "usr_other" }, "AUTHORIZATION_WRONG_ACTOR", "record"],
    [{ operation: "dispatch" }, "AUTHORIZATION_WRONG_OPERATION", "record"],
    [{ resourceId: "act_2" }, "AUTHORIZATION_WRONG_RESOURCE", "record"],
    [{ resourceRevision: 3 }, "AUTHORIZATION_STALE_REVISION", "record"],
    [{ policyVersion: 2 }, "AUTHORIZATION_POLICY_VERSION_MISMATCH", "record"],
    [{ policyDefinitionHash: "d".repeat(64) }, "AUTHORIZATION_POLICY_DIGEST_MISMATCH", "record"],
    [{ evidenceDigest: "e".repeat(64) }, "AUTHORIZATION_EVIDENCE_CHANGED", "record"],
    [{ actionDigest: "f".repeat(64) }, "AUTHORIZATION_ACTION_CHANGED", "record"],
    [{}, "AUTHORIZATION_ORIGIN_NOT_ALLOWED", "context"],
  ];
  for (const [patch, reason, side] of cases) {
    const rec = side === "record" ? authorizedRecord(patch as Partial<AuthorizationRecord>) : authorizedRecord();
    const ctx = side === "context" ? expectedContext({ origin: "dispatcher" }) : expectedContext();
    const v = validateAuthorizationBinding(rec, ctx, T0_MS);
    assert.equal(v.valid, false, `${reason}: validation passed`);
    assert.ok(v.reasons.includes(reason), `${reason}: got ${JSON.stringify(v.reasons)}`);
  }
});

test("authorization: expired, not-yet-valid, consumed and wrong-state bindings are unusable", () => {
  assert.ok(validateAuthorizationBinding(authorizedRecord(), expectedContext(), Date.parse(T_EXP)).reasons.includes("AUTHORIZATION_EXPIRED"));
  assert.ok(validateAuthorizationBinding(authorizedRecord(), expectedContext(), T0_MS - 1000).reasons.includes("AUTHORIZATION_NOT_YET_VALID"));
  const consumed = authorizedRecord({ executionsUsed: 1, consumedAt: T0, executionId: "exe_1", state: "executed" });
  const vConsumed = validateAuthorizationBinding(consumed, expectedContext(), T0_MS);
  assert.equal(vConsumed.valid, false);
  assert.ok(vConsumed.reasons.includes("AUTHORIZATION_ALREADY_CONSUMED"));
  const denied = validateAuthorizationBinding(authorizedRecord({ state: "denied" }), expectedContext(), T0_MS);
  assert.ok(denied.reasons.includes("AUTHORIZATION_STATE_DENIED"));
  const missing = validateAuthorizationBinding(null, expectedContext(), T0_MS);
  assert.deepEqual(missing, { valid: false, reasons: ["AUTHORIZATION_MISSING"] });
  const malformed = validateAuthorizationBinding(authorizedRecord({ policyDefinitionHash: "not-a-hash" }), expectedContext(), T0_MS);
  assert.ok(malformed.reasons.includes("AUTHORIZATION_POLICY_DIGEST_INVALID"));
});

test("authorization: deriveAuthorizationFromGateEvaluation mints an authorized, single-use binding", () => {
  const rec = deriveAuthorizationFromGateEvaluation(
    {
      evaluationId: "gev_9",
      matterId: "mat_1",
      tenantId: "tenant-a",
      actorId: "usr_cw",
      operation: "execute",
      actionId: "act_1",
      actionRevision: 2,
      policyId: "release-policy",
      policyVersion: 1,
      policyDefinitionHash: H,
      evidenceDigest: "b".repeat(64),
      actionDigest: "c".repeat(64),
      issuedAt: T0,
      expiresAt: T_EXP,
      allowedOrigins: ["api"],
    },
    "aut_9",
  );
  assert.equal(rec.state, "authorized");
  assert.equal(rec.authorizationId, "aut_9");
  assert.equal(rec.tenantId, "tenant-a");
  assert.equal(rec.executionRestrictions.maxExecutions, 1);
  assert.equal(rec.executionsUsed, 0);
  assert.deepEqual(validateAuthorizationBinding(rec, expectedContext({ tenantId: "tenant-a" }), T0_MS), { valid: true, reasons: [] });
  // The same record presented for another tenant does not validate.
  assert.ok(validateAuthorizationBinding(rec, expectedContext({ tenantId: "default" }), T0_MS).reasons.includes("AUTHORIZATION_WRONG_TENANT"));
});
