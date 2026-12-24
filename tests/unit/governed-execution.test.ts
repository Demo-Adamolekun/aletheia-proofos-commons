// Governed Execution order records (directive §9, Slice 6 of the
// compliance-engine build) — the pure layer: intent validation
// (the closed payload field sets per action kind, defaults
// normalization), the intent hash the authorization seals, the
// node content hash dispatch compares against, the state machine,
// and the version seal.
//
// The governing rules under test: an intent names exactly the
// fields its action kind defines — nothing undefined can ride
// along into an authorized action; two spellings of the same
// intent hash identically, and any change to the intent changes
// the hash (what was authorized is bit-for-bit what may execute);
// terminal states admit no operation.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXECUTION_STATES,
  EXECUTION_TERMINAL_STATES,
  ExecutionError,
  assertExecutionTransition,
  executionIntentHash,
  executionVersionHash,
  nodeContentHash,
  outcomeNodeKeys,
  validateIntent,
  type ExecutionHashFields,
} from "../../src/server/domain/governed-execution.js";

function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => error instanceof ExecutionError && error.code === code);
}

const APPLY_PAYLOAD = {
  kind: "control",
  title: "Dual sign-off control — tightened",
  attributes: { tightened: true },
};

test("validateIntent: apply_node_version normalizes defaults into the canonical payload", () => {
  const intent = validateIntent({ actionKind: "apply_node_version", targetKey: "control:dual-signoff", payload: APPLY_PAYLOAD });
  assert.equal(intent.actionKind, "apply_node_version");
  assert.deepEqual(intent.payload, {
    kind: "control",
    title: "Dual sign-off control — tightened",
    summary: null,
    sensitivity: "internal",
    attributes: { tightened: true },
    matterId: null,
    sourceRef: null,
  });
});

test("validateIntent: the payload field set is closed — nothing undefined rides into an authorized action", () => {
  expectCode(
    () => validateIntent({ actionKind: "apply_node_version", targetKey: "control:x", payload: { ...APPLY_PAYLOAD, script: "rm -rf" } }),
    "EXECUTION_PAYLOAD_FIELD_UNKNOWN",
  );
  expectCode(
    () =>
      validateIntent({
        actionKind: "record_execution_outcome",
        targetKey: "execution:txn-1",
        payload: { execution: { title: "Done" }, outcome: { title: "Result", extra: 1 }, proofNodeKeys: ["proof:p"] },
      }),
    "EXECUTION_PAYLOAD_FIELD_UNKNOWN",
  );
  expectCode(() => validateIntent({ actionKind: "send_email", targetKey: "control:x", payload: {} }), "EXECUTION_ACTION_KIND_INVALID");
  expectCode(
    () => validateIntent({ actionKind: "apply_node_version", targetKey: "control:x", payload: { kind: "not-a-kind", title: "T" } }),
    "EXECUTION_PAYLOAD_INVALID",
  );
  expectCode(
    () => validateIntent({ actionKind: "apply_node_version", targetKey: "bad key!", payload: APPLY_PAYLOAD }),
    "EXECUTION_TARGET_KEY_INVALID",
  );
});

test("validateIntent: record_execution_outcome requires proof for its edge and normalizes both node records", () => {
  expectCode(
    () => validateIntent({ actionKind: "record_execution_outcome", targetKey: "execution:txn-1", payload: { execution: { title: "Done" }, outcome: { title: "Result" }, proofNodeKeys: [] } }),
    "EXECUTION_PROOF_REQUIRED",
  );
  const intent = validateIntent({
    actionKind: "record_execution_outcome",
    targetKey: "execution:txn-1",
    payload: { execution: { title: "Reversed externally" }, outcome: { title: "Funds returned" }, proofNodeKeys: ["proof:p", "proof:p"] },
  });
  assert.deepEqual(intent.payload, {
    execution: { title: "Reversed externally", summary: null, sensitivity: "internal", attributes: {} },
    outcome: { title: "Funds returned", summary: null, sensitivity: "internal", attributes: {} },
    proofNodeKeys: ["proof:p"],
  });
  assert.deepEqual(outcomeNodeKeys("execution-order:txn-1"), {
    executionKey: "execution:execution-order:txn-1",
    outcomeKey: "outcome:execution-order:txn-1",
  });
});

