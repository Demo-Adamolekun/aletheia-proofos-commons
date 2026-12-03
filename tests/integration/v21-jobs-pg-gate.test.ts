// v21 jobs (schedule/cancel/runDueJobsAsync) and the Postgres gate
// attach/migrate branches — Async-only (v21 full cutover).
//
// The harness tests run on the SqliteStore (startTestEnv builds a
// SqliteStore over the same SQLite database), so schedule/cancel/list
// exercise the Async store path there. The gate tests run against the
// real Postgres 16.15 on 127.0.0.1:5432 when ALETHEIA_TEST_POSTGRES_URL
// is set to a disposable database; they skip otherwise (nothing is
// hand-simulated). The last test boots a real Postgres app through
// openAppAsync and proves the ADR 016 FK failure is fixed: scheduling a
// Postgres-native action writes the job row to Postgres (not SQLite)
// and the runner executes it through the Postgres gate.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync, copyFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTestEnv, preparedNotice, Client, NOTICE_TEXT, PASSWORD } from "../helpers/harness.js";
import { ManualClock, newId } from "../../src/server/util.js";
import { scheduleExecutionAsync, cancelJobAsync, runDueJobsAsync, listJobsAsync, listOutboxAsync } from "../../src/server/proofspine/jobs.js";
import { cancelActionAsync } from "../../src/server/domain/actions.js";
import { finalizeMatterAsync } from "../../src/server/proofspine/ledger.js";
import { attachPostgresGate, detachPostgresGate } from "../../src/server/db/pg-gate.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { seedPgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";
import { loadConfig } from "../../src/server/config.js";
import { initializeDeploymentAsync, openAppAsync, type RunningApp } from "../../src/server/app.js";
import { jsonLogger } from "../../src/server/context.js";
import { createUserAsync, loadUserByEmailAsync } from "../../src/server/auth/users.js";
import type { AppContext } from "../../src/server/context.js";
import type { SessionUser } from "../../src/server/auth/users.js";
import { AppError } from "../../src/server/util.js";

type PgJobCtx = AppContext & { pgGate: NonNullable<AppContext["pgGate"]> };

/** scheduleExecutionAsync/cancelJobAsync only read id + roles; build a SessionUser-shaped value. */
function asUser(id: string, roles: string[]): SessionUser {
  return { id, roles } as unknown as SessionUser;
}

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const KEK_B64 = randomBytes(32).toString("base64");
const MIGRATIONS = join(process.cwd(), "migrations", "pg");

// ---------------------------------------------------------------------------
// scheduleExecutionAsync / cancelJobAsync / listJobsAsync / listOutboxAsync (harness)
// ---------------------------------------------------------------------------

test("scheduleExecutionAsync rejects an invalid, past, and too-far runAt", async () => {
  const env = await startTestEnv();
  try {
    const { actionId } = await preparedNotice(env, { approve: false });
    const app = env.app.context;
    const user = asUser(env.users.caseworker.id, ["caseworker"]);
    await assert.rejects(() => scheduleExecutionAsync(app, actionId, "not-a-date", user), (e: unknown) => e instanceof AppError && e.code === "INVALID_DATE");
    await assert.rejects(() => scheduleExecutionAsync(app, actionId, new Date(env.clock.now().getTime() - 120_000).toISOString(), user), (e: unknown) => e instanceof AppError && e.code === "INVALID_DATE");
    await assert.rejects(() => scheduleExecutionAsync(app, actionId, new Date(env.clock.now().getTime() + 31 * 24 * 3600_000).toISOString(), user), (e: unknown) => e instanceof AppError && e.code === "INVALID_DATE");
  } finally {
    await env.close();
  }
});

