// HTTP-on-Postgres wiring test (v21 routes cutover, V18-OPS-001).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database. Boots the real server through openAppAsync (Postgres store,
// production gate auto-attached, default policy installed, users created
// natively in Postgres by the auth *Async variants) and drives the full
// human workflow over HTTP — create matter
// and action, submit, redaction review, approval, gate-preview, execute —
// then asserts the rows landed in Postgres and NOT in SQLite, the
// evaluation/execution/outbox chain is present, the audit chain verifies,
// and the dispatcher delivers.
//
// Hermeticity: the test DROPs the public schema first (the database is
// disposable by definition, same contract as postgres-http-gate.test.ts).
// That is required, not incidental: the release gate authenticates the
// whole `system` event chain against the current keystore, and every run
// mints fresh keys — a shared system chain signed by an earlier run's keys
// fails with SYSTEM_EVENT_BAD_SIGNATURE. The database name must contain
// "test" or the test skips instead of dropping anything.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { loadConfig } from "../../src/server/config.js";
import { initializeDeploymentAsync, openAppAsync, type RunningApp } from "../../src/server/app.js";
import { PostgresDatabase } from "../../src/server/db/postgres.js";
import { jsonLogger } from "../../src/server/context.js";
import { createUserAsync } from "../../src/server/auth/users.js";
import { ManualClock } from "../../src/server/util.js";
import { Client, NOTICE_TEXT, PASSWORD } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function disposableDbName(): string | null {
  if (!url) return null;
  try {
    const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
    return /test/i.test(name) ? name : null;
  } catch {
    return null;
  }
}

async function bootPgApp() {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-wiring-"));
  // Unique emails per run: the disposable Postgres database is reused
  // across runs, and a fresh run mints new user ids for the same email —
  // a repeated email under a new id would collide on the Postgres
  // users.email unique constraint.
  const uniq = randomUUID().slice(0, 8);
  // Wall-clock time: PG fixtures are stamped with the app clock, and a
  // clock pinned in the past makes approvals "from the future".
  const clock = new ManualClock(new Date().toISOString());
  const config = loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    {
      passwordHash: { N: 1024, r: 8, p: 1 },
      cookieSecure: false,
      runWorkerInProcess: false,
      dbBusyTimeoutMs: 2000,
      sessionTtlMinutes: 7 * 24 * 60,
      sessionIdleMinutes: 24 * 60,
      institutionName: "Test Legal Aid (synthetic)",
      postgresUrl: url,
    },
  );
  await initializeDeploymentAsync(config, { email: `admin-${uniq}@test.invalid`, displayName: "Admin", password: PASSWORD }, clock);
  const app = await openAppAsync({ config, clock, logger: jsonLogger(process.stdout, true), worker: false });
  const { url: httpUrl } = await app.listen(0, "127.0.0.1");
  const ctx = app.context;
  const sys = { kind: "system" as const, userId: null };
  // Auth lives in Postgres natively (v21 auth cutover): users are created
  // through createUserAsync on the store. The initializeDeploymentAsync
  // admin above was already created natively in Postgres by the same path,
  // so it is looked up here (not created a second time).
  const mk = async (email: string, name: string, roles: ["admin" | "caseworker" | "reviewer"]) => {
    const u = await createUserAsync(ctx, { email, displayName: name, roles, password: PASSWORD }, sys);
    return { id: u.id, email: u.email };
  };
  const users = {
    admin: (await ctx.store.get<{ id: string; email: string }>(`SELECT id, email FROM users WHERE email = 'admin-${uniq}@test.invalid'`)) as { id: string; email: string },
    caseworker: await mk(`caseworker-${uniq}@test.invalid`, "Casey Caseworker", ["caseworker"]),
    reviewer1: await mk(`reviewer1-${uniq}@test.invalid`, "Riley Reviewer", ["reviewer"]),
  };
  return { app, httpUrl, clock, dir, config, ctx, users };
}

