-- SPDX-License-Identifier: MPL-2.0
-- Refused Action Records (RFC-080): one append-only, cross-cutting record
-- of every denied consequential action — a release-gate denial, a refused
-- exercise of a reviewer access grant, a dispatch replay refusal — written
-- by the refusing subsystem at the point of refusal, carrying actor,
-- attempted action, refusing policy, reasons, and a severity class.
-- Identifiers and hashes only: no document bodies, no claim text.
--
-- The table is append-only in the database, not by convention: the
-- triggers below abort any UPDATE or DELETE, as with the evidence tables
-- in migration 001. A refusal record can leave only through
-- retention-governed crypto-shredding of the whole tenant.
--
-- Migration numbering: SQLite 025 / PG 030 — the next pair above every
-- claim in the migration claim map (main to 023/028 via RFC-077,
-- RFC-079 at 024/029). The merge coordinator re-verifies at merge time.
CREATE TABLE IF NOT EXISTS refused_action_records (
  id               TEXT PRIMARY KEY,
  tenant_id        TEXT NOT NULL,
  matter_id        TEXT,
  actor_ref        TEXT NOT NULL,
  actor_class      TEXT NOT NULL,
  attempted_action TEXT NOT NULL,
  refusing_policy  TEXT NOT NULL,
  reasons          TEXT NOT NULL,
  severity         TEXT NOT NULL,
  source_ref       TEXT,
  occurred_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS refused_action_records_tenant ON refused_action_records(tenant_id, occurred_at);
CREATE INDEX IF NOT EXISTS refused_action_records_matter ON refused_action_records(matter_id, occurred_at);
CREATE INDEX IF NOT EXISTS refused_action_records_severity ON refused_action_records(tenant_id, severity, occurred_at);
CREATE TRIGGER refused_action_records_no_update BEFORE UPDATE ON refused_action_records BEGIN SELECT RAISE(ABORT, 'refused action records are append-only'); END;
CREATE TRIGGER refused_action_records_no_delete BEFORE DELETE ON refused_action_records BEGIN SELECT RAISE(ABORT, 'refused action records are append-only'); END;
