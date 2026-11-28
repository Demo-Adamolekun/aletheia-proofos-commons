// The operator CLI, run as a separate process exactly as an operator would run it.
//
// Postgres-only (v21 full cutover): every DB-touching CLI command requires
// a Postgres URL, so the test provisions a disposable database
// (aletheia_cli_test) on the main cluster and passes its migrator URL to
// every CLI invocation. Runs ONLY when sudo psql is available and the
// pg.env passwords resolve; otherwise each test passes with a recorded
// skip (same contract as the other PG-mode suites).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageRoot } from "../../src/server/app.js";
import { PostgresDatabase } from "../../src/server/db/postgres.js";

const CLI = join(packageRoot(), "dist", "src", "server", "cli.js");
const PG_DB = "aletheia_cli_test";

function pgPasswords(): { app: string; migrator: string } | null {
  const out: { app: string | null; migrator: string | null } = {
    app: process.env["ALETHEIA_PG_APP_PASSWORD"] ?? null,
    migrator: process.env["ALETHEIA_PG_MIGRATOR_PASSWORD"] ?? null,
  };
  const f = join(homedir(), "workspace", "tools", "pg.env");
  if (existsSync(f)) {
    for (const line of readFileSync(f, "utf8").split("\n")) {
      const m = /^(ALETHEIA_PG_APP_PASSWORD|ALETHEIA_PG_MIGRATOR_PASSWORD)=(.*)$/.exec(line.trim());
      if (m) out[m[1] === "ALETHEIA_PG_APP_PASSWORD" ? "app" : "migrator"] = m[2] ?? null;
    }
  }
  if (!out.app || !out.migrator) return null;
  return { app: out.app, migrator: out.migrator };
}

let pgUrl: string | null = null;

function sh(cmd: string, args: string[], input?: string) {
  return spawnSync(cmd, args, { encoding: "utf8", ...(input !== undefined ? { input } : {}) });
}

before(() => {
  const pw = pgPasswords();
  if (!pw) return;
  if (sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${PG_DB}`]).status !== 0) return;
  if (sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${PG_DB} OWNER aletheia_migrator`]).status !== 0) return;
  // roles.sql lives under ~ (mode 660) and the postgres OS user cannot read
  // it, so pipe its contents on stdin instead of passing -f <path>.
  const roles = sh(
    "sudo",
    [
      "-u", "postgres", "psql", "-d", PG_DB, "-v", "ON_ERROR_STOP=1",
      "-v", `app_password=${pw.app}`, "-v", `migrator_password=${pw.migrator}`,
      "-f", "-",
    ],
    readFileSync(join(packageRoot(), "migrations", "pg", "roles.sql"), "utf8"),
  );
  if (roles.status !== 0) return;
  pgUrl = `postgres://aletheia_migrator:${encodeURIComponent(pw.migrator)}@127.0.0.1:5432/${PG_DB}`;
});

after(() => {
  if (pgUrl) sh("sudo", ["-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${PG_DB}`]);
});

function cli(dir: string, args: string[], env: Record<string, string> = {}) {
  const res = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", CLI, ...args], {
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "", ALETHEIA_DATA_DIR: dir, ALETHEIA_POSTGRES_URL: pgUrl ?? "", ...env },
  });
  return { code: res.status, out: res.stdout, err: res.stderr };
}

function skipIfNoPg(t: { skip: (msg: string) => void }) {
  if (!pgUrl) {
    t.skip("no disposable Postgres for the CLI test (sudo psql or pg.env passwords missing)");
    return true;
  }
  return false;
}

