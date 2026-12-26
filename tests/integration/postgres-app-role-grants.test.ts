// PostgreSQL app-role grants regression test (PG 034).
//
// Migrations 013–017, 023, 029, 030, 032 and 033 created their tables
// without the inline role grants that 026 carries and PG 031 restored
// for 027/028. roles.sql's blanket grants only cover tables that exist
// when it is applied, so a forward-migrated deployment holds tables the
// aletheia_app role cannot touch — "permission denied" per request
// (the RFC-079 Preflight panel and RFC-080 Refusals tab were the
// visible failures). PG 034 (034_app_role_grants.sql) asserts exactly
// the roles.sql privileges for those twenty tables plus the one
// BIGSERIAL sequence in the set.
//
// This test isolates 034's effect: it revokes every grant on the
// twenty tables first, applies only the 034 file, and asserts the
// privileges are back — then applies 034 a second time to prove it is
// idempotent. It runs ONLY when ALETHEIA_TEST_POSTGRES_URL names a
// disposable test database (same gate as the other PG suites).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

const TABLES = [
  "enrolment_tokens",
  "retrieval_snapshots",
  "contradiction_records",
  "contradiction_dispositions",
  "manual_path_selections",
  "dissent_overrides",
  "matter_risk_mode_records",
  "matter_risk_mode_proposals",
  "matter_risk_stabilisation_reviews",
  "rule_template_registrations",
  "rule_template_history",
  "matter_rule_citations",
  "learning_reports",
  "release_preflights",
  "refused_action_records",
  "control_library",
  "constitution_proposals",
  "constitution_versions",
  "constitution_version_events",
  "constitution_ratifications",
] as const;

const SEQUENCE = "constitution_version_events_event_seq_seq";

async function hasTablePrivilege(pg: PostgresDatabase, role: string, table: string, privilege: string): Promise<boolean> {
  const row = await pg.get<{ ok: boolean }>(
    "SELECT has_table_privilege($1, $2, $3) AS ok",
    [role, table, privilege],
  );
  return row?.ok === true;
}

test("postgres app-role grants: PG 034 restores roles.sql privileges for the 013–033 tables", async (t) => {
  if (!url || !/test/.test(new URL(url).pathname)) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set to a test database; no real PostgreSQL was run in this environment.");
    return;
  }
  const pg = new PostgresDatabase({ connectionString: url });
  await pg.connect();
  try {
    // Roles must exist for 034's role-existence guards to fire. Create
    // them if this disposable database has not been bootstrapped with
    // roles.sql (CI bootstraps them; a bare local test DB may not).
    await pg.exec(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
          CREATE ROLE aletheia_app;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
          CREATE ROLE aletheia_migrator;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
          CREATE ROLE aletheia_auditor;
        END IF;
      END $$;
    `);
    await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());

    // Isolate 034: strip every privilege it is responsible for, for all
    // three roles, plus the sequence privileges for the app role.
    const tableList = TABLES.join(", ");
    await pg.exec(`REVOKE ALL ON ${tableList} FROM aletheia_app, aletheia_migrator, aletheia_auditor`);
    await pg.exec(`REVOKE ALL ON SEQUENCE ${SEQUENCE} FROM aletheia_app`);
    assert.equal(
      await hasTablePrivilege(pg, "aletheia_app", "release_preflights", "SELECT"),
      false,
      "precondition: revoke must remove the app role's access before 034 is applied",
    );

    const sql034 = readFileSync(join(process.cwd(), "migrations", "pg", "034_app_role_grants.sql"), "utf8");
    await pg.exec(sql034);

    for (const table of TABLES) {
      for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE"] as const) {
        assert.equal(
          await hasTablePrivilege(pg, "aletheia_app", table, privilege),
          true,
          `aletheia_app must hold ${privilege} on ${table} after PG 034`,
        );
        assert.equal(
          await hasTablePrivilege(pg, "aletheia_migrator", table, privilege),
          true,
          `aletheia_migrator must hold ${privilege} on ${table} after PG 034`,
        );
      }
      assert.equal(
        await hasTablePrivilege(pg, "aletheia_auditor", table, "SELECT"),
        true,
        `aletheia_auditor must hold SELECT on ${table} after PG 034`,
      );
      assert.equal(
        await hasTablePrivilege(pg, "aletheia_auditor", table, "INSERT"),
        false,
        `aletheia_auditor must NOT hold INSERT on ${table} (read-only role)`,
      );
    }
    const seq = await pg.get<{ usage: boolean; select: boolean; update: boolean }>(
      "SELECT has_sequence_privilege('aletheia_app', $1, 'USAGE') AS usage, has_sequence_privilege('aletheia_app', $1, 'SELECT') AS select, has_sequence_privilege('aletheia_app', $1, 'UPDATE') AS update",
      [SEQUENCE],
    );
    assert.deepEqual(
      { usage: seq?.usage, select: seq?.select, update: seq?.update },
      { usage: true, select: true, update: true },
      "aletheia_app must hold USAGE, SELECT, UPDATE on the constitution_version_events sequence after PG 034",
    );

    // Idempotent: a second application changes nothing and still passes.
    await pg.exec(sql034);
    assert.equal(
      await hasTablePrivilege(pg, "aletheia_app", "refused_action_records", "SELECT"),
      true,
      "PG 034 must be safe to re-apply",
    );
  } finally {
    await pg.close();
  }
});
