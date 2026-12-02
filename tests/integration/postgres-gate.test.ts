// PostgreSQL release-gate cutover test (V20-OPS-001).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database
// (e.g. postgres://aletheia_migrator:PASSWORD@127.0.0.1:5432/aletheia_test).
// Otherwise the test passes with a recorded skip — the suite must stay green
// on machines without PostgreSQL. In v20 PostgreSQL IS the production gate,
// so a green suite that skipped this file is not a cutover proof; the
// proof runs (scripts/ops-pg-gate-check.mjs, evidence/v20/) always set the URL.
//
// What this proves against real PostgreSQL 16:
//   * the full executeProtectedAction flow (snapshot -> decide -> signed
//     evaluation -> execution -> outbox -> action status) commits inside
//     ONE SERIALIZABLE transaction, with inputs re-read inside that tx;
//   * a 10-way concurrent execute yields exactly 1 PERMIT / 9 DENY, with
//     exactly one execution and one outbox row (no double release);
//   * idempotent replay returns the recorded response without re-executing;
//   * a missing approval DENYs with no execution; a revoked approval DENYs;
//   * content is envelope-only: zero plaintext `contents` rows for the fixture.

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { verifyEnvelope } from "../../src/server/crypto/signing.js";
import { sealRecord } from "../../src/server/crypto/hash.js";
import { newId } from "../../src/server/util.js";
import { executeProtectedActionPg, previewGatePg } from "../../src/server/proofspine/execution-pg.js";
import { seedPgGateFixture, PG_FIXTURE_CONTENT } from "../../src/server/proofspine/pg-gate-fixture.js";
import { appendEventPg } from "../../src/server/proofspine/events-pg.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

interface GateTestCtx {
  pg: PostgresDatabase;
  keystore: KeyStore;
  eventKeys: KeyStore;
  kek: NonNullable<ReturnType<typeof loadContentKek>>;
}

let ctxPromise: Promise<GateTestCtx> | null = null;

async function setup(t: { skip: (msg: string) => void }): Promise<GateTestCtx | null> {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  if (!ctxPromise) {
    ctxPromise = (async () => {
      const pg = new PostgresDatabase({ connectionString: url, max: 12 });
      await pg.connect();
      // The test database is disposable by definition (ALETHEIA_TEST_POSTGRES_URL).
      // Reset it so every run is hermetic: event attestations are signed by
      // fresh per-run keystores, so rows signed by a previous run's keys
      // could never authenticate. Other tests re-migrate on their own.
      await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      const migrations = await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
      assert.ok(migrations.applied.length + migrations.verified.length >= 5, `expected 5 pg migrations, got ${JSON.stringify(migrations)}`);
      const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-gate-"));
      const keystore = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString()).store;
      const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, new Date().toISOString()).store;
      const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
      assert.ok(kek);
      return { pg, keystore, eventKeys, kek };
    })();
  }
  return ctxPromise;
}

function gateDeps(ctx: GateTestCtx) {
  return { pg: ctx.pg, keys: { releaseSigner: new FileKeyStoreAsyncSigner(ctx.keystore), eventKeys: ctx.eventKeys }, contentKek: ctx.kek };
}

test("pg gate: PERMIT end-to-end in one SERIALIZABLE transaction, with idempotent replay", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  // Proof the gate transaction runs at SERIALIZABLE, not just the code path:
  const isolation = await ctx.pg.runGateTransaction(async (client) => {
    const row = (await client.query<{ current_setting: string }>("SELECT current_setting('transaction_isolation') AS current_setting")).rows[0];
    return row?.current_setting;
  });
  assert.equal(isolation, "serializable");

  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const preview = await previewGatePg(gateDeps(ctx), fx.actionId, fx.caseworkerId);
  assert.equal(preview.decision, "PERMIT");
  assert.equal(preview.notAnAuthorization, true);

  const res = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
    requestId: "req-pg-permit-1", idempotencyKey: `pg-permit-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "PERMIT");
  assert.equal(res.idempotentReplay, false);
  assert.ok(res.executionId);

  const action = (await ctx.pg.get<{ status: string }>("SELECT status FROM actions WHERE id = $1", [fx.actionId]));
  assert.equal(action?.status, "executed");
  const execRows = await ctx.pg.query("SELECT * FROM executions WHERE action_id = $1", [fx.actionId]);
  assert.equal(execRows.length, 1);
  assert.equal(execRows[0]?.status, "pending_dispatch");
  const outbox = await ctx.pg.query("SELECT * FROM outbox WHERE execution_id = $1", [res.executionId]);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0]?.status, "pending");

  // The persisted evaluation envelope verifies against the release key.
  const ev = (await ctx.pg.get<{ envelope_json: string; decision: string }>("SELECT envelope_json, decision FROM gate_evaluations WHERE id = $1", [res.evaluationId]));
  assert.equal(ev?.decision, "PERMIT");
  assert.equal(verifyEnvelope(JSON.parse(ev?.envelope_json ?? "{}"), ctx.keystore.list()).valid, true);

  // Replay: same key, same action -> recorded response, no second execution.
  const replay = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
    requestId: "req-pg-permit-2", idempotencyKey: `pg-permit-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.evaluationId, res.evaluationId);
  assert.equal(replay.executionId, res.executionId);
  assert.equal((await ctx.pg.query("SELECT * FROM executions WHERE action_id = $1", [fx.actionId])).length, 1);

  // Same key for a different action is a 422.
  const fx2 = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  await assert.rejects(
    executeProtectedActionPg(gateDeps(ctx), {
      actionId: fx2.actionId, requesterId: fx.caseworkerId, origin: "api",
      requestId: "req-pg-permit-3", idempotencyKey: `pg-permit-${fx.actionId.slice(4, 12)}`,
    }),
    /already used for a different action/,
  );
  void PG_FIXTURE_CONTENT;
});

