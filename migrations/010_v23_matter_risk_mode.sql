-- Aletheia ProofOS v23 — Matter Risk Mode (RFC-056), SQLite parity.
--
-- Mirrors migrations/pg/013_v23_matter_risk_mode.sql in SQLite dialect.
-- Three append-only record tables: mode transitions (exactly one current
-- mode per matter, derived from the newest record — transitions are new
-- records, never edits), mode proposals (an adviser may propose entry;
-- a proposal never changes the mode), and stabilisation reviews (the
-- only way out of heightened mode; a "not_stable" review is recorded
-- and the mode continues). No computed risk score or index is stored
-- anywhere: signals are recorded counts/states copied in at record time.
--
-- Safe to re-run: IF NOT EXISTS is used throughout; the migrator skips
-- applied files by checksum, so it runs once.

CREATE TABLE IF NOT EXISTS matter_risk_mode_records (
  id TEXT PRIMARY KEY,
  matter_id TEXT NOT NULL REFERENCES matters(id),
  tenant_id TEXT NOT NULL DEFAULT 'default',
  mode TEXT NOT NULL CHECK (mode IN ('routine', 'heightened')),
  entry_basis_kind TEXT NOT NULL CHECK (entry_basis_kind IN ('signal_threshold', 'supervisor_act', 'stabilisation_review')),
  entered_by_actor_id TEXT,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS matter_risk_mode_records_matter_idx ON matter_risk_mode_records (matter_id, created_at);

CREATE TABLE IF NOT EXISTS matter_risk_mode_proposals (
  id TEXT PRIMARY KEY,
  matter_id TEXT NOT NULL REFERENCES matters(id),
  proposed_by_kind TEXT NOT NULL CHECK (proposed_by_kind IN ('advisor', 'user', 'system')),
  proposed_by_actor_id TEXT,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS matter_risk_mode_proposals_matter_idx ON matter_risk_mode_proposals (matter_id, created_at);

CREATE TABLE IF NOT EXISTS matter_risk_stabilisation_reviews (
  id TEXT PRIMARY KEY,
  mode_record_id TEXT NOT NULL REFERENCES matter_risk_mode_records(id),
  matter_id TEXT NOT NULL REFERENCES matters(id),
  reviewer_actor_id TEXT NOT NULL,
  judgement TEXT NOT NULL CHECK (judgement IN ('stable', 'not_stable')),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS matter_risk_stabilisation_reviews_matter_idx ON matter_risk_stabilisation_reviews (matter_id, created_at);

-- Mode history is permanent: DELETE is forbidden on all three tables.
DROP TRIGGER IF EXISTS matter_risk_mode_records_no_delete;
CREATE TRIGGER matter_risk_mode_records_no_delete BEFORE DELETE ON matter_risk_mode_records
BEGIN SELECT RAISE(ABORT, 'matter risk mode records are append-only: DELETE is forbidden'); END;

DROP TRIGGER IF EXISTS matter_risk_mode_proposals_no_delete;
CREATE TRIGGER matter_risk_mode_proposals_no_delete BEFORE DELETE ON matter_risk_mode_proposals
BEGIN SELECT RAISE(ABORT, 'matter risk mode proposals are append-only: DELETE is forbidden'); END;

DROP TRIGGER IF EXISTS matter_risk_stabilisation_reviews_no_delete;
CREATE TRIGGER matter_risk_stabilisation_reviews_no_delete BEFORE DELETE ON matter_risk_stabilisation_reviews
BEGIN SELECT RAISE(ABORT, 'stabilisation reviews are append-only: DELETE is forbidden'); END;
