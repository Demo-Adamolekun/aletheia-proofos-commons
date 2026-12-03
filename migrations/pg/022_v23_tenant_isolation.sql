-- SPDX-License-Identifier: MPL-2.0
-- Aletheia ProofOS v23 Phase 6 (F13) — tenant isolation made real.
--
-- Before this migration, RLS covered exactly 3 of 47 tables (matters,
-- actions, release_authorizations; migrations 011/012) and every policy
-- fell back to the 'default' tenant when the session context was unset:
--   tenant_id = NULLIF(current_setting('aletheia.tenant_id', true), '')
-- An unset context therefore still SAW the default tenant's data.
--
-- This migration (011/012 themselves are immutable — already applied
-- and checksum-recorded):
--   1. Adds tenant_id to every tenant-scoped table that lacked it,
--      backfilled from the owning matter (or execution) so existing
--      rows keep the tenant they already belong to.
--   2. Replaces the fallback in the app role's policies with
--        tenant_id = NULLIF(current_setting('aletheia.tenant_id', true), '')
--      NULLIF maps both an unset setting (NULL) and the empty-string
--      SET LOCAL restore artifact (see migration 012) to NULL, and
--      `tenant_id = NULL` is never true — SO AN UNSET CONTEXT NOW SEES
--      NOTHING. That is the stated change to the 012 fallback behaviour
--      for the app role: 'default' is no longer implied by silence; a
--      caller must positively set the context (the gate/dispatcher
--      probing in snapshot-pg.ts already does; the request tenancy the
--      HTTP layer resolves on every request is enforced at the
--      application layer by canAccessMatterAsync, ADR 046).
--   3. ENABLEs and FORCEs row-level security on every tenant-scoped
--      table. FORCE means the policies bind the table owner too; the
--      migrator keeps a permissive policy (it is the DDL/purge role)
--      and the auditor keeps read-all (independent verification must
--      be able to see across tenants — it cannot write).
--   4. contents / content_envelopes carry no tenant column (they are
--      hash-addressed and a body can be referenced by more than one
--      matter); their app-role policy keys off the referencing
--      action's matter tenant, the same EXISTS pattern migration 011
--      used for actions.
--
-- Tables deliberately NOT tenant-scoped (global by design; listed with
-- justification in ADR 046): tenants (the registry itself), users,
-- user_roles, sessions, user_tenants, oidc_accounts, oidc_states,
-- user_totp, webauthn_credentials, webauthn_challenges,
-- password_reset_tokens, enrolment_tokens, pending_changes (the
-- identity / enrolment / administration plane — authentication must
-- work before any tenant context exists, and a user may belong to
-- several tenants); policies, policy_versions, policy_activations
-- (institution-wide policy plane, referenced across tenants);
-- retention_policies (single global config row); rate_limit_counters,
-- security_log, mail_log, idempotency_records (operational
-- infrastructure, no matter content); events, event_attestations
-- (the hash-chained audit log — one chain per scope, system scope
-- included; tenant binding is carried in the signed payloads and in
-- the events.tenant_id audit column added below); transparency
-- log/checkpoint tables (a cross-tenant Merkle log is the point);
-- outbox, scheduled_jobs (work queues: a worker must be able to
-- DISCOVER pending work across tenants before any tenant is known —
-- every downstream read/write re-derives and sets the tenant context
-- from the execution's matter, dispatcher-pg.ts; both still gain a
-- tenant_id column for traceability).
--
-- Safe to re-run: ADD COLUMN IF NOT EXISTS / DROP POLICY IF EXISTS /
-- CREATE TABLE IF NOT EXISTS throughout, and every policy block is
-- guarded by a pg_roles existence check so test databases without the
-- app roles still migrate (there RLS is enabled but policies are
-- skipped, as in migration 011).

