// SPDX-License-Identifier: MPL-2.0
// v23 Phase 6 (F13) — Postgres row-level security, CI route.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL (migrator: schema + seed)
// and ALETHEIA_TEST_POSTGRES_APP_URL (aletheia_app: the role under test)
// are set; otherwise every test skips, like the other PG suites.
// NOT RUN LOCALLY in the build environment (no local Postgres server
// exists) — no result is claimed for it here; CI supplies the verdict.
//
// What it proves against real PostgreSQL with migration 022 applied:
//   * every tenant-scoped table has RLS ENABLED and FORCED, with an
//     app-role tenant policy (inventory checked against pg_class /
//     pg_policies, not against the migration text);
//   * the app role with NO tenant context reads ZERO rows from every
//     tenant-scoped table (the migration-012 COALESCE-to-'default'
//     fallback is gone) — and likewise with an EMPTY context (the SET
//     LOCAL restore artifact);
//   * with the context set to a tenant, the app role sees exactly that
//     tenant's rows and cannot write another tenant's rows;
//   * the crypto-shred purge runs as the migrator: the matter key is
//     destroyed, the purge event is anchored in the transparency log,
//     and a legal hold blocks it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { PostgresStore } from "../../src/server/db/store.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { ensureMatterDataKeyAsync, storeMatterContentCopyAsync, getMatterContentCopyAsync } from "../../src/server/domain/matter-keys.js";
import { purgeMatterContentAsync } from "../../src/server/domain/retention.js";
import { seedPgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const appUrl = process.env["ALETHEIA_TEST_POSTGRES_APP_URL"] ?? "";

const TENANT_SCOPED = [
  "matters", "actions", "action_revisions", "release_authorizations",
  "recommendations", "approvals", "approval_revocations", "consents",
  "consent_revocations", "redaction_reviews", "gate_evaluations",
  "executions", "export_receipts", "replay_verifications",
  "ledger_records", "manifests", "matter_acl", "legal_holds",
  "matter_data_keys", "matter_content_copies", "matter_purges",
  "matter_purged_contents", "contents", "content_envelopes",
];

interface Ctx {
  admin: PostgresDatabase;
  appPg: PostgresDatabase;
  store: PostgresStore;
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
      await migratePostgres(admin, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
      await admin.exec("GRANT USAGE ON SCHEMA public TO aletheia_app");
      await admin.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO aletheia_app");
      await admin.exec("GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO aletheia_app");
      const appPg = new PostgresDatabase({ connectionString: appUrl, max: 4 });
      await appPg.connect();
      const who = await appPg.get<{ current_user: string }>("SELECT current_user");
      assert.equal(who?.current_user, "aletheia_app", "the role under test must be aletheia_app");
      const store = new PostgresStore(url);
      await store.connect();
      const dir = mkdtempSync(join(tmpdir(), "aletheia-phase6-pg-"));
      const { store: eventKeys } = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString());
      store.bindMatterEventSigner(eventKeys);
      const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
      assert.ok(kek);
      return { admin, appPg, store, kek };
    })();
  }
  return ctxPromise;
}

/** Count rows the app role can see on a fresh connection (no tenant context ever set). */
async function appCount(appPg: PostgresDatabase, table: string): Promise<number> {
  const row = await appPg.get<{ n: string }>(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(row?.n ?? -1);
}

test("F13 PG: every tenant-scoped table has RLS enabled + forced with an app tenant policy", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const rows = await ctx.admin.all<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
    "SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace",
  );
  const byName = new Map(rows.map((r) => [r.relname, r]));
  for (const table of TENANT_SCOPED) {
    const row = byName.get(table);
    assert.ok(row, `${table} exists`);
    assert.equal(row.relrowsecurity, true, `${table}: RLS enabled`);
    assert.equal(row.relforcerowsecurity, true, `${table}: RLS forced`);
  }
  const policies = await ctx.admin.all<{ tablename: string; policyname: string }>(
    "SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public'",
  );
  for (const table of TENANT_SCOPED) {
    assert.ok(
      policies.some((p) => p.tablename === table && p.policyname.includes("tenant")),
      `${table}: an app-role tenant policy exists`,
    );
  }
});

