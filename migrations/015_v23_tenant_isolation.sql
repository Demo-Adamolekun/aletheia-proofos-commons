-- SPDX-License-Identifier: MPL-2.0
-- Aletheia ProofOS v23 Phase 6 (F13) — tenant isolation + per-matter keys (SQLite parity).
--
-- Mirrors migrations/pg/019_v23_tenant_isolation.sql in SQLite dialect:
--   * tenant_id added to every tenant-scoped table (backfilled from the
--     owning matter / execution / user where the row predates F13);
--   * matter_data_keys: one wrapped data key per matter (crypto-shred
--     target for the retention purge);
--   * matter_content_copies: content bodies sealed under the matter key;
--   * matter_purges + matter_purged_contents: the purge record and the
--     per-hash "shown as purged" markers evidence exports carry.
--
-- What SQLite does NOT get (documented gap, not an oversight — same as
-- migration 009): no row-level security. SQLite has no RLS; tenant
-- isolation on the SQLite test store rests on the application-layer
-- tenant check in canAccessMatterAsync plus the request tenancy the
-- HTTP layer resolves on every request. Postgres is the system of
-- record and gets ENABLE + FORCE RLS in the PG twin of this migration.
--
-- Safe to re-run: IF NOT EXISTS throughout (the migrator skips applied
-- files by checksum, so it runs once).

ALTER TABLE actions ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE actions SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = actions.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = actions.matter_id);
ALTER TABLE action_revisions ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE action_revisions SET tenant_id = (SELECT a.tenant_id FROM actions a WHERE a.id = action_revisions.action_id) WHERE EXISTS (SELECT 1 FROM actions a WHERE a.id = action_revisions.action_id);
ALTER TABLE recommendations ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE recommendations SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = recommendations.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = recommendations.matter_id);
ALTER TABLE approvals ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE approvals SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = approvals.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = approvals.matter_id);
ALTER TABLE approval_revocations ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE approval_revocations SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = approval_revocations.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = approval_revocations.matter_id);
ALTER TABLE consents ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE consents SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = consents.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = consents.matter_id);
ALTER TABLE consent_revocations ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE consent_revocations SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = consent_revocations.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = consent_revocations.matter_id);
ALTER TABLE redaction_reviews ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE redaction_reviews SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = redaction_reviews.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = redaction_reviews.matter_id);
ALTER TABLE gate_evaluations ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE gate_evaluations SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = gate_evaluations.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = gate_evaluations.matter_id);
ALTER TABLE executions ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE executions SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = executions.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = executions.matter_id);
ALTER TABLE outbox ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE outbox SET tenant_id = (SELECT e.tenant_id FROM executions e WHERE e.id = outbox.execution_id) WHERE EXISTS (SELECT 1 FROM executions e WHERE e.id = outbox.execution_id);
ALTER TABLE export_receipts ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE export_receipts SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = export_receipts.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = export_receipts.matter_id);
ALTER TABLE scheduled_jobs ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE scheduled_jobs SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = scheduled_jobs.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = scheduled_jobs.matter_id);
ALTER TABLE replay_verifications ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE replay_verifications SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = replay_verifications.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = replay_verifications.matter_id);
ALTER TABLE ledger_records ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE ledger_records SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = ledger_records.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = ledger_records.matter_id);
ALTER TABLE manifests ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE manifests SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = manifests.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = manifests.matter_id);
ALTER TABLE matter_acl ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE matter_acl SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = matter_acl.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = matter_acl.matter_id);
ALTER TABLE legal_holds ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default';
UPDATE legal_holds SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = legal_holds.matter_id) WHERE EXISTS (SELECT 1 FROM matters m WHERE m.id = legal_holds.matter_id);
ALTER TABLE events ADD COLUMN tenant_id TEXT;
UPDATE events SET tenant_id = (SELECT m.tenant_id FROM matters m WHERE m.id = substr(events.scope, 8)) WHERE scope LIKE 'matter:%' AND EXISTS (SELECT 1 FROM matters m WHERE m.id = substr(events.scope, 8));

CREATE TABLE IF NOT EXISTS matter_data_keys (
  matter_id    TEXT PRIMARY KEY REFERENCES matters(id),
  tenant_id    TEXT NOT NULL REFERENCES tenants(id),
  wrapped_key  TEXT NOT NULL,
  kek_id       TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  destroyed_at TEXT,
  destroyed_by TEXT
);

CREATE TABLE IF NOT EXISTS matter_content_copies (
  sha256        TEXT NOT NULL,
  matter_id     TEXT NOT NULL REFERENCES matters(id),
  envelope_json TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (sha256, matter_id)
);
CREATE INDEX IF NOT EXISTS matter_content_copies_matter ON matter_content_copies (matter_id);

CREATE TABLE IF NOT EXISTS matter_purges (
  id             TEXT PRIMARY KEY,
  matter_id      TEXT NOT NULL REFERENCES matters(id),
  tenant_id      TEXT NOT NULL REFERENCES tenants(id),
  purged_by      TEXT,
  purged_at      TEXT NOT NULL,
  event_id       TEXT,
  event_hash     TEXT,
  log_leaf_index INTEGER,
  hashes_json    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS matter_purges_matter ON matter_purges (matter_id);

CREATE TABLE IF NOT EXISTS matter_purged_contents (
  matter_id TEXT NOT NULL REFERENCES matters(id),
  sha256    TEXT NOT NULL,
  purge_id  TEXT NOT NULL REFERENCES matter_purges(id),
  purged_at TEXT NOT NULL,
  PRIMARY KEY (matter_id, sha256)
);

-- Phase 2 transparency log (SQLite parity with migrations/pg/017):
-- the store-path writers (approvals, consents, ledger, manifests, and
-- the F13 purge) append here through appendRecordToLogStore; without
-- the table those appends skip silently on the SQLite store.
CREATE TABLE IF NOT EXISTS transparency_log_entries (
  leaf_index  INTEGER PRIMARY KEY,
  record_kind TEXT NOT NULL,
  record_id   TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  leaf_hash   TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (record_kind, record_id, record_hash)
);

CREATE TABLE IF NOT EXISTS transparency_checkpoints (
  id              TEXT PRIMARY KEY,
  tree_size       INTEGER NOT NULL,
  root_hash       TEXT NOT NULL,
  checkpoint_note TEXT NOT NULL,
  tsa_tokens_json TEXT NOT NULL DEFAULT '[]',
  created_at      TEXT NOT NULL
);
