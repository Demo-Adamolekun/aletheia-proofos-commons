-- SPDX-License-Identifier: MPL-2.0
-- Policy as Code PC1 (backlog item 56) — policy authoring, the
-- static conflict checks, and the conflict queue, in
-- src/server/domain/policy-authoring.ts and
-- policy-authoring-store.ts. Three tables:
--
--   policy_drafts                — authoring working copies: a
--                                  draft policy document version
--                                  (aletheia.policy-document/v1)
--                                  plus its §01 authoring metadata
--                                  and the findings of its latest
--                                  static check run. Mutable while
--                                  the draft is a draft (authoring
--                                  is editing); every row carries
--                                  its record as canonical JSON
--                                  plus its SHA-256, verified on
--                                  every read. A draft has no
--                                  effect: effect comes only when
--                                  the draft is proposed into the
--                                  RFC-028 lifecycle and ratified,
--                                  after which the Constitution
--                                  Engine's policy_documents
--                                  materialization is the record.
--   policy_conflict_queue        — one append-only sealed row per
--                                  conflict finding, keyed by draft
--                                  and fingerprint. Immutability is
--                                  enforced here: no UPDATE or
--                                  DELETE.
--   policy_conflict_dispositions — append-only sealed dispositions
--                                  (an authorized human's recorded
--                                  acceptance, with rationale).
--                                  Immutability enforced likewise.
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
CREATE TRIGGER policy_conflict_queue_no_update BEFORE UPDATE ON policy_conflict_queue BEGIN SELECT RAISE(ABORT, 'policy conflict queue entries are append-only'); END;
CREATE TRIGGER policy_conflict_queue_no_delete BEFORE DELETE ON policy_conflict_queue BEGIN SELECT RAISE(ABORT, 'policy conflict queue entries are append-only'); END;

CREATE TABLE IF NOT EXISTS policy_conflict_dispositions (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  queue_entry_id TEXT NOT NULL,
  record_json    TEXT NOT NULL,
  record_hash    TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_conflict_dispositions_tenant ON policy_conflict_dispositions(tenant_id, queue_entry_id, created_at);
CREATE TRIGGER policy_conflict_dispositions_no_update BEFORE UPDATE ON policy_conflict_dispositions BEGIN SELECT RAISE(ABORT, 'policy conflict dispositions are append-only'); END;
CREATE TRIGGER policy_conflict_dispositions_no_delete BEFORE DELETE ON policy_conflict_dispositions BEGIN SELECT RAISE(ABORT, 'policy conflict dispositions are append-only'); END;