test("F13 PG: app role with NO tenant context reads ZERO rows; with a context, exactly that tenant's", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.admin, eventKeys: ctx.store.eventKeys as KeyStore, contentKek: ctx.kek });
  // The fixture's matter lives in the 'default' tenant; seed a second tenant's matter too.
  const now = new Date().toISOString();
  await ctx.admin.transaction(async (client) => {
    await client.query("INSERT INTO tenants (id, display_name, created_at) VALUES ('tenant-b', 'Tenant B', $1) ON CONFLICT (id) DO NOTHING", [now]);
    await client.query(
      "INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at, tenant_id) VALUES ('mat_b0000000000000000000000000001', 'M-B-1', 'B matter', 'housing', 'B', 'B', 'open', 1, $1, $2, $2, 'tenant-b')",
      [fx.caseworkerId, now],
    );
  });

  // No context at all (fresh pooled connection, nothing set): zero rows everywhere scoped.
  for (const table of TENANT_SCOPED) {
    assert.equal(await appCount(ctx.appPg, table), 0, `${table}: no-context app role must read zero rows`);
  }
  // Empty-string context (the SET LOCAL restore artifact) is also nothing.
  await ctx.appPg.transaction(async (client) => {
    await client.query("SELECT set_config('aletheia.tenant_id', '', true)");
    const row = (await client.query<{ n: string }>("SELECT COUNT(*) AS n FROM matters")).rows[0];
    assert.equal(Number(row?.n ?? -1), 0, "empty context reads zero matters");
  });
  // Context = 'default': the fixture matter is visible, tenant-b's is not.
  await ctx.appPg.transaction(async (client) => {
    await client.query("SELECT set_config('aletheia.tenant_id', 'default', true)");
    const ids = (await client.query<{ id: string }>("SELECT id FROM matters")).rows.map((r) => r.id);
    assert.ok(ids.includes(fx.matterId), "default context sees the default matter");
    assert.ok(!ids.includes("mat_b0000000000000000000000000001"), "default context does NOT see tenant-b's matter");
  });
  // Context = 'tenant-b': only tenant-b's matter.
  await ctx.appPg.transaction(async (client) => {
    await client.query("SELECT set_config('aletheia.tenant_id', 'tenant-b', true)");
    const ids = (await client.query<{ id: string }>("SELECT id FROM matters")).rows.map((r) => r.id);
    assert.deepEqual(ids, ["mat_b0000000000000000000000000001"], "tenant-b context sees exactly tenant-b's matter");
    // Updating another tenant's (invisible) row affects zero rows, and
    // inserting a row for another tenant is refused by WITH CHECK.
    const upd = await client.query("UPDATE matters SET title = 'x' WHERE id = $1", [fx.matterId]);
    assert.equal(upd.rowCount ?? 0, 0, "cross-tenant update touches no rows");
    await assert.rejects(
      client.query(
        "INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at, tenant_id) VALUES ('mat_x0000000000000000000000000001', 'M-X-1', 'X', 'housing', 'X', 'X', 'open', 1, $1, $2, $2, 'default')",
        [fx.caseworkerId, now],
      ),
      /row-level security|violates/i,
    );
  });
});

test("F13 PG: crypto-shred purge as migrator destroys the matter key, anchors the event; hold blocks", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.admin, eventKeys: ctx.store.eventKeys as KeyStore, contentKek: ctx.kek });
  const store = ctx.store;
  const now = new Date().toISOString();
  // Per-matter key + sealed copy for the fixture matter.
  await store.transaction(async (tx) => {
    const dek = await ensureMatterDataKeyAsync(tx, fx.matterId, ctx.kek, now);
    assert.ok(dek, "matter data key created");
    await storeMatterContentCopyAsync(tx, fx.matterId, "synthetic purge-test body", ctx.kek, now);
  });
  const bodyHash = (await import("../../src/server/crypto/hash.js")).sha256Hex("synthetic purge-test body");
  const before = await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM matter_content_copies WHERE matter_id = ?", fx.matterId);
  assert.equal(Number(before?.n ?? 0), 1, "sealed copy stored");
  const readBack = await store.transaction((tx) => getMatterContentCopyAsync(tx, fx.matterId, bodyHash, ctx.kek));
  assert.equal(readBack?.body, "synthetic purge-test body", "sealed copy decrypts before the purge");

  // Make the matter purge-eligible: closed + retention 0 (direct migrator writes).
  await ctx.admin.transaction(async (client) => {
    await client.query("INSERT INTO ledger_records (id, matter_id, envelope_json, envelope_hash, created_at) VALUES ('led_phase6', $1, '{}', 'x', $2) ON CONFLICT (id) DO NOTHING", [fx.matterId, now]);
    await client.query("UPDATE matters SET status = 'closed', updated_at = '2020-01-01T00:00:00.000Z' WHERE id = $1", [fx.matterId]);
    await client.query("UPDATE retention_policies SET retain_years = 0 WHERE scope = 'matter'");
    await client.query("INSERT INTO legal_holds (id, matter_id, reason, created_by, created_at) VALUES ('hld_phase6', $1, 'phase6 hold', $2, $3)", [fx.matterId, fx.caseworkerId, now]);
  });
  await assert.rejects(
    () => purgeMatterContentAsync(store, fx.matterId, { kind: "user", userId: fx.caseworkerId }, new Date().toISOString()),
    (e: unknown) => (e as { code?: string }).code === "LEGAL_HOLD_ACTIVE",
  );
  await ctx.admin.transaction(async (client) => {
    await client.query("UPDATE legal_holds SET released_at = $1, released_by = $2 WHERE id = 'hld_phase6'", [now, fx.caseworkerId]);
  });
  const purged = await purgeMatterContentAsync(store, fx.matterId, { kind: "user", userId: fx.caseworkerId }, new Date().toISOString());
  assert.equal(purged.matterKeyDestroyed, true, "matter key destroyed");
  assert.ok(purged.logLeafIndex !== null && purged.logLeafIndex >= 0, "purge event anchored in the transparency log");
  const keyRow = await store.get<{ destroyed_at: string | null; wrapped_key: string }>("SELECT destroyed_at, wrapped_key FROM matter_data_keys WHERE matter_id = ?", fx.matterId);
  assert.ok(keyRow?.destroyed_at && keyRow.wrapped_key === "", "wrapped key material is gone");
  const after = await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM matter_content_copies WHERE matter_id = ?", fx.matterId);
  assert.equal(Number(after?.n ?? -1), 0, "sealed copies deleted");
  const logRow = await store.get("SELECT 1 FROM transparency_log_entries WHERE record_kind = 'purge_event' AND record_id = ?", purged.purgeId);
  assert.ok(logRow, "purge event present in the transparency log");
});
