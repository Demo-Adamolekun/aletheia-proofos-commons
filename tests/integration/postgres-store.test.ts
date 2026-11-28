// Postgres system-of-record proof test (v21 cutover, V18-OPS-001 / V18-ID-006).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database
// (migrator role, e.g. postgres://aletheia_migrator:PASSWORD@127.0.0.1:5432/aletheia_test).
// Otherwise the test passes with a recorded skip. The database is assumed
// bootstrapped (roles.sql grants + migrations/pg applied, incl. 008); this
// test does NOT drop the schema, so it can run alongside the other
// Postgres tests under --test-concurrency=1.
//
// What it proves, against real PostgreSQL 16:
//   1. The async domain API (createMatter / createAction / submit /
//      recommendation / consent / approval / redaction review) runs
//      end-to-end on PostgresStore, with SERIALIZABLE transactions and a
//      signed, contiguous hash chain per matter scope.
//   2. The same flow runs unchanged on the SqliteStore fallback.
//   3. A failed transaction rolls back (no partial domain write).
//   4. The app role cannot UPDATE/DELETE the append-only tables
//      (has_table_privilege, plus a live 42501 attempt when
//      ALETHEIA_TEST_POSTGRES_APP_URL is set) but keeps SELECT/INSERT
//      there and UPDATE on lifecycle tables (executions, outbox, matters).
//   5. openAppAsync fails closed when Postgres is unreachable.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { PostgresStore, type Store } from "../../src/server/db/store.js";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";
import { installDefaultPolicyAsync } from "../../src/server/domain/policies.js";
import { createMatterAsync, getMatterRowAsync, listMattersAsync } from "../../src/server/domain/matters.js";
import { createActionAsync, submitActionAsync, getActionRowAsync } from "../../src/server/domain/actions.js";
import { recordHumanRecommendationAsync, listRecommendationsAsync } from "../../src/server/domain/recommendations.js";
import { recordConsentAsync, listConsentsAsync } from "../../src/server/domain/consents.js";
import { recordApprovalAsync, listApprovalsAsync } from "../../src/server/domain/approvals.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { openAppAsync } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import type { AppContext } from "../../src/server/context.js";
import type { SessionUser } from "../../src/server/auth/users.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const appUrl = process.env["ALETHEIA_TEST_POSTGRES_APP_URL"] ?? "";

const NOW = "2026-11-23T12:00:00.000Z";
const CONTENT = "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.";

async function seedUsers(store: Store, suffix: string): Promise<{ caseworker: string; reviewer: string }> {
  const cw = `usr_cw_${suffix}`;
  const rv = `usr_rv_${suffix}`;
  for (const [id, email, name, role] of [
    [cw, `cw-${suffix}@test.invalid`, "Case Worker", "caseworker"],
    [rv, `rv-${suffix}@test.invalid`, "Rev One", "reviewer"],
  ] as const) {
    await store.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)", id, email, name, NOW, NOW);
    await store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, id, NOW);
  }
  return { caseworker: cw, reviewer: rv };
}

