-- SPDX-License-Identifier: MPL-2.0
-- Integrity Graph record layer (RFC-014): the shared map of institutional
-- state — typed nodes (organization, department, actor, role, regulation,
-- policy, control, evidence, contradiction, hypothesis, decision,
-- approval, execution, outcome, proof) and first-class edges between
-- them, versioned by supersession and bound to proof records.
--
-- Nodes: one row per node *version*. A change to a node is a new row with
-- the version incremented and lineage_parent_id pointing at the version
-- it supersedes; in-place edits are prohibited here in the database, as
-- with the other governance record tables. Queries default to the latest
-- version per (tenant_id, node_key); a time bound reconstructs the past.
--
-- Edges: relationships are records of their own, never bare foreign keys.
-- Every edge carries an evidence list of node keys that must resolve to
-- proof-kind nodes in the same tenant (RFC-014's packet-binding rule,
-- enforced in src/server/domain/integrity-graph.ts): a state change with
-- no proof behind it is not representable.
--
-- The graph records claims about institutional state; it authorises
-- nothing. The release gate does not read these tables.
--
-- Migration numbering: SQLite 028 / PG 035 — the next free pair above
-- main (SQLite 027 / PG 033 via RFC-028). PG 034 is claimed by the
-- app-role grants repair, so the PG side takes 035 to avoid a collision
-- whichever lands first. The merge coordinator re-verifies at merge time.
CREATE TABLE IF NOT EXISTS integrity_graph_nodes (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,
  node_key          TEXT NOT NULL,
  kind              TEXT NOT NULL CHECK (kind IN ('organization', 'department', 'actor', 'role', 'regulation', 'policy', 'control', 'evidence', 'contradiction', 'hypothesis', 'decision', 'approval', 'execution', 'outcome', 'proof')),
  version           INTEGER NOT NULL,
  lineage_parent_id TEXT,
  matter_id         TEXT,
  title             TEXT NOT NULL,
  summary           TEXT,
  attributes        TEXT NOT NULL,
  sensitivity       TEXT NOT NULL CHECK (sensitivity IN ('public', 'internal', 'confidential', 'restricted')),
  source_ref        TEXT,
  record_hash       TEXT NOT NULL,
  created_by        TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  UNIQUE (tenant_id, node_key, version)
);
CREATE INDEX IF NOT EXISTS integrity_graph_nodes_key ON integrity_graph_nodes(tenant_id, node_key, version);
CREATE INDEX IF NOT EXISTS integrity_graph_nodes_kind ON integrity_graph_nodes(tenant_id, kind, node_key);
CREATE INDEX IF NOT EXISTS integrity_graph_nodes_matter ON integrity_graph_nodes(tenant_id, matter_id, node_key);
CREATE TRIGGER integrity_graph_nodes_no_update BEFORE UPDATE ON integrity_graph_nodes BEGIN SELECT RAISE(ABORT, 'integrity graph node versions are append-only'); END;
CREATE TRIGGER integrity_graph_nodes_no_delete BEFORE DELETE ON integrity_graph_nodes BEGIN SELECT RAISE(ABORT, 'integrity graph node versions are append-only'); END;

CREATE TABLE IF NOT EXISTS integrity_graph_edges (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL,
  edge_type     TEXT NOT NULL CHECK (edge_type IN ('part_of', 'governs', 'implements', 'assigned_to', 'evidences', 'supports', 'contradicts', 'cites', 'derived_from', 'decided_by', 'approved_by', 'executed_by', 'resulted_in', 'verified_by', 'supersedes', 'records')),
  from_node_key TEXT NOT NULL,
  from_version  INTEGER NOT NULL,
  to_node_key   TEXT NOT NULL,
  to_version    INTEGER NOT NULL,
  evidence      TEXT NOT NULL,
  inferred      INTEGER NOT NULL DEFAULT 0 CHECK (inferred IN (0, 1)),
  confidence    REAL,
  record_hash   TEXT NOT NULL,
  created_by    TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS integrity_graph_edges_from ON integrity_graph_edges(tenant_id, from_node_key, edge_type);
CREATE INDEX IF NOT EXISTS integrity_graph_edges_to ON integrity_graph_edges(tenant_id, to_node_key, edge_type);
CREATE TRIGGER integrity_graph_edges_no_update BEFORE UPDATE ON integrity_graph_edges BEGIN SELECT RAISE(ABORT, 'integrity graph edges are append-only'); END;
CREATE TRIGGER integrity_graph_edges_no_delete BEFORE DELETE ON integrity_graph_edges BEGIN SELECT RAISE(ABORT, 'integrity graph edges are append-only'); END;
