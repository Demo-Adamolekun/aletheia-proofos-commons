-- Clause Change Impact Simulation (RFC-055), the second half of the
-- Clause Integrity Graph batch (the graph store itself is migration 019).
-- A simulation is a deterministic walk over the changed clause's recorded
-- relations, stored with the graph version it ran against; a commit
-- through a simulation is refused when the graph has moved on, and a
-- high-severity change additionally requires a recorded review of the
-- exact impacted set (identified by its hash) first.

CREATE TABLE IF NOT EXISTS clause_impact_simulations (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  clause_node_id TEXT NOT NULL,
  proposed_change TEXT NOT NULL,
  graph_version INTEGER NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('none', 'low', 'medium', 'high', 'critical')),
  impacted_json TEXT NOT NULL,
  impacted_hash TEXT NOT NULL,
  incomplete INTEGER NOT NULL DEFAULT 0 CHECK (incomplete IN (0, 1)),
  commit_allowed INTEGER NOT NULL DEFAULT 0 CHECK (commit_allowed IN (0, 1)),
  committed_node_id TEXT,
  recorded_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_clause_impact_simulations_clause
  ON clause_impact_simulations(tenant_id, clause_node_id, created_at);

CREATE TABLE IF NOT EXISTS clause_impact_reviews (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  simulation_id TEXT NOT NULL,
  impacted_hash TEXT NOT NULL,
  reviewer_note TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_clause_impact_reviews_simulation
  ON clause_impact_reviews(tenant_id, simulation_id);
