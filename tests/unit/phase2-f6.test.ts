// SPDX-License-Identifier: MPL-2.0
// v23 Phase 2 (F6) attack tests. Written as attacks first:
//  (a) history rewrite — rewrite a past record, rebuild the hash chain
//      and the log, re-sign everything → a verifier holding an earlier
//      published checkpoint still catches it;
//  (b) heartbeat gap — checkpointing stops → the gap is detected;
//  (c) audit-log — a record inserted directly into the database,
//      bypassing the log, is listed as missing.
// Plus: C2SP checkpoint/cosignature conformance (two witnesses),
// production TSA fail-closed, and the dual-TSA config defaults.
// Postgres-specific parts live in tests/integration/phase2-f6-pg.test.ts
// (CI route; not run locally — no local Postgres server exists).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner, FileKeyStoreSigner } from "../../src/server/crypto/signer.js";
import { productionSecurityViolations, loadConfig } from "../../src/server/config.js";
import { APPROVED_TSA_NAMES, startTestTsaServer, TsaClient, timestampWithAllTsas } from "../../src/server/crypto/tsa.js";
import {
  CheckpointScheduler, WitnessCosigner, appendCosignatures, detectHeartbeatGaps, logVkey,
  parseCheckpointNote, signCheckpointNote, verifyCheckpointLogSignature, verifyWitnessCosignature,
  DEFAULT_CHECKPOINT_INTERVAL_MS,
} from "../../src/server/proofspine/checkpoint.js";
import {
  appendRecordToLogStore, consistencyProofFor, findUnloggedRecords, inclusionProofHex,
  leafBytesForRecord, verifyConsistency,
} from "../../src/server/proofspine/transparency-log-pg.js";
import { merkleRoot, toHex, fromHex } from "../../core/merkle-log.js";
import { sha256Bytes } from "../../src/server/proofspine/transparency-log.js";
import { upgradeToV2 } from "../../src/server/proofspine/export-v2.js";
import { signPayload } from "../../src/server/crypto/signing.js";
import { Database } from "../../src/server/db/database.js";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyPackage } from "../../core/verify-core.js";
import { SqliteStore } from "../../src/server/db/store.js";

const NOW = "2026-12-01T00:00:00.000Z";
function tempSigner() {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-phase2-"));
  const ks = KeyStore.initialize(join(dir, "keys"), null, NOW).store;
  return { ks, signer: new FileKeyStoreSigner(ks) };
}
function leavesFor(records: { recordKind: string; recordId: string; recordHash: string }[]): Uint8Array[] {
  return records.map((r) => leafBytesForRecord(r));
}
function rootOf(leaves: Uint8Array[]): string { return toHex(merkleRoot(leaves, sha256Bytes)); }

test("F6 C2SP: checkpoint note verifies; tampering fails; two witnesses cosign", () => {
  const { signer } = tempSigner();
  const leaves = leavesFor([{ recordKind: "gate_evaluation", recordId: "gev_1", recordHash: "ab".repeat(32) }]);
  const note = signCheckpointNote(signer, { treeSize: 1, rootHashHex: rootOf(leaves), nowIso: NOW });
  const vkey = logVkey("aletheia-proofos/transparency-log", signer);
  assert.equal(verifyCheckpointLogSignature(note, vkey).ok, true);
  const parsed = parseCheckpointNote(note);
  assert.equal(parsed?.treeSize, 1);
  assert.equal(parsed?.timestampIso, NOW);
  // Tampered root: log signature must fail.
  const tamperedNote = signCheckpointNote(signer, { treeSize: 1, rootHashHex: rootOf(leaves), nowIso: NOW }).replace(
    Buffer.from(rootOf(leaves), "hex").toString("base64"), Buffer.from("00".repeat(32), "hex").toString("base64"));
  assert.equal(verifyCheckpointLogSignature(tamperedNote, vkey).ok, false);
  // Two independent witnesses cosign; both verify; a third (unknown) fails.
  const w1 = new WitnessCosigner("witness.example/w1", tempSigner().signer);
  const w2 = new WitnessCosigner("witness.example/w2", tempSigner().signer);
  const cosigned = appendCosignatures(note, [
    w1.cosign(note, { consistent: true, nowSeconds: 1764547200 }),
    w2.cosign(note, { consistent: true, nowSeconds: 1764547200 }),
  ]);
  assert.equal(verifyWitnessCosignature(cosigned, w1.vkey()).ok, true);
  assert.equal(verifyWitnessCosignature(cosigned, w2.vkey()).ok, true);
  assert.equal(verifyWitnessCosignature(cosigned, w1.vkey()).timestampSeconds, 1764547200);
  const w3 = new WitnessCosigner("witness.example/w3", tempSigner().signer);
  assert.equal(verifyWitnessCosignature(cosigned, w3.vkey()).ok, false);
  // A witness refuses a same-size checkpoint with a different root (fork).
  const fork = signCheckpointNote(signer, { treeSize: 1, rootHashHex: "ff".repeat(32), nowIso: NOW });
  assert.throws(() => w1.cosign(fork, { consistent: false, nowSeconds: 1764547300 }), /witness/);
});