test("the intent hash: identical intents hash identically, any change changes the hash", () => {
  const a = validateIntent({ actionKind: "apply_node_version", targetKey: "control:x", payload: APPLY_PAYLOAD });
  const b = validateIntent({
    actionKind: "apply_node_version",
    targetKey: "control:x",
    payload: { kind: "control", title: "Dual sign-off control — tightened", summary: null, sensitivity: "internal", attributes: { tightened: true }, matterId: null, sourceRef: null },
  });
  assert.equal(executionIntentHash(a), executionIntentHash(b), "two spellings of the same intent — defaults spelled out or omitted — seal identically");
  const changed = validateIntent({ actionKind: "apply_node_version", targetKey: "control:x", payload: { ...APPLY_PAYLOAD, title: "A different control" } });
  assert.notEqual(executionIntentHash(a), executionIntentHash(changed));
  const retargeted = validateIntent({ actionKind: "apply_node_version", targetKey: "control:y", payload: APPLY_PAYLOAD });
  assert.notEqual(executionIntentHash(a), executionIntentHash(retargeted), "an action approved for one target never substitutes for another");
});

test("nodeContentHash: the standing-node comparison dispatch relies on", () => {
  const fromPayload = nodeContentHash({ kind: "control", title: "T", summary: null, sensitivity: "internal", attributes: { a: 1 }, matterId: null, sourceRef: null });
  const same = nodeContentHash({ kind: "control", title: "T", summary: null, sensitivity: "internal", attributes: { a: 1 }, matterId: null, sourceRef: null });
  const different = nodeContentHash({ kind: "control", title: "T", summary: null, sensitivity: "internal", attributes: { a: 2 }, matterId: null, sourceRef: null });
  assert.equal(fromPayload, same);
  assert.notEqual(fromPayload, different);
});

test("the state machine: legal edges pass, terminal states admit nothing", () => {
  assert.deepEqual([...EXECUTION_TERMINAL_STATES].sort(), ["executed", "failed", "refused", "withdrawn"]);
  for (const state of EXECUTION_STATES) {
    if (EXECUTION_TERMINAL_STATES.includes(state)) {
      expectCode(() => assertExecutionTransition(state, "authorize"), "EXECUTION_ORDER_TERMINAL");
      expectCode(() => assertExecutionTransition(state, "amend"), "EXECUTION_ORDER_TERMINAL");
      expectCode(() => assertExecutionTransition(state, "withdraw"), "EXECUTION_ORDER_TERMINAL");
    }
  }
  assertExecutionTransition("requested", "authorize");
  assertExecutionTransition("requested", "amend");
  assertExecutionTransition("requested", "withdraw");
  assertExecutionTransition("authorized", "amend");
  assertExecutionTransition("authorized", "withdraw");
  expectCode(() => assertExecutionTransition("authorized", "authorize"), "EXECUTION_NOT_REQUESTED");
  expectCode(() => assertExecutionTransition("bogus", "authorize"), "EXECUTION_STATE_INVALID");
});

test("the version seal is sensitive to the intent, the authorization, and the receipt alike", () => {
  const base: ExecutionHashFields = {
    tenantId: "default",
    orderKey: "execution-order:txn-1",
    version: 2,
    lineageParentId: "exo_parent",
    matterId: "matter:txn-review",
    state: "authorized",
    actionKind: "apply_node_version",
    targetKey: "control:dual-signoff",
    payload: { kind: "control", title: "Tightened", summary: null, sensitivity: "internal", attributes: {}, matterId: null, sourceRef: null },
    intentHash: "intent-hash",
    idempotencyKey: "idem:txn-1",
    resolutionKey: "resolution:txn-1",
    resolutionVersion: 3,
    resolutionRecordHash: "resolution-hash",
    evaluationKey: null,
    evaluationVersion: null,
    evaluationRecordHash: null,
    authorization: { recordedBy: "user-2", role: "reviewer", recordedAt: "2026-12-17T00:00:00.000Z", version: 2, intentHash: "intent-hash" },
    receipt: null,
    refusal: null,
    failure: null,
    operation: { kind: "authorized", note: null, decidedBy: "user-2", decidedAt: "2026-12-17T00:00:00.000Z" },
  };
  const sealed = executionVersionHash(base);
  assert.equal(executionVersionHash({ ...base }), sealed, "the seal is deterministic");
  assert.notEqual(executionVersionHash({ ...base, intentHash: "other-intent" }), sealed);
  assert.notEqual(executionVersionHash({ ...base, authorization: { ...base.authorization!, recordedBy: "user-3" } }), sealed);
  assert.notEqual(
    executionVersionHash({
      ...base,
      state: "executed",
      receipt: { connectorKind: "apply_node_version", confirmation: "confirmed", nodes: [{ nodeKey: "control:dual-signoff", version: 2, recordHash: "node-hash" }], dispatchedBy: "user-1", dispatchedAt: "2026-12-17T01:00:00.000Z" },
    }),
    sealed,
  );
});
