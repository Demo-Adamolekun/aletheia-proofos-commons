-- SPDX-License-Identifier: MPL-2.0
-- Clause Integrity Graph (RFC-014) and Source Lineage Anchors (RFC-052).
--
-- The graph is a derived, rebuildable store over the signed record, never a
-- second source of truth, and it authorises nothing: nodes and edges record
-- claims about state, and only the release gate changes releasable state.
-- Node versions are append-only in effect — a change is a new version whose
-- lineage_parent names the version it supersedes; in-place edits to graph
-- facts are not part of the model. Edges are first-class objects whose
-- evidence list must cite Proof Packets that resolve inside the same
-- tenant; that packet-binding rule is enforced by the writing module
-- (src/server/graph/integrity-graph.ts), not by these tables.
--
-- Anchors pin extracted text to a source artefact in the content-addressed
-- store (contents.sha256): the exact source version, the coordinates the
-- text was read from, and the extracted text's hash. Verification recomputes
-- the hash from the source at the recorded coordinates. Anchor-stale state
-- is derived from source_supersessions, never stored on the anchor itself.
--
-- Migration numbering: SQLite 019 / PG 024 — the next pair above every
-- claim in the migration claim map (main to 010/013, packages to 015/018,
-- the phases renumber block at 016-017 / 020-022, batch 1 at 018/023).
CREATE TABLE IF NOT EXISTS graph_nodes (
  tenant_id              TEXT NOT NULL,
  node_id                TEXT NOT NULL,
  version_id             INTEGER NOT NULL,
  node_type              TEXT NOT NULL,
  lineage_parent         TEXT,
  sensitivity            TEXT NOT NULL,
  tags_json              TEXT NOT NULL,
  fields_json            TEXT NOT NULL,
  field_sensitivity_json TEXT NOT NULL,
  recorded_by            TEXT NOT NULL,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  PRIMARY KEY (tenant_id, node_id, version_id)
);
CREATE INDEX IF NOT EXISTS graph_nodes_tenant_type ON graph_nodes(tenant_id, node_type);

CREATE TABLE IF NOT EXISTS graph_edges (
  tenant_id   TEXT NOT NULL,
  edge_id     TEXT NOT NULL,
  from_id     TEXT NOT NULL,
  to_id       TEXT NOT NULL,
  edge_type   TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  confidence  REAL,
  inferred    INTEGER NOT NULL DEFAULT 0 CHECK (inferred IN (0, 1)),
  recorded_by TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (tenant_id, edge_id)
);
CREATE INDEX IF NOT EXISTS graph_edges_from ON graph_edges(tenant_id, from_id);
CREATE INDEX IF NOT EXISTS graph_edges_to ON graph_edges(tenant_id, to_id);

CREATE TABLE IF NOT EXISTS graph_redaction_receipts (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  node_id     TEXT NOT NULL,
  version_id  INTEGER NOT NULL,
  fields_json TEXT NOT NULL,
  purpose     TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_anchors (
  id                  TEXT PRIMARY KEY,
  tenant_id           TEXT NOT NULL,
  matter_id           TEXT NOT NULL,
  source_id           TEXT NOT NULL,
  source_content_hash TEXT NOT NULL,
  location_json       TEXT NOT NULL,
  extracted_text_hash TEXT NOT NULL,
  extraction_method   TEXT NOT NULL CHECK (extraction_method IN ('human', 'model', 'hybrid')),
  extracted_by_actor_id TEXT,
  model_run_id        TEXT,
  packet_id           TEXT NOT NULL,
  recorded_by         TEXT NOT NULL,
  created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS source_anchors_matter ON source_anchors(tenant_id, matter_id);
CREATE INDEX IF NOT EXISTS source_anchors_source ON source_anchors(tenant_id, matter_id, source_id);

CREATE TABLE IF NOT EXISTS anchor_verifications (
  id          TEXT PRIMARY KEY,
  anchor_id   TEXT NOT NULL REFERENCES source_anchors(id),
  result      TEXT NOT NULL CHECK (result IN ('match', 'mismatch', 'source_absent')),
  verified_by TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS anchor_verifications_anchor ON anchor_verifications(anchor_id);

CREATE TABLE IF NOT EXISTS anchor_citations (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  matter_id      TEXT NOT NULL,
  subject_kind   TEXT NOT NULL,
  subject_id     TEXT NOT NULL,
  basis          TEXT NOT NULL CHECK (basis IN ('extracted', 'asserted')),
  asserted_basis TEXT,
  anchor_ids_json TEXT NOT NULL,
  recorded_by    TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS anchor_citations_matter ON anchor_citations(tenant_id, matter_id);

CREATE TABLE IF NOT EXISTS source_supersessions (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  matter_id   TEXT NOT NULL,
  source_id   TEXT NOT NULL,
  from_hash   TEXT NOT NULL,
  to_hash     TEXT NOT NULL,
  rationale   TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS source_supersessions_source ON source_supersessions(tenant_id, matter_id, source_id);
