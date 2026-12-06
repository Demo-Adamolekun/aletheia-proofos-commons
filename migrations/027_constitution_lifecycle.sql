-- SPDX-License-Identifier: MPL-2.0
-- Constitution Amendment Lifecycle (RFC-028) — server persistence for the
-- domain ledger in src/server/domain/constitution.ts. The ledger's record
-- types become sealed rows:
--
--   constitution_proposals    — one append-only sealed snapshot per
--                               proposal state (each lifecycle transition
--                               appends the next seq); reads take the
--                               highest seq per proposal.
--   constitution_versions     — one row per ConstitutionVersion, written
--                               exactly once at canonization with the
--                               record AS RATIFIED (effectiveTo null,
--                               rolledBack null) plus the ledger's sealed
--                               copy. Immutable: no UPDATE or DELETE.
--   constitution_version_events — the only post-canonization changes a
--                               version can undergo, as append-only event
--                               rows: superseded (a later version took
--                               effect) and rolled_back (the rollback
--                               marker). Hydration reapplies them in
--                               event_seq order.
--   constitution_ratifications — one append-only row per Human
--                               Ratification Event (ratify or reject).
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
CREATE TRIGGER constitution_proposals_no_update BEFORE UPDATE ON constitution_proposals BEGIN SELECT RAISE(ABORT, 'constitution proposal snapshots are append-only'); END;
CREATE TRIGGER constitution_proposals_no_delete BEFORE DELETE ON constitution_proposals BEGIN SELECT RAISE(ABORT, 'constitution proposal snapshots are append-only'); END;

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
CREATE TRIGGER constitution_versions_no_update BEFORE UPDATE ON constitution_versions BEGIN SELECT RAISE(ABORT, 'constitution versions are immutable as ratified'); END;
CREATE TRIGGER constitution_versions_no_delete BEFORE DELETE ON constitution_versions BEGIN SELECT RAISE(ABORT, 'constitution versions are immutable as ratified'); END;

CREATE TABLE IF NOT EXISTS constitution_version_events (
  event_seq   INTEGER PRIMARY KEY AUTOINCREMENT,
  id          TEXT NOT NULL,
  version_id  TEXT NOT NULL,
  tenant_id   TEXT NOT NULL,
  kind        TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS constitution_version_events_tenant ON constitution_version_events(tenant_id, event_seq);
CREATE TRIGGER constitution_version_events_no_update BEFORE UPDATE ON constitution_version_events BEGIN SELECT RAISE(ABORT, 'constitution version events are append-only'); END;
CREATE TRIGGER constitution_version_events_no_delete BEFORE DELETE ON constitution_version_events BEGIN SELECT RAISE(ABORT, 'constitution version events are append-only'); END;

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
CREATE TRIGGER constitution_ratifications_no_update BEFORE UPDATE ON constitution_ratifications BEGIN SELECT RAISE(ABORT, 'constitution ratification events are append-only'); END;
CREATE TRIGGER constitution_ratifications_no_delete BEFORE DELETE ON constitution_ratifications BEGIN SELECT RAISE(ABORT, 'constitution ratification events are append-only'); END;
