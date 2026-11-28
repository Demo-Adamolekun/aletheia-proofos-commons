-- Aletheia ProofOS v22 — authorization rows + tenant isolation (invariant A/D/H).
--
-- * tenants: the tenant registry. One row is seeded ('default'); every
--   matter belongs to exactly one tenant, and every user belongs to zero or
--   more tenants through user_tenants. Pre-011 databases have no tenant
--   concept at all, so existing rows default to 'default' — the gate's
--   tenant check (core/gate-decision.js CHECK 7) and the snapshot builders
--   treat a missing tenant the same way.
-- * matters.tenant_id: the matter's tenant (default 'default').
-- * release_authorizations: one persisted row per gate evaluation, minted
--   in the SAME SERIALIZABLE transaction as the signed evaluation (see
--   src/server/proofspine/execution-pg.ts). A PERMIT mints an `authorized`
--   row consumed (authorized -> executing -> executed) in that transaction
--   alongside the execution; a DENY persists a terminal `denied` row and
--   no execution. evaluation_id is UNIQUE (one evaluation mints at most
--   one authorization) and execution_id is UNIQUE (one authorization is
--   consumed by at most one execution). executions_used is 0..1: the row
--   is single-use by construction.
-- * Transition guard: the trigger enforces EXACTLY the edge table in
--   src/server/proofspine/authorization.ts (AUTHORIZATION_TRANSITIONS),
--   forbids any change to the binding columns, and forbids DELETE. The
--   app-level check (transitionAuthorizationRowPg) and this trigger agree;
--   either one refusing is a fail-closed refusal.
-- * Row-level security (defence-in-depth): RLS is enabled on matters,
--   actions and release_authorizations. The app role (aletheia_app) sees
--   only rows of the tenant named by the session setting
--   'aletheia.tenant_id' (set per transaction by the snapshot builders);
--   when the setting is unset it sees only the 'default' tenant. The
--   migrator and auditor roles get permissive policies so migrations and
--   independent verification keep working. Every policy block is guarded
--   by a pg_roles existence check so this migration also applies on test
--   databases where the app roles do not exist (there the tables are
--   still created and the trigger still guards; RLS policies are simply
--   skipped). The gate's tenant check in decide() remains the enforcement
--   that must hold even where RLS is not enabled.
-- * REVOKE DELETE on release_authorizations from the app role (guarded the
--   same way) mirrors migrations/pg/008: the trigger is the primary
--   enforcement; the revoke makes the denial happen at the privilege
--   check instead.
--
-- Safe to re-run: IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF
-- EXISTS are used throughout.

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO tenants (id, display_name, created_at)
VALUES ('default', 'Default tenant', '2026-01-01T00:00:00.000Z')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_tenants (
  user_id TEXT NOT NULL REFERENCES users(id),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  granted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, tenant_id)
);

ALTER TABLE matters ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);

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

-- Transition guard: same edge table as authorization.ts. No edge from any
-- unauthorized state (draft, evidence_pending, evaluation_pending, denied,
-- failed, revoked) to executing / executed / released / verified.
CREATE OR REPLACE FUNCTION release_authorizations_transition_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'release_authorizations are append-only: DELETE is forbidden';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.evaluation_id IS DISTINCT FROM OLD.evaluation_id
      OR NEW.matter_id IS DISTINCT FROM OLD.matter_id
      OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
      OR NEW.action_id IS DISTINCT FROM OLD.action_id
      OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
      OR NEW.operation IS DISTINCT FROM OLD.operation
      OR NEW.resource_revision IS DISTINCT FROM OLD.resource_revision
      OR NEW.policy_id IS DISTINCT FROM OLD.policy_id
      OR NEW.policy_version IS DISTINCT FROM OLD.policy_version
      OR NEW.policy_definition_hash IS DISTINCT FROM OLD.policy_definition_hash
      OR NEW.evidence_digest IS DISTINCT FROM OLD.evidence_digest
      OR NEW.action_digest IS DISTINCT FROM OLD.action_digest
      OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
      OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'release_authorizations binding columns are immutable';
    END IF;
    IF NOT (
      (OLD.state = 'draft' AND NEW.state IN ('evidence_pending', 'denied', 'failed')) OR
      (OLD.state = 'evidence_pending' AND NEW.state IN ('evaluation_pending', 'denied', 'failed', 'revoked')) OR
      (OLD.state = 'evaluation_pending' AND NEW.state IN ('authorized', 'denied', 'failed', 'revoked')) OR
      (OLD.state = 'authorized' AND NEW.state IN ('executing', 'revoked', 'failed')) OR
      (OLD.state = 'executing' AND NEW.state IN ('executed', 'failed')) OR
      (OLD.state = 'executed' AND NEW.state IN ('released')) OR
      (OLD.state = 'released' AND NEW.state IN ('verified'))
    ) THEN
      RAISE EXCEPTION 'illegal authorization state transition % -> %', OLD.state, NEW.state;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS release_authorizations_guard ON release_authorizations;
