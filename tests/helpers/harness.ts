// Test harness: a real server, on a real port, with its own database and signing keys.
// Tests talk to it over HTTP exactly as the browser does (cookies + CSRF header).
// The only test-specific substitutions are (1) a controllable clock and (2) cheaper scrypt
// parameters; neither is reachable from the HTTP API.

import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { loadConfig, type AppConfig } from "../../src/server/config.js";
import { initializeDeploymentAsync, openAppAsync, packageRoot, type RunningApp } from "../../src/server/app.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore } from "../../src/server/db/store.js";
import { PostgresDatabase } from "../../src/server/db/postgres.js";
import { detachPostgresGate } from "../../src/server/db/pg-gate.js";
import { jsonLogger, type AppContext } from "../../src/server/context.js";
import { createUserAsync } from "../../src/server/auth/users.js";
import { ManualClock } from "../../src/server/util.js";
import type { Role } from "../../src/server/auth/permissions.js";
import type { Advisor } from "../../src/server/advisor/types.js";
import type { Delivery, Transport } from "../../src/server/transports/types.js";
import type { Mailer } from "../../src/server/mail/mailer.js";

export const PASSWORD = "correct-horse-battery-staple";

/**
 * The SQLite database behind a test context, for tests that forge or
 * inspect rows directly. Fails loudly if the context has no SQLite
 * database (Postgres mode creates no SQLite file — read ctx.store
 * instead).
 */
export function testDb(ctx: AppContext): Database {
  if (!ctx.db) throw new Error("testDb: context has no SQLite database (Postgres mode creates no SQLite file — read ctx.store instead)");
  return ctx.db;
}

export interface TestUser {
  id: string;
  email: string;
}

export interface TestEnv {
  app: RunningApp;
  url: string;
  clock: ManualClock;
  dir: string;
  config: AppConfig;
  users: Record<"admin" | "admin2" | "caseworker" | "caseworker2" | "reviewer1" | "reviewer2" | "reviewer3" | "auditor", TestUser>;
  deliveries(): string[];
  client(): Client;
  as(user: keyof TestEnv["users"]): Promise<Client>;
  close(): Promise<void>;
}

export interface Response<T = any> {
  status: number;
  body: T;
  headers: Headers;
  text: string;
}

export class Client {
  cookie: string | null = null;
  csrf: string | null = null;
  constructor(readonly base: string) {}

  async login(email: string, password = PASSWORD): Promise<Response> {
    const res = await this.request("POST", "/api/auth/login", { email, password });
    if (res.status === 200) {
      const setCookie = res.headers.get("set-cookie") ?? "";
      this.cookie = setCookie.split(";")[0] ?? null;
      this.csrf = res.body.csrfToken;
    }
    return res;
  }

  async request<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response<T>> {
    const h: Record<string, string> = { ...headers };
    if (this.cookie) h["cookie"] = this.cookie;
    if (this.csrf && method !== "GET" && !("x-csrf-token" in h)) h["x-csrf-token"] = this.csrf;
    let payload: string | undefined;
    if (body !== undefined) {
      payload = typeof body === "string" ? body : JSON.stringify(body);
      if (!("content-type" in h)) h["content-type"] = "application/json";
    }
    const res = await fetch(this.base + path, { method, headers: h, body: payload });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: res.status, body: parsed as T, headers: res.headers, text };
  }

  get<T = any>(path: string) {
    return this.request<T>("GET", path);
  }
  post<T = any>(path: string, body: unknown = {}, headers: Record<string, string> = {}) {
    return this.request<T>("POST", path, body, headers);
  }
  patch<T = any>(path: string, body: unknown) {
    return this.request<T>("PATCH", path, body);
  }
  execute(actionId: string, body: unknown = {}, key = `test-${randomUUID()}`) {
    return this.post(`/api/actions/${actionId}/execute`, body, { "idempotency-key": key });
  }
}

