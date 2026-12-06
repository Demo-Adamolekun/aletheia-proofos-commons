// Database migration runner for Aletheia ProofOS Commons v22.
//
// Applies (or checksum-verifies) every migration in migrations/pg/ against
// a PostgreSQL database, using the migrator role. This script migrates ONLY:
// unlike scripts/postgres-check.mjs it seeds no gate-pattern rows and runs
// no SERIALIZABLE proof transactions, so it is safe to run against a real
// deployment database. The application itself also auto-migrates on startup
// unless ALETHEIA_PG_AUTO_MIGRATE=0 (src/server/app.ts); use this script
// when migrations must be applied by the migrator role before the app (as
// the aletheia_app role) starts, e.g. in a deployment pipeline or before
// `docker compose up` with ALETHEIA_PG_AUTO_MIGRATE=0.
//
// Usage:
//   npm run build                                   # required first: this script imports dist/
//   ALETHEIA_POSTGRES_MIGRATOR_URL=postgres://aletheia_migrator:PW@127.0.0.1:5432/aletheia \
//     npm run db:migrate
// (ALETHEIA_POSTGRES_URL, then DATABASE_URL, are accepted as fallbacks —
// the same resolution order resolvePostgresUrl uses for the app. On a
// single-role deployment database (e.g. the Replit demo, whose entry
// point runs this script before serving) the fallback is the only URL
// there is; on a multi-role deployment the migrator URL must be the one
// configured, because the app role cannot apply migrations.)
//
// Roles must already exist; create them first as a superuser:
//   psql "$ALETHEIA_POSTGRES_SUPER_URL" -v ON_ERROR_STOP=1 \
//     -v app_password='...' -v migrator_password='...' -v auditor_password='...' \
//     -f migrations/pg/roles.sql
// (Run roles.sql in two passes on an empty database: CREATE ROLE first,
// then migrations, then the GRANT block again — see migrations/pg/roles.sql.)
//
// Exit 0 only if every migration applied or verified. Prints JSON to
// stdout; the password in the URL is redacted. Writes no files.

import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Prefer the dedicated migrator URL; fall back to ALETHEIA_POSTGRES_URL,
// then DATABASE_URL, when it is not set. On a multi-role deployment the
// URL must be for the aletheia_migrator role, not the app role.
const url = process.env["ALETHEIA_POSTGRES_MIGRATOR_URL"] ?? process.env["ALETHEIA_POSTGRES_URL"] ?? process.env["DATABASE_URL"];
if (!url) {
  console.error("ALETHEIA_POSTGRES_MIGRATOR_URL (or ALETHEIA_POSTGRES_URL, or DATABASE_URL) is required, e.g. postgres://aletheia_migrator:PW@127.0.0.1:5432/aletheia");
  process.exit(2);
}

// The adapter is TypeScript; run it through the compiled dist tree, exactly
// as scripts/postgres-check.mjs does. This script requires `npm run build`
// first and says so plainly.
const distAdapter = join(root, "dist", "src", "server", "db", "postgres.js");
if (!existsSync(distAdapter)) {
  console.error("dist/src/server/db/postgres.js is missing: run `npm run build` first.");
  process.exit(2);
}
const { PostgresDatabase, migratePostgres, checkPostgres } = await import(distAdapter);

const out = { url: url.replace(/:[^:@/]+@/, ":***@"), ok: false };
const db = new PostgresDatabase({ connectionString: url });
try {
  await db.connect();
  out.server = await checkPostgres(db);
  out.migrations = await migratePostgres(db, join(root, "migrations", "pg"), new Date().toISOString());
  out.ok = true;
} catch (error) {
  out.ok = false;
  out.error = error instanceof Error ? error.message : String(error);
  out.code = error instanceof Error ? (error.code ?? null) : null;
} finally {
  await db.close().catch(() => undefined);
}
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
