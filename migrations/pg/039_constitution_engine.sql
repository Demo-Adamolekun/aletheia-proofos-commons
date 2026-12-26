-- SPDX-License-Identifier: MPL-2.0
-- Constitution Engine (directive Step 4) — server persistence for the
-- recursive policy evaluator. Mirrors migrations/032_constitution_engine.sql:
-- four append-only tables (policy_documents, policy_exceptions,
-- policy_delegations, policy_evaluations) holding sealed records whose
-- hashes are verified on every read. Immutability is enforced by the
-- forbid_change() function defined in pg migration 001.
--
-- Migration numbering: SQLite 032 / PG 039 — the numbers the build
-- spec reserved, re-verified free on main at build time.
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
CREATE TRIGGER policy_documents_no_change BEFORE UPDATE OR DELETE ON policy_documents FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS policy_exceptions (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  policy_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_exceptions_tenant ON policy_exceptions(tenant_id, policy_id, created_at);
CREATE TRIGGER policy_exceptions_no_change BEFORE UPDATE OR DELETE ON policy_exceptions FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE IF NOT EXISTS policy_delegations (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS policy_delegations_tenant ON policy_delegations(tenant_id, created_at);
CREATE TRIGGER policy_delegations_no_change BEFORE UPDATE OR DELETE ON policy_delegations FOR EACH ROW EXECUTE FUNCTION forbid_change();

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
CREATE TRIGGER policy_evaluations_no_change BEFORE UPDATE OR DELETE ON policy_evaluations FOR EACH ROW EXECUTE FUNCTION forbid_change();