test("pg gate: DENY without approval records no execution", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek }, { approve: false });
  const res = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
    requestId: "req-pg-deny-1", idempotencyKey: `pg-deny-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "DENY");
  assert.ok(res.reasons.includes("APPROVAL_MISSING"), JSON.stringify(res.reasons));
  assert.equal(res.executionId, null);
  assert.equal((await ctx.pg.query("SELECT * FROM executions WHERE action_id = $1", [fx.actionId])).length, 0);
  const ev = (await ctx.pg.get<{ decision: string }>("SELECT decision FROM gate_evaluations WHERE id = $1", [res.evaluationId]));
  assert.equal(ev?.decision, "DENY");
});

test("pg gate: revoked approval DENYs (APPROVAL_REVOKED)", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const approval = (await ctx.pg.get<{ id: string }>("SELECT id FROM approvals WHERE action_id = $1", [fx.actionId]));
  assert.ok(approval);
  const now = new Date().toISOString();
  const revocation = {
    schema: "aletheia.approval-revocation/v1",
    id: newId("arv"),
    approvalId: approval?.id,
    matterId: fx.matterId,
    revokedBy: fx.reviewerId,
    reason: "Withdrawn before release.",
    revokedAt: now,
  };
  const sealed = sealRecord(revocation);
  await ctx.pg.transaction(async (client) => {
    await client.query(
      "INSERT INTO approval_revocations (id, approval_id, matter_id, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6)",
      [revocation.id, approval?.id, fx.matterId, sealed.json, sealed.hash, now],
    );
    await appendEventPg(client, ctx.eventKeys, {
      scope: `matter:${fx.matterId}`, type: "approval.revoked", actor: { kind: "user", userId: fx.reviewerId }, occurredAt: now,
      subjectHash: sealed.hash,
      payload: { approvalId: approval?.id, revocationId: revocation.id, recordHash: sealed.hash },
    });
  });
  const res = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
    requestId: "req-pg-revoked-1", idempotencyKey: `pg-revoked-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "DENY");
  assert.ok(res.reasons.includes("APPROVAL_REVOKED"), JSON.stringify(res.reasons));
  assert.equal((await ctx.pg.query("SELECT * FROM executions WHERE action_id = $1", [fx.actionId])).length, 0);
});

test("pg gate: 10-way concurrent execute yields exactly 1 PERMIT / 9 DENY", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) =>
      executeProtectedActionPg(gateDeps(ctx), {
        actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
        requestId: `req-pg-race-${i}`, idempotencyKey: `pg-race-${fx.actionId.slice(4, 12)}-${i}`,
      }),
    ),
  );
  const fulfilled = results.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<{ decision: string }>).value);
  assert.equal(results.length, 10);
  assert.deepEqual(
    results.filter((r) => r.status === "rejected").map((r) => String((r as PromiseRejectedResult).reason?.message ?? r)),
    [],
    "no racer may error: losers must DENY, not fail",
  );
  assert.equal(fulfilled.filter((r) => r.decision === "PERMIT").length, 1);
  assert.equal(fulfilled.filter((r) => r.decision === "DENY").length, 9);
  assert.equal((await ctx.pg.query("SELECT * FROM executions WHERE action_id = $1", [fx.actionId])).length, 1);
  assert.equal((await ctx.pg.query("SELECT * FROM gate_evaluations WHERE action_id = $1 AND decision = 'PERMIT'", [fx.actionId])).length, 1);
  assert.equal((await ctx.pg.query("SELECT * FROM gate_evaluations WHERE action_id = $1 AND decision = 'DENY'", [fx.actionId])).length, 9);
});

test("pg gate: fixture content is envelope-only, zero plaintext rows", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const plain = await ctx.pg.get<{ n: string }>("SELECT COUNT(*) AS n FROM contents WHERE sha256 = $1", [fx.contentHash]);
  assert.equal(Number(plain?.n ?? -1), 0, "no plaintext contents row may exist for envelope-only content");
  const env = await ctx.pg.get<{ n: string }>("SELECT COUNT(*) AS n FROM content_envelopes WHERE sha256 = $1", [fx.contentHash]);
  assert.equal(Number(env?.n ?? 0), 1);
});