test("F6 attack (a): history rewrite + rebuilt log + re-signing is caught by an earlier published checkpoint", () => {
  const { signer } = tempSigner();
  const records = [1, 2, 3].map((i) => ({ recordKind: "gate_evaluation", recordId: `gev_${i}`, recordHash: `${i}`.padStart(2, "0").repeat(32) }));
  const leaves = leavesFor(records);
  const published = signCheckpointNote(signer, { treeSize: 3, rootHashHex: rootOf(leaves), nowIso: NOW });
  const publishedParsed = parseCheckpointNote(published)!;
  // Attack: rewrite record 1, rebuild the log, re-sign everything with
  // the (compromised) log key — same tree size, new checkpoint.
  const attacked = records.map((r, i) => (i === 0 ? { ...r, recordHash: "ee".repeat(32) } : r));
  const attackedLeaves = leavesFor(attacked);
  const attackedNote = signCheckpointNote(signer, { treeSize: 3, rootHashHex: rootOf(attackedLeaves), nowIso: "2026-12-01T01:00:00.000Z" });
  const attackedParsed = parseCheckpointNote(attackedNote)!;
  // The attacker's own signature verifies — signatures alone do not save us.
  assert.equal(verifyCheckpointLogSignature(attackedNote, logVkey("aletheia-proofos/transparency-log", signer)).ok, true);
  // Caught 1: same size, different root than the published checkpoint.
  assert.equal(attackedParsed.treeSize, publishedParsed.treeSize);
  assert.notEqual(attackedParsed.rootHashHex, publishedParsed.rootHashHex);
  // Caught 2: the attacker grows the log and offers a consistency proof —
  // its prefix folds to the ATTACKED root, not the published root.
  const grown = [...attackedLeaves, ...leavesFor([{ recordKind: "receipt", recordId: "rcp_9", recordHash: "99".repeat(32) }])];
  const proof = consistencyProofFor(grown, 3, 4);
  assert.equal(verifyConsistency(proof, fromHex(publishedParsed.rootHashHex), fromHex(rootOf(grown)), sha256Bytes), false);
  // Honest growth, by contrast, verifies against the published checkpoint.
  const honestGrown = [...leaves, ...leavesFor([{ recordKind: "receipt", recordId: "rcp_9", recordHash: "99".repeat(32) }])];
  assert.equal(verifyConsistency(consistencyProofFor(honestGrown, 3, 4), fromHex(publishedParsed.rootHashHex), fromHex(rootOf(honestGrown)), sha256Bytes), true);
});

