-- SPDX-License-Identifier: MPL-2.0
-- Privacy-Preserving Learning Signals (RFC-046): retained report snapshots.
--
-- One row per generated Institutional Learning Report. The report body is
-- aggregate-only by construction (counts over matters, distributions, and
-- the names of suppressed cell types): it contains no matter id, no action
-- id, and no person id, and the generating module rejects any body that
-- carries a person key. The report id and report_hash both derive from the
-- canonical report content, so an identical period over identical records
-- stores exactly one snapshot; a snapshot is corrected only by a
-- superseding snapshot for the same period, never in place.
--
-- Migration numbering: SQLite 018 / PG 023 — the next pair above every
-- claim in the migration claim map (main to 010/013, packages to 015/018,
-- the phases renumber block at 016-017 / 020-022).
CREATE TABLE IF NOT EXISTS learning_reports (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end   TEXT NOT NULL,
  report_json  TEXT NOT NULL,
  report_hash  TEXT NOT NULL,
  created_by   TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS learning_reports_tenant ON learning_reports(tenant_id, period_end);
