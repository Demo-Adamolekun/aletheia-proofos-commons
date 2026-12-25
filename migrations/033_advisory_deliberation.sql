-- SPDX-License-Identifier: MPL-2.0
-- RFC-073 typed advisory roles: role contributions and deliberation
-- records. A contribution is one role's sealed analysis of one
-- recorded input snapshot (schema aletheia.advisory-contribution/v1);
-- a deliberation is the orchestrator's sealed record citing every
-- contribution by hash, with dissent preserved verbatim (schema
-- aletheia.deliberation/v1). Both are advisory records in the manner
-- of the recommendations table: the full record is JSON, sealed by
-- its record hash, and the row is append-only — in-place edits are
-- prohibited here in the database, as with the other governance
-- record tables. Nothing in these tables is read by the release
-- gate, the Proof Spine dispatcher, Governed Execution, or the
-- Constitution Engine evaluator; the advisory layer can record
-- advice, and only a human decision recorded elsewhere can act on it.
--
-- Migration numbering: SQLite 033 / PG 040 — the pair the PCA build
-- spec reserved (Governed Execution took SQLite 031 / PG 038; the
-- deferred Constitution Engine build holds SQLite 032 / PG 039).
-- The merge coordinator re-verifies at merge time.
CREATE TABLE IF NOT EXISTS advisory_contributions (
  id              TEXT PRIMARY KEY,
  matter_id       TEXT NOT NULL,
  deliberation_id TEXT NOT NULL,
  record_json     TEXT NOT NULL,
  record_hash     TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS advisory_contributions_matter ON advisory_contributions(matter_id, created_at);
CREATE INDEX IF NOT EXISTS advisory_contributions_deliberation ON advisory_contributions(deliberation_id, created_at);
CREATE TRIGGER advisory_contributions_no_update BEFORE UPDATE ON advisory_contributions BEGIN SELECT RAISE(ABORT, 'advisory contribution records are append-only'); END;
CREATE TRIGGER advisory_contributions_no_delete BEFORE DELETE ON advisory_contributions BEGIN SELECT RAISE(ABORT, 'advisory contribution records are append-only'); END;

CREATE TABLE IF NOT EXISTS advisory_deliberations (
  id          TEXT PRIMARY KEY,
  matter_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS advisory_deliberations_matter ON advisory_deliberations(matter_id, created_at);
CREATE TRIGGER advisory_deliberations_no_update BEFORE UPDATE ON advisory_deliberations BEGIN SELECT RAISE(ABORT, 'deliberation records are append-only'); END;
CREATE TRIGGER advisory_deliberations_no_delete BEFORE DELETE ON advisory_deliberations BEGIN SELECT RAISE(ABORT, 'deliberation records are append-only'); END;
