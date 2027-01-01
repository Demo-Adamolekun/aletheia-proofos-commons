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
//
// The second half covers PG 048, the same cure for the post-034 era:
// migrations 039, 043, 044, 046 and 047 created twelve tables without
// inline grants (decision_receipts is the one that broke live releases
// — DR-1 receipt issuance runs inside every gate execution, so the
// missing grant failed every release on a forward-migrated deployment
// while preflight kept passing). A final guard test needs no database
// at all: it derives every table created by migrations 013+ from the
// migration files themselves and fails if any of them is granted to
// aletheia_app by neither its own migration nor a later one — so the
// next grant-less migration fails CI instead of failing live. (The
// 001–012 bootstrap tables are out of the guard's scope: roles.sql's
// two-pass bootstrap grant covers the initial schema, and the
// forward-migration discipline this guard enforces starts where the
// project's own cure migrations, 031 and 034, start.)

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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

const POST034_TABLES = [
  "decision_receipts",
  "policy_delegations",
  "policy_documents",
  "policy_evaluations",
  "policy_exceptions",
  "policy_conflict_dispositions",
  "policy_conflict_queue",
  "policy_drafts",
  "policy_simulation_reports",
  "policy_translation_proposals",
  "policy_translation_validations",
  "lineage_packets",
] as const;

test("postgres app-role grants: PG 048 restores roles.sql privileges for the 039–047 tables", async (t) => {
  if (!url || !/test/.test(new URL(url).pathname)) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set to a test database; no real PostgreSQL was run in this environment.");
    return;
  }
  const pg = new PostgresDatabase({ connectionString: url });
  await pg.connect();
  try {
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

    // Isolate 048: strip every privilege it is responsible for, for all
    // three roles.
    const tableList = POST034_TABLES.join(", ");
    await pg.exec(`REVOKE ALL ON ${tableList} FROM aletheia_app, aletheia_migrator, aletheia_auditor`);
    assert.equal(
      await hasTablePrivilege(pg, "aletheia_app", "decision_receipts", "INSERT"),
      false,
      "precondition: revoke must remove the app role's access before 048 is applied",
    );

    const sql048 = readFileSync(join(process.cwd(), "migrations", "pg", "048_app_role_grants_post034.sql"), "utf8");
    await pg.exec(sql048);

    for (const table of POST034_TABLES) {
      for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE"] as const) {
        assert.equal(
          await hasTablePrivilege(pg, "aletheia_app", table, privilege),
          true,
          `aletheia_app must hold ${privilege} on ${table} after PG 048`,
        );
        assert.equal(
          await hasTablePrivilege(pg, "aletheia_migrator", table, privilege),
          true,
          `aletheia_migrator must hold ${privilege} on ${table} after PG 048`,
        );
      }
      assert.equal(
        await hasTablePrivilege(pg, "aletheia_auditor", table, "SELECT"),
        true,
        `aletheia_auditor must hold SELECT on ${table} after PG 048`,
      );
      assert.equal(
        await hasTablePrivilege(pg, "aletheia_auditor", table, "INSERT"),
        false,
        `aletheia_auditor must NOT hold INSERT on ${table} (read-only role)`,
      );
    }

    // Idempotent: a second application changes nothing and still passes.
    await pg.exec(sql048);
    assert.equal(
      await hasTablePrivilege(pg, "aletheia_app", "decision_receipts", "INSERT"),
      true,
      "PG 048 must be safe to re-apply",
    );
  } finally {
    await pg.close();
  }
});

test("postgres app-role grants: every table created by migrations 013+ is granted to aletheia_app by its own or a later migration", () => {
  const dir = join(process.cwd(), "migrations", "pg");
  const files = readdirSync(dir)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();
  const createdIn = new Map<string, number>();
  const grantedIn = new Map<string, number>();
  files.forEach((file, idx) => {
    const sql = readFileSync(join(dir, file), "utf8");
    for (const m of sql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+([a-z_][a-z0-9_]*)/gi)) {
      const table = m[1]!.toLowerCase();
      if (!createdIn.has(table)) createdIn.set(table, idx);
    }
    for (const m of sql.matchAll(/GRANT\s+[^;]*?ON\s+(?:TABLE\s+)?([a-z0-9_,\s]+?)\s+TO\s+aletheia_app/gi)) {
      const list = m[1]!;
      if (/ALL TABLES/i.test(list)) continue;
      for (const part of list.split(",")) {
        const table = part.trim().toLowerCase();
        if (/^[a-z_][a-z0-9_]*$/.test(table) && !grantedIn.has(table)) grantedIn.set(table, idx);
      }
    }
  });
  const firstGuardedIdx = files.findIndex((f) => f.startsWith("013_"));
  assert.ok(firstGuardedIdx >= 0, "migration 013 must exist for the guard's scope to be meaningful");
  const ungranted: string[] = [];
  for (const [table, idx] of createdIn) {
    if (idx < firstGuardedIdx) continue; // 001–012: covered by roles.sql's two-pass bootstrap grant
    const grantIdx = grantedIn.get(table);
    if (grantIdx === undefined || grantIdx < idx) ungranted.push(`${table} (created in ${files[idx]})`);
  }
  assert.deepEqual(
    ungranted,
    [],
    "tables created by migrations 013+ with no aletheia_app grant in their own or any later migration — " +
      "grant them inline or add a grants migration (see PG 031/034/048): " +
      ungranted.join(", "),
  );
});
