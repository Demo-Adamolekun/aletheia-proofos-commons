-- SPDX-License-Identifier: MPL-2.0
-- Resolution Book record layer (RFC-001 ResolutionPath Ledger): the
-- institution's ledger of decisions about findings — a resolution
-- states what was decided, why (the rationale), and under what
-- authority, and may answer a contradiction recorded in the Integrity
-- Graph, bound to the version and hash the finding stood at when the
-- resolution opened. Closing a resolution that answers an open AOCA
-- finding disposes of the finding through AOCA's disposition flow;
-- the two records are two records of one decision.
--
-- One row per resolution *version*: a change is a new row with the
-- version incremented and lineage_parent_id pointing at the version
-- it supersedes; in-place edits are prohibited here in the database,
-- as with the other governance record tables. Approvals and dissents
-- are JSON arrays carried forward in full by each new version (built
-- server-side from the current version, never from caller-supplied
-- lists), so an entry can be answered but never edited or dropped.
--
-- The book records decisions; it authorises nothing. The release
-- gate does not read these tables.
--
-- Migration numbering: SQLite 029 / PG 036 — the next free pair above
-- the Integrity Graph's 028 / 035. PG 034 is claimed by the app-role
-- grants repair, so the PG side takes 036 to avoid a collision
-- whichever lands first. The merge coordinator re-verifies at merge
-- time.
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
CREATE TRIGGER resolution_paths_no_update BEFORE UPDATE ON resolution_paths BEGIN SELECT RAISE(ABORT, 'resolution book versions are append-only'); END;
CREATE TRIGGER resolution_paths_no_delete BEFORE DELETE ON resolution_paths BEGIN SELECT RAISE(ABORT, 'resolution book versions are append-only'); END;
