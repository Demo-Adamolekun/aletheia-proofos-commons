-- SPDX-License-Identifier: MPL-2.0
-- Integrity Graph record layer (RFC-014): the shared map of institutional
-- state — typed nodes and first-class edges, versioned by supersession
-- and bound to proof records. Mirrors migrations/028_integrity_graph.sql;
-- see that file for the model. Definitions are append-only in the
-- database: the triggers below abort any UPDATE or DELETE via the
-- forbid_change() function defined in pg migration 001.
--
-- Migration numbering: SQLite 028 / PG 035 — the next free pair above
-- main (SQLite 027 / PG 033 via RFC-028). PG 034 is claimed by the
-- app-role grants repair, so this side takes 035 to avoid a collision
-- whichever lands first. The merge coordinator re-verifies at merge time.
--
-- Inline role grants (the PG 026 idiom): roles.sql's blanket grants only
-- cover tables that exist when it is applied, so the tables created here
-- grant their own access — full CRUD for aletheia_app and
-- aletheia_migrator, SELECT for aletheia_auditor — guarded on each role
-- existing, so the migration also applies on a database with no roles.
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
CREATE TRIGGER integrity_graph_nodes_no_change BEFORE UPDATE OR DELETE ON integrity_graph_nodes FOR EACH ROW EXECUTE FUNCTION forbid_change();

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
  confidence    DOUBLE PRECISION,
  record_hash   TEXT NOT NULL,
  created_by    TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS integrity_graph_edges_from ON integrity_graph_edges(tenant_id, from_node_key, edge_type);
CREATE INDEX IF NOT EXISTS integrity_graph_edges_to ON integrity_graph_edges(tenant_id, to_node_key, edge_type);
CREATE TRIGGER integrity_graph_edges_no_change BEFORE UPDATE OR DELETE ON integrity_graph_edges FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON integrity_graph_nodes, integrity_graph_edges TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON integrity_graph_nodes, integrity_graph_edges TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON integrity_graph_nodes, integrity_graph_edges TO aletheia_migrator';
  END IF;
END $$;
