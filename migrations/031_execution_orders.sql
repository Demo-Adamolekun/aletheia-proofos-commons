-- SPDX-License-Identifier: MPL-2.0
-- Governed Execution order records (directive §9, Slice 6): the
-- execution layer's durable account of an institutional action —
-- an Execution Order binds a closed Resolution Book resolution
-- (the recorded human decision) by version and hash, carries the
-- exact intent that may be executed, and may be dispatched only
-- after a second person has authorized that exact intent. The
-- kernel holds no independent authority: dispatch re-verifies the
-- order, the authorization binding, and the bound records before
-- it acts, and every refusal is itself recorded (the refused
-- version, plus an RFC-080 refused-action record).
--
-- One row per order *version*: a change is a new row with the
-- version incremented and lineage_parent_id pointing at the version
-- it supersedes; in-place edits are prohibited here in the
-- database, as with the other governance record tables. The
-- intent, authorization, receipt, refusal, and failure are JSON
-- carried in full by each version, so every version is
-- reproducible from its own record alone.
--
-- The idempotency key is the reserved execution identifier: the
-- partial unique index below enforces one order per key per
-- tenant at the database level (only version-1 rows carry the
-- reservation; later versions of the same order repeat the key
-- as part of the order's own record).
--
-- Migration numbering: SQLite 031 / PG 038 — the next free pair
-- above AODA's 030 / 037. PG 034 is claimed by the app-role
-- grants repair, so the PG side has been offset since 035; this
-- pair keeps the same offset. The merge coordinator re-verifies
-- at merge time.
CREATE TABLE IF NOT EXISTS execution_orders (
  id                        TEXT PRIMARY KEY,
  tenant_id                 TEXT NOT NULL,
  order_key                 TEXT NOT NULL,
  version                   INTEGER NOT NULL,
  lineage_parent_id         TEXT,
  matter_id                 TEXT,
  state                     TEXT NOT NULL CHECK (state IN ('requested', 'authorized', 'executed', 'refused', 'failed', 'withdrawn')),
  action_kind               TEXT NOT NULL CHECK (action_kind IN ('apply_node_version', 'record_execution_outcome')),
  target_key                TEXT NOT NULL,
  payload                   TEXT NOT NULL,
  intent_hash               TEXT NOT NULL,
  idempotency_key           TEXT NOT NULL,
  resolution_key            TEXT NOT NULL,
  resolution_version        INTEGER NOT NULL,
  resolution_record_hash    TEXT NOT NULL,
  evaluation_key            TEXT,
  evaluation_version        INTEGER,
  evaluation_record_hash    TEXT,
  authorization_json        TEXT,
  receipt                   TEXT,
  refusal                   TEXT,
  failure                   TEXT,
  operation                 TEXT NOT NULL,
  record_hash               TEXT NOT NULL,
  created_by                TEXT NOT NULL,
  created_at                TEXT NOT NULL,
  UNIQUE (tenant_id, order_key, version)
);
CREATE INDEX IF NOT EXISTS execution_orders_key ON execution_orders(tenant_id, order_key, version);
CREATE INDEX IF NOT EXISTS execution_orders_state ON execution_orders(tenant_id, state, order_key);
CREATE INDEX IF NOT EXISTS execution_orders_matter ON execution_orders(tenant_id, matter_id, order_key);
CREATE INDEX IF NOT EXISTS execution_orders_resolution ON execution_orders(tenant_id, resolution_key, order_key);
CREATE UNIQUE INDEX IF NOT EXISTS execution_orders_idempotency ON execution_orders(tenant_id, idempotency_key) WHERE version = 1;
CREATE TRIGGER execution_orders_no_update BEFORE UPDATE ON execution_orders BEGIN SELECT RAISE(ABORT, 'execution order versions are append-only'); END;
CREATE TRIGGER execution_orders_no_delete BEFORE DELETE ON execution_orders BEGIN SELECT RAISE(ABORT, 'execution order versions are append-only'); END;
