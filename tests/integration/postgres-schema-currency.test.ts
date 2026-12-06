// Postgres schema currency at startup (ALETHEIA_PG_AUTO_MIGRATE=0).
//
// Regression test for the RFC-077 outage: a deployment whose database
// was migrated only through 027 (no action_proposals table) started
// cleanly under the old "schema_migrations is non-empty" check, passed
// health, listed matters — and 500'd every matter detail, because
// matterDetail queries action_proposals (028) while the list never
// touches it. Startup must now prove the applied schema is CURRENT
// when migrations are applied separately (postgresSchemaCurrency), and
// refuse — naming the missing migration files — when it is behind.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable
// database whose name contains "test" (same contract as the other
// Postgres suites: the schema is dropped first).

import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../src/server/config.js";
import { initializeDeploymentAsync, openAppAsync } from "../../src/server/app.js";
import { PostgresDatabase, migratePostgres, postgresSchemaCurrency } from "../../src/server/db/postgres.js";
import { ManualClock } from "../../src/server/util.js";
import { PASSWORD } from "../helpers/harness.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const PG_DIR = join(process.cwd(), "migrations", "pg");
const LAG_THROUGH = 27; // 028_action_proposals.sql is the first missing file

function disposableDbName(): string | null {
  if (!url) return null;
  try {
    const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
    return /test/i.test(name) ? name : null;
  } catch {
    return null;
  }
}

function migrationFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
}

/** A staging directory holding only the migrations up to LAG_THROUGH. */
function laggingMigrationsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-lag-migrations-"));
  for (const f of migrationFiles(PG_DIR)) {
    if (Number(f.slice(0, 3)) <= LAG_THROUGH) copyFileSync(join(PG_DIR, f), join(dir, f));
  }
  return dir;
}

async function resetSchema(): Promise<PostgresDatabase> {
  const db = new PostgresDatabase({ connectionString: url, max: 2 });
  await db.connect();
  await db.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  return db;
}

function testConfig(dir: string) {
  return loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    {
      passwordHash: { N: 1024, r: 8, p: 1 },
      cookieSecure: false,
      runWorkerInProcess: false,
      dbBusyTimeoutMs: 2000,
      institutionName: "Test Legal Aid (synthetic)",
      postgresUrl: url,
    },
  );
}

test("postgres schema currency: a database behind the shipped migrations refuses startup, naming the missing files", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  if (!disposableDbName()) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL does not point at a *test* database; refusing to drop its schema.");
    return;
  }
  const prevAutoMigrate = process.env["ALETHEIA_PG_AUTO_MIGRATE"];
  const lagDir = laggingMigrationsDir();
  const dataDir = mkdtempSync(join(tmpdir(), "aletheia-currency-"));
  const clock = new ManualClock(new Date().toISOString());
  try {
    // Migrate only through 027: the deployment-lag state from the outage.
    const mig = await resetSchema();
    await migratePostgres(mig, lagDir, clock.now().toISOString());

    // The currency check reports exactly the shipped files above 027.
    const currency = await postgresSchemaCurrency(mig, PG_DIR);
    const expectedMissing = migrationFiles(PG_DIR).filter((f) => Number(f.slice(0, 3)) > LAG_THROUGH);
    assert.deepEqual(
      currency.missing.map((m) => m.file),
      expectedMissing,
    );
    assert.ok(currency.missing.some((m) => m.file === "028_action_proposals.sql"));
    await mig.close();

    // With migrations applied separately, BOTH startup entry points
    // refuse, and the refusal names the missing migration.
    process.env["ALETHEIA_PG_AUTO_MIGRATE"] = "0";
    await assert.rejects(
      initializeDeploymentAsync(testConfig(dataDir), { email: "admin@test.invalid", displayName: "Admin", password: PASSWORD }, clock),
      /behind the shipped migrations.*028_action_proposals\.sql/,
    );
    await assert.rejects(openAppAsync({ config: testConfig(dataDir), clock, worker: false }), /behind the shipped migrations.*028_action_proposals\.sql/);

    // Migrate fully: currency is clean and the same startup path opens.
    const mig2 = new PostgresDatabase({ connectionString: url, max: 2 });
    await mig2.connect();
    await migratePostgres(mig2, PG_DIR, clock.now().toISOString());
    const after = await postgresSchemaCurrency(mig2, PG_DIR);
    assert.deepEqual(after.missing, []);
    await mig2.close();

    await initializeDeploymentAsync(testConfig(dataDir), { email: "admin@test.invalid", displayName: "Admin", password: PASSWORD }, clock);
    const app = await openAppAsync({ config: testConfig(dataDir), clock, worker: false });
    await app.close();
  } finally {
    if (prevAutoMigrate === undefined) delete process.env["ALETHEIA_PG_AUTO_MIGRATE"];
    else process.env["ALETHEIA_PG_AUTO_MIGRATE"] = prevAutoMigrate;
    rmSync(lagDir, { recursive: true, force: true });
    rmSync(dataDir, { recursive: true, force: true });
  }
});
