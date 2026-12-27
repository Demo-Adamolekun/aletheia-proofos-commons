-- SPDX-License-Identifier: MPL-2.0
-- Golden Scenario GS-1 (Master Execution Directive queue item 40):
-- the Pacific Crest grievance scenario pack — the second workflow's
-- flagship content, seeded dataset in the Section 10 generator form
-- (aletheia.grievance-dataset/v1). Four tables:
--
--   grievance_datasets    — one row per loaded synthetic dataset
--     (development / evaluation), identified by (split, generator
--     version, seed); the manifest records the artefact inventory
--     and the dataset hash.
--   grievance_ground_truth — the generator's labels, keyed by
--     subject id. A SEPARATE table on purpose (the Section 10
--     label-isolation invariant, restated for this pack): labels are
--     never written into dataset fields, graph attributes, or
--     analyst payloads; the only reader is the evaluation action
--     behind the grievance.evaluate permission.
--   grievance_review_requests — the outstanding independent-review
--     record for the scenario matter (spec §1.1 artefact 7). The
--     release gate's snapshot builder reads this table: while a
--     request for the matter is outstanding, the gate's conditional
--     shadow.review check participates in the scenario action's
--     evaluation (RFC-016 precedent: the check participates only
--     when the snapshot carries the field; matters with no request
--     carry no field and replay exactly as before).
--   grievance_reports     — sealed executive report records
--     (spec §14), append-only like the other governance records.
--
-- Migration numbering: SQLite 038 / PG 045 — after PC1's
-- SQLite 036 / PG 043 and PC3's SQLite 037 / PG 044, verified
-- against the merged tree at landing time.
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
CREATE TRIGGER grievance_reports_no_update BEFORE UPDATE ON grievance_reports BEGIN SELECT RAISE(ABORT, 'grievance report records are append-only'); END;
CREATE TRIGGER grievance_reports_no_delete BEFORE DELETE ON grievance_reports BEGIN SELECT RAISE(ABORT, 'grievance report records are append-only'); END;
