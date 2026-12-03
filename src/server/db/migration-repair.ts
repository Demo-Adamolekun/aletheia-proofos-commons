// Migration checksum repair for the 2026-12-02 Aletheia AI rename.
//
// Background: the migration runners (migrate() in database.ts,
// migratePostgres() in postgres.ts) record the SHA-256 of each applied
// migration file's exact text in schema_migrations and refuse to start
// when a file that was already applied has changed on disk. The rename of
// the Anthropic-backed advisor from "SolomonAI" to "Aletheia AI" changed
// one header comment line in two already-applied migration files:
//
//   migrations/010_v23_enrolment.sql      (SQLite, version 10)
//   migrations/pg/013_v23_enrolment.sql   (PostgreSQL, version 13)
//
// The DDL is byte-identical; only the comment changed. The owner directed
// the comment change anyway, with the stored checksums repaired to match.
// This module is that repair, and it is deliberately narrow:
//
//   * It touches ONLY the schema_migrations row for the one named
//     migration, and ONLY the checksum column of that row.
//   * It writes ONLY when the stored checksum equals the pinned
//     pre-rename checksum exactly. A stored value equal to the pinned
//     post-rename checksum is a no-op ("already-current"); no row at all
//     is a no-op ("not-applied" — the runner will apply the current file
//     itself); ANY other stored value refuses with an error and writes
//     nothing. It never blind-overwrites.
//   * It first verifies that the migration file on disk hashes to the
//     pinned post-rename checksum, so it cannot be used to bless a
//     database from a tree that does not contain the renamed file.
//
// Run it (via scripts/repair-migration-checksums.mjs) against every
// existing database BEFORE deploying code that contains the renamed
// migration files; see docs/runbooks/migration-checksum-repair.md.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PostgresDatabase } from "./postgres.js";

/**
 * The slice of the SQLite database surface the repair uses, declared
 * structurally on purpose. This module is a standalone operator tool —
 * scripts/repair-migration-checksums.mjs drives it against a database
 * file, outside the running server — and it must not become a new
 * importer of the synchronous SQLite layer (db/database.ts): the
 * architecture boundary reserves that layer to the store module, app
 * and context, so no new sync-SQLite path grows here. The real Database
 * class satisfies this shape and is what the script and tests pass in.
 */
export interface SqliteMigrationDatabase {
  exec(sql: string): void;
  get<T>(sql: string, ...params: unknown[]): T | undefined;
  run(sql: string, ...params: unknown[]): { changes: number };
  transaction<T>(fn: () => T): T;
}

export interface MigrationChecksumRepairTarget {
  version: number;
  name: string;
  /** SHA-256 the runners recorded for databases that applied the pre-rename file. */
  previousChecksum: string;
  /** SHA-256 of the file as it now stands (post-rename comment). */
  currentChecksum: string;
}

export const SQLITE_ENROLMENT_CHECKSUM_REPAIR: MigrationChecksumRepairTarget = {
  version: 10,
  name: "010_v23_enrolment.sql",
  previousChecksum: "6cfcbd996b21d4857a5946b8a06f99a66bbfcdfb7ebac60d364668b752e7eec3",
  currentChecksum: "b36afcde67b41e2c3f98b64559c06b75bda2b487e509ec41bbd711e08ff65d3e",
};

export const POSTGRES_ENROLMENT_CHECKSUM_REPAIR: MigrationChecksumRepairTarget = {
  version: 13,
  name: "013_v23_enrolment.sql",
  previousChecksum: "06a859dc828085690cda9e0c433d2523a885b95896f693c65daae32d54a9b290",
  currentChecksum: "e2b3beebbbe8b5900135a153003ef73104f65f5f21ae7453536479a7ad9a13e9",
};

export type MigrationRepairStatus = "repaired" | "already-current" | "not-applied";

