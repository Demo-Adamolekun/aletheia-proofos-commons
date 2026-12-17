-- SPDX-License-Identifier: MPL-2.0
-- AODA evaluation records (directive §12, Slice 4): the
-- multicriteria evaluation of candidate *interventions* — never of
-- persons, never of organizations. An evaluation records its inputs
-- exactly as a person supplied them (the criterion values for each
-- candidate and the weights), the mandatory constraint filter's
-- outcome per candidate, and the result the server computed from
-- those recorded inputs: the interpretable weighted utility per
-- candidate with its per-criterion contributions, the Pareto
-- frontier, the single-criterion sensitivity of the recommendation,
-- and the outcome — a recommendation, an abstention where the
-- evidence is inadequate, or the record that every candidate was
-- excluded. The evaluation recommends; it authorises nothing, and
-- the release gate does not read these tables.
--
-- One row per evaluation *version*: a change is a new row with the
-- version incremented and lineage_parent_id pointing at the version
-- it supersedes; in-place edits are prohibited here in the database,
-- as with the other governance record tables. The candidates,
-- weights, and computed result are JSON carried in full by each
-- version, so every version is reproducible from its own record
-- alone.
--
-- Migration numbering: SQLite 030 / PG 037 — the next free pair
-- above the Resolution Book's 029 / 036. PG 034 is claimed by the
-- app-role grants repair, so the PG side takes 037 to avoid a
-- collision whichever lands first. The merge coordinator
-- re-verifies at merge time.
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
CREATE TRIGGER aoda_evaluations_no_update BEFORE UPDATE ON aoda_evaluations BEGIN SELECT RAISE(ABORT, 'aoda evaluation versions are append-only'); END;
CREATE TRIGGER aoda_evaluations_no_delete BEFORE DELETE ON aoda_evaluations BEGIN SELECT RAISE(ABORT, 'aoda evaluation versions are append-only'); END;
