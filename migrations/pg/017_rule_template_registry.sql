-- Aletheia ProofOS — RFC-062 Rule Template Registry.
--
-- One sealed registration record per template version
-- (rule_template_registrations), an append-only history of its
-- lifecycle states (rule_template_history), and the per-matter
-- citation set (matter_rule_citations). The pure discipline —
-- validation, the class-derived lifecycle route (rule of decision ->
-- RFC-028, ordinary -> RFC-057), citation resolution — lives in
-- core/rule-templates.js; these tables are its storage. Registrations
-- are never deleted: the app advances only the lifecycle state
-- (draft -> active -> superseded / retired) and records each step in
-- the history table and the signed system event chain.
--
-- Safe to re-run: IF NOT EXISTS / DROP TRIGGER IF EXISTS are used
-- throughout; the migrator skips applied files by checksum.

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

CREATE OR REPLACE FUNCTION aletheia_refuse_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'append-only table: % is forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS rule_template_history_no_delete ON rule_template_history;
CREATE TRIGGER rule_template_history_no_delete BEFORE DELETE ON rule_template_history
  FOR EACH ROW EXECUTE FUNCTION aletheia_refuse_change();

DROP TRIGGER IF EXISTS rule_template_history_no_update ON rule_template_history;
CREATE TRIGGER rule_template_history_no_update BEFORE UPDATE ON rule_template_history
  FOR EACH ROW EXECUTE FUNCTION aletheia_refuse_change();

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

DROP TRIGGER IF EXISTS matter_rule_citations_no_delete ON matter_rule_citations;
CREATE TRIGGER matter_rule_citations_no_delete BEFORE DELETE ON matter_rule_citations
  FOR EACH ROW EXECUTE FUNCTION aletheia_refuse_change();

DROP TRIGGER IF EXISTS matter_rule_citations_no_update ON matter_rule_citations;
CREATE TRIGGER matter_rule_citations_no_update BEFORE UPDATE ON matter_rule_citations
  FOR EACH ROW EXECUTE FUNCTION aletheia_refuse_change();
