# Runbook — Retention & purge (crypto-shredding)

Applies to Aletheia ProofOS v21. The purge path is
`purgeMatterContent` (SQLite) / `purgeMatterContentAsync` (Postgres) in
`src/server/domain/retention.ts`. No HTTP route purges yet — purge is a
domain operation invoked by an operator/admin flow.

## What a purge does

Crypto-shredding: for every content hash belonging to the matter it
deletes the plaintext `contents` row AND the `content_envelopes` row
(the only copy of the per-content DEK, fresh random per item, wrapped
under the operator KEK). The signed hashes are KEPT
(`actions.payload_hash`, revision/recommendation hashes, event payload
hashes, manifest entries), so an evidence package exported *before* the
purge still verifies.

## When a purge is allowed

All three must hold, or it refuses with a 409:

- no active legal hold (`LEGAL_HOLD_ACTIVE`);
- matter closed AND the retention window passed (`PURGE_NOT_ELIGIBLE`
  otherwise) — with the default 7-year policy that means the window is
  far away; the drill sets `retainYears = 0` via
  `POST /api/admin/retention/policy`;
- no content hash is shared with another matter (`CONTENT_SHARED`).

## Drill (proves the procedure end to end)

```sh
export PATH=$HOME/workspace/work/v21-build/tools/node-v22.13.0-linux-x64/bin:$PATH
node scripts/ops-retention-drill.mjs
```

Exit 0 means both parts passed. SQLite part: real HTTP flow (notice
created, executed, delivered, finalised), hold placed (purge refused
409), hold released, purge succeeded (1 content row + 1 envelope row
deleted), content unrecoverable afterwards, hashes kept, the four
append-only triggers restored, the purge event recorded, the chain
valid, and the pre-purge package verified with BOTH verifiers.
Postgres part: same hold refusal, the app role's purge refused 42501
with zero side effects, the migrator role's purge succeeded (2
envelopes + 1 content row), chains valid. Report:
`evidence/v21/prodops/retention-drill/retention-drill-report.json`.
Full log: `evidence/v21/prodops.log` (STEP 8).

## Rules that will surprise you

- **The purge runs as the migrator role on Postgres.** Migration 008
  revokes DELETE/DDL on the append-only tables for `aletheia_app`; an
  app-role purge fails 42501 and changes nothing. That is the design,
  not a bug — the app must never be able to destroy content.
- **Closed matters are read-only — in both trees.** The
  `matters_closed_check` trigger refuses any UPDATE to a closed matter,
  and on Postgres a matter can only become closed if a ledger record
  exists. Do not backdate `updated_at` on a closed matter; advance the
  clock (test) or wait out the window (production).
- **Finalize refuses while an action is open** (`OPEN_ACTIONS`): execute
  and deliver first.
- **The append-only triggers are dropped and recreated inside the purge
  transaction** (they would otherwise block the DELETE). Any failure
  rolls the whole transaction back, triggers included, and the purge
  verifies the trigger count before committing. On Postgres, count with
  `SELECT DISTINCT trigger_name ...` — `information_schema.triggers`
  returns one row per (trigger, event), so each trigger appears twice.
- **SQLite keeps the `actions.payload_hash -> contents(sha256)` foreign
  key** (Postgres dropped it in migration 007). After a SQLite purge,
  `PRAGMA foreign_key_check` reports the purged hash as a dangling
  reference — expected and documented, not hidden.
- **Known design tension:** a full evidence package exported *after* a
  purge fails exactly one verifier check — the `contents` completeness
  rule, because the body is gone by design. The pre-purge package still
  verifies. The verifiers have no "purged" state yet; until one is
  added, a post-purge export is not expected to verify as "full".
