// Two separate server processes share one database, both with their dispatcher running.
// Concurrent execute requests are split across them. Exactly one execution and one delivery may result.
//
// Postgres-only (v21): the sync SQLite release gate is deleted, so protected
// execution requires the production gate on a real PostgreSQL database.
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database;
// otherwise the test passes with a recorded skip. The two servers share the
// disposable Postgres database (domain + gate) and the data directory's
// SQLite file (auth/sessions, as before).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../src/server/config.js";
import { initializeDeploymentAsync, openAppAsync, packageRoot } from "../../src/server/app.js";
import { PostgresDatabase } from "../../src/server/db/postgres.js";
import { detachPostgresGate } from "../../src/server/db/pg-gate.js";
import { jsonLogger } from "../../src/server/context.js";
import { createUserAsync } from "../../src/server/auth/users.js";
import { Client, PASSWORD, NOTICE_TEXT } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function startServer(dataDir: string): Promise<{ proc: ChildProcess; url: string; logs: () => string }> {
  return new Promise((ok, fail) => {
    const proc = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(packageRoot(), "dist", "src", "server", "cli.js"), "serve"], {
      // The children boot on openAppAsync (Postgres store + production gate)
      // via ALETHEIA_POSTGRES_URL. ALETHEIA_PG_AUTO_MIGRATE=0: the parent
      // already migrated; two children migrating concurrently would race.
      env: { ...process.env, ALETHEIA_DATA_DIR: dataDir, ALETHEIA_POSTGRES_URL: url, ALETHEIA_PG_AUTO_MIGRATE: "0", ALETHEIA_PORT: "0", ALETHEIA_RUN_WORKER: "true", ALETHEIA_WORKER_INTERVAL_MS: "100", ALETHEIA_COOKIE_SECURE: "false", NODE_ENV: "test" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => fail(new Error(`server did not start: ${out}`)), 10000);
    proc.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      const m = /listening on (http:\/\/\S+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        ok({ proc, url: m[1] as string, logs: () => `${out}\n--- stderr ---\n${err}` });
      }
    });
    // Buffer stderr too (previously piped but discarded): on an assertion
    // failure the test dumps both children's logs, so a dispatcher error
    // is visible instead of only the polled status.
    proc.stderr?.on("data", (chunk: Buffer) => {
      err += chunk.toString();
    });
    proc.on("exit", (code) => fail(new Error(`server exited ${code}: ${out}`)));
  });
}

test("two processes, one database: 20 concurrent executions → one execution, one delivery", { timeout: 120000 }, async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  let dbName = "";
  try {
    dbName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  } catch {
    // fall through to the name check below
  }
  if (!/test/i.test(dbName)) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL does not point at a *test* database; refusing to drop its schema.");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "aletheia-mp-"));
  // Hermetic reset (see pg-http-wiring.test.ts): the disposable database is
  // reused across runs, and the release gate authenticates the whole system
  // event chain against the current run's keys.
  const admin = new PostgresDatabase({ connectionString: url, max: 2 });
  await admin.connect();
  try {
    await admin.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  } finally {
    await admin.close();
  }
  const config = loadConfig({ ALETHEIA_DATA_DIR: dir }, { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false, postgresUrl: url });
  await initializeDeploymentAsync(config, { email: "admin@test.invalid", displayName: "Admin", password: PASSWORD });
  const setup = await openAppAsync({ config, worker: false, logger: jsonLogger(process.stdout, true) });
  const sys = { kind: "system" as const, userId: null };
  for (const [email, roles] of [["cw@test.invalid", ["caseworker"]], ["cw2@test.invalid", ["caseworker"]], ["rv@test.invalid", ["reviewer"]]] as const) {
    await createUserAsync(setup.context, { email, displayName: email, roles: [...roles], password: PASSWORD }, sys);
  }
  await detachPostgresGate(setup.context);
  await setup.close();

  const a = await startServer(dir);
  const b = await startServer(dir);
  try {
    const cwA = new Client(a.url);
    const cwB = new Client(b.url);
    const rv = new Client(b.url);
    assert.equal((await cwA.login("cw@test.invalid")).status, 200);
    // Second caseworker for server B: v22 (D6) revokes a user's prior
    // session on re-login, so the same user on both servers would leave
    // only the second session valid.
    assert.equal((await cwB.login("cw2@test.invalid")).status, 200);
    assert.equal((await rv.login("rv@test.invalid")).status, 200);
    const m = await cwA.post("/api/matters", { title: "SYNTHETIC", category: "housing", clientName: "Jordan Example", description: "x", isSynthetic: true });
    const act = await cwA.post(`/api/matters/${m.body.matter.id}/actions`, { type: "send_client_notice", title: "Letter", recipient: { kind: "client", name: "J", address: "j@example.invalid" }, content: NOTICE_TEXT, recommendationId: null });
    const actionId = act.body.action.id;
    await cwA.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 });
    const detail = await rv.get(`/api/actions/${actionId}`);
    await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: detail.body.findings.map((f: any) => f.fingerprint), notes: "" });
    assert.equal((await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Reviewed." })).status, 201);

    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? cwA : cwB).execute(actionId)));
    const statuses = results.map((r) => r.status);
    const permits = results.filter((r) => r.body.decision === "PERMIT");
    assert.equal(permits.length, 1, `statuses: ${statuses.join(",")}`);
    assert.ok(results.every((r) => r.body.decision === "PERMIT" || r.body.reasons?.includes("ALREADY_EXECUTED") || r.status === 503));

    // Both dispatchers are running; wait for delivery. 30s, not 10s: a
    // post-claim dispatcher throw re-queues with backoff (2s for attempt
    // 1) instead of stranding the row behind its 120s lease, and the poll
    // must outlast that retry, not the lease.
    let final = "";
    for (let i = 0; i < 300 && final !== "delivered"; i += 1) {
      await new Promise((ok) => setTimeout(ok, 100));
      final = (await cwA.get(`/api/actions/${actionId}`)).body.action.status;
    }
    assert.equal(final, "delivered", `final status after 30s poll: ${final}\n--- server A logs (tail) ---\n${a.logs().slice(-4000)}\n--- server B logs (tail) ---\n${b.logs().slice(-4000)}`);
    await new Promise((ok) => setTimeout(ok, 500)); // give the other worker time to (not) send a duplicate
    assert.equal(readdirSync(join(dir, "deliveries")).length, 1, "exactly one delivery across two workers");
  } finally {
    a.proc.kill("SIGTERM");
    b.proc.kill("SIGTERM");
    await new Promise((ok) => setTimeout(ok, 300));
    rmSync(dir, { recursive: true, force: true });
  }
});
