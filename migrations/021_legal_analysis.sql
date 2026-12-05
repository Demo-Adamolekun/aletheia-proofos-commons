-- Aletheia ProofOS — Legal Analysis Records (RFC-075), SQLite parity.
-- One record per matter, versioned: every PUT or adoption inserts a new
-- row; rows are never updated or deleted. Advisory work product only:
-- this table is never read by the gate, a manifest, an evidence package
-- or a verifier.
CREATE TABLE IF NOT EXISTS legal_analyses (
  id TEXT PRIMARY KEY,
  analysis_id TEXT NOT NULL,
  matter_id TEXT NOT NULL REFERENCES matters(id),
  version INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (analysis_id, version)
);
CREATE INDEX IF NOT EXISTS legal_analyses_matter ON legal_analyses (matter_id, version);
DROP TRIGGER IF EXISTS legal_analyses_no_update;
CREATE TRIGGER legal_analyses_no_update BEFORE UPDATE ON legal_analyses BEGIN SELECT RAISE(ABORT, 'legal_analyses are append-only'); END;
DROP TRIGGER IF EXISTS legal_analyses_no_delete;
CREATE TRIGGER legal_analyses_no_delete BEFORE DELETE ON legal_analyses BEGIN SELECT RAISE(ABORT, 'legal_analyses are append-only'); END;
