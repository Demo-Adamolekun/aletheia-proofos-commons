-- SPDX-License-Identifier: MPL-2.0
-- Resource allocation exercise records (RL-9, backlog 18A): the
-- resource layer over AODA. Mirrors
-- migrations/038_resource_allocation.sql; see that file for the
-- model. Definitions are append-only in the database: the triggers
-- below abort any UPDATE or DELETE via the forbid_change() function
-- defined in pg migration 001.
--
-- Migration numbering: SQLite 038 / PG 045 — the next free pair
-- above PC3's 037 / 044 at the time of writing. The merge
-- coordinator re-verifies at merge time.
--
-- Inline role grants (the PG 026 idiom): roles.sql's blanket grants
-- only cover tables that exist when it is applied, so the table
-- created here grants its own access — full CRUD for aletheia_app
-- and aletheia_migrator, SELECT for aletheia_auditor — guarded on
-- each role existing, so the migration also applies on a database
-- with no roles.
CREATE TABLE IF NOT EXISTS resource_allocation_exercises (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,
  exercise_key      TEXT NOT NULL,
  version           INTEGER NOT NULL,
  lineage_parent_id TEXT,
  matter_id         TEXT,
  title             TEXT NOT NULL,
  rationale         TEXT NOT NULL,
  state             TEXT NOT NULL CHECK (state IN ('recorded', 'withdrawn')),
  outcome           TEXT NOT NULL CHECK (outcome IN ('feasible', 'infeasible', 'abstained')),
  model             TEXT NOT NULL,
  interventions     TEXT NOT NULL,
  constraints_json  TEXT NOT NULL,
  weights           TEXT NOT NULL,
  result            TEXT NOT NULL,
  operation         TEXT NOT NULL,
  record_hash       TEXT NOT NULL,
  created_by        TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  UNIQUE (tenant_id, exercise_key, version)
);
CREATE INDEX IF NOT EXISTS resource_allocation_exercises_key ON resource_allocation_exercises(tenant_id, exercise_key, version);
CREATE INDEX IF NOT EXISTS resource_allocation_exercises_state ON resource_allocation_exercises(tenant_id, state, exercise_key);
CREATE INDEX IF NOT EXISTS resource_allocation_exercises_outcome ON resource_allocation_exercises(tenant_id, outcome, exercise_key);
CREATE INDEX IF NOT EXISTS resource_allocation_exercises_matter ON resource_allocation_exercises(tenant_id, matter_id, exercise_key);
CREATE TRIGGER resource_allocation_exercises_no_change BEFORE UPDATE OR DELETE ON resource_allocation_exercises FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON resource_allocation_exercises TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON resource_allocation_exercises TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON resource_allocation_exercises TO aletheia_migrator';
  END IF;
END $$;
