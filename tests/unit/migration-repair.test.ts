// Migration checksum repair tests (2026-12-02 Aletheia AI rename).
//
// The rename changed one header comment in two already-applied migration
// files. The migration runners refuse to start when an applied file's
// SHA-256 no longer matches schema_migrations, so the stored checksums
// must be repaired (src/server/db/migration-repair.ts). These tests prove,
// against the real migrate() runner:
//   1. the pinned previous/current checksums are the SHA-256 of the
//      pre-/post-rename file contents (derived by the one-line comment
//      substitution, in both directions);
//   2. a fresh database applies the renamed files cleanly and the repair
//      is a no-op ("already-current");
//   3. a legacy database (applied the pre-rename file) REFUSES to start
//      against the renamed file, the repair rewrites exactly that one
//      stored checksum, and the runner then verifies cleanly with all
//      migration state and schema intact;
//   4. the repair refuses an unexpected stored checksum and writes
//      nothing; it refuses to run from a tree whose file is not the
//      renamed file; it reports "not-applied" when the migration was
//      never applied; and it is idempotent.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database, migrate } from "../../src/server/db/database.js";
import {
  POSTGRES_ENROLMENT_CHECKSUM_REPAIR,
  SQLITE_ENROLMENT_CHECKSUM_REPAIR,
  repairSqliteMigrationChecksum,
} from "../../src/server/db/migration-repair.js";

const NOW = "2026-12-02T18:00:00.000Z";
const ROOT = process.cwd();
const SQLITE_DIR = join(ROOT, "migrations");
const PG_DIR = join(ROOT, "migrations", "pg");
const NEW_COMMENT = "(Aletheia AI Pilot port)";
const OLD_COMMENT = "(SolomonAI Pilot port)";

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Copy a migrations directory; when legacy, restore the pre-rename comment in the target file. */
function variantDir(sourceDir: string, targetName: string, legacy: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-mig-repair-"));
  cpSync(sourceDir, dir, { recursive: true });
  if (legacy) {
    const path = join(dir, targetName);
    const current = readFileSync(path, "utf8");
    assert.ok(current.includes(NEW_COMMENT), `${targetName} should carry the post-rename comment`);
    writeFileSync(path, current.replace(NEW_COMMENT, OLD_COMMENT));
  }
  return dir;
}

function openDb(): { db: Database; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-mig-repair-db-"));
  return { db: new Database(join(dir, "test.db")), dir };
}

function storedChecksum(db: Database, version: number): string | undefined {
  return db.get<{ checksum: string }>("SELECT checksum FROM schema_migrations WHERE version = ?", version)?.checksum;
}

test("pinned checksums are the SHA-256 of the pre-/post-rename files", () => {
  for (const [dir, target] of [
    [SQLITE_DIR, SQLITE_ENROLMENT_CHECKSUM_REPAIR],
    [PG_DIR, POSTGRES_ENROLMENT_CHECKSUM_REPAIR],
  ] as const) {
    const current = readFileSync(join(dir, target.name), "utf8");
    assert.equal(sha256Hex(current), target.currentChecksum, `${target.name} current checksum pin`);
    assert.ok(current.includes(NEW_COMMENT));
    const legacy = current.replace(NEW_COMMENT, OLD_COMMENT);
    assert.equal(sha256Hex(legacy), target.previousChecksum, `${target.name} previous checksum pin`);
  }
});

