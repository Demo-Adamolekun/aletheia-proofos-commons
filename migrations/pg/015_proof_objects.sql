-- WP1 proof objects (A1/A2/A3): contradiction records and their dispositions,
-- manual path selections, and dissent/override records. Postgres mirror of
-- migrations/012_proof_objects.sql. All three are sealed records in the
-- established pattern: the full record lives in record_json, its SHA-256 in
-- record_hash, and an attestation event in the matter's hash chain (events
-- table) carries the hash as subject_hash. Dispositions and overrides are
-- separate append-only records; nothing here is ever updated or deleted.

CREATE TABLE contradiction_records (
  id TEXT PRIMARY KEY,
  matter_id TEXT NOT NULL REFERENCES matters(id),
  action_id TEXT REFERENCES actions(id),
  kind TEXT NOT NULL,
  materiality TEXT NOT NULL CHECK (materiality IN ('material', 'minor')),
  raised_by TEXT NOT NULL REFERENCES users(id),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_contradictions_matter ON contradiction_records(matter_id, created_at);

CREATE TABLE contradiction_dispositions (
  id TEXT PRIMARY KEY,
  contradiction_id TEXT NOT NULL REFERENCES contradiction_records(id),
  matter_id TEXT NOT NULL REFERENCES matters(id),
  disposition TEXT NOT NULL CHECK (disposition IN ('resolved', 'preserved_as_dissent', 'overridden')),
  decided_by TEXT NOT NULL REFERENCES users(id),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_contradiction_dispositions ON contradiction_dispositions(contradiction_id, created_at);

CREATE TABLE manual_path_selections (
  id TEXT PRIMARY KEY,
  matter_id TEXT NOT NULL REFERENCES matters(id),
  selected_by TEXT NOT NULL REFERENCES users(id),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_manual_path_matter ON manual_path_selections(matter_id, created_at);

CREATE TABLE dissent_overrides (
  id TEXT PRIMARY KEY,
  matter_id TEXT NOT NULL REFERENCES matters(id),
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('recommendation', 'contradiction')),
  subject_id TEXT NOT NULL,
  overridden_by TEXT NOT NULL REFERENCES users(id),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_dissent_overrides_matter ON dissent_overrides(matter_id, created_at);
