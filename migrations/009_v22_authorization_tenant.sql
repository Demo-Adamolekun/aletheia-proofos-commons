-- Aletheia ProofOS v22 — authorization rows + tenant isolation (SQLite parity).
--
-- Mirrors migrations/pg/011_v22_authorization_tenant.sql in SQLite dialect:
-- tenants + seeded 'default' tenant, user_tenants, matters.tenant_id,
-- release_authorizations with the state CHECK, single-use CHECK, UNIQUE
-- evaluation_id / execution_id, and a transition-guard trigger enforcing
-- EXACTLY the edge table in src/server/proofspine/authorization.ts
-- (AUTHORIZATION_TRANSITIONS), forbidding binding-column changes and DELETE.
--
-- What SQLite does NOT get (documented gap, not an oversight):
-- * No row-level security: SQLite has no RLS. Tenant isolation on the
--   SQLite fallback rests on the gate's tenant check in decide()
--   (core/gate-decision.js CHECK 7) and the snapshot builders, exactly as
--   on Postgres when RLS is unavailable. The SQLite store is the dev/test
--   fallback; Postgres is the system of record.
-- * No REVOKE DELETE: SQLite has no per-role privileges. The trigger is
--   the enforcement for DELETE here.
--
-- Safe to re-run: IF NOT EXISTS / DROP TRIGGER IF EXISTS are used
-- throughout (the ADD COLUMN follows the existing migrations' convention;
-- the migrator skips applied files by checksum, so it runs once).

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO tenants (id, display_name, created_at)
VALUES ('default', 'Default tenant', '2026-01-01T00:00:00.000Z');

CREATE TABLE IF NOT EXISTS user_tenants (
  user_id TEXT NOT NULL REFERENCES users(id),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  granted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, tenant_id)
);

ALTER TABLE matters ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);

CREATE TABLE IF NOT EXISTS release_authorizations (
  id TEXT PRIMARY KEY,
  evaluation_id TEXT NOT NULL UNIQUE REFERENCES gate_evaluations(id),
  matter_id TEXT NOT NULL REFERENCES matters(id),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  action_id TEXT NOT NULL REFERENCES actions(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  operation TEXT NOT NULL CHECK (operation IN ('execute', 'dispatch')),
  resource_revision INTEGER NOT NULL,
  policy_id TEXT NOT NULL,
  policy_version INTEGER NOT NULL,
  policy_definition_hash TEXT NOT NULL,
  evidence_digest TEXT NOT NULL,
  action_digest TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN (
    'draft', 'evidence_pending', 'evaluation_pending', 'denied', 'authorized',
    'executing', 'executed', 'released', 'verified', 'failed', 'revoked'
  )),
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  execution_id TEXT UNIQUE,
  consumed_at TEXT,
  executions_used INTEGER NOT NULL DEFAULT 0 CHECK (executions_used BETWEEN 0 AND 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS release_authorizations_matter_idx ON release_authorizations (matter_id);
CREATE INDEX IF NOT EXISTS release_authorizations_action_idx ON release_authorizations (action_id);
CREATE INDEX IF NOT EXISTS release_authorizations_state_idx ON release_authorizations (state);

-- DELETE is forbidden: authorization history is append-only.
DROP TRIGGER IF EXISTS release_authorizations_no_delete;
CREATE TRIGGER release_authorizations_no_delete BEFORE DELETE ON release_authorizations
BEGIN SELECT RAISE(ABORT, 'release_authorizations are append-only: DELETE is forbidden'); END;

-- Binding columns are immutable once minted. Any UPDATE that touches one
-- aborts — including an UPDATE that also moves the state legally.
DROP TRIGGER IF EXISTS release_authorizations_binding_guard;
CREATE TRIGGER release_authorizations_binding_guard BEFORE UPDATE ON release_authorizations
WHEN NEW.id IS NOT OLD.id
  OR NEW.evaluation_id IS NOT OLD.evaluation_id
  OR NEW.matter_id IS NOT OLD.matter_id
  OR NEW.tenant_id IS NOT OLD.tenant_id
  OR NEW.action_id IS NOT OLD.action_id
  OR NEW.actor_id IS NOT OLD.actor_id
  OR NEW.operation IS NOT OLD.operation
  OR NEW.resource_revision IS NOT OLD.resource_revision
  OR NEW.policy_id IS NOT OLD.policy_id
  OR NEW.policy_version IS NOT OLD.policy_version
  OR NEW.policy_definition_hash IS NOT OLD.policy_definition_hash
  OR NEW.evidence_digest IS NOT OLD.evidence_digest
  OR NEW.action_digest IS NOT OLD.action_digest
  OR NEW.issued_at IS NOT OLD.issued_at
  OR NEW.expires_at IS NOT OLD.expires_at
  OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT, 'release_authorizations binding columns are immutable'); END;

-- State machine: exactly the edge table in authorization.ts. No edge from
-- any unauthorized state (draft, evidence_pending, evaluation_pending,
-- denied, failed, revoked) to executing / executed / released / verified.
DROP TRIGGER IF EXISTS release_authorizations_status_guard;
CREATE TRIGGER release_authorizations_status_guard BEFORE UPDATE OF state ON release_authorizations
WHEN NOT (
  (OLD.state = 'draft' AND NEW.state IN ('evidence_pending', 'denied', 'failed')) OR
  (OLD.state = 'evidence_pending' AND NEW.state IN ('evaluation_pending', 'denied', 'failed', 'revoked')) OR
  (OLD.state = 'evaluation_pending' AND NEW.state IN ('authorized', 'denied', 'failed', 'revoked')) OR
  (OLD.state = 'authorized' AND NEW.state IN ('executing', 'revoked', 'failed')) OR
  (OLD.state = 'executing' AND NEW.state IN ('executed', 'failed')) OR
  (OLD.state = 'executed' AND NEW.state IN ('released')) OR
  (OLD.state = 'released' AND NEW.state IN ('verified'))
)
BEGIN SELECT RAISE(ABORT, 'illegal authorization state transition'); END;
