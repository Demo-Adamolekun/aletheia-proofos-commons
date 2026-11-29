-- Aletheia ProofOS v22 — tenant RLS: treat an empty tenant context as unset.
--
-- Root cause (verified locally 2026-11-28, Postgres 16.15): the snapshot
-- builders set the RLS tenant context with
--   SELECT set_config('aletheia.tenant_id', $1, true)
-- (migration 011, defence-in-depth; the third argument is is_local, so
-- the setting is transaction-scoped). When the setting had NO prior
-- session value, PostgreSQL restores it on COMMIT not to "unset" but to
-- the empty string '' — verified in psql and through node-postgres:
--   current_setting('aletheia.tenant_id', true) IS NULL  -> true before
--   set_config('...', 'default', true); COMMIT
--   current_setting('aletheia.tenant_id', true) = ''      -> true after
-- The empty string then PERSISTS on that pooled connection, and the 011
-- policies use COALESCE(current_setting(...), 'default'): COALESCE('',
-- 'default') is '' (empty is not NULL), so the app role could no longer
-- see any default-tenant row on that connection. Any later gate
-- transaction on the same pooled connection that read matters/actions/
-- release_authorizations BEFORE setting the tenant locally failed:
-- executeProtectedActionPg's lock query
--   SELECT id FROM actions WHERE id = $1 FOR UPDATE
-- runs before buildSnapshotPg sets the context, so it returned no row
-- and the execute 404'd ("Action not found.") even though the row
-- exists; the dispatch recheck's snapshot read the same way, so a
-- claimed outbox message was never processed and stayed 'claimed'
-- behind its 120s lease. Which pooled connection a request lands on is
-- a race, so the failure was intermittent (late execute 404 in 3 of 5
-- local smoke runs; delivery stuck in the other 2).
--
-- Fix: treat '' exactly like unset in all three 011 policies, in USING
-- and WITH CHECK alike:
--   COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default')
-- This preserves the documented 011 intent ("when the setting is unset
-- it sees only the 'default' tenant") — '' can only arise from the
-- SET LOCAL restore artifact above (or an explicit empty set, which
-- names no tenant) — and it fixes every reader, including the lock
-- query that runs before any tenant context is set. It does not weaken
-- tenant isolation: a non-empty, non-default tenant still sees only
-- its own rows, and the gate's tenant check in decide() remains the
-- enforcement that must hold even where RLS is not enabled.
--
-- 011 itself is NOT edited: it is already applied (checksum-recorded),
-- so this is a new migration that drops and recreates the same three
-- policies. Safe to re-run: DROP POLICY IF EXISTS is used throughout,
-- and the policy blocks stay guarded by the pg_roles existence checks
-- so the migration also applies on test databases without the app roles.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'DROP POLICY IF EXISTS matters_tenant_isolation ON matters';
    EXECUTE $pol$
      CREATE POLICY matters_tenant_isolation ON matters FOR ALL TO aletheia_app
        USING (tenant_id = COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default'))
        WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default'))
    $pol$;
    EXECUTE 'DROP POLICY IF EXISTS actions_tenant_isolation ON actions';
    EXECUTE $pol$
      CREATE POLICY actions_tenant_isolation ON actions FOR ALL TO aletheia_app
        USING (EXISTS (SELECT 1 FROM matters m WHERE m.id = actions.matter_id
                       AND m.tenant_id = COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default')))
        WITH CHECK (EXISTS (SELECT 1 FROM matters m WHERE m.id = actions.matter_id
                            AND m.tenant_id = COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default')))
    $pol$;
    EXECUTE 'DROP POLICY IF EXISTS release_authorizations_tenant_isolation ON release_authorizations';
    EXECUTE $pol$
      CREATE POLICY release_authorizations_tenant_isolation ON release_authorizations FOR ALL TO aletheia_app
        USING (tenant_id = COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default'))
        WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default'))
    $pol$;
  END IF;
END $$;
