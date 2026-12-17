-- SPDX-License-Identifier: MPL-2.0
-- AODA evaluation records (directive §12, Slice 4): the
-- multicriteria evaluation of candidate interventions, versioned by
-- supersession and sealed per version. Mirrors
-- migrations/030_aoda_evaluations.sql; see that file for the model.
-- Definitions are append-only in the database: the triggers below
-- abort any UPDATE or DELETE via the forbid_change() function
-- defined in pg migration 001.
--
-- Migration numbering: SQLite 030 / PG 037 — the next free pair
-- above the Resolution Book's 029 / 036. PG 034 is claimed by the
-- app-role grants repair, so this side takes 037 to avoid a
-- collision whichever lands first. The merge coordinator
-- re-verifies at merge time.
--
-- Inline role grants (the PG 026 idiom): roles.sql's blanket grants
-- only cover tables that exist when it is applied, so the table
-- created here grants its own access — full CRUD for aletheia_app
-- and aletheia_migrator, SELECT for aletheia_auditor — guarded on
-- each role existing, so the migration also applies on a database
-- with no roles.
CREATE TABLE IF NOT EXISTS aoda_evaluations (
  id                        TEXT PRIMARY KEY,
  tenant_id                 TEXT NOT NULL,
  evaluation_key            TEXT NOT NULL,
  version                   INTEGER NOT NULL,
  lineage_parent_id         TEXT,
  matter_id                 TEXT,
  title                     TEXT NOT NULL,
  rationale                 TEXT NOT NULL,
  state                     TEXT NOT NULL CHECK (state IN ('recorded', 'withdrawn')),
  outcome                   TEXT NOT NULL CHECK (outcome IN ('recommended', 'abstained', 'all_excluded')),
  contradiction_node_key    TEXT,
  contradiction_version     INTEGER,
  contradiction_record_hash TEXT,
  resolution_key            TEXT,
  resolution_version        INTEGER,
  resolution_record_hash    TEXT,
  weights                   TEXT NOT NULL,
  candidates                TEXT NOT NULL,
  result                    TEXT NOT NULL,
  operation                 TEXT NOT NULL,
  record_hash               TEXT NOT NULL,
  created_by                TEXT NOT NULL,
  created_at                TEXT NOT NULL,
  UNIQUE (tenant_id, evaluation_key, version)
);
CREATE INDEX IF NOT EXISTS aoda_evaluations_key ON aoda_evaluations(tenant_id, evaluation_key, version);
CREATE INDEX IF NOT EXISTS aoda_evaluations_state ON aoda_evaluations(tenant_id, state, evaluation_key);
CREATE INDEX IF NOT EXISTS aoda_evaluations_outcome ON aoda_evaluations(tenant_id, outcome, evaluation_key);
CREATE INDEX IF NOT EXISTS aoda_evaluations_matter ON aoda_evaluations(tenant_id, matter_id, evaluation_key);
CREATE INDEX IF NOT EXISTS aoda_evaluations_contradiction ON aoda_evaluations(tenant_id, contradiction_node_key, evaluation_key);
CREATE INDEX IF NOT EXISTS aoda_evaluations_resolution ON aoda_evaluations(tenant_id, resolution_key, evaluation_key);
CREATE TRIGGER aoda_evaluations_no_change BEFORE UPDATE OR DELETE ON aoda_evaluations FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON aoda_evaluations TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON aoda_evaluations TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON aoda_evaluations TO aletheia_migrator';
  END IF;
END $$;