test("F6 attack (b): heartbeat — scheduler checkpoints an unchanged tree; gaps are detected", async () => {
  const { signer } = tempSigner();
  const leaves = leavesFor([{ recordKind: "consent", recordId: "cns_1", recordHash: "cd".repeat(32) }]);
  let clock = new Date("2026-12-01T00:00:00.000Z");
  const notes: string[] = [];
  const scheduler = new CheckpointScheduler(async (nowIso) => {
    const note = signCheckpointNote(signer, { treeSize: leaves.length, rootHashHex: rootOf(leaves), nowIso });
    notes.push(note);
    return note;
  }, { now: () => clock });
  assert.equal(scheduler.intervalMs, DEFAULT_CHECKPOINT_INTERVAL_MS);
  assert.equal(scheduler.intervalMs, 5 * 60 * 1000);
  await scheduler.tick();
  clock = new Date(clock.getTime() + 5 * 60 * 1000);
  await scheduler.tick();
  // Heartbeat: same tree, but a NEW checkpoint (distinct timestamp line).
  assert.equal(notes.length, 2);
  assert.notEqual(notes[0], notes[1]);
  assert.equal(parseCheckpointNote(notes[1]!)?.treeSize, 1);
  // Gap detection: on-schedule checkpoints → no gap; a 20-minute silence → gap.
  const stamps = notes.map((n) => parseCheckpointNote(n)!.timestampIso!);
  assert.deepEqual(detectHeartbeatGaps(stamps, 5 * 60 * 1000, "2026-12-01T00:10:00.000Z"), []);
  const gaps = detectHeartbeatGaps(stamps, 5 * 60 * 1000, "2026-12-01T00:30:00.000Z");
  assert.equal(gaps.length, 1);
  assert.ok(gaps[0]!.gapMs > 10 * 60 * 1000);
});

test("F6 attack (c): audit-log catches a record inserted directly into the database", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-phase2-audit-"));
  const store = new SqliteStore(new Database(join(dir, "test.db"), 2000));
  try {
    await store.exec("CREATE TABLE IF NOT EXISTS transparency_log_entries (leaf_index INTEGER PRIMARY KEY, record_kind TEXT NOT NULL, record_id TEXT NOT NULL, record_hash TEXT NOT NULL, leaf_hash TEXT NOT NULL, created_at TEXT NOT NULL)");
    await store.exec("CREATE TABLE IF NOT EXISTS gate_evaluations (id TEXT PRIMARY KEY, envelope_hash TEXT NOT NULL)");
    // Normal writer path: record + same-transaction log append.
    await store.transaction(async (tx) => {
      await tx.run("INSERT INTO gate_evaluations (id, envelope_hash) VALUES (?, ?)", "gev_ok", "aa".repeat(32));
      const res = await appendRecordToLogStore(tx, { recordKind: "gate_evaluation", recordId: "gev_ok", recordHash: "aa".repeat(32), nowIso: NOW });
      assert.deepEqual(res, { leafIndex: 0 });
    });
    // Attack: direct database write, bypassing the application writer.
    await store.run("INSERT INTO gate_evaluations (id, envelope_hash) VALUES (?, ?)", "gev_forged", "bb".repeat(32));
    const records = (await store.all<{ id: string; envelope_hash: string }>("SELECT id, envelope_hash FROM gate_evaluations"))
      .map((r) => ({ recordKind: "gate_evaluation", recordId: r.id, recordHash: r.envelope_hash }));
    const logged = (await store.all<{ record_kind: string; record_id: string; record_hash: string }>("SELECT record_kind, record_id, record_hash FROM transparency_log_entries"))
      .map((r) => ({ recordKind: r.record_kind, recordId: r.record_id, recordHash: r.record_hash }));
    const missing = findUnloggedRecords(records, logged);
    assert.deepEqual(missing, [{ recordKind: "gate_evaluation", recordId: "gev_forged", recordHash: "bb".repeat(32) }]);
  } finally {
    await store.close().catch(() => undefined);
  }
});

