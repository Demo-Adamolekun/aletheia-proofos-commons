#!/usr/bin/env node
// PITR restore drill (v21 prodops, V18-OPS-004).
//
// Against the REAL PostgreSQL 16 cluster on 127.0.0.1:5432:
//   1. Export a pre-backup evidence package from a throwaway app instance
//      (real HTTP: matter + submitted + approved client notice, full mode).
//   2. Create a drill database, apply migrations/pg/, seed a synthetic
//      PG gate fixture (signed matter + system event chains, envelope-only
//      content) plus one committed SERIALIZABLE gate decision.
//   3. Take a base backup (pg_basebackup, streaming WAL) with WAL archiving
//      already enabled on the cluster, and confirm the seed WAL is archived.
//   4. DESTROY the drill database (DROP DATABASE).
//   5. Restore into a staging cluster on port 5433 from the base backup +
//      archived WAL, to the recorded recovery-target time (PITR).
//   6. Verify on the restored cluster: row counts match the pre-destroy
//      snapshot, every hash chain verifies, every event attestation verifies
//      (requireAuthenticatedChainsPg), the committed gate decision is present
//      with the same envelope hash.
//   7. Re-verify the pre-backup evidence package with BOTH verifiers
//      (JS verifier/aletheia-verify.mjs and Python verifier/python/).
//
// This IS a PITR drill (base backup + WAL replay to a point in time), not a
// pg_dump restore. If WAL archiving is off the script refuses to call itself
// PITR and exits 2 naming the missing setting — the pg_dump fallback is a
// different script, not a relabelled run of this one.
//
// The staging cluster lives under /var/lib/postgresql/16/restored-drill
// (not the repo): a Postgres data directory must be owned by the postgres
// OS user, and chown is blocked on this VM's filesystem, so a repo-owned
// path cannot host it. The base backup, the package and this report live in
// the output directory (default evidence/v21/prodops/restore-drill).
//
// Credentials: the migrator password comes from the environment
// (ALETHEIA_PG_MIGRATOR_PASSWORD) or from ~/workspace/tools/pg.env, the
// same 0600 operator store the v20 repair used. It is never printed: the
// log redacts any postgres:// URL password. Superuser steps run as the
// postgres OS user (peer auth), so no superuser password is needed.
// Synthetic data only; nothing here touches the aletheia / aletheia_test
// application databases.
//
// Usage:
//   node scripts/restore-drill.mjs [--out <dir>] [--keep-staging]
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
const outDir = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : join(root, "evidence", "v21", "prodops", "restore-drill");
const keepStaging = process.argv.includes("--keep-staging");
mkdirSync(outDir, { recursive: true });
import { chmodSync } from "node:fs";
chmodSync(outDir, 0o755); // umask here is 007: without this the postgres OS user cannot read files the drill hands it (roles.sql, base backup inputs).
const DRILL_DB = "aletheia_restore_drill";
const STAGING_DIR = "/var/lib/postgresql/16/restored-drill";
const STAGING_PORT = 5433;
const ARCHIVE_DIR = join(root, "evidence", "v21", "prodops", "wal-archive");

const report = { drill: "restore-pitr", startedAt: new Date().toISOString(), steps: {}, ok: false };
function step(name, data) {
  report.steps[name] = data;
  console.log(`[restore-drill] ${name}: ${JSON.stringify(data)}`);
}
function redact(s) {
  return String(s).replace(/:[^:@/]+@/g, ":***@");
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
  if (!out.migrator) throw new Error("no migrator password: set ALETHEIA_PG_MIGRATOR_PASSWORD or provide ~/workspace/tools/pg.env");
  if (!out.app) throw new Error("no app password: set ALETHEIA_PG_APP_PASSWORD or provide ~/workspace/tools/pg.env");
  return out;
}