const countPg = async (app: RunningApp, sql: string) => Number((await app.context.store.get<{ n: number }>(sql))?.n ?? 0);
// F15 (ADR 048): the former SQLite counter read the migrated assertion
// file. Postgres mode no longer creates that file at all, so the count of
// rows "in SQLite" is 0 by construction — and if a SQLite file ever
// reappears at the configured path, that is itself the failure.
const countLite = (app: RunningApp, _sql: string) => {
  if (existsSync(app.context.config.dbPath)) throw new Error("SQLite file created in Postgres mode (F15 regression)");
  return 0;
};

test("HTTP workflow on Postgres: domain writes land in Postgres, gate permits, delivery happens", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  if (!disposableDbName()) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL does not point at a *test* database; refusing to drop its schema.");
    return;
  }
  // Hermetic reset (see file header): fresh schema, fresh keys, fresh chains.
  const admin = new PostgresDatabase({ connectionString: url, max: 2 });
  await admin.connect();
  await admin.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await admin.close();
  const s = await bootPgApp();
  after(async () => {
    await s.app.close();
    rmSync(s.dir, { recursive: true, force: true });
  });
  const { app, ctx } = s;
  assert.equal(ctx.store.kind, "postgres", "the store must be Postgres when a URL is configured");
  assert.ok(ctx.pgGate, "openAppAsync must attach the production gate on Postgres");

  const before = {
    pgMatters: await countPg(app, "SELECT COUNT(*) AS n FROM matters"),
    pgActions: await countPg(app, "SELECT COUNT(*) AS n FROM actions"),
    pgEvals: await countPg(app, "SELECT COUNT(*) AS n FROM gate_evaluations"),
    pgExecutions: await countPg(app, "SELECT COUNT(*) AS n FROM executions"),
    pgOutbox: await countPg(app, "SELECT COUNT(*) AS n FROM outbox"),
    liteMatters: countLite(app, "SELECT COUNT(*) AS n FROM matters"),
    liteActions: countLite(app, "SELECT COUNT(*) AS n FROM actions"),
  };
  const deliveriesBefore = readdirSync(s.config.deliveryDir).filter((f) => f.endsWith(".json")).length;

  // The reviewer was created natively in Postgres AFTER startup, so the
  // domain write must not fail on the Postgres users FK.
  const cw = new Client(s.httpUrl);
  const rv = new Client(s.httpUrl);
  const adm = new Client(s.httpUrl);
  assert.equal((await cw.login(s.users.caseworker.email)).status, 200);
  assert.equal((await rv.login(s.users.reviewer1.email)).status, 200);
  assert.equal((await adm.login(s.users.admin.email)).status, 200);

  const health = await cw.get("/api/health");
  assert.equal(health.status, 200, `health: ${health.text}`);
  assert.equal(health.body.status, "ok");

  const policies = await cw.get("/api/policies");
  assert.equal(policies.status, 200, `policies: ${policies.text}`);
  assert.equal(policies.body.active.version, 1);

  const matter = await cw.post("/api/matters", { title: "SYNTHETIC wiring matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
  assert.equal(matter.status, 201, `create matter: ${matter.text}`);
  const matterId: string = matter.body.matter.id;

  const action = await cw.post(`/api/matters/${matterId}/actions`, {
    type: "send_client_notice",
    title: "Advice letter",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content: NOTICE_TEXT,
    recommendationId: null,
  });
  assert.equal(action.status, 201, `create action: ${action.text}`);
  const actionId: string = action.body.action.id;

  const submitted = await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 });
  assert.equal(submitted.status, 200, `submit: ${submitted.text}`);

  const detail = await rv.get(`/api/actions/${actionId}`);
  assert.equal(detail.status, 200, `action detail: ${detail.text}`);
  const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
  const review = await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Office phone number is intended." });
  assert.equal(review.status, 201, `redaction review: ${review.text}`);

  const approval = await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate and appropriate." });
  assert.equal(approval.status, 201, `approval: ${approval.text}`);

  const preview = await cw.get(`/api/actions/${actionId}/gate-preview`);
  assert.equal(preview.status, 200, `gate preview: ${preview.text}`);
  assert.equal(preview.body.decision, "PERMIT", `preview must permit: ${preview.text}`);

  const executed = await cw.execute(actionId, {}, `wiring-${randomUUID()}`);
  assert.equal(executed.status, 200, `execute: ${executed.text}`);
  assert.equal(executed.body.decision, "PERMIT");
  assert.ok(executed.body.executionId, "a PERMIT must create an execution");

  const evaluations = await cw.get(`/api/matters/${matterId}/evaluations`);
  assert.equal(evaluations.status, 200, `evaluations: ${evaluations.text}`);
  assert.equal(evaluations.body.evaluations.length, 1);
  // The list spreads the envelope, so the id lives under payload.
  const evaluationId: string = evaluations.body.evaluations[0].payload.evaluationId;
  const one = await cw.get(`/api/evaluations/${evaluationId}`);
  assert.equal(one.status, 200, `evaluation detail: ${one.text}`);
  assert.equal(one.body.signatureCheck.valid, true);

  const audit = await adm.get(`/api/audit/events?scope=matter:${matterId}`);
  assert.equal(audit.status, 200, `audit events: ${audit.text}`);
  assert.equal(audit.body.chain.valid, true, `audit chain must verify: ${JSON.stringify(audit.body.chain.errors)}`);
  assert.ok(audit.body.events.length >= 4, "matter.created, action.created, action.submitted and action.executed events");

  const chains = await adm.get("/api/audit/chains");
  assert.equal(chains.status, 200, `audit chains: ${chains.text}`);
  assert.ok((chains.body.chains as { valid: boolean }[]).every((c) => c.valid), "every chain must verify");

  // Postgres is the system of record: rows are there, SQLite has none new.
  assert.equal((await countPg(app, "SELECT COUNT(*) AS n FROM matters")) - before.pgMatters, 1);
  assert.equal((await countPg(app, "SELECT COUNT(*) AS n FROM actions")) - before.pgActions, 1);
  assert.equal((await countPg(app, "SELECT COUNT(*) AS n FROM gate_evaluations")) - before.pgEvals, 1);
  assert.equal((await countPg(app, "SELECT COUNT(*) AS n FROM executions")) - before.pgExecutions, 1);
  assert.equal((await countPg(app, "SELECT COUNT(*) AS n FROM outbox")) - before.pgOutbox, 1);
  assert.equal(countLite(app, "SELECT COUNT(*) AS n FROM matters") - before.liteMatters, 0, "no matter row may land in SQLite");
  assert.equal(countLite(app, "SELECT COUNT(*) AS n FROM actions") - before.liteActions, 0, "no action row may land in SQLite");
  const pgReviewer = await countPg(app, `SELECT COUNT(*) AS n FROM users WHERE id = '${s.users.reviewer1.id}'`);
  assert.equal(pgReviewer, 1, "the runtime-created reviewer must exist natively in Postgres");
  assert.equal(countLite(app, `SELECT COUNT(*) AS n FROM users WHERE id = '${s.users.reviewer1.id}'`), 0, "the runtime-created reviewer must not exist in SQLite");

  await app.tick();
  // The dispatch recheck records a second, dispatch-phase evaluation.
  // Under the frozen test clock both evaluations share evaluated_at, so
  // this also proves the phase-lifecycle tiebreak orders them
  // [execute, dispatch] on Postgres (not random-id order).
  const afterTick = await cw.get(`/api/actions/${actionId}`);
  assert.equal(afterTick.status, 200, `action detail after tick: ${afterTick.text}`);
  assert.equal(afterTick.body.action.status, "delivered");
  assert.deepEqual(
    (afterTick.body.evaluations as { phase: string; decision: string }[]).map((e) => `${e.phase}:${e.decision}`),
    ["execute:PERMIT", "dispatch:PERMIT"],
  );
  const deliveriesAfter = readdirSync(s.config.deliveryDir).filter((f) => f.endsWith(".json")).length;
  assert.ok(deliveriesAfter > deliveriesBefore, "the dispatcher must deliver the permitted action");
});

// NOTE: the production-role startup path (openAppAsync as aletheia_app
// with ALETHEIA_PG_AUTO_MIGRATE=0, migrations applied separately as
// migrator) is verified manually, not in this file: it needs the
// superuser-applied roles.sql table grants on the migrated schema, which
// a test running as migrator cannot grant for itself. See
// evidence/v21/pg-wiring.log for the recorded run.
