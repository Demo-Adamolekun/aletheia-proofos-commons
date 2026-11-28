#!/usr/bin/env node
// Two-instance SKIP LOCKED lease drill (v21 prodops, V18-OPS-002 / V18-OPS-010).
//
// Two SEPARATE server-side worker processes share one Postgres database
// (aletheia_lease_drill on the main 5432 cluster) and race to claim the same
// 20 pending outbox rows through claimDeliveryLeasesPg() (jobs.ts: one atomic
// UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)). The drill
// asserts, from the workers' own claim logs plus the final database state:
//   * every row claimed exactly once (union = 20, no id in both logs),
//   * no row claimed twice, no row left unclaimed,
//   * every claim has attempts == 1 (no double-claim retry inflation),
//   * final state: all rows 'claimed' with exactly one lease_owner each.
// Two rounds: round 1 claims 3 at a time with jitter; round 2 claims 1 at a
// time with no delay (tightest race). The database is reset to pending
// between rounds.
//
// What this does NOT prove: end-to-end HTTP delivery on Postgres. The HTTP
// routes still write SQLite in v21 (the cutover is partial — see
// evidence/v21/pg-cutover.log), so no HTTP server pair shares a Postgres
// database yet. The lease layer — the part this slice owns — is what is
// proven here, against the real cluster, with real competing processes.
// Synthetic data only.
//
// Usage: node scripts/ops-lease-drill.mjs [--out <dir>]
// Exit 0 only if both rounds pass.

import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : join(root, "evidence", "v21", "prodops", "lease-drill");
mkdirSync(outDir, { recursive: true });
import { chmodSync } from "node:fs";
chmodSync(outDir, 0o755);
const DRILL_DB = "aletheia_lease_drill";
const ROWS = 20;

