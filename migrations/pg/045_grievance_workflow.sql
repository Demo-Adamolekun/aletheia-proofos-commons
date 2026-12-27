-- SPDX-License-Identifier: MPL-2.0
-- Golden Scenario GS-1 (Master Execution Directive queue item 40):
-- the Pacific Crest grievance scenario pack. Mirrors
-- migrations/038_grievance_workflow.sql; see that file for the
-- model, including the label-isolation invariant behind
-- grievance_ground_truth living in its own table and the
-- grievance_review_requests table the release gate's snapshot
-- builder reads for the conditional shadow.review check.
--
-- Migration numbering: SQLite 038 / PG 045 — after PC1's
-- SQLite 036 / PG 043 and PC3's SQLite 037 / PG 044, verified
-- against the merged tree at landing time.
--
-- Inline role grants (the PG 026 idiom): roles.sql's blanket grants
-- only cover tables that exist when it is applied, so the tables
-- created here grant their own access — full CRUD for aletheia_app
-- and aletheia_migrator, SELECT for aletheia_auditor — guarded on
-- each role existing, so the migration also applies on a database
-- with no roles.
CREATE TABLE IF NOT EXISTS grievance_datasets (
  id                    TEXT PRIMARY KEY,
  tenant_id             TEXT NOT NULL,
  split                 TEXT NOT NULL,
  seed                  INTEGER NOT NULL,
  generator_version     TEXT NOT NULL,
  dataset_hash          TEXT NOT NULL,
  manifest_json         TEXT NOT NULL,
  matter_id             TEXT,
  historical_matter_id  TEXT,
  record_count          INTEGER NOT NULL,
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  UNIQUE (tenant_id, split, generator_version, seed)
);
CREATE INDEX IF NOT EXISTS grievance_datasets_tenant ON grievance_datasets(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS grievance_ground_truth (
  tenant_id   TEXT NOT NULL,
  dataset_id  TEXT NOT NULL,
  subject_id  TEXT NOT NULL,
  labels_json TEXT NOT NULL,
  PRIMARY KEY (tenant_id, dataset_id, subject_id)
);

CREATE TABLE IF NOT EXISTS grievance_review_requests (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,
  dataset_id        TEXT NOT NULL,
  matter_id         TEXT NOT NULL,
  status            TEXT NOT NULL,
  requested_at      TEXT NOT NULL,
  requested_by_role TEXT NOT NULL,
  completed_by      TEXT,
  completed_at      TEXT,
  reviewed_revision INTEGER,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS grievance_review_requests_matter ON grievance_review_requests(tenant_id, matter_id, created_at);

CREATE TABLE IF NOT EXISTS grievance_reports (
  id                    TEXT PRIMARY KEY,
  tenant_id             TEXT NOT NULL,
  dataset_id            TEXT NOT NULL,
  matter_id             TEXT,
  evidence_package_hash TEXT,
  record_json           TEXT NOT NULL,
  record_hash           TEXT NOT NULL,
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS grievance_reports_dataset ON grievance_reports(dataset_id, created_at);
CREATE TRIGGER grievance_reports_no_change BEFORE UPDATE OR DELETE ON grievance_reports FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON grievance_datasets TO aletheia_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON grievance_ground_truth TO aletheia_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON grievance_review_requests TO aletheia_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON grievance_reports TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON grievance_datasets TO aletheia_auditor';
    EXECUTE 'GRANT SELECT ON grievance_ground_truth TO aletheia_auditor';
    EXECUTE 'GRANT SELECT ON grievance_review_requests TO aletheia_auditor';
    EXECUTE 'GRANT SELECT ON grievance_reports TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON grievance_datasets TO aletheia_migrator';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON grievance_ground_truth TO aletheia_migrator';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON grievance_review_requests TO aletheia_migrator';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON grievance_reports TO aletheia_migrator';
  END IF;
END $$;
