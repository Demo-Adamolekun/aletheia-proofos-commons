// Proofspine branches with no live Postgres needed (v21 testing slice,
// V18-TEST-001): transparency log accessors, export-v2 timestamp branches,
// migration-checkpoint head mismatch, and ledger finalization guards.
//
// The transparency-log / export-v2 / checkpoint tests run with no server,
// no database and no network. The ledger test uses the standard HTTP test
// harness because finalizeMatterAsync runs on app.store (Postgres by
// default; the harness store is the SQLite fallback).

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner, FileKeyStoreSigner } from "../../src/server/crypto/signer.js";
import { TransparencyLog, verifySignedTreeHead, logFilePath } from "../../src/server/proofspine/transparency-log.js";
import { upgradeToV2 } from "../../src/server/proofspine/export-v2.js";
import { createMigrationCheckpoint, verifyMigrationCheckpoint } from "../../src/server/proofspine/migration-checkpoint.js";
import { finalizeMatterAsync } from "../../src/server/proofspine/ledger.js";
import { startTestEnv, preparedNotice, testDb } from "../helpers/harness.js";
import { sha256Hex } from "../../src/server/crypto/hash.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/, node and bun). */
function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const repoRoot = findRoot();

function testSigner() {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-v21-tlog-"));
  const { store } = KeyStore.initialize(join(dir, "keys"), null, "2026-11-20T15:00:00.000Z");
  return { dir, signer: new FileKeyStoreSigner(store), store };
}