/** The full domain write flow, run identically on Postgres and on SQLite. */
async function domainFlow(app: AppContext, suffix: string) {
  const store = app.store;
  const users = await seedUsers(store, suffix);
  const actor = { kind: "user" as const, userId: users.caseworker };
  const active = await installDefaultPolicyAsync(app, { kind: "system", userId: null });
  assert.equal(active.policyId, "release-policy");
  const matter = await createMatterAsync(app, { title: `PG cutover matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic cutover matter.", isSynthetic: true }, actor);
  assert.equal(matter.status, "open");
  const action = await createActionAsync(app, matter.id, {
    type: "send_client_notice",
    title: "Client notice",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content: CONTENT,
    recommendationId: null,
  }, actor);
  assert.equal(action.status, "draft");
  const submitted = await submitActionAsync(app, action.id, { expectedRevision: 1 }, actor);
  assert.equal(submitted.status, "submitted");
  const reviewer = { id: users.reviewer, displayName: "Rev One", roles: ["reviewer"] } as unknown as SessionUser;
  const review = await recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "No findings." }, reviewer);
  assert.equal(review.decision, "cleared");
  const approval = await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewer);
  assert.equal(approval.decision, "approve");
  const consent = await recordConsentAsync(app, matter.id, {
    subjectName: "Jordan Example", scope: ["send_client_notice"], recipient: null,
    method: "written", evidenceReference: "FORM-1", grantedAt: null, expiresAt: null,
  }, actor);
  assert.equal(consent.matterId, matter.id);
  const rec = await recordHumanRecommendationAsync(app, matter.id, {
    summary: "Send the notice.", rationale: "Routine update.", proposedActionType: "send_client_notice",
    proposedRecipientKind: "client", draftContent: CONTENT, risks: [],
  }, actor);
  assert.equal(rec.integrityVerified, true);

  // Reads back through the same store.
  assert.equal((await getMatterRowAsync(store, matter.id)).id, matter.id);
  assert.equal((await getActionRowAsync(store, action.id)).status, "submitted");
  assert.equal((await listMattersAsync(store)).some((m) => m.id === matter.id), true);
  const approvals = await listApprovalsAsync(store, action.id);
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0]?.integrityVerified, true);
  assert.equal(approvals[0]?.revocation, null);
  const consents = await listConsentsAsync(app, matter.id);
  assert.equal(consents.length, 1);
  assert.equal(consents[0]?.status, "active");
  assert.equal((await listRecommendationsAsync(app, matter.id)).length, 1);

  // Hash chain for the matter scope: contiguous seq from 1, prev links hold.
  const events = await store.all<{ seq: number; prev_hash: string | null; event_hash: string }>(
    "SELECT seq, prev_hash, event_hash FROM events WHERE scope = ? ORDER BY seq ASC", `matter:${matter.id}`,
  );
  assert.ok(events.length >= 6, `expected >=6 matter events, got ${events.length}`);
  let prev: string | null = null;
  events.forEach((e, i) => {
    assert.equal(Number(e.seq), i + 1);
    assert.equal(e.prev_hash, prev);
    prev = e.event_hash;
  });
  return { matterId: matter.id, actionId: action.id, users };
}

const APPEND_ONLY = [
  "events", "event_attestations", "contents", "recommendations", "action_revisions",
  "policy_versions", "policy_activations", "approvals", "approval_revocations",
  "consents", "consent_revocations", "redaction_reviews", "gate_evaluations",
  "export_receipts", "replay_verifications", "ledger_records", "manifests",
];

test("postgres store: domain flow on Postgres, then identically on SQLite", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const pg = new PostgresDatabase({ connectionString: url });
  await pg.connect();
  try {
    const migrations = await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
    assert.ok(migrations.verified.includes("008_v21_app_role_hardening.sql") || migrations.applied.includes("008_v21_app_role_hardening.sql"),
      `migration 008 must be applied: ${JSON.stringify(migrations)}`);
  } finally {
    await pg.close();
  }

  const env: TestEnv = await startTestEnv();
  t.after(() => env.close());
  const pgStore = new PostgresStore(url);
  await pgStore.connect();
  t.after(() => pgStore.close());
  const eventKeys = env.app.context.db.signedEventKeyStore;
  assert.ok(eventKeys, "harness app must have a matter-event signer bound");
  pgStore.bindMatterEventSigner(eventKeys);
  const pgApp: AppContext = { ...env.app.context, store: pgStore };
  const suffix = `pg${Date.now().toString(36)}`;
  const pgFlow = await domainFlow(pgApp, suffix);

  // The same flow on the SQLite fallback store (the harness app's own store).
  const sqliteApp: AppContext = env.app.context;
  assert.equal(sqliteApp.store.kind, "sqlite");
  await domainFlow(sqliteApp, `lite${Date.now().toString(36)}`);

  // A failed transaction rolls back: the matter created inside it is gone.
  const doomed = `mat_doomed_${suffix}`;
  await assert.rejects(
    pgStore.transaction(async (tx) => {
      await tx.run("INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'open', 1, ?, ?, ?)",
        doomed, `REF-${suffix}`, "Doomed", "other", "Nobody", "rolls back", pgFlow.users.caseworker, NOW, NOW);
      throw new Error("rollback probe");
    }),
    /rollback probe/,
  );
  assert.equal(await pgStore.get("SELECT id FROM matters WHERE id = ?", doomed), undefined);

  // Explicit row lock (SELECT ... FOR UPDATE) inside a SERIALIZABLE transaction.
  const locked = await pgStore.transaction(async (tx) => {
    const row = await tx.get<{ id: string }>("SELECT id FROM matters WHERE id = ? FOR UPDATE", pgFlow.matterId);
    return row?.id ?? null;
  }, { isolation: "SERIALIZABLE" });
  assert.equal(locked, pgFlow.matterId);
});

test("postgres roles: app cannot UPDATE/DELETE append-only tables", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const pg = new PostgresDatabase({ connectionString: url });
  await pg.connect();
  try {
    // Self-sufficient: re-assert the deploy-time grants before checking
    // them. The shared harness drops the schema without restoring grants,
    // and under bun's test order this file can run before the migration /
    // retention tests that re-apply them — without this, the privilege
    // assertions below see unrestored grants and fail for ordering reasons
    // only. Same grant block as restoreGrants() in
    // postgres-migration.test.ts (roles.sql broad grants, then 008 narrows).
    await pg.exec("GRANT USAGE, CREATE ON SCHEMA public TO aletheia_migrator");
    await pg.exec("GRANT USAGE ON SCHEMA public TO aletheia_app");
    await pg.exec("GRANT USAGE ON SCHEMA public TO aletheia_auditor");
    await pg.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO aletheia_app");
    await pg.exec("GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO aletheia_app");
    await pg.exec("GRANT SELECT ON ALL TABLES IN SCHEMA public TO aletheia_auditor");
    await pg.exec("REVOKE ALL ON TABLE schema_migrations FROM aletheia_app");
    await pg.exec("GRANT SELECT ON TABLE schema_migrations TO aletheia_app");
    await pg.exec(readFileSync(join(process.cwd(), "migrations", "pg", "008_v21_app_role_hardening.sql"), "utf8"));
    for (const table of APPEND_ONLY) {
      const upd = await pg.get<{ ok: boolean }>("SELECT has_table_privilege('aletheia_app', $1, 'UPDATE') AS ok", [`public.${table}`]);
      const del = await pg.get<{ ok: boolean }>("SELECT has_table_privilege('aletheia_app', $1, 'DELETE') AS ok", [`public.${table}`]);
      const sel = await pg.get<{ ok: boolean }>("SELECT has_table_privilege('aletheia_app', $1, 'SELECT') AS ok", [`public.${table}`]);
      const ins = await pg.get<{ ok: boolean }>("SELECT has_table_privilege('aletheia_app', $1, 'INSERT') AS ok", [`public.${table}`]);
      assert.equal(upd?.ok, false, `aletheia_app must not UPDATE ${table}`);
      assert.equal(del?.ok, false, `aletheia_app must not DELETE ${table}`);
      assert.equal(sel?.ok, true, `aletheia_app must SELECT ${table}`);
      assert.equal(ins?.ok, true, `aletheia_app must INSERT ${table}`);
    }
    // Lifecycle tables keep UPDATE (dispatcher status transitions, domain writes).
    for (const table of ["executions", "outbox", "matters", "actions", "users"]) {
      const upd = await pg.get<{ ok: boolean }>("SELECT has_table_privilege('aletheia_app', $1, 'UPDATE') AS ok", [`public.${table}`]);
      assert.equal(upd?.ok, true, `aletheia_app must UPDATE ${table}`);
    }
    const mig = await pg.get<{ ok: boolean }>("SELECT has_table_privilege('aletheia_app', 'public.schema_migrations', 'UPDATE') AS ok");
    assert.equal(mig?.ok, false, "aletheia_app must not UPDATE schema_migrations");

    // Live attempt as the app role, when an app-role URL is supplied:
    // expect a 42501 denial, recorded — not a trigger error, not a success.
    if (appUrl) {
      const appDb = new PostgresStore(appUrl);
      await appDb.connect();
      try {
        await assert.rejects(appDb.run("UPDATE events SET event_type = 'x' WHERE false"), (e: unknown) => (e as { code?: string }).code === "42501");
        await assert.rejects(appDb.run("DELETE FROM contents WHERE false"), (e: unknown) => (e as { code?: string }).code === "42501");
      } finally {
        await appDb.close();
      }
    } else {
      t.skip("ALETHEIA_TEST_POSTGRES_APP_URL is not set; live app-role denial attempt not run (privilege state above is the proof).");
    }
  } finally {
    await pg.close();
  }
});

test("openAppAsync fails closed when Postgres is unreachable", async () => {
  const config = loadConfig({}, { postgresUrl: "postgres://aletheia_app:x@127.0.0.1:59999/aletheia_test" });
  await assert.rejects(openAppAsync({ config }), /PostgreSQL is unreachable/);
});
