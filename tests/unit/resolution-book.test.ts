// Resolution Book record layer (RFC-001, Slice 3 of the
// compliance-engine build) — the pure layer: the open-input
// validation every writer passes through, the state machine every
// operation passes through, RFC-001's dissent rules (append-only,
// answers name an existing entry), and the version seal.
//
// The governing rules under test: a resolution is recorded only in
// its structured form (a decision, a rationale of substance, an
// authority, and at least one cited proof key); every operation is
// an act on an open decision and a terminal state refuses them all
// alike; dissent entries are appended, never replaced; the seal
// changes when any field a version rests on changes, and only then.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ResolutionBookError,
  appendDissentEntry,
  assertResolutionTransition,
  resolutionVersionHash,
  validateOpenInput,
  type ResolutionDissent,
  type ResolutionHashFields,
} from "../../src/server/domain/resolution-book.js";

const baseInput = {
  tenantId: "default",
  resolutionKey: "resolution:txn-101",
  title: "Remediate the single-approval executions",
  decisionStatement: "The two transactions stand; dual sign-off retraining is adopted.",
  rationale: "The practice diverged from the recorded policy; the decision records why it stands.",
  authority: "Compliance Officer, under Financial Regulation 12",
  proofNodeKeys: ["proof:pkt-1"],
  createdBy: "user-1",
  nowIso: "2026-12-15T12:00:00.000Z",
};

function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => error instanceof ResolutionBookError && error.code === code);
}

test("validateOpenInput: the structured form, proof keys deduplicated", () => {
  const validated = validateOpenInput({ ...baseInput, proofNodeKeys: ["proof:pkt-1", "proof:pkt-1", "proof:pkt-2"] });
  assert.deepEqual(validated.proofNodeKeys, ["proof:pkt-1", "proof:pkt-2"]);
  assert.equal(validated.matterId, null);
  assert.equal(validated.contradictionNodeKey, null);
  assert.equal(validated.expectedOutcome, null);
});

test("validateOpenInput: a decision without proof behind it is not recorded", () => {
  expectCode(() => validateOpenInput({ ...baseInput, proofNodeKeys: [] }), "RESOLUTION_PROOF_REQUIRED");
  expectCode(() => validateOpenInput({ ...baseInput, proofNodeKeys: ["not a key"] }), "RESOLUTION_PROOF_INVALID");
});

test("validateOpenInput: the decision, its rationale, and its authority are all required", () => {
  expectCode(() => validateOpenInput({ ...baseInput, decisionStatement: "  " }), "RESOLUTION_DECISION_REQUIRED");
  expectCode(() => validateOpenInput({ ...baseInput, rationale: "ok" }), "RESOLUTION_RATIONALE_REQUIRED");
  expectCode(() => validateOpenInput({ ...baseInput, authority: "" }), "RESOLUTION_AUTHORITY_REQUIRED");
  expectCode(() => validateOpenInput({ ...baseInput, title: "" }), "RESOLUTION_TITLE_REQUIRED");
  expectCode(() => validateOpenInput({ ...baseInput, resolutionKey: "bad key" }), "RESOLUTION_KEY_INVALID");
  expectCode(() => validateOpenInput({ ...baseInput, contradictionNodeKey: "bad key" }), "RESOLUTION_CONTRADICTION_KEY_INVALID");
});

test("assertResolutionTransition: every operation is an act on an open decision", () => {
  for (const action of ["approve", "dissent", "amend", "close", "withdraw"] as const) {
    assert.doesNotThrow(() => assertResolutionTransition("open", action));
    for (const state of ["closed", "closed_with_exceptions", "withdrawn"]) {
      expectCode(() => assertResolutionTransition(state, action), "RESOLUTION_NOT_OPEN");
    }
  }
  expectCode(() => assertResolutionTransition("pending_verification", "close"), "RESOLUTION_STATE_INVALID");
});

test("appendDissentEntry: entries are appended, answers name an existing entry, nothing is replaced", () => {
  const first: ResolutionDissent = { statement: "The transactions should be reversed.", recordedBy: "user-2", role: "Finance Director", recordedAt: "2026-12-15T12:05:00.000Z", answersIndex: null };
  const withFirst = appendDissentEntry([], first);
  assert.deepEqual(withFirst, [first]);
  const answer: ResolutionDissent = { statement: "Reversal would breach settlement finality; the decision stands.", recordedBy: "user-1", role: null, recordedAt: "2026-12-15T12:10:00.000Z", answersIndex: 0 };
  const withAnswer = appendDissentEntry(withFirst, answer);
  assert.equal(withAnswer.length, 2);
  assert.equal(withAnswer[0], first, "the answered entry is carried forward untouched");
  assert.equal(withAnswer[1]?.answersIndex, 0);
  assert.equal(withFirst.length, 1, "the input array is never mutated");
  expectCode(() => appendDissentEntry(withFirst, { ...answer, answersIndex: 1 }), "RESOLUTION_DISSENT_NOT_FOUND");
  expectCode(() => appendDissentEntry([], { ...answer, answersIndex: 0 }), "RESOLUTION_DISSENT_NOT_FOUND");
  expectCode(() => appendDissentEntry(withFirst, { ...answer, answersIndex: -1 }), "RESOLUTION_DISSENT_NOT_FOUND");
});

const hashFields: ResolutionHashFields = {
  tenantId: "default",
  resolutionKey: "resolution:txn-101",
  version: 1,
  lineageParentId: null,
  matterId: "matter:txn-review",
  title: "Remediate the single-approval executions",
  decisionStatement: "The two transactions stand.",
  rationale: "The practice diverged from the recorded policy.",
  authority: "Compliance Officer, under Financial Regulation 12",
  state: "open",
  contradictionNodeKey: "aoca:policy:p:execution:e",
  contradictionVersion: 1,
  contradictionRecordHash: "a".repeat(64),
  proofNodeKeys: ["proof:pkt-1"],
  expectedOutcome: null,
  approvals: [],
  dissents: [],
  operation: { kind: "opened", note: null, decidedBy: "user-1", decidedAt: "2026-12-15T12:00:00.000Z" },
};

test("resolutionVersionHash: deterministic, and sensitive to every field it seals", () => {
  const hash = resolutionVersionHash(hashFields);
  assert.equal(resolutionVersionHash({ ...hashFields }), hash);
  assert.equal(resolutionVersionHash(JSON.parse(JSON.stringify(hashFields)) as ResolutionHashFields), hash, "the seal survives a store round-trip");
  for (const changed of [
    { ...hashFields, title: "A different title" },
    { ...hashFields, state: "closed" },
    { ...hashFields, version: 2 },
    { ...hashFields, contradictionRecordHash: "b".repeat(64) },
    { ...hashFields, dissents: [{ statement: "Dissent.", recordedBy: "user-2", role: null, recordedAt: "2026-12-15T12:05:00.000Z", answersIndex: null }] },
    { ...hashFields, operation: { ...hashFields.operation, kind: "amended" as const } },
  ]) {
    assert.notEqual(resolutionVersionHash(changed), hash);
  }
});
