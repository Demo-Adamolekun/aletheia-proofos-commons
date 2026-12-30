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
// stdout; the password in the URL is redacted. The default mode writes
// no files.
//
// --rollback-check mode (Milestone 02 acceptance residue, R-02): the
// migration tooling is forward-only BY DESIGN — there are no down
// migrations in migrations/pg/ and migratePostgres has no rollback
// path, and this mode does not invent one. On a DISPOSABLE database
// it proves the property a rollback check can honestly prove:
// migrate up, reverse to the exact pre-migration catalog fingerprint
// (dropping exactly the objects the migrations added, schema_migrations
// included), migrate up again and reproduce the identical
// schema_migrations rows and catalog, then verify a third pass
// applies nothing. It is a verification of the migration set's
// determinism and complete reversibility FROM EMPTY — NOT a
// production downgrade facility: it destroys everything in the
// target database's public schema, so it refuses to run unless the
// database name marks it disposable (…_rollback_check, …_drill,
// …_test) or ALETHEIA_DISPOSABLE_DB=1 is set, and it refuses a
// baseline that already has tables. Its output is printed as JSON
// and preserved (best-effort) at
// evidence/v23/migration-rollback-check.json.
//   ALETHEIA_POSTGRES_MIGRATOR_URL=postgres://aletheia_migrator:PW@127.0.0.1:5432/aletheia_rollback_check \
//     node scripts/db-migrate.mjs --rollback-check

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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

const rollbackCheck = process.argv.includes("--rollback-check");

/** Public-schema catalog: the objects a migration set can add. The
 * fingerprint is the canonical JSON of this structure, hashed. */
async function catalog(database) {
  const names = async (sql) => (await database.query(sql)).map((r) => String(r.name)).sort();
  const tables = await names("SELECT schemaname || '.' || tablename AS name FROM pg_tables WHERE schemaname = 'public'");
  const views = await names("SELECT schemaname || '.' || viewname AS name FROM pg_views WHERE schemaname = 'public'");
  const matviews = await names("SELECT schemaname || '.' || matviewname AS name FROM pg_matviews WHERE schemaname = 'public'");
  const sequences = await names("SELECT sequence_schema || '.' || sequence_name AS name FROM information_schema.sequences WHERE sequence_schema = 'public'");
  const functions = (await database.query(
    "SELECT n.nspname || '.' || p.proname AS name, pg_get_function_identity_arguments(p.oid) AS args FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'",
  ))
    .map((r) => `${String(r.name)}(${String(r.args)})`)
    .sort();
  const types = await names(
    "SELECT n.nspname || '.' || t.typname AS name FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype IN ('e', 'd') AND t.typisdefined",
  );
  const indexes = (await database.query("SELECT indexname AS name, indexdef AS def FROM pg_indexes WHERE schemaname = 'public'"))
    .map((r) => `${String(r.name)} :: ${String(r.def)}`)
    .sort();
  return { tables, views, matviews, sequences, functions, types, indexes };
}

function fingerprint(cat) {
  return createHash("sha256").update(JSON.stringify(cat)).digest("hex");
}

function quotePath(name) {
  return name
    .split(".")
    .map((part) => `"${part.replace(/"/g, '""')}"`)
    .join(".");
}

/** Drop exactly the objects present in `current` but not in
 * `baseline`, in dependency-safe order. Tables take their indexes,
 * triggers and owned sequences with them (CASCADE covers the rest). */
async function reverseToBaseline(database, baseline, current) {
  const extra = (list, base) => list.filter((x) => !base.includes(x));
  for (const v of extra(current.views, baseline.views)) await database.exec(`DROP VIEW IF EXISTS ${quotePath(v)} CASCADE`);
  for (const v of extra(current.matviews, baseline.matviews)) await database.exec(`DROP MATERIALIZED VIEW IF EXISTS ${quotePath(v)} CASCADE`);
  for (const t of extra(current.tables, baseline.tables)) await database.exec(`DROP TABLE IF EXISTS ${quotePath(t)} CASCADE`);
  for (const s of extra(current.sequences, baseline.sequences)) await database.exec(`DROP SEQUENCE IF EXISTS ${quotePath(s)} CASCADE`);
  for (const f of extra(current.functions, baseline.functions)) {
    const open = f.lastIndexOf("(");
    await database.exec(`DROP FUNCTION IF EXISTS ${quotePath(f.slice(0, open))}(${f.slice(open + 1, -1)}) CASCADE`);
  }
  for (const t of extra(current.types, baseline.types)) await database.exec(`DROP TYPE IF EXISTS ${quotePath(t)} CASCADE`);
}

