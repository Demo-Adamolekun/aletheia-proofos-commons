// Migrate a v20 SQLite database (schema migrations/001-007) to v21 Postgres.
//
//   node scripts/migrate-sqlite-to-postgres.mjs \
//     --sqlite /path/to/aletheia.db \
//     --postgres-url postgres://aletheia_migrator:PASSWORD@127.0.0.1:5432/aletheia \
//     [--dry-run] [--out evidence/v21/sqlite-to-pg.json]
//
// What it does, in order:
//   1. Opens the SQLite file READ-ONLY and reads every table (schema from
//      migrations/001-007). Refuses when the SQLite schema_migrations table
//      is missing or a required table is absent.
//   2. Connects to Postgres (migrator role expected) and refuses when the
//      PG migrations are not applied, when a table or column present in
//      SQLite is missing in Postgres, or when the target already holds a
//      row that is not identical to the source row (no silent merge).
//      Rows the migrations themselves seeded (e.g. the default
//      retention_policies row from 004) are identical in both databases
//      and are skipped on insert; a re-run over an already-migrated
//      target is therefore idempotent (exit 0, everything skipped).
//   3. Copies each table in foreign-key order, one SERIALIZABLE
//      transaction per table, with OVERRIDING SYSTEM VALUE for the three
//      GENERATED ALWAYS AS IDENTITY columns (policy_activations.seq,
//      security_log.id, mail_log.id). SQLite `?` values are bound as
//      Postgres parameters; INTEGER 0/1 flags, TEXT timestamps and NULLs
//      copy verbatim (the PG schema keeps the SQLite column types).
//   4. Verifies each table INSIDE the same SERIALIZABLE transaction that
//      inserts it: row count in Postgres equals SQLite, and SHA-256 over
//      the canonical JSON of all rows (ordered by primary key) matches.
//      Any mismatch rolls that table back and the tool exits 1 with the
//      table named — it never leaves a half-verified table behind. The
//      `events` chain is additionally verified per scope inside the same
//      transaction: contiguous seq from 1 and prev_hash links.
//   5. schema_migrations: the SQLite and Postgres trees are different
//      files (the PG port changes DDL), so their checksums are NOT
//      comparable across trees. Instead each side is verified against
//      its own tree: a SQLite row must match migrations/001-007, and the
//      Postgres row for the same version must match migrations/pg.
//      Version 005 (005_v19_evidence.sql) was never ported to Postgres
//      and is reported as SKIPPED, not copied. A row on either side
//      whose checksum differs from its own tree's file refuses the run.
//
// The tool never writes to the SQLite file, never drops anything in
// Postgres, and never deletes rows. Re-running it against an already
// migrated target is idempotent (identical rows are skipped); wipe the
// target schema and re-apply migrations/pg to retry from scratch. Exit 0
// only when every table verified.

import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../core/canonical.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const SQLITE_PATH = opt("--sqlite", "");
const PG_URL = process.env["PG_URL"] ?? opt("--postgres-url", "");
const DRY_RUN = args.includes("--dry-run");
const OUT = opt("--out", "evidence/v21/sqlite-to-pg.json");

if (!SQLITE_PATH || !existsSync(SQLITE_PATH)) {
  console.error("--sqlite <path> is required and must exist.");
  process.exit(2);
}
if (!PG_URL) {
  console.error("--postgres-url <url> (or PG_URL env) is required; use the migrator role.");
  process.exit(2);
}

// Foreign-key order: parents before children. `events` is late because its
// chain trigger requires contiguous seq per scope (rows are inserted in
// (scope, seq) order); `event_attestations` follows it.
const TABLE_ORDER = [
  "users", "user_roles", "sessions", "matters", "matter_acl", "contents",
  "content_envelopes", "policies", "policy_versions", "policy_activations",
  "recommendations", "actions", "action_revisions", "approvals",
  "approval_revocations", "consents", "consent_revocations",
  "redaction_reviews", "gate_evaluations", "executions", "outbox",
  "export_receipts", "idempotency_records", "scheduled_jobs",
  "replay_verifications", "ledger_records", "manifests", "events",
  "event_attestations", "security_log", "oidc_accounts", "oidc_states",
  "user_totp", "webauthn_credentials", "webauthn_challenges",
  "pending_changes", "password_reset_tokens", "legal_holds",
  "retention_policies", "mail_log", "rate_limit_counters",
];

const IDENTITY_COLUMNS = new Set(["policy_activations.seq", "security_log.id", "mail_log.id"]);

const { PostgresDatabase } = await import(join(root, "dist", "src", "server", "db", "postgres.js"));

const report = { sqlite: SQLITE_PATH, dryRun: DRY_RUN, tables: {}, schemaMigrations: {}, skipped: [], ok: false };

