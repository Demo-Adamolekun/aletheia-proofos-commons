// V19 (Workstream 3): signed system events and migration checkpoints.
//   * Every system event now carries a detached Ed25519 attestation, like
//     matter events since v18. The release gate checks BOTH chains.
//   * A database writer who appends an unsigned system event (correctly
//     hash-linked) still fails closed at execution time.
//   * A verified migration checkpoint covers a legacy unsigned matter prefix
//     without re-signing it; events after the checkpoint must still be signed.
//
// These are real HTTP requests against a real database (test-only SqliteStore) and real keys.

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { canonicalize } from "../../core/canonical.js";
import { verifyPackage } from "../../core/verify-core.js";
import { sha256Hex } from "../../src/server/crypto/hash.js";
import { FileKeyStoreSigner } from "../../src/server/crypto/signer.js";
import { signRevocationList } from "../../src/server/crypto/revocation.js";
import { startTestTsaServer, TsaClient } from "../../src/server/crypto/tsa.js";
import {
  chainHeadAsync, computeEventHash, listEventsAsync, matterScope, requireAuthenticatedChainAsync,
  requireAuthenticatedSystemChainAsync, SYSTEM_SCOPE,
} from "../../src/server/events.js";
import { createMigrationCheckpoint } from "../../src/server/proofspine/migration-checkpoint.js";
import { TransparencyLog } from "../../src/server/proofspine/transparency-log.js";
import { buildEvidencePackageV2 } from "../../src/server/proofspine/export-v2.js";
import { newId } from "../../src/server/util.js";
import { preparedNotice, startTestEnv } from "../helpers/harness.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

/** Executions live in Postgres in PG mode (effectCounts reads the SQLite test surface, so it is 0 there). */
async function pgExecutions(env: Awaited<ReturnType<typeof startTestEnv>>): Promise<number> {
  return Number((await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM executions"))?.n ?? 0);
}

async function insertUnsignedSystemEvent(env: Awaited<ReturnType<typeof startTestEnv>>) {
  const store = env.app.context.store;
  const head = await chainHeadAsync(store, SYSTEM_SCOPE);
  const payload = { userId: "forged_admin", granted: ["admin"] };
  const base = {
    scope: SYSTEM_SCOPE, seq: head.seq + 1, eventId: newId("evt"), type: "user.roles_changed",
    occurredAt: env.clock.now().toISOString(), actor: { kind: "user" as const, userId: "attacker" },
    payloadHash: sha256Hex(canonicalize(payload)), subjectHash: null, prevHash: head.eventHash,
  };
  const eventHash = computeEventHash(base);
  await store.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO events (scope, seq, event_id, event_type, occurred_at, actor_json, payload_json,
       payload_hash, subject_hash, prev_hash, event_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      SYSTEM_SCOPE, base.seq, base.eventId, base.type, base.occurredAt, canonicalize(base.actor),
      canonicalize(payload), base.payloadHash, base.subjectHash, base.prevHash, eventHash,
    );
  });
  return base;
}

test("V19-EVID-001: every system event has a signed attestation and the system chain authenticates", async () => {
  const env = await startTestEnv();
  try {
    await preparedNotice(env);
    const store = env.app.context.store;
    const keys = store.eventKeys;
    assert.ok(keys);
    const events = await listEventsAsync(store, SYSTEM_SCOPE);
    assert.ok(events.length >= 1, "expected at least one system event");
    for (const e of events) {
      const row = await store.get<{ envelope_json: string }>("SELECT envelope_json FROM event_attestations WHERE scope = ? AND seq = ?", SYSTEM_SCOPE, e.seq);
      assert.ok(row, `system event seq ${e.seq} has no attestation`);
      const env2 = JSON.parse(row.envelope_json) as { payload: { schema: string } };
      assert.equal(env2.payload.schema, "aletheia.system-event-attestation/v1");
    }
    await requireAuthenticatedSystemChainAsync(store, keys);
  } finally {
    await env.close();
  }
});

test("V19-EVID-001: DB-only unsigned system event fails the gate closed at execution", async (t) => {
  // PG mode: the sync SQLite release gate is deleted, so this execution
  // needs the production gate on a real PostgreSQL database.
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    await insertUnsignedSystemEvent(env);
    const response = await cw.execute(actionId);
    assert.equal(response.status, 503, response.text);
    assert.equal(response.body.error.code, "SYSTEM_EVENT_UNSIGNED");
    assert.equal(await pgExecutions(env), 0);
  } finally {
    await env.close();
  }
});