test("F6: production fails closed without two pinned TSAs; dual test TSAs anchor an export", async () => {
  // Config gate: production with fewer than two TSAs is a violation.
  const cfg = loadConfig({ ALETHEIA_DATA_DIR: mkdtempSync(join(tmpdir(), "aletheia-phase2-cfg-")), NODE_ENV: "test" }, { cookieSecure: false });
  const violations = productionSecurityViolations(cfg, { NODE_ENV: "production", KEY_SERVICE_URL: "http://127.0.0.1:9" } as NodeJS.ProcessEnv);
  assert.ok(violations.some((v) => v.includes("two independent RFC 3161 TSAs")), violations.join("; "));
  assert.ok(violations.some((v) => v.includes("eIDAS-qualified")), violations.join("; "));
  // Approved TSAs are DigiCert + Sectigo (owner decision 2); endpoint
  // URLs are operator configuration (ALETHEIA_TSA_URLS), never literals.
  assert.deepEqual([...APPROVED_TSA_NAMES], ["DigiCert", "Sectigo"]);

  const { ks } = tempSigner();
  const envelope = signPayload(ks, { schema: "aletheia.release-gate-evaluation/v1", evaluationId: "gev_x" } as never, NOW);
  const pkg = {
    format: "aletheia.evidence-package/v1", notice: "SYNTHETIC DEMONSTRATION DATA. Verify with a trusted copy of the institution's public keys, not the embedded keyset.",
    manifest: signPayload(ks, { schema: "aletheia.verification-manifest/v1", manifestId: "man_x" } as never, NOW),
    records: { evaluations: [envelope], exportReceipts: [], replayVerifications: [], ledgerRecords: [] },
    contents: {}, embeddedKeyset: { keys: [] },
  } as never;
  const leaves: Uint8Array[] = [];
  const checkpointInput = (signer: FileKeyStoreSigner, tsaClients?: TsaClient[]) => ({
    signer, leaves, appendLeaf: (leaf: Uint8Array) => { leaves.push(new Uint8Array(leaf)); return leaves.length - 1; }, tsaClients,
  });
  // Production, no TSA anywhere: blocked, no NO_TSA_CONFIGURED package.
  await assert.rejects(
    () => upgradeToV2(pkg, { releaseSigner: new FileKeyStoreAsyncSigner(ks), nowIso: NOW, production: true, checkpoint: checkpointInput(new FileKeyStoreSigner(ks)) }),
    /production export blocked/,
  );
  // Production with two independent (local test) TSAs: anchored export.
  const tsa1 = await startTestTsaServer();
  const tsa2 = await startTestTsaServer();
  try {
    const clients = [new TsaClient({ url: tsa1.url, tsaPublicKeyB64u: tsa1.tsaPublicKeyB64u }), new TsaClient({ url: tsa2.url, tsaPublicKeyB64u: tsa2.tsaPublicKeyB64u })];
    const dual = await timestampWithAllTsas(clients, "ab".repeat(32));
    assert.equal(dual.verified, true);
    assert.equal(dual.tokens.length, 2);
    leaves.length = 0;
    const v2 = await upgradeToV2(pkg, { releaseSigner: new FileKeyStoreAsyncSigner(ks), nowIso: NOW, production: true, tsaClients: clients, checkpoint: checkpointInput(new FileKeyStoreSigner(ks), clients) });
    assert.ok(v2.timestamp);
    assert.equal(v2.timestampUnavailableReason, null);
    assert.equal(v2.anchoring?.recordInclusions.length, 1);
    assert.equal(v2.anchoring?.checkpointTimestamps.length, 2);
    const inc = v2.anchoring!.recordInclusions[0]!;
    assert.deepEqual(inclusionProofHex(leaves, inc.leafIndex, leaves.length), inc.inclusionProof);
    assert.equal(parseCheckpointNote(v2.anchoring!.checkpointNote)?.treeSize, 1);
    // Non-production without a TSA keeps the explicit legacy behaviour.
    const v2legacy = await upgradeToV2(pkg, { releaseSigner: new FileKeyStoreAsyncSigner(ks), nowIso: NOW });
    assert.equal(v2legacy.timestampUnavailableReason, "NO_TSA_CONFIGURED");
    assert.equal(v2legacy.anchoring, null);
  } finally {
    await tsa1.close(); await tsa2.close();
  }
});

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) { try { readFileSync(join(dir, "package.json")); return dir; } catch { dir = dirname(dir); } }
  throw new Error("repo root not found");
}

