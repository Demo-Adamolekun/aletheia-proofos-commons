-- SPDX-License-Identifier: MPL-2.0
--
-- Decision Receipt DR-1 — Postgres counterpart of SQLite migration
-- 040 (decision_receipts). Same table and constraints; the
-- append-only trigger follows the PG dialect used by
-- migrations/pg/043_policy_authoring.sql: the forbid_change()
-- function defined in pg migration 001, raised on UPDATE OR DELETE.
--
-- Migration numbering: SQLite 040 / PG 047 — the next numbers free
-- at landing time, re-verified at landing time (main through
-- SQLite 038 / PG 045; SQLite 039 / PG 046 reserved by the open
-- Concordance LP-1 branch).

CREATE TABLE IF NOT EXISTS decision_receipts (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL,
  matter_id     TEXT NOT NULL,
  decision_id   TEXT NOT NULL,
  record_json   TEXT NOT NULL,
  record_hash   TEXT NOT NULL,
  signing_key_id TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  UNIQUE (tenant_id, decision_id)
);

CREATE INDEX IF NOT EXISTS decision_receipts_tenant ON decision_receipts(tenant_id, matter_id, created_at);

CREATE TRIGGER decision_receipts_no_change BEFORE UPDATE OR DELETE ON decision_receipts FOR EACH ROW EXECUTE FUNCTION forbid_change();