test("init, demo seeding, key rotation and revocation, chain verification and backup", { timeout: 120000 }, async (t) => {
  if (skipIfNoPg(t)) return;
  const dir = mkdtempSync(join(tmpdir(), "aletheia-cli-"));
  try {
    const init = cli(dir, ["init", "--admin-email", "ops@example.invalid"]);
    assert.equal(init.code, 0, init.err);
    assert.match(init.out, /Signing key:\s+ed25519:[0-9a-f]{32} \(created\)/);
    assert.match(init.out, /Initial password:\s+\S{20,}/, "a generated password is shown once");
    const again = cli(dir, ["init"]);
    assert.equal(again.code, 0);
    assert.match(again.out, /\(existing\)/, "init is idempotent");
    assert.match(again.out, /users already exist/);

    const seed = cli(dir, ["seed-demo"], { ALETHEIA_DEMO_PASSWORD: "demo-password-for-tests-only" });
    assert.equal(seed.code, 0, seed.err);
    assert.match(seed.out, /reviewer2@demo\.invalid/);
    assert.match(seed.out, /flagged as synthetic/);

    const before = JSON.parse(cli(dir, ["keys", "export-trusted"]).out);
    assert.equal(before.keys.length, 1);
    const rotate = cli(dir, ["keys", "rotate"]);
    assert.equal(rotate.code, 0, rotate.err);
    const after = JSON.parse(cli(dir, ["keys", "export-trusted"]).out);
    assert.deepEqual(after.keys.map((k: { status: string }) => k.status).sort(), ["active", "retired"]);
    assert.equal(existsSync(join(dir, "keys", "private", `${before.keys[0].keyId.replace(":", "_")}.pem`)), false, "retired private key destroyed");

    const active = after.keys.find((k: { status: string }) => k.status === "active");
    const revoke = cli(dir, ["keys", "revoke", active.keyId, "--reason", "drill"]);
    assert.equal(revoke.code, 0, revoke.err);
    assert.match(revoke.out, /No active key remains/);
    const serve = cli(dir, ["users", "list"]);
    assert.notEqual(serve.code, 0, "the server refuses to open without a usable signing key");
    assert.equal(cli(dir, ["keys", "rotate"]).code, 0);

    const chains = cli(dir, ["verify-chains"]);
    assert.equal(chains.code, 0, chains.out + chains.err);
    assert.match(chains.out, /^ok\s+system/m);
    // Key administration is recorded in the system hash chain (Postgres now).
    const pg = new PostgresDatabase({ connectionString: pgUrl as string, max: 2 });
    await pg.connect();
    try {
      const rows = await pg.query<{ event_type: string }>("SELECT event_type FROM events WHERE scope = 'system' AND event_type LIKE 'keys.%' ORDER BY seq");
      assert.deepEqual(rows.map((r) => r.event_type), ["keys.initialized", "keys.rotated", "keys.revoked", "keys.rotated"], "key administration is recorded in the system hash chain");

      // backup: VACUUM INTO is SQLite-only and was deleted with the SQLite
      // runtime path — the command must fail closed with the pg_dump
      // instruction instead of producing a backup.
      const backupPath = join(dir, "backup.db");
      const backup = cli(dir, ["backup", backupPath]);
      assert.notEqual(backup.code, 0);
      assert.match(backup.err, /pg_dump/);
      assert.match(backup.err, /Postgres is the system of record/);

      // Tamper with the live database's event chain (dropping the
      // append-only trigger first, as the operator would have to) and
      // verify-chains must fail.
      await pg.query("DROP TRIGGER events_no_change ON events");
      await pg.query("UPDATE events SET payload_json = '{\"tampered\":true}' WHERE scope = 'system' AND seq = 2");
    } finally {
      await pg.close();
    }
    const bad = cli(dir, ["verify-chains"]);
    assert.equal(bad.code, 1);
    assert.match(bad.out, /INVALID system/);

    const routes = cli(dir, ["routes"]);
    assert.match(routes.out, /POST\s+\/api\/actions\/:actionId\/execute\s+actions\.execute/);
    assert.ok(!readFileSync(join(dir, "keys", "keyset.json"), "utf8").includes("PRIVATE KEY"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("passwords are never accepted on the command line", async (t) => {
  if (skipIfNoPg(t)) return;
  const dir = mkdtempSync(join(tmpdir(), "aletheia-cli-"));
  try {
    const res = cli(dir, ["init", "--admin-password", "hunter2hunter2"]);
    assert.equal(res.code, 0);
    assert.ok(!res.out.includes("hunter2hunter2"), "the flag is ignored; a generated password is used");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