test("transparency log: empty log has no STH; proofs and STH verification work", () => {
  const { dir, signer, store } = testSigner();
  try {
    const log = new TransparencyLog(join(dir, "tlog.json"), signer);
    assert.equal(log.treeSize, 0);
    assert.equal(log.latestSth(), null, "a fresh log has no signed tree head");
    assert.equal(logFilePath(dir), join(dir, "transparency-log.json"));
    const leaf1 = new TextEncoder().encode("synthetic leaf one");
    const leaf2 = new TextEncoder().encode("synthetic leaf two");
    const e1 = log.append(leaf1, "2026-11-20T15:00:00.000Z");
    assert.equal(e1.index, 0);
    assert.equal(log.treeSize, 1);
    assert.ok(log.latestSth());
    const e2 = log.append(leaf2, "2026-11-20T15:01:00.000Z");
    assert.equal(e2.index, 1);
    assert.equal(log.treeSize, 2);
    // The accessors that had no coverage: inclusion + consistency proofs.
    // e1's stored proof was computed when the tree had one leaf (empty); a
    // fresh inclusionProofFor(0) on the two-leaf tree is [leafHash(leaf2)],
    // where the proof carries the Merkle leaf hash sha256(0x00 || leaf)
    // (the entry's leafHash field is the plain sha256 of the leaf bytes).
    assert.deepEqual(e1.inclusionProof, []);
    assert.deepEqual(log.inclusionProofFor(0), [createHash("sha256").update(Buffer.concat([Buffer.from([0]), leaf2])).digest("hex")]);
    const cp = log.consistencyProofFor(1, 2);
    assert.equal(cp.first, 1);
    assert.equal(cp.second, 2);
    assert.ok(cp.nodes.length >= 1);
    // STH signature verifies against the signer's public key; a garbage key
    // fails closed (false) instead of throwing.
    const pub = store.list()[0]?.publicKey;
    assert.ok(pub);
    assert.equal(verifySignedTreeHead(log.latestSth()!, pub), true);
    assert.equal(verifySignedTreeHead(log.latestSth()!, "!!!not-a-key!!!"), false);
    const tampered = { ...log.latestSth()!, rootHash: "0".repeat(64) };
    assert.equal(verifySignedTreeHead(tampered, pub), false);
    // Persistence round-trips: a second log over the same file sees both leaves.
    const reopened = new TransparencyLog(join(dir, "tlog.json"), signer);
    assert.equal(reopened.treeSize, 2);
    assert.equal(reopened.latestSth()?.treeSize, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("export-v2: an unverified TSA result records its reason; no TSA records NO_TSA_CONFIGURED", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-v21-export-"));
  try {
    const { store } = KeyStore.initialize(dir, null, "2026-11-22T12:00:00.000Z");
    const v1 = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
    const failingClient = {
      timestamp: async () => ({ verified: false, reason: "TSA_UNREACHABLE", token: null, cms: null, status: 1, statusString: "synthetic" }),
    } as never;
    const failed = await upgradeToV2(v1, { releaseSigner: new FileKeyStoreAsyncSigner(store), tsaClient: failingClient, nowIso: "2026-11-22T12:00:00.000Z" });
    assert.equal(failed.timestamp, null);
    assert.equal(failed.timestampUnavailableReason, "TSA_UNREACHABLE");
    const noTsa = await upgradeToV2(v1, { releaseSigner: new FileKeyStoreAsyncSigner(store), nowIso: "2026-11-22T12:00:00.000Z" });
    assert.equal(noTsa.timestamp, null);
    assert.equal(noTsa.timestampUnavailableReason, "NO_TSA_CONFIGURED");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("migration checkpoint: a prefix ending at a different head is HEAD_MISMATCH", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-v21-checkpoint-"));
  try {
    const { store } = KeyStore.initialize(dir, null, "2026-11-20T15:00:00.000Z");
    const scope = "matter:mat_00000000000000000000000000000000";
    const mkEvent = (seq: number, hash: string) => ({
      scope, seq, eventId: `evt_${seq}`, type: "matter.created", occurredAt: "2026-11-20T15:00:00.000Z",
      actor: { kind: "system" as const, userId: null }, payload: {}, payloadHash: sha256Hex("{}"),
      subjectHash: null, prevHash: null, eventHash: hash,
    });
    const events = [mkEvent(1, "a".repeat(64)), mkEvent(2, "b".repeat(64))];
    const checkpoint = createMigrationCheckpoint(store, { scope, legacyEvents: events, createdAt: "2026-11-20T15:00:00.000Z", createdBy: "test-admin" });
    const keys = store.list();
    assert.deepEqual(verifyMigrationCheckpoint(checkpoint, keys, events), { valid: true, reason: "OK" });
    // Same count, different head: the last event's hash differs.
    const wrongHead = [mkEvent(1, "a".repeat(64)), mkEvent(2, "c".repeat(64))];
    assert.deepEqual(verifyMigrationCheckpoint(checkpoint, keys, wrongHead), { valid: false, reason: "CHECKPOINT_HEAD_MISMATCH" });
    // Shorter prefix: count mismatch (already covered, asserted for contrast).
    assert.deepEqual(verifyMigrationCheckpoint(checkpoint, keys, events.slice(0, 1)), { valid: false, reason: "CHECKPOINT_EVENT_COUNT_MISMATCH" });
    // No legacy events supplied: only the signature/hash/note checks run.
    assert.deepEqual(verifyMigrationCheckpoint(checkpoint, keys), { valid: true, reason: "OK" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ledger: finalizeMatterAsync refuses a matter with open actions (OPEN_ACTIONS)", async () => {
  const env = await startTestEnv();
  try {
    const { matterId } = await preparedNotice(env);
    const ctx = env.app.context;
    await assert.rejects(
      finalizeMatterAsync(ctx, matterId, "Closing with a live action.", env.users.admin.id),
      (e: unknown) => (e as { code?: string }).code === "OPEN_ACTIONS",
    );
    // The guard refused to close the matter, so it is still open.
    // (F15 port: read through the supported store surface, not ctx.db.)
    const matter = await ctx.store.get<{ status: string }>("SELECT status FROM matters WHERE id = ?", matterId);
    assert.equal(matter?.status, "open");
  } finally {
    await env.close();
  }
});
