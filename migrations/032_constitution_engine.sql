-- SPDX-License-Identifier: MPL-2.0
-- Constitution Engine (directive Step 4) — server persistence for the
-- recursive policy evaluator in src/server/domain/constitution-engine.ts
-- and its store, constitution-engine-store.ts. Four append-only tables:
--
--   policy_documents   — one row per ratified policy document version,
--                        materialized from the constitution chain (the
--                        row's id IS the ConstitutionVersion id — the
--                        adoption reference for the document version).
--   policy_exceptions  — one sealed row per exception record.
--   policy_delegations — one sealed row per delegation record.
--   policy_evaluations — one sealed row per evaluation record.
--
-- Every row carries its record as canonical JSON plus its SHA-256;
-- reads verify the hash before use and fail closed. Immutability is
-- enforced here: no UPDATE or DELETE on any of the four tables.
--
-- Migration numbering: SQLite 032 / PG 039 — the numbers the build
-- spec reserved (032/039 were left free when Governed Execution took
-- SQLite 031 / PG 038 and the financial workflow took 034 / 041),
-- re-verified free on main at build time.
CREATE TABLE IF NOT EXISTS policy_documents (
  id                    TEXT PRIMARY KEY,
  tenant_id             TEXT NOT NULL,
  policy_id             TEXT NOT NULL,
  version               INTEGER NOT NULL,
  constitution_version_id TEXT NOT NULL,
  record_json           TEXT NOT NULL,
  record_hash           TEXT NOT NULL,
  created_at            TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_documents_tenant ON policy_documents(tenant_id, policy_id, version);
CREATE TRIGGER policy_documents_no_update BEFORE UPDATE ON policy_documents BEGIN SELECT RAISE(ABORT, 'policy documents are append-only'); END;
CREATE TRIGGER policy_documents_no_delete BEFORE DELETE ON policy_documents BEGIN SELECT RAISE(ABORT, 'policy documents are append-only'); END;

CREATE TABLE IF NOT EXISTS policy_exceptions (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_exceptions_tenant ON policy_exceptions(tenant_id, policy_id, created_at);
CREATE TRIGGER policy_exceptions_no_update BEFORE UPDATE ON policy_exceptions BEGIN SELECT RAISE(ABORT, 'policy exceptions are append-only'); END;
CREATE TRIGGER policy_exceptions_no_delete BEFORE DELETE ON policy_exceptions BEGIN SELECT RAISE(ABORT, 'policy exceptions are append-only'); END;

CREATE TABLE IF NOT EXISTS policy_delegations (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_delegations_tenant ON policy_delegations(tenant_id, created_at);
CREATE TRIGGER policy_delegations_no_update BEFORE UPDATE ON policy_delegations BEGIN SELECT RAISE(ABORT, 'policy delegations are append-only'); END;
CREATE TRIGGER policy_delegations_no_delete BEFORE DELETE ON policy_delegations BEGIN SELECT RAISE(ABORT, 'policy delegations are append-only'); END;

CREATE TABLE IF NOT EXISTS policy_evaluations (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  outcome     TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_evaluations_tenant ON policy_evaluations(tenant_id, policy_id, created_at);
CREATE TRIGGER policy_evaluations_no_update BEFORE UPDATE ON policy_evaluations BEGIN SELECT RAISE(ABORT, 'policy evaluations are append-only'); END;
CREATE TRIGGER policy_evaluations_no_delete BEFORE DELETE ON policy_evaluations BEGIN SELECT RAISE(ABORT, 'policy evaluations are append-only'); END;
