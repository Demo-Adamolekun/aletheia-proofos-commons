-- SPDX-License-Identifier: MPL-2.0
-- RFC-073 typed advisory roles: role contributions and deliberation
-- records. Mirrors migrations/033_advisory_deliberation.sql; see
-- that file for the model. Definitions are append-only in the
-- database: the triggers below abort any UPDATE or DELETE via the
-- forbid_change() function defined in pg migration 001.
--
-- Migration numbering: SQLite 033 / PG 040 — the pair the PCA build
-- spec reserved (Governed Execution took SQLite 031 / PG 038; the
-- deferred Constitution Engine build holds SQLite 032 / PG 039).
-- The merge coordinator re-verifies at merge time.
--
-- Inline role grants (the PG 026 idiom): roles.sql's blanket grants
-- only cover tables that exist when it is applied, so the tables
-- created here grant their own access — full CRUD for aletheia_app
-- and aletheia_migrator, SELECT for aletheia_auditor — guarded on
-- each role existing, so the migration also applies on a database
-- with no roles.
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
CREATE TRIGGER advisory_contributions_no_change BEFORE UPDATE OR DELETE ON advisory_contributions FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS advisory_deliberations (
  id          TEXT PRIMARY KEY,
  matter_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS advisory_deliberations_matter ON advisory_deliberations(matter_id, created_at);
CREATE TRIGGER advisory_deliberations_no_change BEFORE UPDATE OR DELETE ON advisory_deliberations FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON advisory_contributions TO aletheia_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON advisory_deliberations TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON advisory_contributions TO aletheia_auditor';
    EXECUTE 'GRANT SELECT ON advisory_deliberations TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON advisory_contributions TO aletheia_migrator';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON advisory_deliberations TO aletheia_migrator';
  END IF;
END $$;
