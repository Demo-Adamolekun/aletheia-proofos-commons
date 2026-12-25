-- SPDX-License-Identifier: MPL-2.0
-- Section 10 (Master Engineering and Commercialization Directive
-- v1.0): the first complete commercial workflow — a synthetic
-- financial compliance demonstration (Aletheia Compliance
-- Intelligence). Mirrors migrations/034_financial_workflow.sql; see
-- that file for the model, including the label-isolation invariant
-- behind financial_ground_truth living in its own table.
--
-- Migration numbering: SQLite 034 / PG 041 — after PCA's
-- SQLite 033 / PG 040, verified against the merged tree.
--
-- Inline role grants (the PG 026 idiom): roles.sql's blanket grants
-- only cover tables that exist when it is applied, so the tables
-- created here grant their own access — full CRUD for aletheia_app
-- and aletheia_migrator, SELECT for aletheia_auditor — guarded on
-- each role existing, so the migration also applies on a database
-- with no roles.
CREATE TABLE IF NOT EXISTS financial_datasets (
  id                    TEXT PRIMARY KEY,
  tenant_id             TEXT NOT NULL,
  split                 TEXT NOT NULL,
  seed                  INTEGER NOT NULL,
  generator_version     TEXT NOT NULL,
  dataset_hash          TEXT NOT NULL,
  manifest_json         TEXT NOT NULL,
  matter_id             TEXT,
  outcome_for_dataset_id TEXT,
  execution_order_id    TEXT,
  record_count          INTEGER NOT NULL,
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  UNIQUE (tenant_id, split, generator_version, seed)
);
CREATE INDEX IF NOT EXISTS financial_datasets_tenant ON financial_datasets(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS financial_transactions (
  tenant_id       TEXT NOT NULL,
  dataset_id      TEXT NOT NULL,
  id              TEXT NOT NULL,
  executed_at     TEXT NOT NULL,
  amount_cents    INTEGER NOT NULL,
  initiator_key   TEXT NOT NULL,
  department_key  TEXT NOT NULL,
  type            TEXT NOT NULL,
  approvals_json  TEXT NOT NULL,
  exception_json  TEXT,
  evidence_json   TEXT NOT NULL,
  governed        INTEGER NOT NULL,
  policy_node_key TEXT,
  PRIMARY KEY (tenant_id, dataset_id, id)
);
CREATE INDEX IF NOT EXISTS financial_transactions_dataset ON financial_transactions(dataset_id, executed_at);
CREATE INDEX IF NOT EXISTS financial_transactions_initiator ON financial_transactions(dataset_id, initiator_key);

CREATE TABLE IF NOT EXISTS financial_ground_truth (
  tenant_id      TEXT NOT NULL,
  dataset_id     TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  labels_json    TEXT NOT NULL,
  PRIMARY KEY (tenant_id, dataset_id, transaction_id)
);

CREATE TABLE IF NOT EXISTS compliance_reports (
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
CREATE INDEX IF NOT EXISTS compliance_reports_dataset ON compliance_reports(dataset_id, created_at);
CREATE TRIGGER compliance_reports_no_change BEFORE UPDATE OR DELETE ON compliance_reports FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON financial_datasets TO aletheia_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON financial_transactions TO aletheia_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON financial_ground_truth TO aletheia_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON compliance_reports TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON financial_datasets TO aletheia_auditor';
    EXECUTE 'GRANT SELECT ON financial_transactions TO aletheia_auditor';
    EXECUTE 'GRANT SELECT ON financial_ground_truth TO aletheia_auditor';
    EXECUTE 'GRANT SELECT ON compliance_reports TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON financial_datasets TO aletheia_migrator';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON financial_transactions TO aletheia_migrator';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON financial_ground_truth TO aletheia_migrator';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON compliance_reports TO aletheia_migrator';
  END IF;
END $$;
