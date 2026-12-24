-- SPDX-License-Identifier: MPL-2.0
-- Governed Execution order records (directive §9, Slice 6): an
-- Execution Order binds a closed Resolution Book resolution by
-- version and hash, carries the exact intent that may be
-- executed, and may be dispatched only after a second person has
-- authorized that exact intent; dispatch re-verifies everything
-- before it acts, and every refusal is itself recorded.
-- Versioned by supersession and sealed per version. Mirrors
-- migrations/031_execution_orders.sql; see that file for the
-- model. Definitions are append-only in the database: the
-- triggers below abort any UPDATE or DELETE via the
-- forbid_change() function defined in pg migration 001.
--
-- Migration numbering: SQLite 031 / PG 038 — the next free pair
-- above AODA's 030 / 037. PG 034 is claimed by the app-role
-- grants repair, so this side takes 038 to avoid a collision
-- whichever lands first. The merge coordinator re-verifies at
-- merge time.
--
-- Inline role grants (the PG 026 idiom): roles.sql's blanket
-- grants only cover tables that exist when it is applied, so the
-- table created here grants its own access — full CRUD for
-- aletheia_app and aletheia_migrator, SELECT for aletheia_auditor
-- — guarded on each role existing, so the migration also applies
-- on a database with no roles.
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
CREATE TRIGGER execution_orders_no_change BEFORE UPDATE OR DELETE ON execution_orders FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON execution_orders TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON execution_orders TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON execution_orders TO aletheia_migrator';
  END IF;
END $$;