-- 1. tenant_id where missing -------------------------------------------------
ALTER TABLE actions ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE actions a SET tenant_id = m.tenant_id FROM matters m WHERE m.id = a.matter_id AND a.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE action_revisions ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE action_revisions r SET tenant_id = a.tenant_id FROM actions a WHERE a.id = r.action_id AND r.tenant_id = 'default' AND a.tenant_id <> 'default';
ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE recommendations r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE approvals r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE approval_revocations ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE approval_revocations r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE consents ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE consents r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE consent_revocations ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE consent_revocations r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE redaction_reviews ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE redaction_reviews r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE gate_evaluations ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE gate_evaluations r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE executions ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE executions r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE outbox o SET tenant_id = e.tenant_id FROM executions e WHERE e.id = o.execution_id AND o.tenant_id = 'default' AND e.tenant_id <> 'default';
ALTER TABLE export_receipts ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE export_receipts r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE scheduled_jobs ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE scheduled_jobs r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE replay_verifications ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE replay_verifications r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE ledger_records ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE ledger_records r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE manifests ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE manifests r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE matter_acl ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE matter_acl r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
ALTER TABLE legal_holds ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id);
UPDATE legal_holds r SET tenant_id = m.tenant_id FROM matters m WHERE m.id = r.matter_id AND r.tenant_id = 'default' AND m.tenant_id <> 'default';
-- Audit column only (events stays a global chain — see header):
ALTER TABLE events ADD COLUMN IF NOT EXISTS tenant_id TEXT;
UPDATE events e SET tenant_id = m.tenant_id FROM matters m WHERE e.scope = 'matter:' || m.id AND e.tenant_id IS NULL;

-- 2. Per-matter keys + purge record -------------------------------------------
CREATE TABLE IF NOT EXISTS matter_data_keys (
  matter_id    TEXT PRIMARY KEY REFERENCES matters(id),
  tenant_id    TEXT NOT NULL REFERENCES tenants(id),
  wrapped_key  TEXT NOT NULL,
  kek_id       TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  destroyed_at TEXT,
  destroyed_by TEXT
);
CREATE TABLE IF NOT EXISTS matter_content_copies (
  sha256        TEXT NOT NULL,
  matter_id     TEXT NOT NULL REFERENCES matters(id),
  envelope_json TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (sha256, matter_id)
);
CREATE INDEX IF NOT EXISTS matter_content_copies_matter ON matter_content_copies (matter_id);
CREATE TABLE IF NOT EXISTS matter_purges (
  id             TEXT PRIMARY KEY,
  matter_id      TEXT NOT NULL REFERENCES matters(id),
  tenant_id      TEXT NOT NULL REFERENCES tenants(id),
  purged_by      TEXT,
  purged_at      TEXT NOT NULL,
  event_id       TEXT,
  event_hash     TEXT,
  log_leaf_index BIGINT,
  hashes_json    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS matter_purges_matter ON matter_purges (matter_id);
CREATE TABLE IF NOT EXISTS matter_purged_contents (
  matter_id TEXT NOT NULL REFERENCES matters(id),
  sha256    TEXT NOT NULL,
  purge_id  TEXT NOT NULL REFERENCES matter_purges(id),
  purged_at TEXT NOT NULL,
  PRIMARY KEY (matter_id, sha256)
);

-- 3. ENABLE + FORCE RLS -------------------------------------------------------
-- App-role policy expressions keep migration 022's no-fallback rule:
-- an unset/empty tenant context matches NO tenant (fail closed), which
-- supersedes migration 012's default-tenant resolution for the tables
-- this migration re-policies. 'actions' is NOT in the generic loop: like migration
-- 011/012, its policy keys off the MATTER's tenant (EXISTS), because the
-- release gate resolves a tenant BY probing the action before the
-- matter's tenant is known (src/server/proofspine/snapshot-pg.ts,
-- P1-1); an own-column policy makes that discovery impossible whenever
-- the row's stamped tenant and the matter's tenant differ.
--
-- F13 residual fix (owner decision 2026-12-03): the same reasoning now
-- applies to EVERY matter-child table, not just actions. A child row's
-- stamped tenant_id is a denormalised copy made at insert/backfill
-- time; when a matter's tenant changes (e.g. a tenant move by direct
-- SQL), the stamps diverge from the matter's actual tenant and an
-- own-column policy then hides the matter's own approvals, consents,
-- evaluations and executions from the gate, which DENYs a legitimate
-- member. The matter's tenant is the single authority: every child
-- table below is keyed off its matter (EXISTS over matters), exactly
-- like actions and matter_content_copies already were. The stamped
-- tenant_id columns from section 1 stay — they are traceability and
-- the backfill record — but they no longer decide visibility. Only
-- 'matters' itself keeps an own-column policy: its tenant_id IS the
-- authority the other policies consult.
DO $$
DECLARE
  t text;
  scoped text[] := ARRAY['matters'];
  matter_keyed text[] := ARRAY[
    'release_authorizations', 'recommendations', 'approvals',
    'approval_revocations', 'consents', 'consent_revocations',
    'redaction_reviews', 'gate_evaluations', 'executions',
    'export_receipts', 'replay_verifications', 'ledger_records',
    'manifests', 'matter_acl', 'legal_holds', 'matter_data_keys',
    'matter_purges'
  ];
