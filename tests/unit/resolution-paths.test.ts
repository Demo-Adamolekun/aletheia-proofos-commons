// RFC-068 — Resolution Path Set conformance vectors (spec: Tests & conformance).
//
// Contract vectors: a path set citing a snapshot is accepted; a path set
// with no snapshot reference is non-conformant; a path with no smallest
// lawful test is non-conformant; a path claiming irreversibility only by
// silence is non-conformant. Plus the hash vectors: the set's hash
// recomputes over its contents, and any later edit breaks it.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPathSelection,
  buildResolutionPathSet,
  computePathSetHash,
  validatePathSelection,
  validateResolutionPathSet,
  type ResolutionPathDraft,
  type ResolutionPathSetInput,
} from "../../src/server/domain/resolution-paths.js";

const PATH: ResolutionPathDraft = {
  hypothesis: "The category-standard next step fits this matter.",
  smallestLawfulTest: {
    step: "A staff member confirms the category against the file before anything is sent.",
    lawfulBasis: "Internal review by the matter's own staff; no external contact is made.",
    expectedEvidence: "The reviewer's confirmation or correction, recorded on the matter.",
  },
  riskBudget: { scopeOfEffect: "This recommendation only; no external effect.", reversible: true, irreversibilityStatement: null, witnessClass: null },
  predictedEffects: ["The category question is settled before any external step."],
  critique: "The template has not read the documents; the standard step may not fit unusual facts.",
};

function input(overrides: Partial<ResolutionPathSetInput> = {}): ResolutionPathSetInput {
  return {
    pathSetId: "pathset_11111111-1111-4111-8111-111111111111",
    tenantId: null,
    matterId: "matter_22222222-2222-4222-8222-222222222222",
    recommendationId: "rec_33333333-3333-4333-8333-333333333333",
    snapshotRef: "snapshot_44444444-4444-4444-8444-444444444444",
    framing: {
      materialUncertainty: "Whether the category-standard step fits this matter's facts.",
      affectedRefs: ["matter_22222222-2222-4222-8222-222222222222"],
      constraints: ["Consent scope: the advisor was shown the matter summary only."],
    },
    paths: [PATH],
    escalation: { requiredRole: null },
    createdAt: "2026-12-02T00:00:00.000Z",
    ...overrides,
  };
}

test("a conformant path set builds and its hash recomputes", () => {
  const set = buildResolutionPathSet(input());
  assert.equal(set.pathSetHash, computePathSetHash(set));
  assert.deepEqual(validateResolutionPathSet(set), { ok: true, errors: [] });
  assert.equal(set.paths[0]?.pathId.startsWith("path_"), true);
});

test("a path set with no snapshot reference is non-conformant", () => {
  assert.throws(() => buildResolutionPathSet(input({ snapshotRef: "" })), /snapshot/);
  const set = buildResolutionPathSet(input());
  const broken = { ...set, snapshotRef: "" };
  assert.equal(validateResolutionPathSet(broken).ok, false);
});

test("a path with no smallest lawful test is non-conformant", () => {
  const noTest = { ...PATH, smallestLawfulTest: null } as unknown as ResolutionPathDraft;
  assert.throws(() => buildResolutionPathSet(input({ paths: [noTest] })), /smallest lawful test/);
  const noStep = { ...PATH, smallestLawfulTest: { ...PATH.smallestLawfulTest, step: "" } };
  assert.throws(() => buildResolutionPathSet(input({ paths: [noStep] })), /smallest lawful test/);
});

test("irreversibility by silence is a conformance fault", () => {
  const silent = { ...PATH, riskBudget: { scopeOfEffect: "x", witnessClass: null } } as unknown as ResolutionPathDraft;
  assert.throws(() => buildResolutionPathSet(input({ paths: [silent] })), /reversib/);
  const unstated = { ...PATH, riskBudget: { ...PATH.riskBudget, reversible: false, irreversibilityStatement: null } };
  assert.throws(() => buildResolutionPathSet(input({ paths: [unstated] })), /not reversible/);
  const stated = { ...PATH, riskBudget: { ...PATH.riskBudget, reversible: false, irreversibilityStatement: "The letter, once sent, cannot be unsent." } };
  assert.equal(validateResolutionPathSet(buildResolutionPathSet(input({ paths: [stated] }))).ok, true);
});

test("a path set holds one to five paths", () => {
  assert.throws(() => buildResolutionPathSet(input({ paths: [] })), /one to five/);
  assert.throws(() => buildResolutionPathSet(input({ paths: [PATH, PATH, PATH, PATH, PATH, PATH] })), /one to five/);
});

test("editing a built set breaks its hash", () => {
  const set = buildResolutionPathSet(input());
  const tampered = { ...set, paths: [{ ...set.paths[0]!, hypothesis: "A different hypothesis." }] };
  assert.equal(validateResolutionPathSet(tampered).ok, false);
});

test("a selection names a path in the set, or none — never an invented one", () => {
  const set = buildResolutionPathSet(input());
  const sel = buildPathSelection({
    selectionId: "selection_55555555-5555-4555-8555-555555555555",
    tenantId: null,
    matterId: set.matterId,
    pathSet: set,
    selectedPathRef: set.paths[0]!.pathId,
    selectedBy: "user_1",
    rationale: "The test is cheap and settles the category question.",
    createdAt: "2026-12-02T00:05:00.000Z",
  });
  assert.deepEqual(validatePathSelection(sel), { ok: true, errors: [] });
  const none = buildPathSelection({
    selectionId: "selection_66666666-6666-4666-8666-666666666666",
    tenantId: null,
    matterId: set.matterId,
    pathSet: set,
    selectedPathRef: null,
    selectedBy: "user_1",
    rationale: "None of these; I will record my own path.",
    createdAt: "2026-12-02T00:06:00.000Z",
  });
  assert.equal(validatePathSelection(none).ok, true);
  assert.throws(
    () =>
      buildPathSelection({
        selectionId: "selection_77777777-7777-4777-8777-777777777777",
        tenantId: null,
        matterId: set.matterId,
        pathSet: set,
        selectedPathRef: "path_invented",
        selectedBy: "user_1",
        rationale: "x",
        createdAt: "2026-12-02T00:07:00.000Z",
      }),
    /not a path in the set/,
  );
});
