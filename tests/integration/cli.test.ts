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
import { spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { createServer, type Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { packageRoot } from "../../src/server/app.js";
import { PostgresDatabase } from "../../src/server/db/postgres.js";
import { KeyStore, keyIdFor, type KeyMetadata } from "../../src/server/crypto/keystore.js";
import { sha256Hex } from "../../src/server/crypto/hash.js";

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
    // The canonical one-per-role accounts: reviewer@ and administrator@
    // must be seeded too (an earlier seed created neither, so those
    // sign-ins were rejected on the public demo — the accounts did not
    // exist).
    assert.match(seed.out, /reviewer@demo\.invalid/);
    assert.match(seed.out, /administrator@demo\.invalid/);
    assert.match(seed.out, /flagged as synthetic/);

    const before = JSON.parse(cli(dir, ["keys", "export-trusted"]).out);
    // P1-2 completion: the published set now also covers the matter-event
    // keystore, so a fresh deployment exports 2 keys (release + event),
    // not 1. Release keys come first, so before.keys[0] is still the
    // release key used below.
    assert.equal(before.keys.length, 2);
    const rotate = cli(dir, ["keys", "rotate"]);
    assert.equal(rotate.code, 0, rotate.err);
    const after = JSON.parse(cli(dir, ["keys", "export-trusted"]).out);
    assert.deepEqual(after.keys.map((k: { status: string }) => k.status).sort(), ["active", "active", "retired"]);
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

test("export-trusted includes the key-service signer key, and fails closed when it is unreachable", { timeout: 60000 }, async () => {
  // export-trusted is a read-only keystore operation (no database), so
  // this test is NOT PG-gated. The key service is a stub HTTP server
  // implementing exactly the two read-only endpoints the CLI uses —
  // GET /keys/:keyId (KeyServiceSigner.initialize, via
  // resolveAsyncEventSigner) and GET /keys (listAsync) — with a real
  // generated Ed25519 key whose keyId derives from its public key, as
  // the real service's does. No signing is requested and no private
  // material exists on the stub beyond the test keypair in this process.
  const dir = mkdtempSync(join(tmpdir(), "aletheia-cli-ks-"));
  const token = "cli-export-trusted-stub-token";
  const pair = generateKeyPairSync("ed25519");
  const jwk = pair.publicKey.export({ format: "jwk" }) as { x?: string };
  assert.ok(jwk.x);
  const raw = Buffer.from(jwk.x, "base64url");
  const serviceMeta: KeyMetadata = {
    keyId: keyIdFor(raw),
    alg: "Ed25519",
    publicKey: raw.toString("base64url"),
    fingerprint: sha256Hex(raw),
    status: "active",
    validFrom: new Date().toISOString(),
    validUntil: null,
    revokedAt: null,
    revocationReason: null,
  };
  let server: Server | null = null;
  try {
    // Release keystore only — deliberately NO file matter-events
    // keystore, exactly as in a key-service deployment.
    KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString());

    // Without a key service configured: exactly the file keys (the
    // single release key), and NOT the service key.
    const plain = cli(dir, ["keys", "export-trusted"]);
    assert.equal(plain.code, 0, plain.err);
    const plainKeys = (JSON.parse(plain.out) as { keys: KeyMetadata[] }).keys;
    assert.equal(plainKeys.length, 1);
    assert.ok(!plainKeys.some((k) => k.keyId === serviceMeta.keyId));

    server = createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${token}`) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "UNAUTHORIZED" }));
        return;
      }
      if (req.url === "/keys") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ keys: [serviceMeta] }));
      } else if (req.url === `/keys/${encodeURIComponent(serviceMeta.keyId)}`) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(serviceMeta));
      } else {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "UNKNOWN_KEY" }));
      }
    });
    await new Promise<void>((ok) => server?.listen(0, "127.0.0.1", () => ok()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const svcEnv = { KEY_SERVICE_URL: url, KEY_SERVICE_TOKEN: token, KEY_SERVICE_KEY_ID: serviceMeta.keyId };

    // Async spawn for the key-service invocations: the stub server
    // lives in THIS process, and the sync cli() helper (spawnSync)
    // would block its event loop so the stub could never answer.
    const cliAsync = (args: string[], env: Record<string, string>) =>
      new Promise<{ code: number | null; out: string; err: string }>((resolvePromise, rejectPromise) => {
        const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", CLI, ...args], {
          env: { PATH: process.env["PATH"] ?? "", ALETHEIA_DATA_DIR: dir, ALETHEIA_POSTGRES_URL: pgUrl ?? "", ...env },
        });
        let out = "";
        let err = "";
        child.stdout.on("data", (c: Buffer) => (out += c.toString("utf8")));
        child.stderr.on("data", (c: Buffer) => (err += c.toString("utf8")));
        child.on("error", rejectPromise);
        child.on("close", (code) => resolvePromise({ code, out, err }));
      });

    // With the key service configured: its public key is in the
    // published set alongside the release key, deduped by keyId.
    const withSvc = await cliAsync(["keys", "export-trusted"], svcEnv);
    assert.equal(withSvc.code, 0, withSvc.err);
    const svcKeys = (JSON.parse(withSvc.out) as { keys: KeyMetadata[] }).keys;
    assert.equal(svcKeys.length, 2);
    assert.equal(svcKeys.filter((k) => k.keyId === serviceMeta.keyId).length, 1, "service key present exactly once");
    assert.deepEqual(svcKeys.find((k) => k.keyId === serviceMeta.keyId), serviceMeta);

    // Configured but unreachable: fail loudly (non-zero exit, no
    // trusted set on stdout) rather than publish an incomplete set.
    const down = await cliAsync(["keys", "export-trusted"], { ...svcEnv, KEY_SERVICE_URL: "http://127.0.0.1:1" });
    assert.notEqual(down.code, 0);
    assert.equal(down.out, "");
  } finally {
    if (server) await new Promise<void>((ok) => server?.close(() => ok()));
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
