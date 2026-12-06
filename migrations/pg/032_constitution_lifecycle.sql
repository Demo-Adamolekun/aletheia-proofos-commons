-- SPDX-License-Identifier: MPL-2.0
-- Constitution Amendment Lifecycle (RFC-028) — server persistence for the
-- domain ledger in src/server/domain/constitution.ts. Mirrors
-- migrations/026_constitution_lifecycle.sql: proposal snapshots are
-- append-only (one sealed row per lifecycle state), versions are written
-- exactly once at canonization in their as-ratified form and are
-- immutable, post-canonization changes (supersession, rollback) are
-- append-only event rows, and ratification events are append-only.
-- Immutability is enforced by the forbid_change() function defined in
-- pg migration 001.
--
-- Migration numbering: SQLite 026 / PG 032 — the next SQLite number above
-- RFC-080's 025; PG 032 because the in-flight deployment-fix stack claims
-- PG 031 (grants repair). The merge coordinator re-verifies at merge time.
CREATE TABLE IF NOT EXISTS constitution_proposals (
  proposal_id TEXT NOT NULL,
  tenant_id   TEXT NOT NULL,
  clause_id   TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  status      TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (proposal_id, seq)
);
CREATE INDEX IF NOT EXISTS constitution_proposals_tenant ON constitution_proposals(tenant_id, clause_id, created_at);
CREATE TRIGGER constitution_proposals_no_change BEFORE UPDATE OR DELETE ON constitution_proposals FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS constitution_versions (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  clause_id   TEXT NOT NULL,
  version     INTEGER NOT NULL,
  proposal_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  sealed_json TEXT NOT NULL,
  sealed_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS constitution_versions_tenant ON constitution_versions(tenant_id, clause_id, version);
CREATE TRIGGER constitution_versions_no_change BEFORE UPDATE OR DELETE ON constitution_versions FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS constitution_version_events (
  event_seq   BIGSERIAL PRIMARY KEY,
  id          TEXT NOT NULL,
  version_id  TEXT NOT NULL,
  tenant_id   TEXT NOT NULL,
  kind        TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS constitution_version_events_tenant ON constitution_version_events(tenant_id, event_seq);
CREATE TRIGGER constitution_version_events_no_change BEFORE UPDATE OR DELETE ON constitution_version_events FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS constitution_ratifications (
  id          TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL,
  tenant_id   TEXT NOT NULL,
  clause_id   TEXT NOT NULL,
  decision    TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS constitution_ratifications_tenant ON constitution_ratifications(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS constitution_ratifications_proposal ON constitution_ratifications(proposal_id, created_at);
CREATE TRIGGER constitution_ratifications_no_change BEFORE UPDATE OR DELETE ON constitution_ratifications FOR EACH ROW EXECUTE FUNCTION forbid_change();
