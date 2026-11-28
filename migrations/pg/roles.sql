-- Aletheia ProofOS v19 — PostgreSQL roles (V18-OPS-001).
--
-- Apply as a database superuser (or a role with CREATEROLE), BEFORE the
-- application migrations, and NEVER from the application process:
--   psql "$ALETHEIA_POSTGRES_SUPER_URL" -v ON_ERROR_STOP=1 \
--     -v app_password='...' -v migrator_password='...' \
--     -f migrations/pg/000_roles.sql
--
-- Three separate roles, least privilege:
--   * aletheia_app       — the web/worker processes. CRUD on application
--     tables only; no DDL, no direct access to schema_migrations writes
--     beyond what migrations grant, no BYPASSRLS, no superuser.
--   * aletheia_migrator  — applies migrations/pg/*.sql only. Owns the schema
--     objects it creates. Used by scripts/postgres-check.mjs and deploys.
--   * aletheia_auditor   — read-only. SELECT on all application tables for
--     independent verification (hash chains, exports). Cannot write anything.
--
-- Passwords come from the psql variables above (or the environment of the
-- operator running psql); they are never committed here. In production use
-- a secret store and rotate them. The application connects as aletheia_app
-- (ALETHEIA_POSTGRES_URL) and the migrator as aletheia_migrator.
--
-- NOTE: the GRANTs below assume the tables already exist (they are applied
-- after migrations). Run this file in two passes if bootstrapping from
-- empty: first the CREATE ROLE statements, then migrations as migrator,
-- then the GRANT block again. scripts/postgres-check.mjs does exactly that
-- when ALETHEIA_PG_BOOTSTRAP=1.

-- Bridge psql variables into server settings (custom GUCs need a dot).
-- SECURITY: the set_config results MUST NOT be printed — a plain SELECT
-- echoes the password value into psql output (and any log capturing it;
-- this leaked once before and forced a rotation). `\g /dev/null` sends
-- each result to /dev/null instead of stdout. Do NOT "simplify" these
-- lines back to bare SELECTs. (A DO block cannot read :'var' directly:
-- psql does not interpolate variables inside dollar-quoted bodies.)
SELECT set_config('aletheia.app_password', :'app_password', false) \g /dev/null
SELECT set_config('aletheia.migrator_password', :'migrator_password', false) \g /dev/null

DO $$
DECLARE
  app_pw text := current_setting('aletheia.app_password', true);
  mig_pw text := current_setting('aletheia.migrator_password', true);
BEGIN
  IF app_pw IS NULL OR app_pw = '' OR mig_pw IS NULL OR mig_pw = '' THEN
    RAISE EXCEPTION 'pass -v app_password and -v migrator_password to psql; passwords are never stored in this file';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'CREATE ROLE aletheia_app LOGIN PASSWORD ' || quote_literal(app_pw);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'CREATE ROLE aletheia_migrator LOGIN PASSWORD ' || quote_literal(mig_pw);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'CREATE ROLE aletheia_auditor LOGIN';
  END IF;
END $$;

-- The migrator OWNS the schema; the app only uses it.
-- (Run as the database owner / superuser.)
-- PostgreSQL 15+ creates schema public owned by the database owner
-- (pg_database_owner), NOT by any role this file creates, and the
-- GRANT USAGE, CREATE below is not ownership: DROP SCHEMA public —
-- the hermetic reset the test harness (tests/helpers/harness.ts,
-- startTestEnv) and the e2e server (tests/e2e/e2e-server.mjs) run as
-- aletheia_migrator — fails with 42501 "must be owner of schema
-- public" without this transfer. CI integration runs #12/#14/#16
-- failed exactly this way (125 of 279 tests). Transferring ownership
-- does not widen the app role (unchanged: USAGE only) and does not
-- touch the 008 hardening revokes; the migrator already owns every
-- table the migrations create and is the trusted DDL role. Idempotent
-- and order-safe: re-running this file (pass 2, after migrations)
-- sets the same owner again.
ALTER SCHEMA public OWNER TO aletheia_migrator;
-- CREATE SCHEMA needs CREATE on the database itself (the database
-- owner holds it by default): ownership alone is NOT enough — the
-- CREATE half of the reset then fails with 42501 "permission denied
-- for database" (verified locally 2026-11-28: DROP succeeded, CREATE
-- failed, and the multi-statement reset rolled back). The grant
-- targets only the database this file is applied to
-- (current_database()); it lets the migrator create schemas in a
-- database whose tables it already fully controls, and nothing else.
-- Idempotent; re-running is a no-op.
DO $$
BEGIN
  EXECUTE format('GRANT CREATE ON DATABASE %I TO aletheia_migrator', current_database());
END $$;
GRANT USAGE, CREATE ON SCHEMA public TO aletheia_migrator;
GRANT USAGE ON SCHEMA public TO aletheia_app;
GRANT USAGE ON SCHEMA public TO aletheia_auditor;

-- Applied after migrations exist. Safe to re-run: grants are idempotent.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO aletheia_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO aletheia_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO aletheia_auditor;
-- The app must never rewrite migration history; the triggers in 001 enforce
-- append-only regardless of role. Revoking DELETE on evidence tables is
-- defence in depth for the app role and is applied by
-- deploy/postgres-harden.sql in production (not here, so that tests can
-- reset their own database). The schema_migrations grant runs only once
-- migrations have created the table; re-run this file after migrating.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schema_migrations') THEN
    EXECUTE 'REVOKE ALL ON TABLE schema_migrations FROM aletheia_app';
    EXECUTE 'GRANT SELECT ON TABLE schema_migrations TO aletheia_app';
  END IF;
END $$;

-- v21 (008_v21_app_role_hardening.sql): the broad GRANT above would
-- otherwise re-open the append-only evidence tables every time this file
-- is re-run (it must be re-run after migrations, when the tables exist).
-- Re-assert the revoke here so roles.sql is order-safe: applying it
-- before OR after migration 008 leaves the same privileges. The
-- forbid_change() triggers in 001 remain the primary enforcement; this
-- revoke makes the denial happen at the privilege check (42501) instead.
-- Lifecycle tables the app must UPDATE (executions, outbox, actions,
-- matters, users, sessions, scheduled_jobs, ...) are NOT in this list.
-- Conditional: this file also runs before any migration, when the tables
-- do not exist yet.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'events', 'event_attestations', 'contents', 'recommendations',
    'action_revisions', 'policy_versions', 'policy_activations',
    'approvals', 'approval_revocations', 'consents', 'consent_revocations',
    'redaction_reviews', 'gate_evaluations', 'export_receipts',
    'replay_verifications', 'ledger_records', 'manifests'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      EXECUTE format('REVOKE UPDATE, DELETE ON TABLE %I FROM aletheia_app', t);
    END IF;
  END LOOP;
END $$;
