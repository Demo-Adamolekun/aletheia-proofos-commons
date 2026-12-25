// Event-key history + publication unions (live-demo defects N1/N2,
// 2026-12-24). The key service rebuilds its key list from the token at
// every start, so without a persisted public-key history a reprovisioned
// token orphans every event its predecessor signed: the gate authenticates
// the whole system chain (MATTER_EVENT_BAD_SIGNATURE on every evaluation)
// and exported packages fail downstream with UNTRUSTED_OR_UNKNOWN_KEY.
// These tests pin the three seams that repair that:
//   1. unionKeyMetadata — live sources win, history only adds;
//   2. persistEventKeyHistory / readEventKeyHistory — public metadata
//      accumulates, and a merge can only ever RESTRICT a recorded status
//      (a recorded revocation is never overwritten back to active);
//   3. eventKeysForPublication — every publication channel (the served
//      trusted set, the v2 embedded keyset) draws from the union of the
//      store's file event keystore and the Postgres gate's signer + trust
//      set, so a key-service deployment (which binds no file event
//      keystore to the store) still publishes the keys that signed its
//      chains.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  eventKeyHistoryPath,
  eventKeysForPublication,
  mergeKeyMetadataForTrust,
  persistEventKeyHistory,
  readEventKeyHistory,
  unionKeyMetadata,
  type KeyMetadata,
} from "../../src/server/crypto/keystore.js";

function meta(keyId: string, status: KeyMetadata["status"] = "active", validFrom = "2026-01-01T00:00:00.000Z"): KeyMetadata {
  return {
    keyId,
    alg: "Ed25519",
    publicKey: `pub-${keyId}`,
    fingerprint: `fp-${keyId}`,
    status,
    validFrom,
    validUntil: status === "active" ? null : "2026-06-01T00:00:00.000Z",
    revokedAt: status === "revoked" ? "2026-06-01T00:00:00.000Z" : null,
    revocationReason: status === "revoked" ? "test compromise" : null,
  };
}

test("unionKeyMetadata dedupes by keyId, first source wins, null sources skipped", () => {
  const a1 = meta("ed25519:aaa", "active", "2026-01-01T00:00:00.000Z");
  const a2 = meta("ed25519:aaa", "revoked", "2026-02-02T00:00:00.000Z");
  const b = meta("ed25519:bbb");
  const out = unionKeyMetadata([a1], null, undefined, [a2, b]);
  assert.equal(out.length, 2);
  assert.equal(out[0]?.status, "active", "the first (live) source's entry wins over a later recorded one");
  assert.equal(out[0]?.validFrom, "2026-01-01T00:00:00.000Z");
  assert.equal(out[1]?.keyId, "ed25519:bbb");
});

