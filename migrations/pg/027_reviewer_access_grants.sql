-- SPDX-License-Identifier: MPL-2.0
-- External Reviewer Access Grants (RFC-076): time-boxed, scope-limited
-- access grants for named outside reviewers, with receipted access.
-- Mirrors migrations/022_reviewer_access_grants.sql.
--
-- reviewer_access_grants binds a named reviewer account to an explicit
-- matter set and an artifact scope class, with a mandatory expiry. A grant
-- confers read access only; it can never satisfy an approval, consent, or
-- gate requirement. reviewer_access_receipts is the append-only record of
-- allowed accesses under a grant. reviewer_access_refusals records every
-- refused exercise of a grant in the Refused Action Record field shape
-- (RFC-080), pending that record type's unification.
--
-- Migration numbering: SQLite 022 / PG 027 — the next pair above every
-- claim in the migration claim map (main to 018/023, clause batches at
-- 019-020 / 024-025, RFC-075 programme at 021/026). The merge coordinator
-- re-verifies at merge time.
CREATE TABLE IF NOT EXISTS reviewer_access_grants (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  reviewer_user_id TEXT NOT NULL REFERENCES users(id),
  matter_scope   TEXT NOT NULL,
  artifact_scope TEXT NOT NULL,
  issued_by      TEXT NOT NULL REFERENCES users(id),
  issued_at      TEXT NOT NULL,
  expires_at     TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'active',
  revoked_by     TEXT,
  revoked_at     TEXT
);
CREATE INDEX IF NOT EXISTS reviewer_access_grants_tenant ON reviewer_access_grants(tenant_id, status);
CREATE TABLE IF NOT EXISTS reviewer_access_receipts (
  id              TEXT PRIMARY KEY,
  grant_id        TEXT NOT NULL,
  tenant_id       TEXT NOT NULL,
  artifact_ref    TEXT NOT NULL,
  scope_exercised TEXT NOT NULL,
  accessed_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS reviewer_access_receipts_grant ON reviewer_access_receipts(grant_id, accessed_at);
CREATE TABLE IF NOT EXISTS reviewer_access_refusals (
  id              TEXT PRIMARY KEY,
  grant_id        TEXT NOT NULL,
  tenant_id       TEXT NOT NULL,
  actor_ref       TEXT NOT NULL,
  actor_class     TEXT NOT NULL,
  attempted_action TEXT NOT NULL,
  refusing_policy TEXT NOT NULL,
  reasons         TEXT NOT NULL,
  occurred_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS reviewer_access_refusals_grant ON reviewer_access_refusals(grant_id, occurred_at);