CREATE TRIGGER release_authorizations_guard
  BEFORE UPDATE OR DELETE ON release_authorizations
  FOR EACH ROW EXECUTE FUNCTION release_authorizations_transition_guard();

-- Row-level security (defence-in-depth; see header). Unset context sees
-- only the 'default' tenant. Policies are created only for roles that
-- exist, so test databases without the app roles still migrate.
ALTER TABLE matters ENABLE ROW LEVEL SECURITY;
ALTER TABLE actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE release_authorizations ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'DROP POLICY IF EXISTS matters_tenant_isolation ON matters';
    EXECUTE $pol$
      CREATE POLICY matters_tenant_isolation ON matters FOR ALL TO aletheia_app
        USING (tenant_id = COALESCE(current_setting('aletheia.tenant_id', true), 'default'))
        WITH CHECK (tenant_id = COALESCE(current_setting('aletheia.tenant_id', true), 'default'))
    $pol$;
    EXECUTE 'DROP POLICY IF EXISTS actions_tenant_isolation ON actions';
    EXECUTE $pol$
      CREATE POLICY actions_tenant_isolation ON actions FOR ALL TO aletheia_app
        USING (EXISTS (SELECT 1 FROM matters m WHERE m.id = actions.matter_id
                       AND m.tenant_id = COALESCE(current_setting('aletheia.tenant_id', true), 'default')))
        WITH CHECK (EXISTS (SELECT 1 FROM matters m WHERE m.id = actions.matter_id
                            AND m.tenant_id = COALESCE(current_setting('aletheia.tenant_id', true), 'default')))
    $pol$;
    EXECUTE 'DROP POLICY IF EXISTS release_authorizations_tenant_isolation ON release_authorizations';
    EXECUTE $pol$
      CREATE POLICY release_authorizations_tenant_isolation ON release_authorizations FOR ALL TO aletheia_app
        USING (tenant_id = COALESCE(current_setting('aletheia.tenant_id', true), 'default'))
        WITH CHECK (tenant_id = COALESCE(current_setting('aletheia.tenant_id', true), 'default'))
    $pol$;
    EXECUTE 'REVOKE DELETE ON TABLE release_authorizations FROM aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'DROP POLICY IF EXISTS matters_migrator_full ON matters';
    EXECUTE 'CREATE POLICY matters_migrator_full ON matters FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)';
    EXECUTE 'DROP POLICY IF EXISTS actions_migrator_full ON actions';
    EXECUTE 'CREATE POLICY actions_migrator_full ON actions FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)';
    EXECUTE 'DROP POLICY IF EXISTS release_authorizations_migrator_full ON release_authorizations';
    EXECUTE 'CREATE POLICY release_authorizations_migrator_full ON release_authorizations FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'DROP POLICY IF EXISTS matters_auditor_read ON matters';
    EXECUTE 'CREATE POLICY matters_auditor_read ON matters FOR SELECT TO aletheia_auditor USING (true)';
    EXECUTE 'DROP POLICY IF EXISTS actions_auditor_read ON actions';
    EXECUTE 'CREATE POLICY actions_auditor_read ON actions FOR SELECT TO aletheia_auditor USING (true)';
    EXECUTE 'DROP POLICY IF EXISTS release_authorizations_auditor_read ON release_authorizations';
    EXECUTE 'CREATE POLICY release_authorizations_auditor_read ON release_authorizations FOR SELECT TO aletheia_auditor USING (true)';
  END IF;
END $$;