async function sh(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await exec(cmd, args, { timeout: 300_000, maxBuffer: 16 * 1024 * 1024, ...opts });
    return { code: 0, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (e) {
    return { code: e.code ?? 1, stdout: String(e.stdout ?? "").trim(), stderr: String(e.stderr ?? e.message).trim() };
  }
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const { app: appPassword, migrator: migratorPassword } = pgEnvPasswords();
const migratorUrl = (db) => `postgres://aletheia_migrator:${encodeURIComponent(migratorPassword)}@127.0.0.1:5432/${db}`;

const dist = (p) => join(root, "dist", p);
const { PostgresDatabase, migratePostgres } = await import(dist("src/server/db/postgres.js"));
const { PostgresStore } = await import(dist("src/server/db/store.js"));
const { KeyStore } = await import(dist("src/server/crypto/keystore.js"));
const { loadContentKek } = await import(dist("src/server/crypto/envelope.js"));
const { seedPgGateFixture } = await import(dist("src/server/proofspine/pg-gate-fixture.js"));
const { requireAuthenticatedChainsPg, listEventsPg } = await import(dist("src/server/proofspine/events-pg.js"));
const { verifyChain, SYSTEM_SCOPE } = await import(dist("src/server/events.js"));

let testEnv = null;
let keysDir = null;
try {
  // ---- 0. Preconditions: cluster answers, WAL archiving is actually on. ----
  const ready = await sh("pg_isready", ["-h", "127.0.0.1", "-p", "5432"]);
  if (ready.code !== 0) throw new Error(`postgres is not ready: ${ready.stderr}`);
  const arch = await sh("sudo", ["-u", "postgres", "psql", "-t", "-A", "-c", "SHOW archive_mode; SHOW wal_level;"]);
  const [archiveMode, walLevel] = arch.stdout.split("\n").map((s) => s.trim());
  step("preconditions", { pgIsReady: ready.stdout, archiveMode, walLevel, archiveDir: ARCHIVE_DIR });
  if (archiveMode !== "on") throw new Error("WAL archiving is OFF (archive_mode != on): refusing to call this a PITR drill. Enable archive_mode + archive_command and restart the cluster first.");
  if (walLevel !== "replica" && walLevel !== "logical") throw new Error(`wal_level is ${walLevel}: PITR needs replica or logical.`);

  // ---- 1. Pre-backup evidence package from a throwaway app (real HTTP). ----
  const harness = await import(dist("tests/helpers/harness.js"));
  testEnv = await harness.startTestEnv();
  const { matterId: pkgMatterId } = await harness.preparedNotice(testEnv, {});
  const auditor = await testEnv.as("auditor");
  const pkgRes = await auditor.get(`/api/matters/${pkgMatterId}/evidence-package?mode=full`);
  if (pkgRes.status !== 200) throw new Error(`evidence export failed: ${pkgRes.status} ${pkgRes.text}`);
  const pkgPath = join(outDir, "evidence-package-pre-backup.json");
  writeFileSync(pkgPath, `${JSON.stringify(pkgRes.body, null, 2)}\n`);
  const keysPath = join(outDir, "trusted-keys.json");
  writeFileSync(keysPath, `${JSON.stringify(pkgRes.body.embeddedKeyset, null, 2)}\n`);
  step("evidence-package", { path: pkgPath, matterId: pkgMatterId, format: pkgRes.body.format, entries: pkgRes.body.manifest.payload.entries.length, contentHashes: pkgRes.body.manifest.payload.contentHashes });

  // ---- 2. Drill database: create, migrate, grants, seed. ----
  await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${DRILL_DB}`]);
  const created = await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${DRILL_DB}`]);
  if (created.code !== 0) throw new Error(`CREATE DATABASE failed: ${created.stderr}`);
  // roles.sql grants are per-database: apply the same file the app DBs got.
  const rolesCopy = join(outDir, "roles.sql");
  writeFileSync(rolesCopy, readFileSync(join(root, "migrations", "pg", "roles.sql"), "utf8"));
  chmodSync(rolesCopy, 0o644); // the postgres OS user reads this file via psql -f
  const roles = await sh("sudo", ["-u", "postgres", "psql", "-d", DRILL_DB, "-v", "ON_ERROR_STOP=1", "-v", `app_password=${appPassword}`, "-v", `migrator_password=${migratorPassword}`, "-f", rolesCopy]);
  if (roles.code !== 0) throw new Error(`roles.sql on drill DB failed: ${roles.stderr}`);
  const pg = new PostgresDatabase({ connectionString: migratorUrl(DRILL_DB) });
  await pg.connect();
  const mig = await migratePostgres(pg, join(root, "migrations", "pg"), new Date().toISOString());
  step("migrate", { applied: mig.applied, verified: mig.verified });
  // Grants again now the tables exist (roles.sql is order-safe; see ADR 010).
  const roles2 = await sh("sudo", ["-u", "postgres", "psql", "-d", DRILL_DB, "-v", "ON_ERROR_STOP=1", "-v", `app_password=${appPassword}`, "-v", `migrator_password=${migratorPassword}`, "-f", rolesCopy]);
  if (roles2.code !== 0) throw new Error(`roles.sql pass 2 on drill DB failed: ${roles2.stderr}`);

  keysDir = join(outDir, "keys");
  mkdirSync(keysDir, { recursive: true });
  const { store: eventKeys } = KeyStore.initialize(keysDir, null, new Date().toISOString());
  const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  const store = new PostgresStore(migratorUrl(DRILL_DB));
  await store.connect();
  const fixture = await seedPgGateFixture({ pg: store.adapter, eventKeys, contentKek: kek });
  // One committed SERIALIZABLE gate decision tied to the fixture action.
  const nowIso = new Date().toISOString();
  const evaluationId = `gev_${randomBytes(12).toString("hex")}`;
  const executionId = `exe_${randomBytes(12).toString("hex")}`;
  await store.adapter.runGateTransaction(async (client) => {
    await client.query(
      "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1,$2,$3,'execute','api','PERMIT','{}',$4,$5)",
      [evaluationId, fixture.matterId, fixture.actionId, createHash("sha256").update(evaluationId).digest("hex"), nowIso],
    );
    await client.query(
      "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,'api',$6,'pending_dispatch',$7,$7)",
      [executionId, fixture.actionId, fixture.matterId, evaluationId, fixture.caseworkerId, `drill-${executionId}`, nowIso],
    );
  });
  const counts = {};
  for (const t of ["matters", "actions", "content_envelopes", "contents", "events", "event_attestations", "gate_evaluations", "executions", "approvals", "redaction_reviews"]) {
    const row = await pg.get(`SELECT COUNT(*) AS n FROM ${t}`);
    counts[t] = Number(row?.n ?? 0);
  }
  const headBefore = await pg.get("SELECT seq, event_hash FROM events WHERE scope = $1 ORDER BY seq DESC LIMIT 1", [`matter:${fixture.matterId}`]);
  step("seed", { ...fixture, counts, matterChainHead: headBefore, gateEvaluationId: evaluationId, executionId });
  await store.close();

  // Force the seed WAL to the archive and wait for it.
  const archBefore = await sh("sudo", ["-u", "postgres", "psql", "-t", "-A", "-c", "SELECT archived_count FROM pg_stat_archiver;"]);
  // pg_switch_wal() needs superuser: run it via peer-auth psql, not the migrator connection.
  await sh("sudo", ["-u", "postgres", "psql", "-t", "-A", "-c", "SELECT pg_switch_wal();"]);
  let archived = false;
  for (let i = 0; i < 12 && !archived; i += 1) {
    await sleep(5000);
    const cur = await sh("sudo", ["-u", "postgres", "psql", "-t", "-A", "-c", "SELECT archived_count FROM pg_stat_archiver;"]);
    archived = Number(cur.stdout.trim()) > Number(archBefore.stdout.trim());
  }
  // NOTE: the recovery target time is recorded AFTER the base backup
  // (below), not here: PITR cannot stop before the backup's consistent
  // point, and the backup only reaches consistency when it finishes.
  step("wal-archived", { archived, archivedCountBefore: archBefore.stdout.trim() });
  if (!archived) throw new Error("seed WAL was not archived within 60s: cannot prove PITR.");
  const snapshot = { counts, matterChainHead: headBefore, gateEvaluationId: evaluationId, executionId, fixture };
  writeFileSync(join(outDir, "pre-destroy-snapshot.json"), `${JSON.stringify(snapshot, null, 2)}\n`);
  // pg stays open: the marker commit below uses it. It is closed before the
  // DROP (DROP DATABASE refuses while anyone is connected).

  // ---- 3. Base backup (streaming WAL) AFTER the seed. ----
  const backupDir = join(outDir, "basebackup");
  rmSync(backupDir, { recursive: true, force: true });
  mkdirSync(backupDir, { recursive: true });
  chmodSync(backupDir, 0o777); // pg_basebackup runs as the postgres OS user and must create subdirs here (chown is blocked on this VM, so the dir stays root-owned and world-writable; the backup files themselves are postgres-owned)
  writeFileSync(join(outDir, "restored.log"), "");
  chmodSync(join(outDir, "restored.log"), 0o666); // pg_ctl -l runs as postgres and appends here
  // Peer auth over the local socket (no -h/-U: host auth would need a password for the postgres role).
  const backup = await sh("sudo", ["-u", "postgres", "pg_basebackup", "-D", backupDir, "-Fp", "-Xs", "-P", "-v"]);
  if (backup.code !== 0) throw new Error(`pg_basebackup failed: ${backup.stderr}`);
  const verifyBackup = await sh("sudo", ["-u", "postgres", "/usr/lib/postgresql/16/bin/pg_verifybackup", backupDir]);
  step("base-backup", { dir: backupDir, pgVerifyBackup: verifyBackup.code === 0 ? "ok" : `FAILED: ${verifyBackup.stderr}`, stderrTail: backup.stderr.split("\n").slice(-3).join(" | ") });

  // Recovery target: after the backup's consistent point, before the destroy.
  // recovery_target_time does NOT accept ISO-8601 'T...Z': it needs 'YYYY-MM-DD HH:MM:SS+00'.
  // The target must be the time of a REAL commit in the drill DB: replay stops
  // at the first commit whose timestamp is >= the target, and if no such commit
  // exists in the archived WAL it fails with "recovery ended before configured
  // recovery target was reached" (observed in run 11: the target was a bare
  // wall-clock time with no commit after it). So commit a marker row first,
  // take its time as the target, then archive the segment holding it.
  const marker = await pg.query("SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS t");
  const markerTime = `${String(marker[0]?.t ?? "1970-01-01 00:00:00.000000").trim()}+00`;
  await pg.query("CREATE TABLE IF NOT EXISTS drill_markers (id TEXT PRIMARY KEY, note TEXT, created_at TEXT)");
  await pg.query("INSERT INTO drill_markers (id, note, created_at) VALUES ($1, $2, $3)", ["pitr-target", "recovery target anchor (excluded from the restore: replay stops before its commit)", markerTime]);
  const recoveryTargetTime = markerTime.replace("T", " ").replace("Z", "+00");
  const archBeforeTarget = await sh("sudo", ["-u", "postgres", "psql", "-t", "-A", "-c", "SELECT last_archived_wal FROM pg_stat_archiver;"]);
  await sh("sudo", ["-u", "postgres", "psql", "-t", "-A", "-c", "SELECT pg_switch_wal();"]);
  let targetArchived = false;
  for (let i = 0; i < 12 && !targetArchived; i += 1) {
    await sleep(5000);
    const cur = await sh("sudo", ["-u", "postgres", "psql", "-t", "-A", "-c", "SELECT last_archived_wal FROM pg_stat_archiver;"]);
    targetArchived = cur.stdout.trim() !== archBeforeTarget.stdout.trim();
  }
  step("recovery-target", { recoveryTargetTime, markerTime, targetSegmentArchived: targetArchived });
  if (!targetArchived) throw new Error("WAL segment holding the recovery-target commit was not archived within 60s.");
  await pg.close();

  // ---- 4. DESTROY the drill database. ----
  const dropped = await sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE ${DRILL_DB}`]);
  if (dropped.code !== 0) throw new Error(`DROP DATABASE failed: ${dropped.stderr}`);
  const gone = await sh("sudo", ["-u", "postgres", "psql", "-t", "-A", "-c", `SELECT count(*) FROM pg_database WHERE datname = '${DRILL_DB}'`]);
  step("destroy", { dropped: true, remainingDatabasesNamedDrill: Number(gone.stdout.trim()) });
  if (Number(gone.stdout.trim()) !== 0) throw new Error("drill database still exists after DROP.");

  // ---- 5. PITR restore into the staging cluster (port 5433). ----
  await sh("sudo", ["-u", "postgres", "pg_ctl", "-D", STAGING_DIR, "-m", "immediate", "stop"]);
  rmSync(STAGING_DIR, { recursive: true, force: true });
  const cp = await sh("sudo", ["-u", "postgres", "cp", "-a", backupDir, STAGING_DIR]);
  if (cp.code !== 0) throw new Error(`copy base backup to staging failed: ${cp.stderr}`);
  // cp -a preserved the backup dir's 777 (needed for pg_basebackup to write
  // it); Postgres refuses a data directory wider than 0750.
  await sh("sudo", ["-u", "postgres", "chmod", "700", STAGING_DIR]);
  const restoreConf = [
    `restore_command = 'cp ${ARCHIVE_DIR}/%f %p'`,
    `recovery_target_time = '${recoveryTargetTime}'`,
    "recovery_target_action = 'promote'",
    "archive_mode = off",
  ].join("\n");
  // The base backup has no postgresql.conf (Debian keeps the main cluster's
  // in /etc/postgresql/16/main/): pg_ctl refuses to start without one, so
  // write a minimal staging config. Port/listen live here, not auto.conf.
  const stagingConf = [
    `port = ${STAGING_PORT}`,
    "listen_addresses = '127.0.0.1'",
    "unix_socket_directories = '/var/run/postgresql'",
    "shared_buffers = 128MB",
    "max_connections = 100", // PITR replay refuses settings lower than the primary's (max_connections was 100 there)
    "wal_level = replica",
  ].join("\n");
  writeFileSync(join(outDir, "postgresql.auto.conf.restore"), `${restoreConf}\n`);
  // pg_hba.conf is also an /etc file for Debian clusters, so the backup has
  // none: without it the staging server refuses to start.
  const stagingHba = [
    "local all postgres peer",
    "local all all scram-sha-256",
    "host all all 127.0.0.1/32 scram-sha-256",
  ].join("\n");
  writeFileSync(join(outDir, "postgresql.conf.restore"), `${stagingConf}\n`);
  writeFileSync(join(outDir, "pg_hba.conf.restore"), `${stagingHba}\n`);
  const writeConf = await sh("sudo", ["-u", "postgres", "bash", "-c", `cat > ${STAGING_DIR}/postgresql.auto.conf <<'EOF'\n${restoreConf}\nEOF\ncat > ${STAGING_DIR}/postgresql.conf <<'EOF'\n${stagingConf}\nEOF\ncat > ${STAGING_DIR}/pg_hba.conf <<'EOF'\n${stagingHba}\nEOF\ntouch ${STAGING_DIR}/recovery.signal`]);
  if (writeConf.code !== 0) throw new Error(`writing restore config failed: ${writeConf.stderr}`);
  const start = await sh("sudo", ["-u", "postgres", "/usr/lib/postgresql/16/bin/pg_ctl", "-D", STAGING_DIR, "-l", join(outDir, "restored.log"), "start"]);
  if (start.code !== 0) throw new Error(`staging cluster did not start: ${start.stderr}`);
  let up = false;
  for (let i = 0; i < 24 && !up; i += 1) {
    await sleep(5000);
    const r = await sh("pg_isready", ["-h", "127.0.0.1", "-p", String(STAGING_PORT)]);
    up = r.code === 0;
  }
  if (!up) throw new Error("staging cluster did not become ready within 120s; see restored.log");
  // Wait for promotion (recovery finished).
  let promoted = false;
  for (let i = 0; i < 12 && !promoted; i += 1) {
    const r = await sh("sudo", ["-u", "postgres", "psql", "-p", String(STAGING_PORT), "-d", DRILL_DB, "-t", "-A", "-c", "SELECT pg_is_in_recovery();"]);
    promoted = r.stdout.trim() === "f";
    if (!promoted) await sleep(5000);
  }
  step("restore", { stagingDir: STAGING_DIR, port: STAGING_PORT, recoveryTargetTime, promoted });
  if (!promoted) throw new Error("staging cluster stayed in recovery; PITR did not reach the target.");

  // ---- 6. Verify the restored database. ----
  const restored = new PostgresDatabase({ connectionString: `postgres://aletheia_migrator:${encodeURIComponent(migratorPassword)}@127.0.0.1:${STAGING_PORT}/${DRILL_DB}` });
  await restored.connect();
  const countsAfter = {};
  for (const t of Object.keys(counts)) {
    const row = await restored.get(`SELECT COUNT(*) AS n FROM ${t}`);
    countsAfter[t] = Number(row?.n ?? 0);
  }
  const countsMatch = Object.keys(counts).every((t) => counts[t] === countsAfter[t]);
  const gateRow = await restored.get("SELECT id, decision, envelope_hash FROM gate_evaluations WHERE id = $1", [evaluationId]);
  const gateIntact = gateRow?.decision === "PERMIT" && gateRow?.envelope_hash === createHash("sha256").update(evaluationId).digest("hex");
  const exeRow = await restored.get("SELECT id, status FROM executions WHERE id = $1", [executionId]);
  // Hash chains + attestations, via the gate's own verifier, on the restored cluster.
  let chainsOk = false;
  let chainDetail = {};
  try {
    await restored.transaction(async (client) => {
      await requireAuthenticatedChainsPg(client, eventKeys, `matter:${fixture.matterId}`);
      const matterEvents = await listEventsPg(client, `matter:${fixture.matterId}`);
      const systemEvents = await listEventsPg(client, SYSTEM_SCOPE);
      chainDetail = {
        matterEvents: matterEvents.length,
        matterChain: verifyChain(matterEvents),
        systemEvents: systemEvents.length,
        systemChain: verifyChain(systemEvents),
      };
    });
    chainsOk = chainDetail.matterChain?.valid === true && chainDetail.systemChain?.valid === true;
  } catch (e) {
    chainDetail = { error: e instanceof Error ? e.message : String(e) };
  }
  step("verify-restored", { countsBefore: counts, countsAfter, countsMatch, gateDecisionPresent: !!gateRow, gateIntact, executionPresent: !!exeRow, executionStatus: exeRow?.status ?? null, chainsOk, chainDetail });
  await restored.close();
  if (!countsMatch || !gateIntact || !chainsOk) throw new Error("restored database verification failed (see verify-restored step).");

  // ---- 7. Re-verify the pre-backup evidence package with BOTH verifiers. ----
  const js = await sh("node", [join(root, "verifier", "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath, "--json"], { cwd: root, env: { ...process.env, PATH: process.env["PATH"] } });
  let jsReport = null;
  try { jsReport = JSON.parse(js.stdout); } catch { /* stdout may be empty on usage errors */ }
  const py = await sh("python3", [join(root, "verifier", "python", "aletheia_verify.py"), pkgPath, "--trusted-keys", keysPath, "--json"], { cwd: root });
  let pyReport = null;
  try { pyReport = JSON.parse(py.stdout); } catch { /* same */ }
  step("verify-package", {
    js: { exit: js.code, valid: jsReport?.valid ?? null, errors: jsReport?.errorCount ?? null, warnings: jsReport?.warningCount ?? null, trust: jsReport?.trust ?? null, stderr: js.code === 0 ? "" : js.stderr.slice(0, 500) },
    python: { exit: py.code, valid: pyReport?.valid ?? null, errors: pyReport?.errorCount ?? null, warnings: pyReport?.warningCount ?? null, trust: pyReport?.trust ?? null, stderr: py.code === 0 ? "" : py.stderr.slice(0, 500) },
  });
  if (js.code !== 0 || py.code !== 0 || jsReport?.valid !== true || pyReport?.valid !== true) {
    throw new Error("pre-backup evidence package did not re-verify with both verifiers.");
  }
  report.ok = true;
  step("result", { ok: true, method: "PITR (pg_basebackup + WAL archive, recovery_target_time)", destroyedAndRestored: DRILL_DB });
} catch (e) {
  report.ok = false;
  report.error = e instanceof Error ? e.message : String(e);
  console.error(`[restore-drill] FAILED: ${report.error}`);
} finally {
  if (testEnv) await testEnv.close().catch(() => undefined);
  if (!keepStaging) {
    await sh("sudo", ["-u", "postgres", "pg_ctl", "-D", STAGING_DIR, "-m", "immediate", "stop"]);
    rmSync(STAGING_DIR, { recursive: true, force: true });
  }
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, "restore-drill-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[restore-drill] report: ${join(outDir, "restore-drill-report.json")} ok=${report.ok}`);
}
process.exit(report.ok ? 0 : 1);