const report = { drill: "lease-skip-locked", startedAt: new Date().toISOString(), rounds: {}, ok: false };
function step(name, data) {
  report.rounds[name] = data;
  console.log(`[lease-drill] ${name}: ${JSON.stringify(data)}`);
}
async function sh(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await exec(cmd, args, { timeout: 120_000, maxBuffer: 16 * 1024 * 1024, ...opts });
    return { code: 0, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (e) {
    return { code: e.code ?? 1, stdout: String(e.stdout ?? "").trim(), stderr: String(e.stderr ?? e.message).trim() };
  }
}
function pgEnvPasswords() {
  const out = { app: process.env["ALETHEIA_PG_APP_PASSWORD"] ?? null, migrator: process.env["ALETHEIA_PG_MIGRATOR_PASSWORD"] ?? null };
  const f = join(homedir(), "workspace", "tools", "pg.env");
  if (existsSync(f)) {
    for (const line of readFileSync(f, "utf8").split("\n")) {
      const m = /^(ALETHEIA_PG_APP_PASSWORD|ALETHEIA_PG_MIGRATOR_PASSWORD)=(.*)$/.exec(line.trim());
      if (m) out[m[1] === "ALETHEIA_PG_APP_PASSWORD" ? "app" : "migrator"] = m[2];
    }
  }
  if (!out.migrator || !out.app) throw new Error("app/migrator passwords needed (ALETHEIA_PG_*_PASSWORD or ~/workspace/tools/pg.env)");
  return out;
}
const { app: appPassword, migrator: migratorPassword } = pgEnvPasswords();
const url = `postgres://aletheia_migrator:${encodeURIComponent(migratorPassword)}@127.0.0.1:5432/${DRILL_DB}`;

const dist = (p) => join(root, "dist", p);
const { PostgresDatabase, migratePostgres } = await import(dist("src/server/db/postgres.js"));
const { PostgresStore } = await import(dist("src/server/db/store.js"));
const { KeyStore } = await import(dist("src/server/crypto/keystore.js"));
const { loadContentKek } = await import(dist("src/server/crypto/envelope.js"));
const { seedPgGateFixture } = await import(dist("src/server/proofspine/pg-gate-fixture.js"));

function runWorker(workerId, limit, delayMs, logFile) {
  return new Promise((ok, fail) => {
    const proc = spawn(process.execPath, [join(root, "scripts", "ops-lease-worker.mjs"), "--worker-id", workerId, "--limit", String(limit), "--delay-ms", String(delayMs), "--log", logFile], {
      env: { ...process.env, ALETHEIA_LEASE_DRILL_URL: url },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    proc.stdout?.on("data", (c) => { out += c.toString(); });
    proc.stderr?.on("data", (c) => { err += c.toString(); });
    proc.on("exit", (code) => {
      if (code !== 0) fail(new Error(`worker ${workerId} exited ${code}: ${err}`));
      else ok(JSON.parse(out.trim().split("\n").pop()));
    });
  });
}

try {
  // ---- Setup: drill DB, migrate, seed 20 pending outbox rows. ----
  await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${DRILL_DB}`]);
  const created = await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${DRILL_DB}`]);
  if (created.code !== 0) throw new Error(`CREATE DATABASE failed: ${created.stderr}`);
  const rolesCopy = join(outDir, "roles.sql");
  writeFileSync(rolesCopy, readFileSync(join(root, "migrations", "pg", "roles.sql"), "utf8"));
  chmodSync(rolesCopy, 0o644);
  const runRoles = async () => {
    const r = await sh("sudo", ["-u", "postgres", "psql", "-d", DRILL_DB, "-v", "ON_ERROR_STOP=1", "-v", `app_password=${appPassword}`, "-v", `migrator_password=${migratorPassword}`, "-f", rolesCopy]);
    if (r.code !== 0) throw new Error(`roles.sql failed: ${r.stderr}`);
  };
  await runRoles();
  const pg = new PostgresDatabase({ connectionString: url });
  await pg.connect();
  const mig = await migratePostgres(pg, join(root, "migrations", "pg"), new Date().toISOString());
  await runRoles();
  const keysDir = join(outDir, "keys");
  mkdirSync(keysDir, { recursive: true });
  const { store: eventKeys } = KeyStore.initialize(keysDir, null, new Date().toISOString());
  const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  const store = new PostgresStore(url);
  await store.connect();
  const fixture = await seedPgGateFixture({ pg: store.adapter, eventKeys, contentKek: kek });
  const nowIso = new Date().toISOString();
  const outboxIds = [];
  for (let i = 0; i < ROWS; i += 1) {
    const actionId = `act_${randomBytes(12).toString("hex")}`;
    const evalId = `gev_${randomBytes(12).toString("hex")}`;
    const exeId = `exe_${randomBytes(12).toString("hex")}`;
    const obxId = `obx_${randomBytes(12).toString("hex")}`;
    await pg.query("INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES ($1,$2,'send_client_notice',$3,'submitted',1,$4,$5,$6,$7,$7)",
      [actionId, fixture.matterId, `Lease drill action ${i}`, fixture.contentHash, JSON.stringify({ kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }), fixture.caseworkerId, nowIso]);
    await pg.query("INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1,$2,$3,'execute','api','PERMIT','{}',$4,$5)",
      [evalId, fixture.matterId, actionId, createHash("sha256").update(evalId).digest("hex"), nowIso]);
    await pg.query("INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,'api',$6,'pending_dispatch',$7,$7)",
      [exeId, actionId, fixture.matterId, evalId, fixture.caseworkerId, `lease-${exeId}`, nowIso]);
    await pg.query("INSERT INTO outbox (id, execution_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES ($1,$2,'pending',0,$3,$3,$3)", [obxId, exeId, nowIso]);
    outboxIds.push(obxId);
  }
  step("setup", { database: DRILL_DB, migrationsApplied: mig.applied.length, outboxRowsSeeded: outboxIds.length, matterId: fixture.matterId });
  await store.close();

  // ---- Two rounds. ----
  for (const [roundName, limit, delayMs] of [["round-1-limit-3-jitter", 3, 50], ["round-2-limit-1-tight", 1, 0]]) {
    // Reset all rows to pending (fresh race per round).
    await pg.query("UPDATE outbox SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL, attempts = 0, updated_at = $1", [new Date().toISOString()]);
    const logA = join(outDir, `${roundName}-worker-A.log`);
    const logB = join(outDir, `${roundName}-worker-B.log`);
    const [a, b] = await Promise.all([
      runWorker("worker-A", limit, delayMs, logA),
      runWorker("worker-B", limit, delayMs, logB),
    ]);
    const all = [...a.ids, ...b.ids];
    const unique = new Set(all);
    const finalRows = await pg.query("SELECT id, status, lease_owner, attempts FROM outbox ORDER BY id");
    const finalOk = finalRows.length === ROWS && finalRows.every((r) => r.status === "claimed" && (r.lease_owner === "worker-A" || r.lease_owner === "worker-B") && Number(r.attempts) === 1);
    const logLinesA = readFileSync(logA, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const logLinesB = readFileSync(logB, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const logAttemptsOk = [...logLinesA, ...logLinesB].every((l) => l.attempts === 1);
    const roundOk = all.length === ROWS && unique.size === ROWS && a.claimed + b.claimed === ROWS && finalOk && logAttemptsOk;
    step(roundName, {
      workerA: { claimed: a.claimed, rounds: a.rounds },
      workerB: { claimed: b.claimed, rounds: b.rounds },
      totalClaimed: all.length, uniqueClaimed: unique.size, expected: ROWS,
      doubleClaimed: all.length - unique.size, unclaimed: ROWS - unique.size,
      finalStateAllClaimedOnce: finalOk, logAttemptsAllOne: logAttemptsOk, pass: roundOk,
    });
    if (!roundOk) throw new Error(`${roundName} failed (see step).`);
  }
  await pg.close();
  report.ok = true;
  step("result", { ok: true, method: "two processes, one Postgres DB, claimDeliveryLeasesPg SKIP LOCKED", roundsPassed: 2, rowsPerRound: ROWS, doubleDeliveries: 0 });
} catch (e) {
  report.ok = false;
  report.error = e instanceof Error ? e.message : String(e);
  console.error(`[lease-drill] FAILED: ${report.error}`);
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, "lease-drill-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[lease-drill] report: ${join(outDir, "lease-drill-report.json")} ok=${report.ok}`);
}
process.exit(report.ok ? 0 : 1);
