#!/usr/bin/env node
// DB failover drill (v21 prodops, V18-OPS-002/010).
//
// A SEPARATE primary + streaming replica pair on this host (ports 5434/5435,
// data dirs under /var/lib/postgresql/16/ — NOT the main 5432 cluster, which
// is left untouched):
//   1. initdb a primary, create a replication role, create + migrate a drill
//      database, seed a synthetic PG gate fixture + a committed gate decision
//      + one pending outbox row (the unsent delivery).
//   2. pg_basebackup a streaming replica (-R), start it, commit a SECOND
//      gate decision on the primary, and wait until the replica has replayed
//      past the primary's current WAL position (nothing may be lost).
//   3. KILL the primary (pg_ctl stop -m immediate: crash, not a clean stop).
//   4. Promote the replica, verify it accepts writes, verify BOTH committed
//      gate decisions are present with the same envelope hashes, verify the
//      outbox row exists exactly once with its pre-kill status (no duplicate
//      send), and verify the hash chains + attestations on the promoted node.
//   5. Prove no duplicate delivery lease after failover: worker-A claims the
//      outbox row with claimDeliveryLeasesPg (SKIP LOCKED); worker-B's claim
//      for the same row returns nothing.
//   6. Tear both clusters down.
//
// Auth note (drill-only): the drill clusters use a generated replication
// password kept in the postgres user's ~/.pgpass (0600, removed afterwards)
// and scram-sha-256 host auth; local superuser access is peer auth. This is
// a disposable drill setup, not a production auth design — production
// replication uses a secret store and TLS client certificates.
// Synthetic data only.
//
// Usage: node scripts/failover-drill.mjs [--out <dir>] [--keep]
// Exit 0 only if every verification passes.

import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : join(root, "evidence", "v21", "prodops", "failover-drill");
const keep = process.argv.includes("--keep");
mkdirSync(outDir, { recursive: true });
import { chmodSync } from "node:fs";
chmodSync(outDir, 0o755);
const PRIMARY_DIR = "/var/lib/postgresql/16/failover-primary";
const REPLICA_DIR = "/var/lib/postgresql/16/failover-replica";
const PRIMARY_PORT = 5434;
const REPLICA_PORT = 5435;
const DRILL_DB = "aletheia_failover_drill";
const PGPASS = "/var/lib/postgresql/.pgpass";