test("fresh database: renamed files apply cleanly; repair is already-current", () => {
  const { db, dir } = openDb();
  try {
    const applied = migrate(db, SQLITE_DIR, NOW);
    assert.ok(applied.applied.includes(SQLITE_ENROLMENT_CHECKSUM_REPAIR.name));
    assert.equal(storedChecksum(db, 10), SQLITE_ENROLMENT_CHECKSUM_REPAIR.currentChecksum);
    const outcome = repairSqliteMigrationChecksum(db, SQLITE_DIR);
    assert.equal(outcome.status, "already-current");
    const verified = migrate(db, SQLITE_DIR, NOW);
    assert.ok(verified.verified.includes(SQLITE_ENROLMENT_CHECKSUM_REPAIR.name));
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("legacy database: runner refuses, repair rewrites one checksum, runner verifies, state intact", () => {
  const legacyDir = variantDir(SQLITE_DIR, SQLITE_ENROLMENT_CHECKSUM_REPAIR.name, true);
  const { db, dir } = openDb();
  try {
    migrate(db, legacyDir, NOW);
    assert.equal(storedChecksum(db, 10), SQLITE_ENROLMENT_CHECKSUM_REPAIR.previousChecksum);
    const rowsBefore = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM schema_migrations")?.n;

    // The hazard is real: the renamed file against the legacy database refuses.
    assert.throws(() => migrate(db, SQLITE_DIR, NOW), /010_v23_enrolment\.sql has changed since it was applied \(checksum mismatch\)/);

    const outcome = repairSqliteMigrationChecksum(db, SQLITE_DIR);
    assert.equal(outcome.status, "repaired");
    assert.equal(storedChecksum(db, 10), SQLITE_ENROLMENT_CHECKSUM_REPAIR.currentChecksum);

    // Migration state intact: same rows, and the migration's own schema is present.
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM schema_migrations")?.n, rowsBefore);
    const table = db.get<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'enrolment_tokens'");
    assert.equal(table?.name, "enrolment_tokens");

    const verified = migrate(db, SQLITE_DIR, NOW);
    assert.deepEqual(verified.applied, []);
    assert.ok(verified.verified.includes(SQLITE_ENROLMENT_CHECKSUM_REPAIR.name));

    // Idempotent: a second repair is a reported no-op.
    assert.equal(repairSqliteMigrationChecksum(db, SQLITE_DIR).status, "already-current");
    assert.equal(storedChecksum(db, 10), SQLITE_ENROLMENT_CHECKSUM_REPAIR.currentChecksum);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(legacyDir, { recursive: true, force: true });
  }
});

test("repair refuses an unexpected stored checksum and writes nothing", () => {
  const legacyDir = variantDir(SQLITE_DIR, SQLITE_ENROLMENT_CHECKSUM_REPAIR.name, true);
  const { db, dir } = openDb();
  try {
    migrate(db, legacyDir, NOW);
    const bogus = "0".repeat(64);
    db.run("UPDATE schema_migrations SET checksum = ? WHERE version = ?", bogus, 10);
    assert.throws(() => repairSqliteMigrationChecksum(db, SQLITE_DIR), /Refusing to repair SQLite migration 10/);
    assert.equal(storedChecksum(db, 10), bogus);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(legacyDir, { recursive: true, force: true });
  }
});

test("repair refuses to run from a tree that does not contain the renamed file", () => {
  const legacyDir = variantDir(SQLITE_DIR, SQLITE_ENROLMENT_CHECKSUM_REPAIR.name, true);
  const { db, dir } = openDb();
  try {
    migrate(db, legacyDir, NOW);
    assert.throws(() => repairSqliteMigrationChecksum(db, legacyDir), /Refusing to repair migration 10/);
    assert.equal(storedChecksum(db, 10), SQLITE_ENROLMENT_CHECKSUM_REPAIR.previousChecksum);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(legacyDir, { recursive: true, force: true });
  }
});

test("repair reports not-applied when the migration was never applied", () => {
  const partialDir = mkdtempSync(join(tmpdir(), "aletheia-mig-repair-partial-"));
  const { db, dir } = openDb();
  try {
    const earlier: string[] = readdirSync(SQLITE_DIR).filter(
      (name: string) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name) && Number(name.slice(0, 3)) < 10,
    );
    for (const file of earlier) {
      cpSync(join(SQLITE_DIR, file), join(partialDir, file));
    }
    migrate(db, partialDir, NOW);
    assert.equal(storedChecksum(db, 10), undefined);
    const outcome = repairSqliteMigrationChecksum(db, SQLITE_DIR);
    assert.equal(outcome.status, "not-applied");
    assert.equal(storedChecksum(db, 10), undefined);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(partialDir, { recursive: true, force: true });
  }
});