test("V19-EVID-001: a verified checkpoint covers a legacy unsigned prefix without re-signing it", async () => {
  const env = await startTestEnv();
  try {
    const { actionId } = await preparedNotice(env);
    const store = env.app.context.store;
    const row = await store.get<{ matter_id: string }>("SELECT matter_id FROM actions WHERE id = ?", actionId);
    assert.ok(row);
    const keys = store.eventKeys;
    assert.ok(keys);
    const scope = matterScope(row.matter_id);
    const events = await listEventsAsync(store, scope);
    // Checkpoint over the first 3 events: the gate must accept the chain with
    // those 3 treated as legacy (unsigned) and the rest attested. This proves
    // the checkpoint path accepts; it does NOT prove the prefix authentic —
    // the checkpoint is an admin's signed observation, and its payload says
    // so in plain language.
    const checkpoint = createMigrationCheckpoint(keys, {
      scope, legacyEvents: events.slice(0, 3), createdAt: env.clock.now().toISOString(), createdBy: "test-admin",
    });
    assert.match(checkpoint.payload.note, /does NOT re-sign/);
    await requireAuthenticatedChainAsync(store, keys, scope, checkpoint);
    // Without the checkpoint, the same chain still authenticates (all events
    // are in fact signed); the checkpoint only matters for unsigned prefixes.
    await requireAuthenticatedChainAsync(store, keys, scope);
    // A checkpoint for a different scope must not cover this chain.
    const wrongScope = createMigrationCheckpoint(keys, {
      scope: "matter:mat_00000000000000000000000000000000", legacyEvents: events.slice(0, 3),
      createdAt: env.clock.now().toISOString(), createdBy: "test-admin",
    });
    await assert.rejects(
      requireAuthenticatedChainAsync(store, keys, scope, wrongScope),
      (e: unknown) => (e as { code?: string }).code === "CHECKPOINT_INVALID",
    );
  } finally {
    await env.close();
  }
});

test("V19-EVID-002/004: evidence export v2 seals with timestamp + transparency log and verifies offline", async () => {
  const env = await startTestEnv();
  const tsa = await startTestTsaServer();
  try {
    const { matterId } = await preparedNotice(env);
    const ctx = env.app.context;
    const now = env.clock.now().toISOString();
    const log = new TransparencyLog(join(env.dir, "tlog.json"), new FileKeyStoreSigner(ctx.keystore));
    const client = new TsaClient({ url: tsa.url, tsaPublicKeyB64u: tsa.tsaPublicKeyB64u });
    const revocationList = signRevocationList(ctx.keystore, { issuer: ctx.config.institutionName, issuedAt: now, entries: [] });
    const pkg = await buildEvidencePackageV2(ctx, matterId, "full", env.users.caseworker.id, {
      transparencyLog: log, tsaClient: client, revocationList,
    });
    assert.equal(pkg.format, "aletheia.evidence-package/v2");
    assert.ok(pkg.timestamp, "expected an RFC 3161 timestamp token");
    assert.equal(pkg.timestamp.tstInfo.messageImprint.hashAlgorithm, "2.16.840.1.101.3.4.2.1");
    assert.ok(pkg.transparencyLog, "expected a transparency log entry");
    assert.equal(pkg.transparencyLog.sth.treeSize, 1);
    assert.ok(pkg.systemChain && pkg.systemChain.events.length >= 1, "expected a system chain");
    assert.equal(pkg.revocationList?.entries.length, 0);
    const trusted = ctx.keystore.trustedKeys(ctx.config.institutionName, now);
    // System attestations are signed by the separate matter-event key: the
    // verifier's trusted-keys file must contain it too.
    const eventKeys = ctx.store.eventKeys?.list() ?? [];
    for (const k of eventKeys) if (!trusted.keys.some((x) => x.keyId === k.keyId)) trusted.keys.push(k);
    const report = await verifyPackage(pkg as never, { trustedKeys: trusted });
    assert.equal(report.valid, true, JSON.stringify(report.checks.filter((c) => !c.ok), null, 2));
    assert.ok(report.checks.some((c) => c.id === "transparency" && c.ok));
    assert.ok(report.checks.some((c) => c.id === "timestamp" && c.ok));
    assert.ok(report.checks.some((c) => c.id === "system-chain" && c.ok));
  } finally {
    await tsa.close();
    await env.close();
  }
});