test("scheduleExecutionAsync accepts a near-future runAt and listJobsAsync/listOutboxAsync see it", async () => {
  const env = await startTestEnv();
  try {
    const { actionId, matterId } = await preparedNotice(env, { approve: false });
    const app = env.app.context;
    const user = asUser(env.users.caseworker.id, ["caseworker"]);
    const runAt = new Date(env.clock.now().getTime() + 60_000).toISOString();
    const job = await scheduleExecutionAsync(app, actionId, runAt, user);
    assert.equal(job.status, "scheduled");
    assert.equal(job.actionId, actionId);
    const jobs = (await listJobsAsync(app)) as unknown as { id: string; matter_id: string }[];
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]?.id, job.id);
    assert.equal(jobs[0]?.matter_id, matterId);
    assert.deepEqual(await listOutboxAsync(app), []);
  } finally {
    await env.close();
  }
});

test("scheduleExecutionAsync refuses a closed matter and a non-schedulable action", async () => {
  const env = await startTestEnv();
  try {
    const { actionId, matterId } = await preparedNotice(env);
    const app = env.app.context;
    const user = asUser(env.users.caseworker.id, ["caseworker"]);
    const runAt = new Date(env.clock.now().getTime() + 60_000).toISOString();
    // Close the matter through the real path: cancel its only action, then
    // finalize (direct status flips are blocked: closing a matter requires
    // a MatterLedgerRecord).
    const actor = { kind: "user" as const, userId: env.users.caseworker.id };
    await cancelActionAsync(app, actionId, "no longer needed", actor, ["caseworker"]);
    await finalizeMatterAsync(app, matterId, "closing for test", env.users.admin.id);
    await assert.rejects(() => scheduleExecutionAsync(app, actionId, runAt, user), (e: unknown) => e instanceof AppError && e.code === "MATTER_CLOSED");
    // A second matter: cancel the approved action, then it is no longer
    // draft/submitted. (Executing it would need the Postgres gate, which
    // the plain harness does not attach; cancelling moves it out of the
    // schedulable states through the same Async path.)
    const second = await preparedNotice(env);
    await cancelActionAsync(app, second.actionId, "no longer needed", actor, ["caseworker"]);
    await assert.rejects(() => scheduleExecutionAsync(app, second.actionId, runAt, user), (e: unknown) => e instanceof AppError && e.code === "ACTION_NOT_SCHEDULABLE");
  } finally {
    await env.close();
  }
});

