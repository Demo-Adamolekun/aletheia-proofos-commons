-- SPDX-License-Identifier: MPL-2.0
-- Policy as Code PC3 (seven-state face) — server persistence for the
-- presentation layer's records. Mirrors migrations/037_policy_pc3.sql:
-- three append-only tables (policy_simulation_reports,
-- policy_translation_proposals, policy_translation_validations)
-- holding sealed records whose hashes are verified on every read.
-- Immutability is enforced by the forbid_change() function defined
-- in pg migration 001.
--
-- Migration numbering: SQLite 037 / PG 044 — built as 036 / 043
-- (the next free numbers at build time; latest on main then:
-- SQLite 035 / PG 042) and renumbered at landing, because PC1
-- (PR #286) took SQLite 036 / PG 043 first.
CREATE TABLE IF NOT EXISTS policy_simulation_reports (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_simulation_reports_tenant ON policy_simulation_reports(tenant_id, policy_id, created_at);
CREATE TRIGGER policy_simulation_reports_no_change BEFORE UPDATE OR DELETE ON policy_simulation_reports FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS policy_translation_proposals (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_translation_proposals_tenant ON policy_translation_proposals(tenant_id, policy_id, created_at);
CREATE TRIGGER policy_translation_proposals_no_change BEFORE UPDATE OR DELETE ON policy_translation_proposals FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS policy_translation_validations (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_translation_validations_tenant ON policy_translation_validations(tenant_id, proposal_id, created_at);
CREATE TRIGGER policy_translation_validations_no_change BEFORE UPDATE OR DELETE ON policy_translation_validations FOR EACH ROW EXECUTE FUNCTION forbid_change();