export async function startTestEnv(
  options: {
    transport?: Transport;
    configOverrides?: Partial<AppConfig>;
    dispatcherHooks?: { beforeSend?: (delivery: Delivery) => Promise<void> | void };
    clock?: ManualClock;
    /** Outbound mailer (capture mailer for password-reset tests; default is log-only). */
    mailer?: Mailer;
    /**
     * Advisor registry override, passed straight to openAppAsync (which
     * already accepts it). Lets a test stand a fixture advisor in a slot —
     * e.g. the advisory-airlock audit's adversarial advisor in the
     * "anthropic" slot — without touching deployment configuration.
     */
    advisors?: Map<string, Advisor>;
    /**
     * Disposable Postgres URL (v21: protected execution is PG-only — the
     * sync SQLite gate is deleted, so a harness env that executes actions
     * must boot on openAppAsync with the production gate attached).
     * When set, the schema is dropped first (hermetic reset, same
     * contract as pg-http-wiring.test.ts); the database name must contain
     * "test". The clock defaults to wall-clock time in this mode (a clock
     * pinned in the past makes PG approvals "from the future").
     * Unset: the env boots on a test-only SqliteStore constructed directly
     * and passed to openAppAsync as storeOverride (v21 full cutover —
     * there is no SQLite runtime path; SqliteStore is the named test-only
     * exception in db/store.ts).
     */
    postgresUrl?: string;
  } = {},
): Promise<TestEnv> {
  const pgUrl = options.postgresUrl ?? null;
  if (pgUrl) {
    let name = "";
    try {
      name = decodeURIComponent(new URL(pgUrl).pathname.replace(/^\//, ""));
    } catch {
      // fall through to the name check below
    }
    if (!/test/i.test(name)) throw new Error("startTestEnv postgresUrl must point at a *test* database; refusing to drop its schema.");
    const admin = new PostgresDatabase({ connectionString: pgUrl, max: 2 });
    await admin.connect();
    try {
      await admin.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    } finally {
      await admin.close();
    }
  }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-test-"));
  const clock = options.clock ?? (pgUrl ? new ManualClock(new Date().toISOString()) : new ManualClock("2026-11-20T15:00:00.000Z"));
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
      ...(pgUrl ? { postgresUrl: pgUrl } : {}),
      ...options.configOverrides,
    },
  );
  // Test-only SQLite mode: construct the SqliteStore directly and pass it
  // to init + openAppAsync as the store override (the only way to run on
  // SQLite after the v21 full cutover). PG mode passes no override.
  const sqliteStore = pgUrl
    ? null
    : new SqliteStore(new Database(config.dbPath, config.dbBusyTimeoutMs));
  if (sqliteStore) migrate(sqliteStore.database, join(packageRoot(), "migrations"), clock.now().toISOString());
  await initializeDeploymentAsync(
    config,
    { email: "admin@test.invalid", displayName: "Admin", password: PASSWORD },
    clock,
    undefined,
    sqliteStore ? { storeOverride: sqliteStore } : {},
  );
  const appOptions = {
    config,
    clock,
    logger: jsonLogger(process.stdout, true),
    worker: false,
    ...(options.transport ? { transport: options.transport } : {}),
    ...(options.dispatcherHooks ? { dispatcherHooks: options.dispatcherHooks } : {}),
    ...(options.mailer ? { mailer: options.mailer } : {}),
    ...(options.advisors ? { advisors: options.advisors } : {}),
    ...(sqliteStore ? { storeOverride: sqliteStore } : {}),
  };
  const app = await openAppAsync(appOptions);
  const { url } = await app.listen(0, "127.0.0.1");
  const ctx = app.context;
  const sys = { kind: "system" as const, userId: null };
  const mk = async (email: string, name: string, roles: Role[]) => {
    const u = await createUserAsync(ctx, { email, displayName: name, roles, password: PASSWORD }, sys);
    return { id: u.id, email: u.email };
  };
  // In Postgres mode the init admin lives in Postgres (initializeDeploymentAsync
  // creates it on app.store); in SQLite mode the store is the same SQLite file.
  // Either way it is read through the store, never the legacy db directly.
  const admin = (await ctx.store.get<{ id: string; email: string }>("SELECT id, email FROM users WHERE email = 'admin@test.invalid'")) as unknown as TestUser;
  if (!admin) throw new Error("startTestEnv: init admin not found in the store");
  const users = {
    admin,
    // Second administrator, created directly by the test setup (like the first
    // admin at init). Two-person approval needs two distinct admins; the HTTP
    // path for creating further admins goes through the pending-change flow.
    admin2: await mk("admin2@test.invalid", "Second Admin", ["admin"]),
    caseworker: await mk("caseworker@test.invalid", "Casey Caseworker", ["caseworker"]),
    caseworker2: await mk("caseworker2@test.invalid", "Cam Caseworker", ["caseworker"]),
    reviewer1: await mk("reviewer1@test.invalid", "Riley Reviewer", ["reviewer"]),
    reviewer2: await mk("reviewer2@test.invalid", "Robin Reviewer", ["reviewer"]),
    reviewer3: await mk("reviewer3@test.invalid", "Rowan Reviewer", ["reviewer"]),
    auditor: await mk("auditor@test.invalid", "Avery Auditor", ["auditor"]),
  };
  const env: TestEnv = {
    app,
    url,
    clock,
    dir,
    config,
    users,
    deliveries: () => {
      try {
        return readdirSync(config.deliveryDir).filter((f) => f.endsWith(".json"));
      } catch {
        return [];
      }
    },
    client: () => new Client(url),
    as: async (name) => {
      const c = new Client(url);
      const res = await c.login(users[name].email);
      if (res.status !== 200) throw new Error(`login failed for ${name}: ${res.status} ${res.text}`);
      return c;
    },
    close: async () => {
      // Detach the production gate first when one is attached (PG-mode envs);
      // detachPostgresGate is a no-op when none is attached (SQLite envs).
      await detachPostgresGate(app.context);
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
  return env;
}

/** Counts of rows that represent protected effects. Used to assert "nothing happened".
 * NOTE: these count the legacy SQLite tables. For a Postgres-mode env the
 * executions/outbox/receipts live in Postgres, so those three counts read 0
 * here; `deliveries` (files on disk) is correct in either mode. Postgres-mode
 * tests must use `effectCountsAsync` instead — it reads the same rows from
 * `ctx.store`, which is correct in both modes. */
export function effectCounts(env: TestEnv) {
  // context.db is null in Postgres mode (F15, ADR 050: no SQLite file is
  // created); the counts below then read 0, as this function's doc has
  // always stated for Postgres-mode envs — use effectCountsAsync there.
  const db = env.app.context.db;
  const n = (sql: string) => (db ? Number(db.get<{ n: number }>(sql)?.n ?? 0) : 0);
  return {
    executions: n("SELECT COUNT(*) AS n FROM executions"),
    outbox: n("SELECT COUNT(*) AS n FROM outbox"),
    receiptsDelivered: n("SELECT COUNT(*) AS n FROM export_receipts WHERE outcome = 'DELIVERED'"),
    deliveries: env.deliveries().length,
  };
}

/** Store-based version of `effectCounts`: correct in Postgres mode and in SQLite mode. */
export async function effectCountsAsync(env: TestEnv) {
  const store = env.app.context.store;
  const n = async (sql: string) => Number((await store.get<{ n: number }>(sql))?.n ?? 0);
  return {
    executions: await n("SELECT COUNT(*) AS n FROM executions"),
    outbox: await n("SELECT COUNT(*) AS n FROM outbox"),
    receiptsDelivered: await n("SELECT COUNT(*) AS n FROM export_receipts WHERE outcome = 'DELIVERED'"),
    deliveries: env.deliveries().length,
  };
}

export const NOTICE_TEXT = [
  "Dear Jordan Example,",
  "",
  "We reviewed the notice you received. You can reach our office at 555-201-3344.",
  "Please keep all documents. This is synthetic demonstration text.",
].join("\n");

/**
 * Drive a client-notice action through the whole human workflow:
 * caseworker drafts and submits; reviewer1 performs the redaction review and approves.
 */
export async function preparedNotice(env: TestEnv, opts: { approve?: boolean; redaction?: boolean; content?: string; caseworker?: "caseworker" | "caseworker2" } = {}) {
  const cw = await env.as(opts.caseworker ?? "caseworker");
  const rv = await env.as("reviewer1");
  const matter = await cw.post("/api/matters", { title: "SYNTHETIC test matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
  if (matter.status !== 201) throw new Error(`create matter: ${matter.status} ${matter.text}`);
  const matterId: string = matter.body.matter.id;
  const action = await cw.post(`/api/matters/${matterId}/actions`, {
    type: "send_client_notice",
    title: "Advice letter",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content: opts.content ?? NOTICE_TEXT,
    recommendationId: null,
  });
  if (action.status !== 201) throw new Error(`create action: ${action.status} ${action.text}`);
  const actionId: string = action.body.action.id;
  const submitted = await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 });
  if (submitted.status !== 200) throw new Error(`submit: ${submitted.status} ${submitted.text}`);
  if (opts.redaction !== false) {
    const detail = await rv.get(`/api/actions/${actionId}`);
    const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
    const review = await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Office phone number is intended." });
    if (review.status !== 201) throw new Error(`review: ${review.status} ${review.text}`);
  }
  if (opts.approve !== false) {
    const approval = await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate and appropriate." });
    if (approval.status !== 201) throw new Error(`approve: ${approval.status} ${approval.text}`);
  }
  return { cw, rv, matterId, actionId };
}
