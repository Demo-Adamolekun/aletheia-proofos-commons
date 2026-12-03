// RFC-072 — Grounding check conformance vectors (spec: Tests & conformance).
//
// Binding vectors: bound inside the snapshot; outside the snapshot
// (missing / outside_snapshot); unresolvable (missing / unresolvable_ref);
// the unsupported marker (missing / unsupported — an honest pass).
// Contract vectors: a claim with neither a reference nor the marker is a
// contract violation, reported distinctly from a missing verdict.
// Anti-heuristic vector: a claim whose text contains an anchor phrase
// verbatim but carries no reference must NOT be bound — resemblance is
// never upgraded to binding; the rejected substring heuristic stays rejected.
// Map vectors: the hash recomputes; an aggregate groundedness field is
// non-conformant by construction — the field does not exist.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGroundingMap, computeMapHash, runGroundingCheck, validateGroundingMap } from "../../src/server/domain/grounding.js";
import type { AdvisorClaim } from "../../src/server/advisor/types.js";
import type { RetrievalSnapshot } from "../../src/server/domain/retrieval-snapshots.js";

const SNAPSHOT = {
  schema: "aletheia.retrieval-snapshot/v1",
  type: "retrieval_snapshot",
  id: "snapshot_1",
  snapshotId: "snapshot_1",
  tenantId: null,
  matterId: "matter_1",
  recommendationId: "rec_1",
  advisorKind: "template",
  provenanceRef: "template:test@1",
  includedSources: [
    { ref: "matter_1", contentHash: "a".repeat(64), anchorRanges: [] },
    { ref: "doc_9", contentHash: "b".repeat(64), anchorRanges: ["anchor_1", "anchor_2"] },
  ],
  excludedSources: [{ ref: "rec_old", reason: "out_of_scope", reasonRef: "advisor-contract-v1-scope" }],
  dedupGroups: [],
  snapshotHash: "c".repeat(64),
  createdAt: "2026-12-02T00:00:00.000Z",
} as unknown as RetrievalSnapshot;

const claim = (overrides: Partial<AdvisorClaim>): AdvisorClaim => ({ statement: "A material claim.", sourceRefs: [], marker: "unsupported", ...overrides });

test("a claim bound to a source inside the snapshot is bound", () => {
  const [r] = runGroundingCheck([claim({ sourceRefs: ["doc_9"], marker: null })], SNAPSHOT, { matterReference: "M-1" });
  assert.equal(r?.verdict, "bound");
  assert.equal(r?.failure, null);
});

test("a claim bound at anchor granularity resolves the recorded range", () => {
  const [ok] = runGroundingCheck([claim({ sourceRefs: ["doc_9#anchor_2"], marker: null })], SNAPSHOT, { matterReference: "M-1" });
  assert.equal(ok?.verdict, "bound");
  const [bad] = runGroundingCheck([claim({ sourceRefs: ["doc_9#anchor_9"], marker: null })], SNAPSHOT, { matterReference: "M-1" });
  assert.equal(bad?.verdict, "missing");
  assert.equal(bad?.failure, "unresolvable_ref");
});

test("a claim bound to a source the advisor was never shown is missing / outside_snapshot", () => {
  const [r] = runGroundingCheck([claim({ sourceRefs: ["rec_old"], marker: null })], SNAPSHOT, { matterReference: "M-1" });
  assert.equal(r?.verdict, "missing");
  assert.equal(r?.failure, "outside_snapshot");
});

test("a claim with an unresolvable reference is missing / unresolvable_ref", () => {
  const [r] = runGroundingCheck([claim({ sourceRefs: ["rec_nope"], marker: null })], SNAPSHOT, { matterReference: "M-1" });
  assert.equal(r?.verdict, "missing");
  assert.equal(r?.failure, "unresolvable_ref");
});

test("the unsupported marker is missing / unsupported — an honest pass, not an error", () => {
  const [r] = runGroundingCheck([claim({})], SNAPSHOT, { matterReference: "M-1" });
  assert.equal(r?.verdict, "missing");
  assert.equal(r?.failure, "unsupported");
});

test("the matter reference names the included matter source (the identifier the advisor is given)", () => {
  const [r] = runGroundingCheck([claim({ sourceRefs: ["M-1"], marker: null })], SNAPSHOT, { matterReference: "M-1" });
  assert.equal(r?.verdict, "bound");
});

test("a claim with neither a reference nor the marker is a contract violation, not a verdict", () => {
  assert.throws(() => runGroundingCheck([claim({ sourceRefs: [], marker: null })], SNAPSHOT, { matterReference: "M-1" }), /contract violation/);
});

test("anti-heuristic: verbatim anchor phrase in the text, no reference — never bound", () => {
  const sneaky = claim({ statement: "The letter says anchor_1 and doc_9 verbatim, so this must be grounded.", sourceRefs: [], marker: "unsupported" });
  const [r] = runGroundingCheck([sneaky], SNAPSHOT, { matterReference: "M-1" });
  assert.equal(r?.verdict, "missing");
  assert.equal(r?.failure, "unsupported");
  const sneakyNoMarker = claim({ statement: "The letter says anchor_1 verbatim.", sourceRefs: [], marker: null });
  assert.throws(() => runGroundingCheck([sneakyNoMarker], SNAPSHOT, { matterReference: "M-1" }), /contract violation/);
});

test("the map builds, its hash recomputes, and it stores no aggregate of any kind", () => {
  const results = runGroundingCheck([claim({ sourceRefs: ["doc_9"], marker: null }), claim({})], SNAPSHOT, { matterReference: "M-1" });
  const map = buildGroundingMap({
    mapId: "gmap_1",
    tenantId: null,
    matterId: "matter_1",
    recommendationRef: "rec_1",
    snapshotRef: "snapshot_1",
    results,
    createdAt: "2026-12-02T00:00:00.000Z",
  });
  assert.equal(map.mapHash, computeMapHash(map));
  assert.deepEqual(validateGroundingMap(map), { ok: true, errors: [] });
  for (const key of Object.keys(map)) assert.ok(!/score|percent|grade|rate/i.test(key), `map must not store an aggregate field (${key})`);
  const withAggregate = { ...map, groundednessPercent: 50 } as unknown;
  assert.equal(validateGroundingMap(withAggregate).ok, false, "an aggregate field is non-conformant by construction");
  const tampered = { ...map, claims: map.claims.map((c, i) => (i === 1 ? { ...c, verdict: "bound" as const, failure: null } : c)) };
  assert.equal(validateGroundingMap(tampered).ok, false, "editing a verdict breaks the hash");
});
