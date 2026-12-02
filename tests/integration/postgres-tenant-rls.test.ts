// P1-1 regression: non-default tenants under the production app role.
//
// Runs ONLY when both ALETHEIA_TEST_POSTGRES_URL (migrator: reset, migrate,
// seed) and ALETHEIA_TEST_POSTGRES_APP_URL (aletheia_app: the gate) are set.
// Otherwise each test passes with a recorded skip, like the other PG tests.
//
// What this proves against real PostgreSQL 16 with RLS active (migrations
// 011/012 policies for aletheia_app):
//   * a SECOND tenant's member can preview, execute and dispatch an action
//     in that tenant through executeProtectedActionPg / previewGatePg /
//     recheckDispatchPg / runPgOutbox — all as the app role. On the
//     unpatched code every one of these 404s / fails, because the action
//     lock and snapshot reads ran before set_config('aletheia.tenant_id').
//   * a non-member still cannot see or execute that tenant's action
//     (fail closed, no execution row);
//   * the default tenant still executes as the app role (migration 012's
//     empty-context -> 'default' behaviour is not broken by the fix).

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
import { newId } from "../../src/server/util.js";
import { executeProtectedActionPg, previewGatePg, type PgGateDeps } from "../../src/server/proofspine/execution-pg.js";
import { recheckDispatchPg, runPgOutbox } from "../../src/server/proofspine/dispatcher-pg.js";
import { seedPgGateFixture, type PgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";
import type { Delivery, Transport, TransportResult } from "../../src/server/transports/types.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const appUrl = process.env["ALETHEIA_TEST_POSTGRES_APP_URL"] ?? "";
const TENANT2 = "tenant2";

interface Ctx {
  admin: PostgresDatabase;
  appPg: PostgresDatabase;
  keystore: KeyStore;
  eventKeys: KeyStore;
  kek: NonNullable<ReturnType<typeof loadContentKek>>;
}

let ctxPromise: Promise<Ctx> | null = null;

async function setup(t: { skip: (msg: string) => void }): Promise<Ctx | null> {
  if (!url || !appUrl) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL / ALETHEIA_TEST_POSTGRES_APP_URL are not set; no real PostgreSQL app-role run in this environment.");
    return null;
  }
  if (!ctxPromise) {
    ctxPromise = (async () => {
      const admin = new PostgresDatabase({ connectionString: url, max: 4 });
      await admin.connect();
      await admin.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      const migrations = await migratePostgres(admin, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
      assert.ok(migrations.applied.length + migrations.verified.length >= 11, `expected 11+ pg migrations, got ${JSON.stringify(migrations)}`);
      // Re-apply the app role's grants on the freshly created tables —
      // the same grants migrations/pg/roles.sql pass 2 applies (the
      // schema reset above dropped the objects they were granted on),
      // including its re-assertion of the migration-008 revokes.
      await admin.exec("GRANT USAGE ON SCHEMA public TO aletheia_app");
      await admin.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO aletheia_app");
      await admin.exec("GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO aletheia_app");
      await admin.exec(`
        DO $$ DECLARE t text; BEGIN
          FOREACH t IN ARRAY ARRAY[
            'events', 'event_attestations', 'contents', 'recommendations',
            'action_revisions', 'policy_versions', 'policy_activations',
            'approvals', 'approval_revocations', 'consents', 'consent_revocations',
            'redaction_reviews', 'gate_evaluations', 'export_receipts',
            'replay_verifications', 'ledger_records', 'manifests'
          ] LOOP
            IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
              EXECUTE format('REVOKE UPDATE, DELETE ON TABLE %I FROM aletheia_app', t);
            END IF;
          END LOOP;
        END $$;`);
      const appPg = new PostgresDatabase({ connectionString: appUrl, max: 8 });
      await appPg.connect();
      const who = await appPg.get<{ current_user: string }>("SELECT current_user");
      assert.equal(who?.current_user, "aletheia_app", "gate deps must run as the app role, not a bypass role");
      const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-tenant-"));
      const keystore = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString()).store;
      const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, new Date().toISOString()).store;
      const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
      assert.ok(kek);
      return { admin, appPg, keystore, eventKeys, kek };
    })();
  }
  return ctxPromise;
}

function appDeps(ctx: Ctx): PgGateDeps {
  return { pg: ctx.appPg, keys: { releaseSigner: new FileKeyStoreAsyncSigner(ctx.keystore), eventKeys: ctx.eventKeys }, contentKek: ctx.kek };
}

/** Seed the standard fixture, then move its matter into tenant2 with the
 * caseworker and reviewer as members (as the migrator, whose policy is
 * permissive — seeding is not the path under test). */
