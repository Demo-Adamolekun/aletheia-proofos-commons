# Runbook — Delivery leases (SKIP LOCKED)

Applies to Aletheia ProofOS v21. Delivery leases are taken by
`claimDeliveryLeasesPg()` in `src/server/proofspine/jobs.ts`: one atomic
`UPDATE outbox SET status='claimed', lease_owner=?, lease_expires_at=?
... WHERE id IN (SELECT id FROM outbox WHERE (status='pending' AND
next_attempt_at<=?) OR (status='claimed' AND lease_expires_at<?)
ORDER BY created_at, id LIMIT ? FOR UPDATE SKIP LOCKED)` at READ
COMMITTED. Default lease 300 s, limit 1–100 (default 10).

## Why SKIP LOCKED, and how it differs from claimNextPg

`claimNextPg()` in `src/server/proofspine/dispatcher-pg.ts` SELECTs
then UPDATEs inside a SERIALIZABLE transaction and can abort with 40001
under contention. The SKIP LOCKED claim is contention-free and disjoint
across workers: a row locked by one worker is simply skipped by the
other, so no worker ever waits and no row is ever claimed twice. A
`claimed` row whose lease has expired is re-claimable — that is the
designed recovery path for a crashed worker (the row is not lost, and
`attempts` increments on each claim so a poisoned row is visible).

## Drill (proves two processes cannot double-claim)

```sh
export PATH=$HOME/workspace/work/v21-build/tools/node-v22.13.0-linux-x64/bin:$PATH
node scripts/ops-lease-drill.mjs
```

Exit 0 means: two separate worker processes shared one Postgres
database (`aletheia_lease_drill`, 20 pending outbox rows) and raced the
claim twice — once claiming 3 at a time with jitter, once claiming 1 at
a time with no delay. Both rounds: union of claimed ids = 20, no id in
both logs, every claim `attempts == 1`, final state all rows `claimed`
with exactly one `lease_owner` each. Report:
`evidence/v21/prodops/lease-drill/lease-drill-report.json`. Full log:
`evidence/v21/prodops.log` (STEP 7).

## Limits of the proof

End-to-end HTTP delivery on Postgres is NOT proven by this drill: the
HTTP routes still write SQLite in v21 (the Postgres cutover is partial
— see `evidence/v21/pg-cutover.log`), so no HTTP server pair shares a
Postgres database yet. What is proven is the lease layer. The failover
drill (`docs/runbooks/failover.md`) additionally proves a post-failover
claim on the promoted node is duplicate-free.
