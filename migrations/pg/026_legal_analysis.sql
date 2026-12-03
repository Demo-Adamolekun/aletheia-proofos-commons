-- Aletheia ProofOS — Legal Analysis Records (RFC-075).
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
CREATE OR REPLACE FUNCTION legal_analyses_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'legal_analyses are append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS legal_analyses_no_update ON legal_analyses;
CREATE TRIGGER legal_analyses_no_update BEFORE UPDATE ON legal_analyses FOR EACH ROW EXECUTE FUNCTION legal_analyses_append_only();
DROP TRIGGER IF EXISTS legal_analyses_no_delete ON legal_analyses;
CREATE TRIGGER legal_analyses_no_delete BEFORE DELETE ON legal_analyses FOR EACH ROW EXECUTE FUNCTION legal_analyses_append_only();
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT ON legal_analyses TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON legal_analyses TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON legal_analyses TO aletheia_migrator';
  END IF;
END $$;
