// Migration checksum repair test, PostgreSQL side (2026-12-02 rename).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database
// (migrator role). Otherwise the test passes with a recorded skip. The
// SQLite side of the same proof runs unconditionally in
// tests/unit/migration-repair.test.ts.
//
// Against the bootstrapped test database this proves the PostgreSQL legs
// of the rename repair (src/server/db/migration-repair.ts):
//   1. with schema_migrations temporarily set back to the pre-rename
//      checksum for version 13, migratePostgres REFUSES on
//      013_v23_enrolment.sql (the hazard the repair exists for);
//   2. the repair rewrites exactly that stored checksum, after which
//      migratePostgres verifies every migration and applies none;
//   3. the repair is idempotent ("already-current" on a second run) and
//      refuses an unexpected stored checksum without writing.
// The version-13 row is restored to the post-rename checksum in a finally
// block, so the shared test database is left exactly as it was found.

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { POSTGRES_ENROLMENT_CHECKSUM_REPAIR, repairPostgresMigrationChecksum } from "../../src/server/db/migration-repair.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const NOW = "2026-12-02T18:00:00.000Z";
const PG_DIR = join(process.cwd(), "migrations", "pg");
const TARGET = POSTGRES_ENROLMENT_CHECKSUM_REPAIR;

test("postgres migration checksum repair: legacy refusal, repair, verify, refusal on unexpected value", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const db = new PostgresDatabase({ connectionString: PG_URL });
  await db.connect();
  try {
    // Bootstrapped state: every migration applied and verified against the
    // current (post-rename) files, version 13 holding the new checksum.
    await migratePostgres(db, PG_DIR, NOW);
    const initial = await db.get<{ checksum: string }>("SELECT checksum FROM schema_migrations WHERE version = $1", [TARGET.version]);
    assert.equal(initial?.checksum, TARGET.currentChecksum);

    // Simulate a database that applied the pre-rename file.
    await db.run("UPDATE schema_migrations SET checksum = $1 WHERE version = $2", [TARGET.previousChecksum, TARGET.version]);
    await assert.rejects(() => migratePostgres(db, PG_DIR, NOW), /013_v23_enrolment\.sql has changed since it was applied \(checksum mismatch\)/);

    const outcome = await repairPostgresMigrationChecksum(db, PG_DIR);
    assert.equal(outcome.status, "repaired");
    const repaired = await db.get<{ checksum: string }>("SELECT checksum FROM schema_migrations WHERE version = $1", [TARGET.version]);
    assert.equal(repaired?.checksum, TARGET.currentChecksum);

    const verified = await migratePostgres(db, PG_DIR, NOW);
    assert.deepEqual(verified.applied, []);
    assert.ok(verified.verified.includes(TARGET.name));

    // Idempotent, then refusal on an unexpected stored value.
    assert.equal((await repairPostgresMigrationChecksum(db, PG_DIR)).status, "already-current");
    const bogus = "0".repeat(64);
    await db.run("UPDATE schema_migrations SET checksum = $1 WHERE version = $2", [bogus, TARGET.version]);
    await assert.rejects(() => repairPostgresMigrationChecksum(db, PG_DIR), /Refusing to repair Postgres migration 13/);
    const after = await db.get<{ checksum: string }>("SELECT checksum FROM schema_migrations WHERE version = $1", [TARGET.version]);
    assert.equal(after?.checksum, bogus);
  } finally {
    // Restore the row to the post-rename checksum whatever happened above.
    await db.run("UPDATE schema_migrations SET checksum = $1 WHERE version = $2", [TARGET.currentChecksum, TARGET.version]).catch(() => undefined);
    await db.close();
  }
});
