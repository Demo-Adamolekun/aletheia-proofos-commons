# Runbook — Migration Checksum Repair for the Aletheia AI Rename (2026-12-02)

**Status: repair tool built and tested; NOT yet run against any live
database.** The rename pull requests must not be merged, and no database
may be started on code containing the renamed migration files, until the
repair below has been run — or verified unnecessary — on that database.

## Why this exists

The migration runners (`migrate()` for SQLite, `migratePostgres()` for
PostgreSQL) record the SHA-256 of each applied migration file's exact
text in the `schema_migrations` table and **refuse to start** when a file
that was already applied has changed on disk ("checksum mismatch.
Refusing to start.").

The 2026-12-02 rename of the Anthropic-backed advisor from "SolomonAI"
to "Aletheia AI" changed one header comment line in two already-applied
migration files. The DDL is byte-identical; only the comment changed:

| Dialect    | File                                | Version | Pre-rename SHA-256                                                 | Post-rename SHA-256                                                |
| ---------- | ----------------------------------- | ------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| SQLite     | `migrations/010_v23_enrolment.sql`  | 10      | `6cfcbd996b21d4857a5946b8a06f99a66bbfcdfb7ebac60d364668b752e7eec3` | `b36afcde67b41e2c3f98b64559c06b75bda2b487e509ec41bbd711e08ff65d3e` |
| PostgreSQL | `migrations/pg/013_v23_enrolment.sql` | 13    | `06a859dc828085690cda9e0c433d2523a885b95896f693c65daae32d54a9b290` | `e2b3beebbbe8b5900135a153003ef73104f65f5f21ae7453536479a7ad9a13e9` |

The owner directed the comment change with the stored checksums
repaired to match. The repair tool is
`scripts/repair-migration-checksums.mjs` (logic:
`src/server/db/migration-repair.ts`). It rewrites **only** the checksum
of that one row, **only** when the stored value equals the pre-rename
checksum exactly. Any other stored value refuses, unchanged. It is
idempotent, and it first verifies that the migration file on disk is
the renamed file, so it cannot bless a database from the wrong tree.

## Procedure — per database, BEFORE deploying the renamed files

1. From a checkout that contains the renamed migration files:

   ```
   npm run build
   ```

2. SQLite database (the application file, `$ALETHEIA_DATA_DIR/aletheia.db`
   unless `ALETHEIA_DB_PATH` overrides it):

   ```
   node scripts/repair-migration-checksums.mjs --sqlite /path/to/aletheia.db
   ```

   PostgreSQL database (migrator role; `ALETHEIA_POSTGRES_URL` is
   accepted as a fallback, as in `scripts/db-migrate.mjs`):

   ```
   ALETHEIA_POSTGRES_MIGRATOR_URL=postgres://aletheia_migrator:PW@host:5432/aletheia \
     node scripts/repair-migration-checksums.mjs --postgres
   ```

   Both flags may be given in one run. The script prints one JSON result
   per database and exits 0 only when every repair completed.

3. Read the reported `status` for the migration row:

   - `repaired` — the stored checksum was the pre-rename value and is
     now the post-rename value. Done for this database.
   - `already-current` — the database already holds the post-rename
     checksum (the repair was already run, or the database was created
     from the renamed files). Done; no change was made.
   - `not-applied` — the database never applied this migration; the
     runner will apply the renamed file itself. Done; no change was made.

4. Verify: start the application (or run `npm run db:migrate` for
   PostgreSQL). Startup must pass migration verification with no
   checksum-mismatch error.

## Refusals — what they mean

- **"stored checksum … is neither the pre-rename checksum … nor the
  post-rename checksum"** — the database's recorded history does not
  match either known state of the file. STOP. Do not edit the row by
  hand. Investigate how that database was migrated (it may have applied
  a locally modified file) and resolve that first.
- **"the file on disk hashes to … not the post-rename checksum"** —
  the checkout running the repair does not contain the renamed file.
  Run the repair from a tree that does.
- **"records that version as …"** — the version slot holds a different
  migration than expected. STOP and investigate; this is the duplicate-
  numbering failure mode, not the rename.

## Databases known to need this check

Every database that has applied SQLite migration 010 or PostgreSQL
migration 013 with the pre-rename files, including development,
deployment and pilot-provisioned instances (each provisioned instance
has its own database). A database created after the rename merges is
unaffected. Record each database repaired, with its reported status,
where the deployment's records are kept.
