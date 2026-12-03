// RFC-067 — Retrieval Snapshot: hash, exclusion and dedup conformance vectors
// for the pure snapshot builder/validator. The builder records exactly what
// an advisory run was shown; the validator is the conformance check the
// spec's Tests & conformance section names.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildRetrievalSnapshot,
  computeSnapshotHash,
  validateRetrievalSnapshot,
  type RetrievalSnapshot,
} from "../../src/server/domain/retrieval-snapshots.js";

const baseInput = {
  snapshotId: "snapshot_11111111-1111-4111-8111-111111111111",
  tenantId: "tenant_default",
  matterId: "matter_22222222-2222-4222-8222-222222222222",
  recommendationId: "rec_33333333-3333-4333-8333-333333333333",
  advisorKind: "template" as const,
  provenanceRef: "template:template@1.0.0",
  includedSources: [{ ref: "matter_22222222-2222-4222-8222-222222222222", contentHash: "a".repeat(64), anchorRanges: [] as string[] }],
  excludedSources: [
    { ref: "rec_44444444-4444-4444-8444-444444444444", reason: "out_of_scope" as const, reasonRef: "advisor-contract-v1" },
  ],
  dedupGroups: [] as { survivingRef: string; foldedRefs: string[] }[],
  createdAt: "2026-12-02T00:00:00.000Z",
};

test("a built snapshot validates and its hash recomputes", () => {
  const snap = buildRetrievalSnapshot(baseInput);
  assert.equal(snap.snapshotHash, computeSnapshotHash(snap));
  const v = validateRetrievalSnapshot(snap);
  assert.equal(v.ok, true, JSON.stringify(v));
});

test("removing an included entry breaks the hash (non-conformant)", () => {
  const snap = buildRetrievalSnapshot(baseInput);
  const tampered: RetrievalSnapshot = { ...snap, includedSources: [] };
  const v = validateRetrievalSnapshot(tampered);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("hash")), JSON.stringify(v.errors));
});

test("altering an exclusion reason breaks the hash (non-conformant)", () => {
  const snap = buildRetrievalSnapshot(baseInput);
  const tampered: RetrievalSnapshot = {
    ...snap,
    excludedSources: [{ ref: "rec_44444444-4444-4444-8444-444444444444", reason: "stale", reasonRef: "rule_x" }],
  };
  const v = validateRetrievalSnapshot(tampered);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("hash")), JSON.stringify(v.errors));
});

test("an exclusion with no reason is rejected at build time", () => {
  assert.throws(
    () =>
      buildRetrievalSnapshot({
        ...baseInput,
        excludedSources: [{ ref: "rec_x", reason: "" as never, reasonRef: null }],
      }),
    /reason/,
  );
});

test("an exclusion with an unknown reason is rejected at build time", () => {
  assert.throws(
    () =>
      buildRetrievalSnapshot({
        ...baseInput,
        excludedSources: [{ ref: "rec_x", reason: "not_a_reason" as never, reasonRef: null }],
      }),
    /reason/,
  );
});

test("a duplicate_of exclusion must name an item that survives somewhere", () => {
  assert.throws(
    () =>
      buildRetrievalSnapshot({
        ...baseInput,
        excludedSources: [{ ref: "act_1", reason: "duplicate_of", reasonRef: "act_nowhere" }],
      }),
    /duplicate_of/,
  );
  const ok = buildRetrievalSnapshot({
    ...baseInput,
    excludedSources: [{ ref: "act_1", reason: "duplicate_of", reasonRef: "act_2" }],
    dedupGroups: [{ survivingRef: "act_2", foldedRefs: ["act_1"] }],
  });
  assert.equal(validateRetrievalSnapshot(ok).ok, true);
});

test("a stale exclusion must name the staleness rule applied", () => {
  assert.throws(
    () =>
      buildRetrievalSnapshot({
        ...baseInput,
        excludedSources: [{ ref: "rec_old", reason: "stale", reasonRef: null }],
      }),
    /stale/,
  );
});

test("every closed-set reason is accepted when its reference rule is met", () => {
  for (const reason of ["out_of_scope", "superseded", "privilege_excluded", "over_limit"] as const) {
    const snap = buildRetrievalSnapshot({
      ...baseInput,
      excludedSources: [{ ref: `x_${reason}`, reason, reasonRef: reason === "over_limit" ? "limit:25" : "note" }],
    });
    assert.equal(validateRetrievalSnapshot(snap).ok, true, reason);
  }
});

test("a snapshot with a forged hash field fails validation even if the body is untouched", () => {
  const snap = buildRetrievalSnapshot(baseInput);
  const forged: RetrievalSnapshot = { ...snap, snapshotHash: "0".repeat(64) };
  const v = validateRetrievalSnapshot(forged);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("hash")), JSON.stringify(v.errors));
});
