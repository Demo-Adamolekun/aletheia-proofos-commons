-- SPDX-License-Identifier: MPL-2.0
-- Policy as Code PC1 (backlog item 56) — policy authoring, the
-- static conflict checks, and the conflict queue. Mirrors
-- migrations/036_policy_authoring.sql: policy_drafts holds mutable
-- authoring working copies as sealed records whose hashes are
-- verified on every read; policy_conflict_queue and
-- policy_conflict_dispositions are append-only, their immutability
-- enforced by the forbid_change() function defined in pg migration
-- 001. A draft has no effect: effect comes only through the
-- RFC-028 lifecycle and ratification.
--
-- Migration numbering: SQLite 036 / PG 043 — the next numbers free
-- on main at build time (SQLite through 035, PG through 042),
-- re-verified at build time.
CREATE TABLE IF NOT EXISTS policy_drafts (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  version     INTEGER NOT NULL,
  status      TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_drafts_tenant ON policy_drafts(tenant_id, policy_id, version);

CREATE TABLE IF NOT EXISTS policy_conflict_queue (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  draft_id    TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_conflict_queue_tenant ON policy_conflict_queue(tenant_id, draft_id, created_at);
CREATE TRIGGER policy_conflict_queue_no_change BEFORE UPDATE OR DELETE ON policy_conflict_queue FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS policy_conflict_dispositions (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  queue_entry_id TEXT NOT NULL,
  record_json    TEXT NOT NULL,
  record_hash    TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_conflict_dispositions_tenant ON policy_conflict_dispositions(tenant_id, queue_entry_id, created_at);
CREATE TRIGGER policy_conflict_dispositions_no_change BEFORE UPDATE OR DELETE ON policy_conflict_dispositions FOR EACH ROW EXECUTE FUNCTION forbid_change();