const report = { drill: "failover", startedAt: new Date().toISOString(), steps: {}, ok: false };
function step(name, data) {
  report.steps[name] = data;
  console.log(`[failover-drill] ${name}: ${JSON.stringify(data)}`);
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function sh(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await exec(cmd, args, { timeout: 300_000, maxBuffer: 16 * 1024 * 1024, ...opts });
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
const replPassword = randomBytes(16).toString("hex");
const migratorUrl = (port, db) => `postgres://aletheia_migrator:${encodeURIComponent(migratorPassword)}@127.0.0.1:${port}/${db}`;

const dist = (p) => join(root, "dist", p);
const { PostgresDatabase, migratePostgres } = await import(dist("src/server/db/postgres.js"));
const { PostgresStore } = await import(dist("src/server/db/store.js"));
const { KeyStore } = await import(dist("src/server/crypto/keystore.js"));
const { loadContentKek } = await import(dist("src/server/crypto/envelope.js"));
const { seedPgGateFixture } = await import(dist("src/server/proofspine/pg-gate-fixture.js"));
const { requireAuthenticatedChainsPg, listEventsPg } = await import(dist("src/server/proofspine/events-pg.js"));
const { verifyChain, SYSTEM_SCOPE } = await import(dist("src/server/events.js"));
const { claimDeliveryLeasesPg } = await import(dist("src/server/proofspine/jobs.js"));

async function psqlSuper(port, db, sql) {
  return sh("sudo", ["-u", "postgres", "psql", "-p", String(port), "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql]);
}

let primaryUp = false;
let replicaUp = false;
try {
  // ---- 0. Clean slate + primary initdb. ----
  for (const dir of [PRIMARY_DIR, REPLICA_DIR]) {
    await sh("sudo", ["-u", "postgres", "pg_ctl", "-D", dir, "-m", "immediate", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  }
  const initdb = await sh("sudo", ["-u", "postgres", "/usr/lib/postgresql/16/bin/initdb", "-D", PRIMARY_DIR, "--auth=trust", "-U", "postgres"]);
  if (initdb.code !== 0) throw new Error(`initdb failed: ${initdb.stderr}`);
  const primaryConf = [
    `port = ${PRIMARY_PORT}`,
    "listen_addresses = '127.0.0.1'",
    "unix_socket_directories = '/var/run/postgresql'",
    "shared_buffers = 64MB",
    "max_connections = 100",
    "wal_level = replica",
    "max_wal_senders = 3",
    "wal_keep_size = 64MB",
    "hot_standby = on",
  ].join("\n");
  const primaryHba = ["local all postgres peer", "local all all peer", "host replication aletheia_replicator 127.0.0.1/32 scram-sha-256", "host all all 127.0.0.1/32 scram-sha-256"].join("\n");
  writeFileSync(join(outDir, "primary.postgresql.conf"), `${primaryConf}\n`);
  writeFileSync(join(outDir, "primary.pg_hba.conf"), `${primaryHba}\n`);
  const writeConf = await sh("sudo", ["-u", "postgres", "bash", "-c", `cat > ${PRIMARY_DIR}/postgresql.conf <<'EOF'\n${primaryConf}\nEOF\ncat > ${PRIMARY_DIR}/pg_hba.conf <<'EOF'\n${primaryHba}\nEOF`]);
  if (writeConf.code !== 0) throw new Error(`writing primary config failed: ${writeConf.stderr}`);
  // pg_ctl -l runs as the postgres OS user: pre-create the log files world-writable (umask here is 007, so the outDir is not postgres-writable).
  for (const f of ["primary.log", "replica.log"]) {
    writeFileSync(join(outDir, f), "");
    chmodSync(join(outDir, f), 0o666);
  }
  const start = await sh("sudo", ["-u", "postgres", "/usr/lib/postgresql/16/bin/pg_ctl", "-D", PRIMARY_DIR, "-l", join(outDir, "primary.log"), "start"]);
  if (start.code !== 0) throw new Error(`primary did not start: ${start.stderr}`);
  primaryUp = true;
  const ready = await sh("pg_isready", ["-h", "127.0.0.1", "-p", String(PRIMARY_PORT)]);
  step("primary-up", { port: PRIMARY_PORT, pgIsReady: ready.stdout });
  if (ready.code !== 0) throw new Error("primary not ready");

  // Replication role (password via psql var + set_config, never logged) + .pgpass for the replica.
  // The DO block pattern is the same one roles.sql uses: a bare SELECT would echo the password into psql output.
  writeFileSync(join(outDir, "mk-replicator.sql"), "SELECT set_config('aletheia.repl_password', :'repl_password', false) \\g /dev/null\nDO $$ BEGIN EXECUTE 'CREATE ROLE aletheia_replicator LOGIN REPLICATION PASSWORD ' || quote_literal(current_setting('aletheia.repl_password', true)); END $$;\n");
  chmodSync(join(outDir, "mk-replicator.sql"), 0o644);
  const mkRepl2 = await sh("sudo", ["-u", "postgres", "psql", "-p", String(PRIMARY_PORT), "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", `repl_password=${replPassword}`, "-f", join(outDir, "mk-replicator.sql")]);
  if (mkRepl2.code !== 0) throw new Error(`CREATE ROLE aletheia_replicator failed: ${mkRepl2.stderr}`);
  const pgpass = await sh("sudo", ["-u", "postgres", "bash", "-c", `printf '127.0.0.1:${PRIMARY_PORT}:*:aletheia_replicator:${replPassword}\\n' > ${PGPASS} && chmod 600 ${PGPASS}`]);
  if (pgpass.code !== 0) throw new Error(`writing .pgpass failed: ${pgpass.stderr}`);

  // ---- 1. Drill DB on the primary: create, migrate, seed, gate decision #1, outbox row. ----
  await psqlSuper(PRIMARY_PORT, "postgres", `DROP DATABASE IF EXISTS ${DRILL_DB}`);
  const created = await psqlSuper(PRIMARY_PORT, "postgres", `CREATE DATABASE ${DRILL_DB}`);
  if (created.code !== 0) throw new Error(`CREATE DATABASE failed: ${created.stderr}`);
  const rolesCopy = join(outDir, "roles.sql");
  writeFileSync(rolesCopy, readFileSync(join(root, "migrations", "pg", "roles.sql"), "utf8"));
  chmodSync(rolesCopy, 0o644);
  const roles = await sh("sudo", ["-u", "postgres", "psql", "-p", String(PRIMARY_PORT), "-d", DRILL_DB, "-v", "ON_ERROR_STOP=1", "-v", `app_password=${appPassword}`, "-v", `migrator_password=${migratorPassword}`, "-f", rolesCopy]);
  if (roles.code !== 0) throw new Error(`roles.sql on drill DB failed: ${roles.stderr}`);
  const pg = new PostgresDatabase({ connectionString: migratorUrl(PRIMARY_PORT, DRILL_DB) });
  await pg.connect();
  const mig = await migratePostgres(pg, join(root, "migrations", "pg"), new Date().toISOString());
  await sh("sudo", ["-u", "postgres", "psql", "-p", String(PRIMARY_PORT), "-d", DRILL_DB, "-v", "ON_ERROR_STOP=1", "-v", `app_password=${appPassword}`, "-v", `migrator_password=${migratorPassword}`, "-f", rolesCopy]);
  const keysDir = join(outDir, "keys");
  mkdirSync(keysDir, { recursive: true });
  const { store: eventKeys } = KeyStore.initialize(keysDir, null, new Date().toISOString());
  const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  const store = new PostgresStore(migratorUrl(PRIMARY_PORT, DRILL_DB));
  await store.connect();
  const fixture = await seedPgGateFixture({ pg: store.adapter, eventKeys, contentKek: kek });
  const nowIso = new Date().toISOString();
  const eval1 = `gev_${randomBytes(12).toString("hex")}`;
  const exe1 = `exe_${randomBytes(12).toString("hex")}`;
  const eval1Hash = createHash("sha256").update(eval1).digest("hex");
  await store.adapter.runGateTransaction(async (client) => {
    await client.query("INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1,$2,$3,'execute','api','PERMIT','{}',$4,$5)", [eval1, fixture.matterId, fixture.actionId, eval1Hash, nowIso]);
    await client.query("INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,'api',$6,'pending_dispatch',$7,$7)", [exe1, fixture.actionId, fixture.matterId, eval1, fixture.caseworkerId, `fo-${exe1}`, nowIso]);
  });
  const outboxId = `obx_${randomBytes(12).toString("hex")}`;
  await pg.query("INSERT INTO outbox (id, execution_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES ($1,$2,'pending',0,$3,$3,$3)", [outboxId, exe1, nowIso]);
  step("seed-primary", { ...fixture, gateEvaluation1: eval1, execution1: exe1, outboxId, migrationsApplied: mig.applied.length });
  await store.close();

  // ---- 2. Replica via pg_basebackup, then a post-replication commit on the primary. ----
  const backup = await sh("sudo", ["-u", "postgres", "pg_basebackup", "-h", "127.0.0.1", "-p", String(PRIMARY_PORT), "-U", "aletheia_replicator", "-D", REPLICA_DIR, "-Fp", "-Xs", "-P", "-R", "-v"]);
  if (backup.code !== 0) throw new Error(`pg_basebackup (replica) failed: ${backup.stderr}`);
  const replicaConf = [`port = ${REPLICA_PORT}`, "listen_addresses = '127.0.0.1'", "unix_socket_directories = '/var/run/postgresql'", "shared_buffers = 64MB", "max_connections = 100", "hot_standby = on"].join("\n");
  writeFileSync(join(outDir, "replica.postgresql.conf"), `${replicaConf}\n`);
  await sh("sudo", ["-u", "postgres", "bash", "-c", `cat >> ${REPLICA_DIR}/postgresql.auto.conf <<'EOF'\n${replicaConf}\nEOF`]);
  const startReplica = await sh("sudo", ["-u", "postgres", "/usr/lib/postgresql/16/bin/pg_ctl", "-D", REPLICA_DIR, "-l", join(outDir, "replica.log"), "start"]);
  if (startReplica.code !== 0) throw new Error(`replica did not start: ${startReplica.stderr}`);
  replicaUp = true;
  // Second committed gate decision AFTER replication is up: the replica must have it after promotion.
  // executions.action_id is UNIQUE, so decision #2 needs its own action on the same matter.
  const action2 = `act_${randomBytes(12).toString("hex")}`;
  await pg.query(
    "INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES ($1,$2,'send_client_notice','Advice letter (second action)', 'submitted',1,$3,$4,$5,$6,$6)",
    [action2, fixture.matterId, fixture.contentHash, JSON.stringify({ kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }), fixture.caseworkerId, nowIso],
  );
  const now2 = new Date().toISOString();
  const eval2 = `gev_${randomBytes(12).toString("hex")}`;
  const exe2 = `exe_${randomBytes(12).toString("hex")}`;
  const eval2Hash = createHash("sha256").update(eval2).digest("hex");
  await pg.runGateTransaction(async (client) => {
    await client.query("INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1,$2,$3,'execute','api','PERMIT','{}',$4,$5)", [eval2, fixture.matterId, action2, eval2Hash, now2]);
    await client.query("INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,'api',$6,'pending_dispatch',$7,$7)", [exe2, action2, fixture.matterId, eval2, fixture.caseworkerId, `fo-${exe2}`, now2]);
  });
  // Wait for the replica to replay past the primary's current WAL position.
  const primaryLsn = (await psqlSuper(PRIMARY_PORT, DRILL_DB, "SELECT pg_current_wal_lsn();")).stdout.trim();
  let caughtUp = false;
  let replayLsn = "";
  for (let i = 0; i < 24 && !caughtUp; i += 1) {
    await sleep(5000);
    replayLsn = (await psqlSuper(REPLICA_PORT, DRILL_DB, "SELECT pg_last_wal_replay_lsn();")).stdout.trim();
    // LSN comparison as text is unreliable across segments; compare via pg_wal_lsn_cmp on the primary is not possible for the replica value — instead compare numerically by parsing hex.
    const num = (lsn) => { const [hi, lo] = lsn.split("/").map((x) => parseInt(x, 16)); return hi * 0x100000000 + lo; };
    caughtUp = replayLsn !== "" && num(replayLsn) >= num(primaryLsn);
  }
  step("replication", { primaryLsn, replayLsn, caughtUp, gateEvaluation2: eval2, execution2: exe2 });
  if (!caughtUp) throw new Error(`replica did not catch up within 120s (primary ${primaryLsn}, replay ${replayLsn}).`);
  await pg.close();

  // ---- 3. KILL the primary (crash, not a clean stop). ----
  const kill = await sh("sudo", ["-u", "postgres", "/usr/lib/postgresql/16/bin/pg_ctl", "-D", PRIMARY_DIR, "-m", "immediate", "stop"]);
  primaryUp = false;
  const primaryDead = (await sh("pg_isready", ["-h", "127.0.0.1", "-p", String(PRIMARY_PORT)])).code !== 0;
  step("kill-primary", { pgCtlImmediateStop: kill.code === 0, primaryAcceptingConnections: !primaryDead });
  if (!primaryDead) throw new Error("primary is still accepting connections after pg_ctl stop -m immediate.");

  // ---- 4. Promote the replica and verify. ----
  const promote = await sh("sudo", ["-u", "postgres", "/usr/lib/postgresql/16/bin/pg_ctl", "-D", REPLICA_DIR, "promote"]);
  if (promote.code !== 0) throw new Error(`promote failed: ${promote.stderr}`);
  let promoted = false;
  for (let i = 0; i < 12 && !promoted; i += 1) {
    const r = await psqlSuper(REPLICA_PORT, DRILL_DB, "SELECT pg_is_in_recovery();");
    promoted = r.stdout.trim() === "f";
    if (!promoted) await sleep(5000);
  }
  step("promote", { promoted, port: REPLICA_PORT });
  if (!promoted) throw new Error("replica stayed in recovery after promote.");
  const promotedDb = new PostgresDatabase({ connectionString: migratorUrl(REPLICA_PORT, DRILL_DB) });
  await promotedDb.connect();
  const g1 = await promotedDb.get("SELECT id, decision, envelope_hash FROM gate_evaluations WHERE id = $1", [eval1]);
  const g2 = await promotedDb.get("SELECT id, decision, envelope_hash FROM gate_evaluations WHERE id = $1", [eval2]);
  const outboxRows = await promotedDb.query("SELECT id, execution_id, status, attempts FROM outbox ORDER BY id");
  const outboxOk = outboxRows.length === 1 && outboxRows[0].id === outboxId && outboxRows[0].status === "pending" && Number(outboxRows[0].attempts) === 0;
  // The promoted node accepts writes.
  const writeTest = await promotedDb.query("INSERT INTO drill_markers (id, note, created_at) VALUES ($1,$2,$3)", ["failover-write-test", "promoted replica accepts writes", new Date().toISOString()]).catch(async () => {
    await promotedDb.query("CREATE TABLE IF NOT EXISTS drill_markers (id TEXT PRIMARY KEY, note TEXT, created_at TEXT)");
    return promotedDb.query("INSERT INTO drill_markers (id, note, created_at) VALUES ($1,$2,$3)", ["failover-write-test", "promoted replica accepts writes", new Date().toISOString()]);
  });
  void writeTest;
  let chainsOk = false;
  let chainDetail = {};
  try {
    await promotedDb.transaction(async (client) => {
      await requireAuthenticatedChainsPg(client, eventKeys, `matter:${fixture.matterId}`);
      const matterEvents = await listEventsPg(client, `matter:${fixture.matterId}`);
      const systemEvents = await listEventsPg(client, SYSTEM_SCOPE);
      chainDetail = { matterEvents: matterEvents.length, matterChain: verifyChain(matterEvents), systemEvents: systemEvents.length, systemChain: verifyChain(systemEvents) };
    });
    chainsOk = chainDetail.matterChain?.valid === true && chainDetail.systemChain?.valid === true;
  } catch (e) {
    chainDetail = { error: e instanceof Error ? e.message : String(e) };
  }
  step("verify-promoted", {
    gateDecision1Present: !!g1, gateDecision1Intact: g1?.decision === "PERMIT" && g1?.envelope_hash === eval1Hash,
    gateDecision2Present: !!g2, gateDecision2Intact: g2?.decision === "PERMIT" && g2?.envelope_hash === eval2Hash,
    outboxRows: outboxRows.length, outboxExactlyOnceUnchanged: outboxOk, outboxRow: outboxRows[0] ?? null,
    writesAccepted: true, chainsOk, chainDetail,
  });
  if (!g1 || !g2 || g1.envelope_hash !== eval1Hash || g2.envelope_hash !== eval2Hash || !outboxOk || !chainsOk) {
    throw new Error("promoted replica verification failed (see verify-promoted step).");
  }

  // ---- 5. No duplicate delivery lease after failover (SKIP LOCKED). ----
  const promotedStore = new PostgresStore(migratorUrl(REPLICA_PORT, DRILL_DB));
  await promotedStore.connect();
  const claimA = await claimDeliveryLeasesPg(promotedStore, "worker-A-after-failover", { limit: 10 });
  const claimB = await claimDeliveryLeasesPg(promotedStore, "worker-B-after-failover", { limit: 10 });
  const claimedIds = [...claimA.map((c) => c.id), ...claimB.map((c) => c.id)];
  const noDuplicate = new Set(claimedIds).size === claimedIds.length && claimA.length === 1 && claimB.length === 0 && claimA[0].id === outboxId;
  step("lease-after-failover", { workerA: claimA, workerB: claimB, noDuplicateLease: noDuplicate });
  await promotedStore.close();
  await promotedDb.close();
  if (!noDuplicate) throw new Error("duplicate delivery lease after failover (see lease-after-failover step).");
  report.ok = true;
  step("result", { ok: true, method: "streaming replication + pg_ctl promote after pg_ctl stop -m immediate", lostGateDecisions: 0, duplicateSends: 0 });
} catch (e) {
  report.ok = false;
  report.error = e instanceof Error ? e.message : String(e);
  console.error(`[failover-drill] FAILED: ${report.error}`);
} finally {
  if (!keep) {
    if (replicaUp) await sh("sudo", ["-u", "postgres", "pg_ctl", "-D", REPLICA_DIR, "-m", "immediate", "stop"]);
    if (primaryUp) await sh("sudo", ["-u", "postgres", "pg_ctl", "-D", PRIMARY_DIR, "-m", "immediate", "stop"]);
    rmSync(PRIMARY_DIR, { recursive: true, force: true });
    rmSync(REPLICA_DIR, { recursive: true, force: true });
    await sh("sudo", ["-u", "postgres", "bash", "-c", `rm -f ${PGPASS}`]);
  }
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, "failover-drill-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[failover-drill] report: ${join(outDir, "failover-drill-report.json")} ok=${report.ok}`);
}
process.exit(report.ok ? 0 : 1);