test("F6 verifiers: anchored v2 package verifies; rewritten history fails against the published checkpoint", async () => {
  const root = findRoot();
  const fixture = JSON.parse(readFileSync(join(root, "evidence", "v19", "conformance", "v2-001.json"), "utf8"));
  const trusted = JSON.parse(readFileSync(join(root, "evidence", "v19", "conformance", "trusted-keys.json"), "utf8"));
  const { ks, signer } = tempSigner();
  // Trust the checkpoint key alongside the fixture keys.
  trusted.keys.push(...ks.list().map((k) => ({ ...k, purpose: "checkpoint" })));
  const leaves: Uint8Array[] = [];
  const w1 = new WitnessCosigner("witness.example/w1", tempSigner().signer);
  const v2 = await upgradeToV2(fixture, {
    releaseSigner: new FileKeyStoreAsyncSigner(ks), nowIso: "2026-12-01T02:00:00.000Z",
    checkpoint: { signer, leaves, appendLeaf: (leaf) => { leaves.push(new Uint8Array(leaf)); return leaves.length - 1; } },
  });
  assert.equal(v2.anchoring?.recordInclusions.length, 3); // 2 evaluations + 1 receipt
  v2.anchoring!.checkpointNote = appendCosignatures(v2.anchoring!.checkpointNote, [w1.cosign(v2.anchoring!.checkpointNote, { consistent: true, nowSeconds: 1764554400 })]);
  const okReport = await verifyPackage(structuredClone(v2), { trustedKeys: trusted, witnessVkeys: [w1.vkey()] });
  const anchChecks = okReport.checks.filter((c) => c.id === "anchoring");
  assert.ok(anchChecks.some((c) => c.ok), JSON.stringify(anchChecks));
  assert.ok(!anchChecks.some((c) => !c.ok), JSON.stringify(anchChecks));

  // Later published checkpoint, honestly grown: verifies.
  const grownLeaves = [...leaves, leafBytesForRecord({ recordKind: "receipt", recordId: "rcp_later", recordHash: "77".repeat(32) })];
  const laterNote = signCheckpointNote(signer, { treeSize: grownLeaves.length, rootHashHex: rootOf(grownLeaves), nowIso: "2026-12-01T03:00:00.000Z" });
  const proof = consistencyProofFor(grownLeaves, leaves.length, grownLeaves.length);
  const v2grown = structuredClone(v2);
  v2grown.anchoring!.publishedCheckpoint = { note: laterNote, consistencyProof: { first: proof.first, second: proof.second, firstRootHash: rootOf(leaves), nodes: proof.nodes } };
  const grownReport = await verifyPackage(v2grown, { trustedKeys: trusted, witnessVkeys: [w1.vkey()] });
  assert.ok(!grownReport.checks.some((c) => c.id === "anchoring" && !c.ok), JSON.stringify(grownReport.checks.filter((c) => c.id === "anchoring")));

  // History rewrite: the attacker rebuilds the log with a changed record,
  // re-signs a same-size checkpoint and publishes it as the "later"
  // checkpoint. The verifier holding the package checkpoint catches it.
  const attackedLeaves = leaves.map((leaf, i) => (i === 0 ? leafBytesForRecord({ recordKind: "gate_evaluation", recordId: "gev_forged", recordHash: "ee".repeat(32) }) : leaf));
  void attackedLeaves;
  const v2attacked = structuredClone(v2);
  v2attacked.anchoring!.publishedCheckpoint = {
    note: signCheckpointNote(signer, { treeSize: leaves.length, rootHashHex: rootOf(attackedLeaves), nowIso: "2026-12-01T03:00:00.000Z" }),
    consistencyProof: null as never,
  };
  const attackReport = await verifyPackage(v2attacked, { trustedKeys: trusted, witnessVkeys: [w1.vkey()] });
  assert.ok(attackReport.checks.some((c) => c.id === "anchoring" && !c.ok && /rewritten/.test(c.message)), JSON.stringify(attackReport.checks.filter((c) => c.id === "anchoring")));
});