BEGIN
  FOREACH t IN ARRAY scoped LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant_isolation', t);
      EXECUTE format(
        'CREATE POLICY %I ON %I FOR ALL TO aletheia_app '
        || 'USING (tenant_id = NULLIF(current_setting(''aletheia.tenant_id'', true), '''')) '
        || 'WITH CHECK (tenant_id = NULLIF(current_setting(''aletheia.tenant_id'', true), ''''))',
        t || '_tenant_isolation', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_migrator_full', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)', t || '_migrator_full', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_auditor_read', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO aletheia_auditor USING (true)', t || '_auditor_read', t);
    END IF;
  END LOOP;

  -- Matter-child tables: the app policy keys off the owning matter's
  -- tenant (see the section header). Policy names match the generic
  -- loop's, so the app-role policy inventory stays uniform.
  FOREACH t IN ARRAY matter_keyed LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant_isolation', t);
      EXECUTE format(
        'CREATE POLICY %I ON %I FOR ALL TO aletheia_app '
        || 'USING (EXISTS (SELECT 1 FROM matters m WHERE m.id = %I.matter_id '
        || 'AND m.tenant_id = NULLIF(current_setting(''aletheia.tenant_id'', true), ''''))) '
        || 'WITH CHECK (EXISTS (SELECT 1 FROM matters m WHERE m.id = %I.matter_id '
        || 'AND m.tenant_id = NULLIF(current_setting(''aletheia.tenant_id'', true), '''')))',
        t || '_tenant_isolation', t, t, t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_migrator_full', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)', t || '_migrator_full', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_auditor_read', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO aletheia_auditor USING (true)', t || '_auditor_read', t);
    END IF;
  END LOOP;

  -- action_revisions has no matter_id of its own: it keys off its
  -- action's matter, one hop further along the same principle.
  EXECUTE 'ALTER TABLE action_revisions ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE action_revisions FORCE ROW LEVEL SECURITY';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'DROP POLICY IF EXISTS action_revisions_tenant_isolation ON action_revisions';
    EXECUTE $pol$
      CREATE POLICY action_revisions_tenant_isolation ON action_revisions FOR ALL TO aletheia_app
        USING (EXISTS (SELECT 1 FROM actions a JOIN matters m ON m.id = a.matter_id
                       WHERE a.id = action_revisions.action_id
                       AND m.tenant_id = NULLIF(current_setting('aletheia.tenant_id', true), '')))
        WITH CHECK (EXISTS (SELECT 1 FROM actions a JOIN matters m ON m.id = a.matter_id
                            WHERE a.id = action_revisions.action_id
                            AND m.tenant_id = NULLIF(current_setting('aletheia.tenant_id', true), '')))
    $pol$;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'DROP POLICY IF EXISTS action_revisions_migrator_full ON action_revisions';
    EXECUTE 'CREATE POLICY action_revisions_migrator_full ON action_revisions FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'DROP POLICY IF EXISTS action_revisions_auditor_read ON action_revisions';
    EXECUTE 'CREATE POLICY action_revisions_auditor_read ON action_revisions FOR SELECT TO aletheia_auditor USING (true)';
  END IF;

  -- actions: matter-keyed app policy (see the section header). The
  -- migrator/auditor policies match the generic loop's.
  EXECUTE 'ALTER TABLE actions ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE actions FORCE ROW LEVEL SECURITY';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'DROP POLICY IF EXISTS actions_tenant_isolation ON actions';
    EXECUTE $pol$
      CREATE POLICY actions_tenant_isolation ON actions FOR ALL TO aletheia_app
        USING (EXISTS (SELECT 1 FROM matters m WHERE m.id = actions.matter_id
                       AND m.tenant_id = NULLIF(current_setting('aletheia.tenant_id', true), '')))
        WITH CHECK (EXISTS (SELECT 1 FROM matters m WHERE m.id = actions.matter_id
                            AND m.tenant_id = NULLIF(current_setting('aletheia.tenant_id', true), '')))
    $pol$;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'DROP POLICY IF EXISTS actions_migrator_full ON actions';
    EXECUTE 'CREATE POLICY actions_migrator_full ON actions FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'DROP POLICY IF EXISTS actions_auditor_read ON actions';
    EXECUTE 'CREATE POLICY actions_auditor_read ON actions FOR SELECT TO aletheia_auditor USING (true)';
  END IF;

  -- contents / content_envelopes: hash-addressed, no tenant column —
  -- the policy keys off the referencing action's matter tenant.
  FOREACH t IN ARRAY ARRAY['contents', 'content_envelopes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
      -- Reads are tenant-gated through the referencing action. Inserts
      -- are NOT tenant-gated: putContent writes the hash-addressed row
      -- BEFORE the referencing action exists, and an unreferenced
      -- contents row is an orphan blob no read path can reach (every
      -- read joins through a tenant-scoped action/matter). UPDATE and
      -- DELETE get no app policy at all (append-only tables; the purge
      -- runs as the migrator).
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant_read', t);
      EXECUTE format(
        'CREATE POLICY %I ON %I FOR SELECT TO aletheia_app '
        || 'USING (EXISTS (SELECT 1 FROM actions a JOIN matters m ON m.id = a.matter_id WHERE a.payload_hash = %I.sha256 '
        || 'AND m.tenant_id = NULLIF(current_setting(''aletheia.tenant_id'', true), '''')))',
        t || '_tenant_read', t, t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO aletheia_app WITH CHECK (true)', t || '_insert', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_migrator_full', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)', t || '_migrator_full', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_auditor_read', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO aletheia_auditor USING (true)', t || '_auditor_read', t);
    END IF;
  END LOOP;

  -- matter_content_copies / matter_purged_contents: no tenant_id column
  -- (section 2 creates them in the same shape as the SQLite twin,
  -- migrations/017) — they are keyed through their matter, so their
  -- tenant policies key off the matter's tenant: the pattern migration
  -- 011 used for actions before actions gained its own tenant_id.
  -- Policy names match the generic loop's, so the app-role policy
  -- inventory stays uniform. (The generic loop cannot include these
  -- tables: its policy expression references a tenant_id column they
  -- do not have, and CREATE POLICY validates the expression — the
  -- migration failed on exactly that.)
  FOREACH t IN ARRAY ARRAY['matter_content_copies', 'matter_purged_contents'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant_isolation', t);
      EXECUTE format(
        'CREATE POLICY %I ON %I FOR ALL TO aletheia_app '
        || 'USING (EXISTS (SELECT 1 FROM matters m WHERE m.id = %I.matter_id '
        || 'AND m.tenant_id = NULLIF(current_setting(''aletheia.tenant_id'', true), ''''))) '
        || 'WITH CHECK (EXISTS (SELECT 1 FROM matters m WHERE m.id = %I.matter_id '
        || 'AND m.tenant_id = NULLIF(current_setting(''aletheia.tenant_id'', true), '''')))',
        t || '_tenant_isolation', t, t, t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_migrator_full', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO aletheia_migrator USING (true) WITH CHECK (true)', t || '_migrator_full', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_auditor_read', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO aletheia_auditor USING (true)', t || '_auditor_read', t);
    END IF;
  END LOOP;
END $$;
