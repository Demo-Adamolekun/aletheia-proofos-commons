-- SPDX-License-Identifier: MPL-2.0
-- Resource allocation exercise records (RL-9, backlog 18A): the
-- resource layer over AODA. An exercise records its inputs exactly
-- as a person supplied them — the versioned resource model with its
-- mandatory obligations, the per-intervention requirements, the
-- constraint classes each declared hard or soft, and the AODA
-- weights — and the result the server computed from those recorded
-- inputs: committed and remaining resources (mandatory obligations
-- subtracted first, shown as committed), per-intervention
-- feasibility with its exclusion reasons, the binding constraints
-- when the exercise is infeasible, the soft trades with their cost,
-- the opportunity cost computed against the feasible set, and
-- AODA's weighted evaluation over the feasible candidates only.
-- Interventions are the only subject: no record here scores a
-- person or an organization, and personnel are recorded by
-- department, role, and hours — never as named individuals.
--
-- The exercise recommends; it authorises and executes nothing.
-- There is no execution path from an allocation record to any
-- transfer, purchase, employment action, or financial commitment,
-- and no table here is read by the release gate or by Governed
-- Execution.
--
-- One row per exercise *version*: a change is a new row with the
-- version incremented and lineage_parent_id pointing at the version
-- it supersedes; in-place edits are prohibited here in the
-- database, as with the other governance record tables. The model,
-- interventions, constraints, weights, and computed result are JSON
-- carried in full by each version, so every version is reproducible
-- from its own record alone.
--
-- Migration numbering: SQLite 041 / PG 048 — renumbered at
-- landing (2026-12-30): 038 / 045 were taken on main by the
-- grievance workflow, and decision receipts took SQLite 040 /
-- PG 047; this is the next free pair. The merge coordinator
-- re-verified at merge time.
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
CREATE TRIGGER resource_allocation_exercises_no_update BEFORE UPDATE ON resource_allocation_exercises BEGIN SELECT RAISE(ABORT, 'resource allocation exercise versions are append-only'); END;
CREATE TRIGGER resource_allocation_exercises_no_delete BEFORE DELETE ON resource_allocation_exercises BEGIN SELECT RAISE(ABORT, 'resource allocation exercise versions are append-only'); END;