async function seedTenant2Fixture(ctx: Ctx): Promise<PgGateFixture> {
  const fx = await seedPgGateFixture({ pg: ctx.admin, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const now = new Date().toISOString();
  await ctx.admin.transaction(async (client) => {
    await client.query("INSERT INTO tenants (id, display_name, created_at) VALUES ($1, 'Second tenant', $2) ON CONFLICT (id) DO NOTHING", [TENANT2, now]);
    for (const userId of [fx.caseworkerId, fx.reviewerId]) {
      await client.query("INSERT INTO user_tenants (user_id, tenant_id, granted_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [userId, TENANT2, now]);
    }
    await client.query("UPDATE matters SET tenant_id = $1 WHERE id = $2", [TENANT2, fx.matterId]);
  });
  return fx;
}

test("pg tenant RLS: second-tenant member previews, executes and dispatches as aletheia_app", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedTenant2Fixture(ctx);

  // RLS is really active for the app role: with no tenant context set, a
  // pooled app connection resolves to 'default' (migration 012) and the
  // tenant2 matter/action are invisible to it.
  assert.equal((await ctx.appPg.query("SELECT id FROM matters WHERE id = $1", [fx.matterId])).length, 0, "app role must not see tenant2 matter without context");
  assert.equal((await ctx.appPg.query("SELECT id FROM actions WHERE id = $1", [fx.actionId])).length, 0, "app role must not see tenant2 action without context");

  const preview = await previewGatePg(appDeps(ctx), fx.actionId, fx.caseworkerId);
  assert.equal(preview.decision, "PERMIT", "preview of a tenant2 action must not 404 and must PERMIT for its member");

  const res = await executeProtectedActionPg(appDeps(ctx), {
    actionId: fx.actionId,
    requesterId: fx.caseworkerId,
    origin: "api",
    requestId: "req-tenant2-1",
    idempotencyKey: `pg-tenant2-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "PERMIT", JSON.stringify(res.reasons));
  assert.ok(res.executionId);
  const action = await ctx.admin.get<{ status: string }>("SELECT status FROM actions WHERE id = $1", [fx.actionId]);
  assert.equal(action?.status, "executed");
  const auth = await ctx.admin.get<{ tenant_id: string; state: string }>("SELECT tenant_id, state FROM release_authorizations WHERE evaluation_id = $1", [res.evaluationId]);
  assert.equal(auth?.tenant_id, TENANT2);
  assert.equal(auth?.state, "executed");

  // Dispatch recheck as the app role.
  const recheck = await recheckDispatchPg(appDeps(ctx), res.executionId as string, "req-tenant2-dispatch");
  assert.equal(recheck.decision, "PERMIT", JSON.stringify(recheck.reasons));

  // Full dispatch as the app role: claim -> recheck -> freshness -> send.
  const sent: Delivery[] = [];
  const transport: Transport = {
    kind: "webhook",
    target: "https://example.invalid/hook",
    send: async (d) => {
      sent.push(d);
      return { ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "a".repeat(64), message: "" } as TransportResult;
    },
  };
  const fakeApp = {
    pgGate: appDeps(ctx),
    transport,
    log: { info: () => {}, warn: () => {}, error: () => {} },
    config: { webhookTimeoutMs: 5000, dispatchMaxAttempts: 3, institutionName: "Test Legal Aid (synthetic)" },
  } as unknown as Parameters<typeof runPgOutbox>[0];
  const processed = await runPgOutbox(fakeApp, "worker-tenant2");
  assert.equal(processed, 1);
  assert.equal(sent.length, 1, "the tenant2 delivery is sent exactly once");
  const exec = await ctx.admin.get<{ status: string }>("SELECT status FROM executions WHERE id = $1", [res.executionId]);
  assert.equal(exec?.status, "delivered");
  const receipts = await ctx.admin.query<{ outcome: string }>("SELECT outcome FROM export_receipts WHERE execution_id = $1", [res.executionId]);
  assert.deepEqual(receipts.map((r) => r.outcome), ["DELIVERED"]);
});

test("pg tenant RLS: a non-member cannot see or execute another tenant's action", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedTenant2Fixture(ctx);
  // An active caseworker who belongs to no tenant (default only).
  const outsiderId = newId("usr");
  const now = new Date().toISOString();
  await ctx.admin.transaction(async (client) => {
    await client.query(
      "INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES ($1,$2,'Olga Outsider','x','active',$3,$3)",
      [outsiderId, `outsider-${outsiderId.slice(4, 12)}@test.invalid`, now],
    );
    await client.query("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES ($1,'caseworker',NULL,$2)", [outsiderId, now]);
  });

  await assert.rejects(previewGatePg(appDeps(ctx), fx.actionId, outsiderId), /not found/, "non-member preview must fail closed");
  await assert.rejects(
    executeProtectedActionPg(appDeps(ctx), {
      actionId: fx.actionId,
      requesterId: outsiderId,
      origin: "api",
      requestId: "req-tenant2-outsider",
      idempotencyKey: `pg-outsider-${fx.actionId.slice(4, 12)}`,
    }),
    /not found/,
    "non-member execute must fail closed",
  );
  assert.equal((await ctx.admin.query("SELECT id FROM executions WHERE action_id = $1", [fx.actionId])).length, 0, "no execution may be recorded for the outsider");
  const action = await ctx.admin.get<{ status: string }>("SELECT status FROM actions WHERE id = $1", [fx.actionId]);
  assert.equal(action?.status, "submitted", "the tenant2 action is untouched by the outsider's attempts");
});

test("pg tenant RLS: the default tenant still executes as aletheia_app (migration 012 path)", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.admin, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const res = await executeProtectedActionPg(appDeps(ctx), {
    actionId: fx.actionId,
    requesterId: fx.caseworkerId,
    origin: "api",
    requestId: "req-default-tenant-1",
    idempotencyKey: `pg-default-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "PERMIT", JSON.stringify(res.reasons));
  assert.ok(res.executionId);
});
