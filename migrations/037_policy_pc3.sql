-- SPDX-License-Identifier: MPL-2.0
-- Policy as Code PC3 (seven-state face) — server persistence for the
-- presentation layer's records in src/server/domain/policy-pc3-store.ts.
-- Three append-only tables:
--
--   policy_simulation_reports    — one sealed row per simulation
--                                  report (a draft policy document
--                                  evaluated against synthetic
--                                  scenarios; the draft never takes
--                                  effect by being simulated).
--   policy_translation_proposals — one sealed row per translation
--                                  proposal (provisions + proposed
--                                  draft + coverage + ambiguities).
--   policy_translation_validations — one sealed row per recorded
--                                  human validation of a proposal.
--
-- Every row carries its record as canonical JSON plus its SHA-256;
-- reads verify the hash before use and fail closed. Immutability is
-- enforced here: no UPDATE or DELETE on any of the three tables.
--
-- Migration numbering: SQLite 037 / PG 044 — built as 036 / 043
-- (the next free numbers at build time; latest on main then:
-- SQLite 035 / PG 042) and renumbered at landing, because PC1
-- (PR #286) took SQLite 036 / PG 043 first.
CREATE TABLE IF NOT EXISTS policy_simulation_reports (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_simulation_reports_tenant ON policy_simulation_reports(tenant_id, policy_id, created_at);
CREATE TRIGGER policy_simulation_reports_no_update BEFORE UPDATE ON policy_simulation_reports BEGIN SELECT RAISE(ABORT, 'policy simulation reports are append-only'); END;
CREATE TRIGGER policy_simulation_reports_no_delete BEFORE DELETE ON policy_simulation_reports BEGIN SELECT RAISE(ABORT, 'policy simulation reports are append-only'); END;

CREATE TABLE IF NOT EXISTS policy_translation_proposals (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_translation_proposals_tenant ON policy_translation_proposals(tenant_id, policy_id, created_at);
CREATE TRIGGER policy_translation_proposals_no_update BEFORE UPDATE ON policy_translation_proposals BEGIN SELECT RAISE(ABORT, 'policy translation proposals are append-only'); END;
CREATE TRIGGER policy_translation_proposals_no_delete BEFORE DELETE ON policy_translation_proposals BEGIN SELECT RAISE(ABORT, 'policy translation proposals are append-only'); END;

CREATE TABLE IF NOT EXISTS policy_translation_validations (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_translation_validations_tenant ON policy_translation_validations(tenant_id, proposal_id, created_at);
CREATE TRIGGER policy_translation_validations_no_update BEFORE UPDATE ON policy_translation_validations BEGIN SELECT RAISE(ABORT, 'policy translation validations are append-only'); END;
CREATE TRIGGER policy_translation_validations_no_delete BEFORE DELETE ON policy_translation_validations BEGIN SELECT RAISE(ABORT, 'policy translation validations are append-only'); END;