test("event-key history: missing file reads empty; persist round-trips as a trusted-keys document", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-key-history-"));
  try {
    const path = eventKeyHistoryPath(dir);
    assert.deepEqual(readEventKeyHistory(path), []);
    const merged = persistEventKeyHistory(path, [meta("ed25519:aaa"), meta("ed25519:bbb")], "Test Institution", "2026-03-01T00:00:00.000Z");
    assert.deepEqual(merged.map((k) => k.keyId), ["ed25519:aaa", "ed25519:bbb"]);
    assert.ok(existsSync(path));
    const doc = JSON.parse(readFileSync(path, "utf8")) as { format: string; keys: KeyMetadata[] };
    assert.equal(doc.format, "aletheia.trusted-keys/v1");
    assert.deepEqual(readEventKeyHistory(path).map((k) => k.keyId), ["ed25519:aaa", "ed25519:bbb"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("event-key history merge only ever restricts a recorded status", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-key-history-"));
  try {
    const path = eventKeyHistoryPath(dir);
    persistEventKeyHistory(path, [meta("ed25519:aaa", "active", "2026-01-01T00:00:00.000Z")], "T", "2026-01-01T00:00:00.000Z");
    // Same key reported active again (a later service start): the FIRST
    // record stands, so validFrom stays the first-seen time.
    let merged = persistEventKeyHistory(path, [meta("ed25519:aaa", "active", "2026-05-05T00:00:00.000Z")], "T", "2026-05-05T00:00:00.000Z");
    assert.equal(merged[0]?.validFrom, "2026-01-01T00:00:00.000Z");
    // Retired replaces active (records the validity end).
    merged = persistEventKeyHistory(path, [meta("ed25519:aaa", "retired")], "T", "2026-06-01T00:00:00.000Z");
    assert.equal(merged[0]?.status, "retired");
    // Revoked replaces retired.
    merged = persistEventKeyHistory(path, [meta("ed25519:aaa", "revoked")], "T", "2026-06-02T00:00:00.000Z");
    assert.equal(merged[0]?.status, "revoked");
    // A stale "active" report can NEVER overwrite the recorded revocation.
    merged = persistEventKeyHistory(path, [meta("ed25519:aaa", "active")], "T", "2026-06-03T00:00:00.000Z");
    assert.equal(merged[0]?.status, "revoked");
    assert.equal(merged[0]?.revocationReason, "test compromise");
    // New keys still append alongside the restricted one.
    merged = persistEventKeyHistory(path, [meta("ed25519:ccc")], "T", "2026-06-04T00:00:00.000Z");
    assert.deepEqual(merged.map((k) => k.keyId), ["ed25519:aaa", "ed25519:ccc"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("eventKeysForPublication unions store, gate signer and gate trust (key-service shape included)", () => {
  const fileKey = meta("ed25519:file");
  const serviceKey = meta("ed25519:service");
  const historicalKey = meta("ed25519:history", "retired");
  const listOf = (keys: KeyMetadata[]) => ({ list: (): KeyMetadata[] => keys.map((k) => ({ ...k })) });

  // Key-service shape: the store binds NO file event keystore; the gate
  // holds the signer and the trust union. Publication must still see the
  // service key and the historical key.
  const ksShape = eventKeysForPublication({
    store: { eventKeys: null },
    pgGate: { keys: { eventKeys: listOf([serviceKey]), eventTrust: listOf([serviceKey, historicalKey]) } },
  });
  assert.ok(ksShape);
  assert.deepEqual(ksShape.list().map((k) => k.keyId), ["ed25519:service", "ed25519:history"]);

  // Gate without a trust set: the signer alone still publishes.
  const gateOnly = eventKeysForPublication({
    store: { eventKeys: null },
    pgGate: { keys: { eventKeys: listOf([serviceKey]) } },
  });
  assert.deepEqual(gateOnly?.list().map((k) => k.keyId), ["ed25519:service"]);

  // File shape (no gate): the store's event keystore, as before.
  const fileShape = eventKeysForPublication({ store: { eventKeys: listOf([fileKey]) } });
  assert.deepEqual(fileShape?.list().map((k) => k.keyId), ["ed25519:file"]);

  // Both channels present: unioned and deduped.
  const both = eventKeysForPublication({
    store: { eventKeys: listOf([fileKey]) },
    pgGate: { keys: { eventKeys: listOf([fileKey, serviceKey]) } },
  });
  assert.deepEqual(both?.list().map((k) => k.keyId), ["ed25519:file", "ed25519:service"]);

  // No source knows an event key: null, preserving release-keys-only export.
  assert.equal(eventKeysForPublication({ store: { eventKeys: null } }), null);
});

// -----------------------------------------------------------------------------
// Defect 2 follow-up (2026-12-24): recorded validity windows never move.
// The key service restamps the live key's validFrom at every start; the
// afternoon republish stamped 2026-12-24T20:12:11Z onto a key that had
// signed events earlier that day, and first-source-wins merging let the
// restamp shadow the recorded window — SIGNED_OUTSIDE_KEY_VALIDITY on
// the key's own signatures. These tests pin the field-wise window merge
// in the history file, in the trust merge, and in publication.
// -----------------------------------------------------------------------------

test("history merge: a status upgrade carrying a restamped validFrom keeps the recorded window", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-key-history-"));
  try {
    const path = eventKeyHistoryPath(dir);
    // First recorded while active, under its true window T0.
    persistEventKeyHistory(path, [meta("ed25519:svc", "active", "2026-12-17T07:31:00.000Z")], "T", "2026-12-17T07:31:00.000Z");
    // The key later retires; the retiring report comes from a service
    // start that restamped validFrom to the publish time. The status
    // upgrade must land WITHOUT dragging the window forward.
    const retiredReport: KeyMetadata = {
      ...meta("ed25519:svc", "retired", "2026-12-24T20:12:11.000Z"),
      validUntil: "2026-12-24T20:12:11.000Z",
    };
    const merged = persistEventKeyHistory(path, [retiredReport], "T", "2026-12-24T20:12:11.000Z");
    assert.equal(merged[0]?.status, "retired");
    assert.equal(merged[0]?.validFrom, "2026-12-17T07:31:00.000Z", "recorded validFrom never moves later");
    assert.equal(merged[0]?.validUntil, "2026-12-24T20:12:11.000Z");
    assert.equal(readEventKeyHistory(path)[0]?.validFrom, "2026-12-17T07:31:00.000Z");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("history merge: a recorded validUntil never extends, and status restriction still wins", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-key-history-"));
  try {
    const path = eventKeyHistoryPath(dir);
    const retired: KeyMetadata = { ...meta("ed25519:svc", "retired", "2026-01-01T00:00:00.000Z"), validUntil: "2026-06-01T00:00:00.000Z" };
    persistEventKeyHistory(path, [retired], "T", "2026-06-01T00:00:00.000Z");
    // A later report claims a LATER end (or none): the recorded end stands.
    const laterEnd: KeyMetadata = { ...meta("ed25519:svc", "revoked", "2026-01-01T00:00:00.000Z"), validUntil: "2026-09-01T00:00:00.000Z" };
    let merged = persistEventKeyHistory(path, [laterEnd], "T", "2026-06-02T00:00:00.000Z");
    assert.equal(merged[0]?.status, "revoked", "the more restricted status still wins");
    assert.equal(merged[0]?.validUntil, "2026-06-01T00:00:00.000Z", "validUntil never extends");
    const openEnd: KeyMetadata = { ...meta("ed25519:svc", "revoked", "2026-01-01T00:00:00.000Z"), validUntil: null };
    merged = persistEventKeyHistory(path, [openEnd], "T", "2026-06-03T00:00:00.000Z");
    assert.equal(merged[0]?.validUntil, "2026-06-01T00:00:00.000Z", "an open-ended report never clears a recorded end");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mergeKeyMetadataForTrust: recorded window wins over a restamped live entry; status is restrictive", () => {
  const recorded = meta("ed25519:svc", "active", "2026-12-17T07:31:00.000Z");
  const restamped = meta("ed25519:svc", "active", "2026-12-24T20:12:11.000Z");
  // Live list first (as gate attach passes it): the restamp must NOT win.
  const trust = mergeKeyMetadataForTrust([restamped], [recorded]);
  assert.equal(trust.length, 1);
  assert.equal(trust[0]?.validFrom, "2026-12-17T07:31:00.000Z");
  // A recorded revocation is never shadowed back to active by a live report.
  const revokedRecord = meta("ed25519:old", "revoked", "2026-01-01T00:00:00.000Z");
  const liveActive = meta("ed25519:old", "active", "2026-02-01T00:00:00.000Z");
  const trust2 = mergeKeyMetadataForTrust([liveActive], [revokedRecord]);
  assert.equal(trust2[0]?.status, "revoked");
  assert.equal(trust2[0]?.validFrom, "2026-01-01T00:00:00.000Z");
  // Distinct keys still union, in first-seen order.
  const trust3 = mergeKeyMetadataForTrust([restamped], [recorded, meta("ed25519:other")]);
  assert.deepEqual(trust3.map((k) => k.keyId), ["ed25519:svc", "ed25519:other"]);
});

test("eventKeysForPublication carries the recorded window when another channel restamps it", () => {
  const recorded = meta("ed25519:svc", "active", "2026-12-17T07:31:00.000Z");
  const restamped = meta("ed25519:svc", "active", "2026-12-24T20:12:11.000Z");
  const listOf = (keys: KeyMetadata[]) => ({ list: (): KeyMetadata[] => keys.map((k) => ({ ...k })) });
  // The gate's live signer reports the restamped window; the store
  // channel carries the recorded one. Publication must carry the
  // recorded window — a standalone verifier judges against this set.
  const pub = eventKeysForPublication({
    store: { eventKeys: listOf([recorded]) },
    pgGate: { keys: { eventKeys: listOf([restamped]) } },
  });
  assert.equal(pub?.list()[0]?.validFrom, "2026-12-17T07:31:00.000Z");
});
