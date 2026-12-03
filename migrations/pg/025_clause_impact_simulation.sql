-- PostgreSQL mirror of migrations/020_clause_impact_simulation.sql
-- (Clause Change Impact Simulation, RFC-055). Same tables and semantics;
-- recorded_by columns reference users(id), as in migration pg/024.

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
  recorded_by TEXT NOT NULL REFERENCES users(id),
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
  recorded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_clause_impact_reviews_simulation
  ON clause_impact_reviews(tenant_id, simulation_id);
