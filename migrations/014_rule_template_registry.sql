-- Aletheia ProofOS — RFC-062 Rule Template Registry (SQLite parity).
--
-- Mirrors migrations/pg/013_rule_template_registry.sql in SQLite dialect:
-- one sealed registration record per template version, an append-only
-- history of its lifecycle states, and the per-matter citation set.
-- Registrations are never deleted; the app advances only the lifecycle
-- state (draft -> active -> superseded / retired) and records each step
-- in rule_template_history and the signed system event chain.
--
-- Safe to re-run: IF NOT EXISTS is used throughout; the migrator skips
-- applied files by checksum, so it runs once.

CREATE TABLE IF NOT EXISTS rule_template_registrations (
  template_id TEXT NOT NULL,
  version TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('workflow_definition', 'threshold_set', 'burden_table', 'draft_profile', 'prompt_template')),
  canonical_hash TEXT NOT NULL,
  template_class TEXT NOT NULL CHECK (template_class IN ('rule_of_decision', 'ordinary')),
  lifecycle_route TEXT NOT NULL CHECK (lifecycle_route IN ('rfc028', 'rfc057')),
  adoption_ref TEXT,
  supersedes_ref TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'superseded', 'retired')),
  registered_by TEXT NOT NULL,
  registered_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  PRIMARY KEY (template_id, version)
);

CREATE INDEX IF NOT EXISTS rule_template_registrations_status_idx ON rule_template_registrations (status);
CREATE INDEX IF NOT EXISTS rule_template_registrations_kind_idx ON rule_template_registrations (kind);

CREATE TABLE IF NOT EXISTS rule_template_history (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL,
  version TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('registered', 'activated', 'superseded', 'retired', 'reclassified')),
  template_class TEXT NOT NULL,
  adoption_ref TEXT,
  actor_id TEXT,
  occurred_at TEXT NOT NULL,
  record_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS rule_template_history_template_idx ON rule_template_history (template_id, version);

-- History is append-only.
DROP TRIGGER IF EXISTS rule_template_history_no_delete;
CREATE TRIGGER rule_template_history_no_delete BEFORE DELETE ON rule_template_history
BEGIN SELECT RAISE(ABORT, 'rule_template_history is append-only: DELETE is forbidden'); END;

DROP TRIGGER IF EXISTS rule_template_history_no_update;
CREATE TRIGGER rule_template_history_no_update BEFORE UPDATE ON rule_template_history
BEGIN SELECT RAISE(ABORT, 'rule_template_history is append-only: UPDATE is forbidden'); END;

CREATE TABLE IF NOT EXISTS matter_rule_citations (
  id TEXT PRIMARY KEY,
  matter_id TEXT NOT NULL REFERENCES matters(id),
  template_id TEXT NOT NULL,
  version TEXT NOT NULL,
  canonical_hash TEXT NOT NULL,
  cited_by TEXT,
  cited_at TEXT NOT NULL,
  UNIQUE (matter_id, template_id, version)
);

CREATE INDEX IF NOT EXISTS matter_rule_citations_matter_idx ON matter_rule_citations (matter_id);

-- A matter's citation set is append-only: citations are recorded, never removed.
DROP TRIGGER IF EXISTS matter_rule_citations_no_delete;
CREATE TRIGGER matter_rule_citations_no_delete BEFORE DELETE ON matter_rule_citations
BEGIN SELECT RAISE(ABORT, 'matter_rule_citations is append-only: DELETE is forbidden'); END;

DROP TRIGGER IF EXISTS matter_rule_citations_no_update;
CREATE TRIGGER matter_rule_citations_no_update BEFORE UPDATE ON matter_rule_citations
BEGIN SELECT RAISE(ABORT, 'matter_rule_citations is append-only: UPDATE is forbidden'); END;