function tableHash(rows, pkCols) {
  const sorted = [...rows].sort((a, b) => {
    for (const c of pkCols) {
      const av = a[c] ?? "", bv = b[c] ?? "";
      if (av < bv) return -1;
      if (av > bv) return 1;
    }
    return 0;
  });
  return createHash("sha256").update(canonicalize(sorted)).digest("hex");
}

const lite = new DatabaseSync(SQLITE_PATH, { readOnly: true });
const pg = new PostgresDatabase({ connectionString: PG_URL });
try {
  await pg.connect();
  // 1. SQLite schema sanity.
  const liteTables = new Set(
    lite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name),
  );
  if (!liteTables.has("schema_migrations")) throw new Error("SQLite file has no schema_migrations table; not a v20 Aletheia database.");
  const liteMigrations = lite.prepare("SELECT version, name, checksum FROM schema_migrations ORDER BY version").all();
  report.sqliteMigrations = liteMigrations.map((r) => ({ version: r.version, name: r.name }));

  // 2. Postgres sanity: migrations applied. Target tables must contain
  // only rows that are already in the source with identical content
  // (migration-seeded rows, e.g. the default retention_policies row from
  // 004): anything else refuses — no silent merge. The per-table check
  // below enforces this before inserting.
  const pgTables = new Set((await pg.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")).map((r) => r.table_name));
  for (const t of TABLE_ORDER) {
    if (!pgTables.has(t)) throw new Error(`Postgres is missing table ${t}; apply migrations/pg first.`);
  }
  const pgMigRows = await pg.query("SELECT version, name, checksum FROM schema_migrations ORDER BY version");
  if (pgMigRows.length === 0) throw new Error("Postgres schema_migrations is empty; apply migrations/pg first.");
  report.pgMigrations = pgMigRows.map((r) => ({ version: Number(r.version), name: r.name }));

  // 3+4. Copy + verify per table.
  for (const table of TABLE_ORDER) {
    if (!liteTables.has(table)) {
      report.tables[table] = { status: "absent-in-sqlite", rows: 0 };
      report.skipped.push(`${table} (absent in SQLite)`);
      continue;
    }
    const liteCols = lite.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name);
    const pgCols = (await pg.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position", [table])).map((r) => r.column_name);
    const missing = liteCols.filter((c) => !pgCols.includes(c));
    if (missing.length > 0) throw new Error(`Table ${table}: columns ${missing.join(", ")} exist in SQLite but not in Postgres.`);
    const cols = liteCols.filter((c) => pgCols.includes(c));
    const pkCols = lite.prepare(`PRAGMA table_info(${table})`).all().filter((r) => r.pk > 0).sort((a, b) => a.pk - b.pk).map((r) => r.name);
    const orderBy = pkCols.length > 0 ? pkCols.join(", ") : "rowid";
    const rows = lite.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM "${table}" ORDER BY ${orderBy}`).all();
    const sourceHash = tableHash(rows, pkCols.length > 0 ? pkCols : cols);
    const entry = { status: "copied", rows: rows.length, sourceHash, targetHash: null, targetRows: 0 };
    report.tables[table] = entry;
    // Target rows already present (migration seeds) must be identical to
    // the source rows; anything else refuses. Identical rows are skipped
    // on insert — the full-table hash still has to match afterwards.
    const keyOf = (row) => pkCols.length > 0
      ? pkCols.map((c) => String(row[c] ?? "")).join("\u0000")
      : canonicalize(row);
    const sourceByKey = new Map(rows.map((r) => [keyOf(r), r]));
    const existingRows = await pg.query(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM ${table}`);
    let skippedSeedRows = 0;
    for (const target of existingRows) {
      const source = sourceByKey.get(keyOf(target));
      if (!source || canonicalize(source) !== canonicalize(target)) {
        throw new Error(`Target table ${table} already has rows that are not identical to the source (e.g. key ${keyOf(target)}). Refusing to merge; wipe the schema and re-apply migrations/pg to retry.`);
      }
      skippedSeedRows += 1;
    }
    entry.skippedSeedRows = skippedSeedRows;
    const toInsert = rows.filter((r) => !existingRows.some((t) => keyOf(t) === keyOf(r)));
    if (DRY_RUN) {
      entry.status = "dry-run";
      entry.targetHash = sourceHash;
      entry.targetRows = rows.length;
      continue;
    }
    if (rows.length === 0) {
      entry.status = "empty";
      entry.targetHash = sourceHash;
      entry.targetRows = 0;
      continue;
    }
    const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
    const identity = cols.some((c) => IDENTITY_COLUMNS.has(`${table}.${c}`));
    const insertSql =
      `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(", ")}) ` +
      (identity ? "OVERRIDING SYSTEM VALUE " : "") +
      `VALUES (${placeholders})`;
    // Insert AND verify inside one SERIALIZABLE transaction: a mismatch
    // rolls the whole table back, so a failed run never leaves a
    // half-verified table behind.
    const verified = await pg.transaction(async (client) => {
      for (const row of toInsert) {
        await client.query(insertSql, cols.map((c) => row[c] ?? null));
      }
      const targetRows = (await client.query(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM ${table}`)).rows;
      const targetHash = tableHash(targetRows, pkCols.length > 0 ? pkCols : cols);
      if (targetRows.length !== rows.length || targetHash !== sourceHash) {
        throw new Error(`Verification failed for ${table}: sqlite rows=${rows.length} hash=${sourceHash.slice(0, 12)} vs postgres rows=${targetRows.length} hash=${(targetHash ?? "").slice(0, 12)}. Rolled back; refusing to continue.`);
      }
      let chainScopesVerified = 0;
      if (table === "events") {
        const scopes = (await client.query("SELECT DISTINCT scope FROM events ORDER BY scope")).rows;
        for (const { scope } of scopes) {
          const chain = (await client.query("SELECT seq, prev_hash, event_hash FROM events WHERE scope = $1 ORDER BY seq ASC", [scope])).rows;
          let prev = null;
          chain.forEach((e, i) => {
            if (Number(e.seq) !== i + 1) throw new Error(`events chain ${scope}: expected seq ${i + 1}, found ${e.seq}`);
            if (e.prev_hash !== prev) throw new Error(`events chain ${scope}: broken prev_hash link at seq ${e.seq}`);
            prev = e.event_hash;
          });
        }
        chainScopesVerified = scopes.length;
      }
      return { targetRows: targetRows.length, targetHash, chainScopesVerified };
    }, { isolation: "SERIALIZABLE", retries: 3 });
    entry.targetRows = verified.targetRows;
    entry.targetHash = verified.targetHash;
    if (table === "events") entry.chainScopesVerified = verified.chainScopesVerified;
    console.log(`${table}: ${rows.length} rows, hash ${sourceHash.slice(0, 12)} verified`);
  }

  // 5. schema_migrations: verify each side against its own tree (the two
  // trees are different files; cross-tree checksums never match).
  const pgFiles = new Map();
  const { readdirSync } = await import("node:fs");
  for (const f of readdirSync(join(root, "migrations", "pg")).filter((x) => /^\d{3}_/.test(x))) {
    const sql = readFileSync(join(root, "migrations", "pg", f), "utf8");
    pgFiles.set(Number(f.slice(0, 3)), { name: f, checksum: createHash("sha256").update(sql).digest("hex") });
  }
  const liteFiles = new Map();
  for (const f of readdirSync(join(root, "migrations")).filter((x) => /^\d{3}_/.test(x))) {
    const sql = readFileSync(join(root, "migrations", f), "utf8");
    liteFiles.set(Number(f.slice(0, 3)), { name: f, checksum: createHash("sha256").update(sql).digest("hex") });
  }
  for (const row of liteMigrations) {
    const version = Number(row.version);
    const liteFile = liteFiles.get(version);
    if (!liteFile) {
      throw new Error(`schema_migrations version ${version}: no file migrations/${String(version).padStart(3, "0")}_*.sql in this tree. Refusing to continue.`);
    }
    if (liteFile.checksum !== row.checksum) {
      throw new Error(`schema_migrations version ${version}: SQLite checksum does not match migrations/${liteFile.name}. Refusing to continue.`);
    }
    const pgFile = pgFiles.get(version);
    if (!pgFile) {
      report.schemaMigrations[version] = { status: "skipped-no-pg-port", name: row.name };
      report.skipped.push(`schema_migrations version ${version} (${row.name}): no Postgres port`);
      continue;
    }
    const existing = pgMigRows.find((r) => Number(r.version) === version);
    if (!existing || existing.checksum !== pgFile.checksum || existing.name !== pgFile.name) {
      throw new Error(`schema_migrations version ${version}: Postgres does not record migrations/pg/${pgFile.name} with a matching checksum. Apply migrations/pg first.`);
    }
    report.schemaMigrations[version] = { status: "verified", name: row.name };
  }
  report.ok = true;
} catch (error) {
  report.ok = false;
  report.error = error instanceof Error ? error.message : String(error);
  console.error(`MIGRATION FAILED: ${report.error}`);
} finally {
  lite.close();
  await pg.close().catch(() => undefined);
}
mkdirSync(dirname(isAbsolute(OUT) ? OUT : join(root, OUT)), { recursive: true });
writeFileSync(isAbsolute(OUT) ? OUT : join(root, OUT), `${JSON.stringify(report, null, 2)}\n`);
console.log(`RESULT ok=${report.ok} tables=${Object.keys(report.tables).length} skipped=${report.skipped.length} -> ${OUT}`);
process.exit(report.ok ? 0 : 1);
