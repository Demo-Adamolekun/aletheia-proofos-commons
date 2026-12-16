-- SPDX-License-Identifier: MPL-2.0
-- Resolution Book record layer (RFC-001 ResolutionPath Ledger): the
-- institution's ledger of decisions about findings, versioned by
-- supersession and sealed per version. Mirrors
-- migrations/029_resolution_book.sql; see that file for the model.
-- Definitions are append-only in the database: the triggers below
-- abort any UPDATE or DELETE via the forbid_change() function
-- defined in pg migration 001.
--
-- Migration numbering: SQLite 029 / PG 036 — the next free pair above
-- the Integrity Graph's 028 / 035. PG 034 is claimed by the app-role
-- grants repair, so this side takes 036 to avoid a collision
-- whichever lands first. The merge coordinator re-verifies at merge
-- time.
--
-- Inline role grants (the PG 026 idiom): roles.sql's blanket grants
-- only cover tables that exist when it is applied, so the table
-- created here grants its own access — full CRUD for aletheia_app
-- and aletheia_migrator, SELECT for aletheia_auditor — guarded on
-- each role existing, so the migration also applies on a database
-- with no roles.
CREATE TABLE IF NOT EXISTS resolution_paths (
  id                      TEXT PRIMARY KEY,
  tenant_id               TEXT NOT NULL,
  resolution_key          TEXT NOT NULL,
  version                 INTEGER NOT NULL,
  lineage_parent_id       TEXT,
  matter_id               TEXT,
  title                   TEXT NOT NULL,
  decision_statement      TEXT NOT NULL,
  rationale               TEXT NOT NULL,
  authority               TEXT NOT NULL,
  state                   TEXT NOT NULL CHECK (state IN ('open', 'closed', 'closed_with_exceptions', 'withdrawn')),
  contradiction_node_key  TEXT,
  contradiction_version   INTEGER,
  contradiction_record_hash TEXT,
  proof_node_keys         TEXT NOT NULL,
  expected_outcome        TEXT,
  approvals               TEXT NOT NULL,
  dissents                TEXT NOT NULL,
  operation               TEXT NOT NULL,
  record_hash             TEXT NOT NULL,
  created_by              TEXT NOT NULL,
  created_at              TEXT NOT NULL,
  UNIQUE (tenant_id, resolution_key, version)
);
CREATE INDEX IF NOT EXISTS resolution_paths_key ON resolution_paths(tenant_id, resolution_key, version);
CREATE INDEX IF NOT EXISTS resolution_paths_state ON resolution_paths(tenant_id, state, resolution_key);
CREATE INDEX IF NOT EXISTS resolution_paths_matter ON resolution_paths(tenant_id, matter_id, resolution_key);
CREATE INDEX IF NOT EXISTS resolution_paths_contradiction ON resolution_paths(tenant_id, contradiction_node_key, resolution_key);
CREATE TRIGGER resolution_paths_no_change BEFORE UPDATE OR DELETE ON resolution_paths FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON resolution_paths TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON resolution_paths TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON resolution_paths TO aletheia_migrator';
  END IF;
END $$;
