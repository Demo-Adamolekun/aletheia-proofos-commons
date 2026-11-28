# Runbook — Failover (streaming replication)

Applies to Aletheia ProofOS v21, PostgreSQL 16.15. The main cluster is
`16 main` on 127.0.0.1:5432; the drill uses a separate primary/replica
pair (ports 5434/5435) and never touches the main cluster.

## Drill (proves the procedure end to end)

```sh
export PATH=$HOME/workspace/work/v21-build/tools/node-v22.13.0-linux-x64/bin:$PATH
node scripts/failover-drill.mjs
```

Exit 0 means: a primary was initialised with a replication role, a
replica was built with `pg_basebackup -R` and caught up to the primary's
LSN (including a gate decision committed *after* replication was up),
the primary was killed with `pg_ctl stop -m immediate` (a crash, not a
clean stop), the replica was promoted, and verification on the promoted
node showed both gate decisions present with identical envelope hashes,
the outbox row unchanged (still `pending`, 0 attempts — no duplicate
send), writes accepted, both hash chains valid, and a post-failover
SKIP LOCKED lease claimed by exactly one worker. Report:
`evidence/v21/prodops/failover-drill/failover-drill-report.json`.
Full log: `evidence/v21/prodops.log` (STEP 6).

## Real failover — same steps the drill performs

1. Confirm the replica has caught up: primary LSN == replay LSN
   (`pg_stat_replication` on the primary, `pg_last_wal_replay_lsn()` on
   the replica). Do not promote a lagging replica — a gate decision
   committed after the replica's replay point would be lost.
2. Confirm the primary is really down and will stay down (fence it: stop
   the service, block its port). Promoting while the old primary can still
   accept writes is how split-brain happens.
3. `pg_ctl promote` on the replica. Confirm `pg_is_in_recovery()` is
   false.
4. Verify before serving traffic: count gate decisions and outbox rows
   against the pre-failover snapshot, verify both hash chains
   (`requireAuthenticatedChainsPg`), and confirm the outbox has no row
   that was already sent — a `pending` row is safe to claim; a `claimed`
   row whose lease has expired will be re-claimed by a worker, which is
   the designed recovery path (leases expire; see the lease runbook).
5. Point the app at the promoted node and restart the workers. Delivery
   leases are taken with `FOR UPDATE SKIP LOCKED`, so two workers racing
   the same row cannot both win — the failover drill proves this on the
   promoted node.

## Gotchas found during the drill

- The replication role's password is generated per run and kept in the
  postgres user's `~/.pgpass` (0600), removed in cleanup. That is
  drill-only plumbing, not a production auth design — use a proper
  secret store for a real replica.
- Pre-create the primary/replica log files with mode 666 (or the server
  cannot open them under the validation environment's umask).
- One execution per action is enforced by a unique key
  (`executions_action_id_key`): a second gate decision needs a second
  action on the same matter.