export interface MigrationRepairOutcome {
  target: MigrationChecksumRepairTarget;
  status: MigrationRepairStatus;
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Refuse unless the file on disk is exactly the post-rename file. This is
 * the same hash the migration runners compute (SHA-256 of the file's
 * UTF-8 text), so a pass here means the runner will accept the repaired
 * stored checksum.
 */
function assertRenamedFileOnDisk(migrationsDir: string, target: MigrationChecksumRepairTarget): void {
  const sql = readFileSync(join(migrationsDir, target.name), "utf8");
  const digest = sha256Hex(sql);
  if (digest !== target.currentChecksum) {
    throw new Error(
      `Refusing to repair migration ${target.version} (${target.name}): the file on disk hashes to ${digest}, ` +
        `not the post-rename checksum ${target.currentChecksum}. Run this repair only from a tree that contains the renamed migration file.`,
    );
  }
}

function unexpectedStoredError(dialect: string, target: MigrationChecksumRepairTarget, stored: string): Error {
  return new Error(
    `Refusing to repair ${dialect} migration ${target.version} (${target.name}): the stored checksum ${stored} is neither ` +
      `the pre-rename checksum ${target.previousChecksum} nor the post-rename checksum ${target.currentChecksum}. No change was made.`,
  );
}

function wrongNameError(dialect: string, target: MigrationChecksumRepairTarget, recordedName: string): Error {
  return new Error(
    `Refusing to repair ${dialect} migration ${target.version}: schema_migrations records that version as "${recordedName}", ` +
      `not "${target.name}". No change was made.`,
  );
}

/**
 * Repair the stored checksum for SQLite migration 010 in one database.
 * The whole check-and-update runs inside one IMMEDIATE transaction, and
 * the UPDATE itself is guarded by the pre-rename checksum, so the stored
 * value cannot change between the check and the write.
 */
export function repairSqliteMigrationChecksum(db: SqliteMigrationDatabase, migrationsDir: string): MigrationRepairOutcome {
  const target = SQLITE_ENROLMENT_CHECKSUM_REPAIR;
  assertRenamedFileOnDisk(migrationsDir, target);
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
  );
  return db.transaction((): MigrationRepairOutcome => {
    const row = db.get<{ name: string; checksum: string }>(
      "SELECT name, checksum FROM schema_migrations WHERE version = ?",
      target.version,
    );
    if (!row) return { target, status: "not-applied" };
    if (row.name !== target.name) throw wrongNameError("SQLite", target, row.name);
    if (row.checksum === target.currentChecksum) return { target, status: "already-current" };
    if (row.checksum !== target.previousChecksum) throw unexpectedStoredError("SQLite", target, row.checksum);
    const result = db.run("UPDATE schema_migrations SET checksum = ? WHERE version = ? AND checksum = ?", target.currentChecksum, target.version, target.previousChecksum);
    if (result.changes !== 1) {
      throw new Error(`Repair of SQLite migration ${target.version} (${target.name}) updated ${result.changes} rows, expected exactly 1.`);
    }
    return { target, status: "repaired" };
  });
}

/** PostgreSQL mirror of repairSqliteMigrationChecksum (migration 013). */
export async function repairPostgresMigrationChecksum(db: PostgresDatabase, migrationsDir: string): Promise<MigrationRepairOutcome> {
  const target = POSTGRES_ENROLMENT_CHECKSUM_REPAIR;
  assertRenamedFileOnDisk(migrationsDir, target);
  await db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
  );
  return db.transaction(async (client): Promise<MigrationRepairOutcome> => {
    const selected = await client.query<{ name: string; checksum: string }>(
      "SELECT name, checksum FROM schema_migrations WHERE version = $1",
      [target.version],
    );
    const row = selected.rows[0];
    if (!row) return { target, status: "not-applied" };
    if (row.name !== target.name) throw wrongNameError("Postgres", target, row.name);
    if (row.checksum === target.currentChecksum) return { target, status: "already-current" };
    if (row.checksum !== target.previousChecksum) throw unexpectedStoredError("Postgres", target, row.checksum);
    const updated = await client.query(
      "UPDATE schema_migrations SET checksum = $1 WHERE version = $2 AND checksum = $3",
      [target.currentChecksum, target.version, target.previousChecksum],
    );
    if (updated.rowCount !== 1) {
      throw new Error(`Repair of Postgres migration ${target.version} (${target.name}) updated ${updated.rowCount ?? 0} rows, expected exactly 1.`);
    }
    return { target, status: "repaired" };
  });
}