test("cancelJobAsync: not found, forbidden, not cancellable, then success", async () => {
  const env = await startTestEnv();
  try {
    const { actionId } = await preparedNotice(env, { approve: false });
    const app = env.app.context;
    const owner = asUser(env.users.caseworker.id, ["caseworker"]);
    const other = asUser(env.users.caseworker2.id, ["caseworker"]);
    const admin = asUser(env.users.admin.id, ["admin"]);
    const runAt = new Date(env.clock.now().getTime() + 60_000).toISOString();
    await assert.rejects(() => cancelJobAsync(app, "job-nope", owner), (e: unknown) => e instanceof AppError && e.status === 404);
    const job = await scheduleExecutionAsync(app, actionId, runAt, owner);
    await assert.rejects(() => cancelJobAsync(app, job.id, other), (e: unknown) => e instanceof AppError && e.status === 403);
    const cancelled = await cancelJobAsync(app, job.id, owner);
    assert.equal(cancelled.status, "cancelled");
    await assert.rejects(() => cancelJobAsync(app, job.id, owner), (e: unknown) => e instanceof AppError && e.code === "JOB_NOT_CANCELLABLE");
    // An admin may cancel someone else's scheduled job.
    const job2 = await scheduleExecutionAsync(app, actionId, runAt, owner);
    assert.equal((await cancelJobAsync(app, job2.id, admin)).status, "cancelled");
    // Cancelled jobs do not run.
    assert.deepEqual(await runDueJobsAsync(app), { ran: 0, permitted: 0, denied: 0 });
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// runDueJobsAsync over the Postgres gate
// ---------------------------------------------------------------------------

async function pgJobEnv(t: { skip: (msg: string) => void }) {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  // startTestEnv drops the schema first when postgresUrl is set (hermetic
  // reset, same contract as pg-http-wiring.test.ts): the init admin is
  // only created when `users` is empty, so booting against a users table
  // left behind by another PG test would fail the harness lookup
  // ("init admin not found in the store"). NOTE: postgresUrl is a
  // top-level startTestEnv option, not a configOverride — passing it via
  // configOverrides boots the sync SQLite app while the admin lands in
  // Postgres, and the harness lookup then fails the same way.
  const env = await startTestEnv({ postgresUrl: PG_URL, configOverrides: { contentKekBase64: KEK_B64 } });
  // openAppAsync attaches the production gate itself when the store is
  // Postgres (v21 proofspine cutover), so there is nothing to attach
  // here — calling attachPostgresGate again throws "already attached".
  const ctx = env.app.context;
  const kek = loadContentKek({ kekBase64: KEK_B64, kekFile: null });
  assert.ok(kek);
  assert.ok(ctx.pgGate, "openAppAsync must attach the production gate on Postgres");
  // F15 (ADR 048): context.db is null in Postgres mode — the matter-event
  // signer is read from the supported store surface instead.
  const eventKeys = ctx.store.eventKeys;
  assert.ok(eventKeys, "matter-event signer bound");
  // NOTE: the app clock is pinned to wall time AFTER fixtures are seeded
  // (in each test): the fixture stamps rows with the wall clock, and a
  // clock set before seeding makes approvals "from the future"
  // (APPROVAL_NOT_YET_VALID).
  return { env, ctx: ctx as PgJobCtx, kek, eventKeys };
}

async function insertJob(ctx: PgJobCtx, fx: { matterId: string; actionId: string; caseworkerId: string; contentHash: string }) {
  const now = ctx.clock.now().toISOString();
  const store = ctx.store;
  // The scheduled_jobs row FK-references users/matters/actions in the
  // store, so mirror the PG fixture's ids as stub rows first. The async
  // runner only reads the job row; the PG gate reads Postgres.
  await store.run("INSERT OR IGNORE INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'x', 'active', ?, ?)",
    fx.caseworkerId, `pg-${fx.caseworkerId.slice(4, 12)}@test.invalid`, "PG Caseworker", now, now);
  await store.run("INSERT OR IGNORE INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at) VALUES (?, ?, ?, 'housing', 'Jordan Example', 'Synthetic test.', 'open', 1, ?, ?, ?)",
    fx.matterId, `MAT-PG-${fx.matterId.slice(4, 10)}`, "PG matter", fx.caseworkerId, now, now);
  await store.run("INSERT OR IGNORE INTO contents (sha256, body, created_at) VALUES (?, ?, ?)", fx.contentHash, "Synthetic PG fixture content.", now);
  await store.run(
    "INSERT OR IGNORE INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES (?, ?, 'send_client_notice', 'PG action', 'submitted', 1, ?, ?, ?, ?, ?)",
    fx.actionId, fx.matterId, fx.contentHash, JSON.stringify({ kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }), fx.caseworkerId, now, now,
  );
  const id = newId("job");
  await store.run(
    "INSERT INTO scheduled_jobs (id, kind, matter_id, action_id, requested_by, run_at, status, created_at, updated_at) VALUES (?, 'execute_action', ?, ?, ?, ?, 'scheduled', ?, ?)",
    id, fx.matterId, fx.actionId, fx.caseworkerId, now, now, now,
  );
  return id;
}

async function jobStatus(ctx: PgJobCtx, jobId: string): Promise<string | undefined> {
  return (await ctx.store.get<{ status: string }>("SELECT status FROM scheduled_jobs WHERE id = ?", jobId))?.status;
}

test("runDueJobsAsync executes a PG-approved job (PERMIT) and a PG-unapproved job (DENY)", async (t) => {
  const setup = await pgJobEnv(t);
  if (!setup) return;
  const { env, ctx, kek, eventKeys } = setup;
  try {
    const approved = await seedPgGateFixture({ pg: ctx.pgGate.pg, eventKeys, contentKek: kek });
    const denied = await seedPgGateFixture({ pg: ctx.pgGate.pg, eventKeys, contentKek: kek }, { approve: false });
    env.clock.set(new Date()); // after seeding: approvals must not be "from the future"
    const job1 = await insertJob(ctx, approved);
    const job2 = await insertJob(ctx, denied);
    const totals = await runDueJobsAsync(ctx);
    assert.deepEqual(totals, { ran: 2, permitted: 1, denied: 1 });
    assert.equal(await jobStatus(ctx, job1), "completed");
    assert.equal(await jobStatus(ctx, job2), "denied");
  } finally {
    await detachPostgresGate(env.app.context);
    await env.close();
  }
});

test("runDueJobsAsync marks a job failed on a non-503 error and rethrows a 503", async (t) => {
  const setup = await pgJobEnv(t);
  if (!setup) return;
  const { env, ctx, kek, eventKeys } = setup;
  try {
    const fx = await seedPgGateFixture({ pg: ctx.pgGate.pg, eventKeys, contentKek: kek });
    env.clock.set(new Date()); // after seeding: approvals must not be "from the future"
    // A job whose idempotency key was already used for a DIFFERENT action:
    // the gate throws IDEMPOTENCY_KEY_REUSED (422, non-503), so the job is
    // marked failed and the run continues. (A job cannot point at an
    // action that does not exist: scheduled_jobs.action_id FK-references
    // actions(id) — that is the ADR 016 fix — so a missing action cannot
    // be used to force a NOT_FOUND here; the stub action insertJob writes
    // would simply be evaluated and DENIED as unapproved.)
    const badJob = await insertJob(ctx, { ...fx, actionId: "act-does-not-exist" });
    await ctx.store.run(
      "INSERT INTO idempotency_records (user_id, idem_key, action_id, response_json, created_at) VALUES (?, ?, ?, '{}', ?)",
      fx.caseworkerId, `job:${badJob}`, fx.actionId, ctx.clock.now().toISOString(),
    );
    const totals = await runDueJobsAsync(ctx);
    assert.deepEqual(totals, { ran: 0, permitted: 0, denied: 0 });
    assert.equal(await jobStatus(ctx, badJob), "failed");
    // Remove the active policy: the next run throws POLICY_UNAVAILABLE (503)
    // and runDueJobsAsync stops and rethrows instead of marking failed.
    // policy_activations is append-only, so drop its guard trigger, delete,
    // and restore the row and the trigger afterwards.
    const activationRow = await ctx.pgGate.pg.get<Record<string, unknown>>("SELECT * FROM policy_activations WHERE policy_id = 'release-policy' ORDER BY seq DESC LIMIT 1");
    assert.ok(activationRow);
    try {
      await ctx.pgGate.pg.exec("DROP TRIGGER policy_activations_no_change ON policy_activations");
      await ctx.pgGate.pg.exec("DELETE FROM policy_activations WHERE policy_id = 'release-policy'");
      const job2 = await insertJob(ctx, fx);
      await assert.rejects(() => runDueJobsAsync(ctx), (e: unknown) => e instanceof AppError && e.status === 503 && e.code === "POLICY_UNAVAILABLE");
      assert.equal(await jobStatus(ctx, job2), "scheduled");
    } finally {
      await ctx.pgGate.pg.run("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES ($1,$2,$3,$4)", [
        activationRow.policy_id, activationRow.version, activationRow.activated_by, activationRow.activated_at,
      ]);
      await ctx.pgGate.pg.exec("CREATE TRIGGER policy_activations_no_change BEFORE UPDATE OR DELETE ON policy_activations FOR EACH ROW EXECUTE FUNCTION forbid_change()");
    }
  } finally {
    await detachPostgresGate(env.app.context);
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// scheduleExecutionAsync on a real Postgres store (ADR 016 FK fix)
// ---------------------------------------------------------------------------

function disposableDbName(): string | null {
  if (!PG_URL) return null;
  try {
    const name = decodeURIComponent(new URL(PG_URL).pathname.replace(/^\//, ""));
    return /test/i.test(name) ? name : null;
  } catch {
    return null;
  }
}

async function bootPgApp(): Promise<{ app: RunningApp; httpUrl: string; clock: ManualClock; dir: string; config: ReturnType<typeof loadConfig>; ctx: AppContext; users: Record<"admin" | "caseworker" | "reviewer1", { id: string; email: string }> }> {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-jobs-"));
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
      postgresUrl: PG_URL,
    },
  );
  await initializeDeploymentAsync(config, { email: `admin-${uniq}@test.invalid`, displayName: "Admin", password: PASSWORD }, clock);
  const app = await openAppAsync({ config, clock, logger: jsonLogger(process.stdout, true), worker: false });
  const { url: httpUrl } = await app.listen(0, "127.0.0.1");
  const ctx = app.context;
  const sys = { kind: "system" as const, userId: null };
  const mk = async (email: string, name: string, roles: ["admin" | "caseworker" | "reviewer"]) => {
    const u = await createUserAsync(ctx, { email, displayName: name, roles, password: PASSWORD }, sys);
    return { id: u.id, email: u.email };
  };
  const users = {
    // The initializeDeploymentAsync admin above was already created
    // natively in Postgres by the same path, so it is looked up here (not
    // created a second time) — creating it again fails EMAIL_IN_USE.
    admin: (await loadUserByEmailAsync(ctx, `admin-${uniq}@test.invalid`)) as { id: string; email: string },
    caseworker: await mk(`caseworker-${uniq}@test.invalid`, "Casey Caseworker", ["caseworker"]),
    reviewer1: await mk(`reviewer1-${uniq}@test.invalid`, "Riley Reviewer", ["reviewer"]),
  };
  return { app, httpUrl, clock, dir, config, ctx, users };
}

test("scheduleExecutionAsync on Postgres: job row lands in Postgres, runner PERMITs it", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  if (!disposableDbName()) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL does not point at a *test* database; refusing to drop its schema.");
    return;
  }
  const admin = new PostgresDatabase({ connectionString: PG_URL, max: 2 });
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

  const cw = new Client(s.httpUrl);
  const rv = new Client(s.httpUrl);
  const adm = new Client(s.httpUrl);
  assert.equal((await cw.login(s.users.caseworker.email)).status, 200);
  assert.equal((await rv.login(s.users.reviewer1.email)).status, 200);
  assert.equal((await adm.login(s.users.admin.email)).status, 200);

  const matter = await cw.post("/api/matters", { title: "SYNTHETIC pg jobs matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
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
  assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);
  const detail = await rv.get(`/api/actions/${actionId}`);
  const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
  assert.equal((await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Office phone number is intended." })).status, 201);
  assert.equal((await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate and appropriate." })).status, 201);

  // Scheduling a Postgres-native action used to FK-fail loudly (ADR 016):
  // the SQLite insert could not see the Postgres action row. Now the job
  // row is written to the store itself.
  // Base runAt on the app clock (a ManualClock pinned at boot), not the wall
  // clock: runDueJobsAsync compares run_at against the app clock, so a
  // wall-clock runAt is only due after the 61 s advance if the setup above
  // took under one second of real time — a race that fails on a loaded
  // machine. With runAt 60 s ahead of the app clock, the advance below
  // makes it due deterministically.
  const runAt = new Date(s.clock.now().getTime() + 60_000).toISOString();
  const scheduled = await cw.post(`/api/actions/${actionId}/schedule`, { runAt });
  assert.equal(scheduled.status, 201, `schedule: ${scheduled.text}`);
  const jobId: string = scheduled.body.job.id;
  assert.equal((await ctx.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM scheduled_jobs WHERE id = ?", jobId))?.n, 1, "job row must be in Postgres");
  // F15 (ADR 048): the former SQLite-zero counter read the migrated
  // assertion file; that file no longer exists in Postgres mode, which is
  // the stronger form of the same claim — no SQLite file may exist at all.
  assert.equal(existsSync(ctx.config.dbPath), false, "no SQLite file may be created in Postgres mode");
  // GET /api/jobs needs `jobs.read`, which the caseworker does not have;
  // the admin lists the scheduled job.
  const listed = await adm.get("/api/jobs");
  assert.equal(listed.status, 200, `list jobs: ${listed.text}`);
  assert.ok((listed.body.jobs as { id: string }[]).some((j) => j.id === jobId), "listJobsAsync must see the scheduled job");

  // Make the job due (the app clock is a ManualClock pinned at boot time).
  s.clock.advanceSeconds(61);
  const totals = await runDueJobsAsync(ctx);
  assert.deepEqual(totals, { ran: 1, permitted: 1, denied: 0 });
  assert.equal((await ctx.store.get<{ status: string }>("SELECT status FROM scheduled_jobs WHERE id = ?", jobId))?.status, "completed");
  assert.equal((await ctx.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM executions WHERE action_id = ?", actionId))?.n, 1, "the PERMIT must create an execution in Postgres");
  assert.equal((await ctx.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM outbox"))?.n, 1, "the PERMIT must enqueue an outbox message in Postgres");
});

// ---------------------------------------------------------------------------
// attachPostgresGate branches + migratePostgres checksum
// ---------------------------------------------------------------------------

test("attachPostgresGate refuses a missing URL and a second attach", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv();
  try {
    await assert.rejects(() => attachPostgresGate(env.app.context, MIGRATIONS), /ALETHEIA_POSTGRES_URL is not set/);
    assert.equal(env.app.context.pgGate, undefined);
  } finally {
    await env.close();
  }
  // startTestEnv drops the schema first when postgresUrl is set (see
  // pgJobEnv): the init admin is only created when `users` is empty.
  // openAppAsync already attached the gate at boot, so a second attach
  // is refused.
  const env2 = await startTestEnv({ postgresUrl: PG_URL, configOverrides: { contentKekBase64: KEK_B64 } });
  try {
    assert.ok(env2.app.context.pgGate, "gate must be attached by openAppAsync");
    await assert.rejects(() => attachPostgresGate(env2.app.context, MIGRATIONS), /already attached/);
  } finally {
    await detachPostgresGate(env2.app.context);
    await env2.close();
  }
});

test("attachPostgresGate closes the pool and rethrows when migration fails", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  // startTestEnv drops the schema first when postgresUrl is set (see
  // pgJobEnv): the init admin is only created when `users` is empty.
  const env = await startTestEnv({ postgresUrl: PG_URL, configOverrides: { contentKekBase64: KEK_B64 } });
  try {
    const badDir = mkdtempSync(join(tmpdir(), "aletheia-pg-bad-migrations-"));
    // Version 005: unapplied (the real migrations are 001-004, 006-009),
    // so migratePostgres attempts it fresh and hits the syntax error. A
    // 001_* name would collide with the applied 001_initial.sql and fail
    // with a checksum mismatch instead.
    writeFileSync(join(badDir, "005_bad.sql"), "THIS IS NOT VALID SQL;\n");
    // The gate is auto-attached at boot; detach it first so the
    // migration-failure path of attachPostgresGate is exercised.
    await detachPostgresGate(env.app.context);
    await assert.rejects(() => attachPostgresGate(env.app.context, badDir), /syntax error/i);
    assert.equal(env.app.context.pgGate, undefined);
  } finally {
    await env.close();
  }
});

test("attachPostgresGate without a content KEK attaches and warns (fail closed)", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  // startTestEnv drops the schema first when postgresUrl is set (see
  // pgJobEnv): the init admin is only created when `users` is empty.
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    // The gate is auto-attached at boot; detach it first so this attach
    // exercises the no-KEK path (warn, but attach and fail closed).
    await detachPostgresGate(env.app.context);
    await attachPostgresGate(env.app.context, MIGRATIONS);
    assert.ok(env.app.context.pgGate);
  } finally {
    await detachPostgresGate(env.app.context);
    await env.close();
  }
});

test("migratePostgres refuses a migration whose checksum changed", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const pg = new PostgresDatabase({ connectionString: PG_URL, max: 2 });
  await pg.connect();
  try {
    await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-checksum-"));
    const file = join(dir, "001_initial.sql");
    copyFileSync(join(MIGRATIONS, "001_initial.sql"), file);
    const first = await migratePostgres(pg, dir, new Date().toISOString());
    assert.equal(first.applied.length, 1);
    writeFileSync(file, readFileSync(file, "utf8") + "\n-- tampered after apply\n");
    await assert.rejects(() => migratePostgres(pg, dir, new Date().toISOString()), /checksum mismatch/);
  } finally {
    await pg.close();
  }
});
