// Migration checksum repair for the 2026-12-02 Aletheia AI rename.
//
// The rename changed one header comment line in two already-applied
// migration files (SQLite migrations/010_v23_enrolment.sql, PostgreSQL
// migrations/pg/013_v23_enrolment.sql). The migration runners record each
// applied file's SHA-256 in schema_migrations and refuse to start when a
// file changed after it was applied, so every existing database that has
// applied those migrations must have its two stored checksums updated to
// the post-rename values BEFORE it runs code containing the renamed
// files. This script is that update; the logic (and its refusals) lives
// in src/server/db/migration-repair.ts:
//
//   * it rewrites ONLY the checksum of the one named migration row;
//   * it writes ONLY when the stored value equals the pre-rename
//     checksum exactly — any other unexpected value refuses, unchanged;
//   * an already-updated database is a reported no-op (idempotent);
//   * a database that never applied the migration is a reported no-op.
//
// Usage:
//   npm run build                                   # required first: this script imports dist/
//   node scripts/repair-migration-checksums.mjs --sqlite /path/to/aletheia.db
//   ALETHEIA_POSTGRES_MIGRATOR_URL=postgres://aletheia_migrator:PW@127.0.0.1:5432/aletheia \
//     node scripts/repair-migration-checksums.mjs --postgres
// (--sqlite defaults to $ALETHEIA_DB_PATH, else $ALETHEIA_DATA_DIR/aletheia.db,
// when the flag is given without a value; ALETHEIA_POSTGRES_URL is accepted
// as a fallback for the PostgreSQL URL, as in scripts/db-migrate.mjs.)
//
// At least one of --sqlite / --postgres is required. Both may be given.
// Prints JSON to stdout; a password in the PostgreSQL URL is redacted.
// Exit 0 only if every requested repair finished as repaired,
// already-current or not-applied; 1 on a refusal or error; 2 on bad usage.
// See docs/runbooks/migration-checksum-repair.md for the full procedure.

import { existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
let sqlitePath = null;
let usePostgres = false;
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === "--sqlite") {
    const next = args[i + 1];
    if (next && !next.startsWith("--")) {
      sqlitePath = next;
      i += 1;
    } else {
      sqlitePath = process.env["ALETHEIA_DB_PATH"] ?? (process.env["ALETHEIA_DATA_DIR"] ? join(process.env["ALETHEIA_DATA_DIR"], "aletheia.db") : "./data/aletheia.db");
    }
  } else if (arg === "--postgres") {
    usePostgres = true;
  } else {
    console.error(`Unknown argument: ${arg}. Usage: node scripts/repair-migration-checksums.mjs [--sqlite [path]] [--postgres]`);
    process.exit(2);
  }
}
if (!sqlitePath && !usePostgres) {
  console.error("Nothing to repair: pass --sqlite [path] and/or --postgres.");
  process.exit(2);
}

// The repair logic is TypeScript; run it through the compiled dist tree,
// exactly as scripts/db-migrate.mjs does. This script requires
// `npm run build` first and says so plainly.
const distRepair = join(root, "dist", "src", "server", "db", "migration-repair.js");
if (!existsSync(distRepair)) {
  console.error("dist/src/server/db/migration-repair.js is missing: run `npm run build` first.");
  process.exit(2);
}
const { repairSqliteMigrationChecksum, repairPostgresMigrationChecksum } = await import(distRepair);

const out = { ok: true, results: [] };

if (sqlitePath) {
  const { Database } = await import(join(root, "dist", "src", "server", "db", "database.js"));
  const db = new Database(resolve(sqlitePath));
  try {
    const outcome = repairSqliteMigrationChecksum(db, join(root, "migrations"));
    out.results.push({
      dialect: "sqlite",
      database: resolve(sqlitePath),
      version: outcome.target.version,
      name: outcome.target.name,
      status: outcome.status,
      previousChecksum: outcome.target.previousChecksum,
      currentChecksum: outcome.target.currentChecksum,
    });
  } catch (error) {
    out.ok = false;
    out.results.push({ dialect: "sqlite", database: resolve(sqlitePath), error: error instanceof Error ? error.message : String(error) });
  } finally {
    db.close();
  }
}

if (usePostgres) {
  const url = process.env["ALETHEIA_POSTGRES_MIGRATOR_URL"] ?? process.env["ALETHEIA_POSTGRES_URL"];
  if (!url) {
    console.error("ALETHEIA_POSTGRES_MIGRATOR_URL (or ALETHEIA_POSTGRES_URL) is required for --postgres.");
    process.exit(2);
  }
  const { PostgresDatabase } = await import(join(root, "dist", "src", "server", "db", "postgres.js"));
  const redacted = url.replace(/:[^:@/]+@/, ":***@");
  const db = new PostgresDatabase({ connectionString: url });
  try {
    await db.connect();
    const outcome = await repairPostgresMigrationChecksum(db, join(root, "migrations", "pg"));
    out.results.push({
      dialect: "postgres",
      database: redacted,
      version: outcome.target.version,
      name: outcome.target.name,
      status: outcome.status,
      previousChecksum: outcome.target.previousChecksum,
      currentChecksum: outcome.target.currentChecksum,
    });
  } catch (error) {
    out.ok = false;
    out.results.push({ dialect: "postgres", database: redacted, error: error instanceof Error ? error.message : String(error) });
  } finally {
    await db.close().catch(() => undefined);
  }
}

console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
