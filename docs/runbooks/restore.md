# Runbook — Restore (PITR)

Applies to Aletheia ProofOS v21, PostgreSQL 16.15 cluster `16 main` on
127.0.0.1:5432. WAL archiving is on (`wal_level = replica`,
`archive_mode = on`, `archive_timeout = 30`) with segments in
`evidence/v21/prodops/wal-archive/`.

## Drill (proves the procedure end to end)

```sh
export PATH=$HOME/workspace/work/v21-build/tools/node-v22.13.0-linux-x64/bin:$PATH
node scripts/restore-drill.mjs
```

Exit 0 means: a drill database was created, migrated and seeded with a
committed gate decision, a pre-backup evidence package was exported and
verified with both verifiers, a `pg_basebackup` + WAL archive was taken,
the database was DESTROYED (`DROP DATABASE`), and a staging cluster on
port 5433 was restored to a recovery target and verified — same row counts
on all 10 tables, gate decision intact, both hash chains valid with
attestations. Report:
`evidence/v21/prodops/restore-drill/restore-drill-report.json`.
Full log: `evidence/v21/prodops.log` (STEP 5).

## Real restore — same steps the drill performs

1. Take a base backup: `pg_basebackup -D <backup-dir> -Ft -z` (or `-D`
   plain) against the primary, plus the WAL archive.
2. Prepare a staging data directory owned by `postgres` (the data dir
   must be postgres-owned and mode 700; `chown` is blocked on the validation environment, so
   create it under `/var/lib/postgresql/16/` with sudo).
3. Write a minimal `postgresql.conf` and `pg_hba.conf` into the staging
   dir — **Debian keeps the live config in /etc, so a base backup contains
   no postgresql.conf and no pg_hba.conf**. Staging needs at least
   `max_connections = 100` and `shared_buffers = 128MB` (recovery refuses
   a lower max_connections than the primary's).
4. Set `restore_command` to copy from the WAL archive and
   `recovery_target_time` in the format `YYYY-MM-DD HH:MM:SS+00`
   (Postgres rejects ISO `T...Z` here).
5. **Record the recovery target AFTER the base backup**, and make sure a
   commit exists after that target in the archived WAL — otherwise
   recovery ends before the target ("recovery ended before configured
   recovery target was reached"). The drill commits a `drill_markers` row
   and uses its time as the target; in production, use the timestamp of a
   known committed transaction.
6. Start the staging cluster, let it reach the target, promote it
   (`pg_ctl promote`), and verify row counts, gate decisions and hash
   chains before pointing anything at it.
7. Verify the backup first with the full path
   `/usr/lib/postgresql/16/bin/pg_verifybackup` (not on the default sudo
   PATH).

## Gotchas found during the drill

- The repo and its parent dirs are root-only by default (umask 007); the
  postgres OS user needs traverse-only `o+x` on the path to the WAL
  archive and 777 on the archive dir itself.
- `pg_switch_wal()` needs superuser — run it via sudo psql, not the
  migrator role.
- Staging data dir copied with `cp -a` is mode 777; `chmod 700` it before
  starting Postgres.
- If `pg_dump`/`pg_restore` is used instead of PITR, say so explicitly —
  it is a different (weaker) guarantee.