async function runRollbackCheck(database) {
  const dir = join(root, "migrations", "pg");
  const files = readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
  const checks = [];
  const check = (label, ok) => checks.push({ label, ok: Boolean(ok) });
  out.mode = "rollback-check";
  out.migrationFiles = files.length;
  out.checks = checks;

  const baseline = await catalog(database);
  out.baselineFingerprint = fingerprint(baseline);
  check("baseline public schema has no tables (empty disposable database)", baseline.tables.length === 0);
  if (baseline.tables.length > 0) return;

  const first = await migratePostgres(database, dir, new Date().toISOString());
  out.firstRun = first;
  check("first migratePostgres applied every migration and verified none", first.applied.length === files.length && first.verified.length === 0);
  const upCatalog = await catalog(database);
  out.migratedFingerprint = fingerprint(upCatalog);
  const rowsFirst = await database.query("SELECT version, name, checksum FROM schema_migrations ORDER BY version");
  out.migrationRows = rowsFirst.length;

  await reverseToBaseline(database, baseline, upCatalog);
  const rolledBack = await catalog(database);
  check("catalog after rollback equals the pre-migration baseline exactly", fingerprint(rolledBack) === out.baselineFingerprint);
  check("schema_migrations is gone after rollback", !rolledBack.tables.some((t) => t.endsWith(".schema_migrations")));

  const second = await migratePostgres(database, dir, new Date().toISOString());
  out.secondRun = second;
  check("second migratePostgres re-applied every migration after the rollback", second.applied.length === files.length && second.verified.length === 0);
  const rowsSecond = await database.query("SELECT version, name, checksum FROM schema_migrations ORDER BY version");
  check("schema_migrations rows (versions and checksums) are identical after re-migration", JSON.stringify(rowsSecond) === JSON.stringify(rowsFirst));
  check("catalog after re-migration equals the first migration's catalog", fingerprint(await catalog(database)) === out.migratedFingerprint);

  const third = await migratePostgres(database, dir, new Date().toISOString());
  out.thirdRun = third;
  check("third migratePostgres verified every migration and applied none", third.applied.length === 0 && third.verified.length === files.length);
}

try {
  if (rollbackCheck) {
    const dbName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
    const disposableName = /(^|_)(rollback_check|drill|test)(_|$)/i.test(dbName);
    if (!disposableName && process.env["ALETHEIA_DISPOSABLE_DB"] !== "1") {
      console.error(
        `--rollback-check destroys the public schema of its target database; refusing to run against "${dbName}". ` +
          "Use a disposable database whose name contains _rollback_check, _drill or _test, or set ALETHEIA_DISPOSABLE_DB=1.",
      );
      process.exit(2);
    }
    out.database = dbName;
  }
  await db.connect();
  out.server = await checkPostgres(db);
  if (rollbackCheck) {
    await runRollbackCheck(db);
    out.ok = out.checks.every((c) => c.ok);
  } else {
    out.migrations = await migratePostgres(db, join(root, "migrations", "pg"), new Date().toISOString());
    out.ok = true;
  }
} catch (error) {
  out.ok = false;
  out.error = error instanceof Error ? error.message : String(error);
  out.code = error instanceof Error ? (error.code ?? null) : null;
} finally {
  await db.close().catch(() => undefined);
}
console.log(JSON.stringify(out, null, 2));
if (rollbackCheck) {
  try {
    const evidenceDir = join(root, "evidence", "v23");
    mkdirSync(evidenceDir, { recursive: true });
    writeFileSync(join(evidenceDir, "migration-rollback-check.json"), `${JSON.stringify(out, null, 2)}\n`);
  } catch {
    // Evidence preservation is best-effort; stdout above is the record.
  }
}
process.exit(out.ok ? 0 : 1);
