-- SPDX-License-Identifier: MPL-2.0
-- Section 10 (Master Engineering and Commercialization Directive
-- v1.0): the first complete commercial workflow — a synthetic
-- financial compliance demonstration (Aletheia Compliance
-- Intelligence). Four tables:
--
--   financial_datasets    — one row per loaded synthetic dataset
--     (development / evaluation / outcome), identified by
--     (split, generator version, seed); the manifest records the
--     class distribution actually produced and the dataset hash.
--   financial_transactions — the dataset's transaction records in
--     full (the graph materializes only the policy-governed subset;
--     below-threshold records live here and are counted from here).
--   financial_ground_truth — the generator's labels, keyed by
--     transaction id. A SEPARATE table on purpose (spec §3.4, the
--     label-isolation invariant): labels are never written into
--     transaction fields, graph attributes, or analyst payloads;
--     the only readers are the evaluation and measurement actions
--     behind the financial.evaluate permission.
--   compliance_reports    — sealed professional report records
--     (spec §5.5), append-only like the other governance records.
--
-- Migration numbering: SQLite 034 / PG 041 — after PCA's
-- SQLite 033 / PG 040, verified against the merged tree.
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
CREATE TRIGGER compliance_reports_no_update BEFORE UPDATE ON compliance_reports BEGIN SELECT RAISE(ABORT, 'compliance report records are append-only'); END;
CREATE TRIGGER compliance_reports_no_delete BEFORE DELETE ON compliance_reports BEGIN SELECT RAISE(ABORT, 'compliance report records are append-only'); END;
