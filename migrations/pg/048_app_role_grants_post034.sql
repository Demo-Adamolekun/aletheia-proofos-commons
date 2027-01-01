-- SPDX-License-Identifier: MPL-2.0
-- Aletheia ProofOS — app-role grants for the PG 039–047 tables that were
-- created without inline role grants.
--
-- Migrations 039 (constitution engine), 043 (policy authoring), 044
-- (policy PC3), 046 (lineage packets) and 047 (decision receipts)
-- created their tables without the inline role grants that 035–038,
-- 040, 041 and 045 carry. roles.sql's blanket grants only cover tables
-- that exist when it is applied, so any deployment bootstrapped before
-- those migrations and then migrated forward — including the public
-- demo deployment — holds tables the aletheia_app role cannot read or
-- write: every query fails with "permission denied", surfacing
-- per-request rather than at startup. The visible case is PG 047's
-- decision_receipts: DR-1 receipt issuance runs inside every gate
-- execution (PERMIT or DENY, same transaction), so on the live demo
-- every release failed with the generic "The request failed. No
-- partial changes were saved." while preflight — which never persists
-- an evaluation — passed. This is the same defect class PG 031 and
-- PG 034 cured for the earlier migrations; the fix is the same: a
-- forward migration, because applied migrations are immutable
-- (checksums are verified at startup), so the grants cannot be added
-- to the original migrations themselves.
--
-- This migration changes no data and no schema. It asserts exactly the
-- privileges roles.sql would have granted had the tables existed at
-- bootstrap time: full CRUD for aletheia_app and aletheia_migrator,
-- SELECT for aletheia_auditor. None of the twelve tables uses a
-- sequence (all keys are application-issued TEXT ids), so no sequence
-- grants are needed. Append-only tables in the set (decision_receipts,
-- lineage_packets) keep their immutability from the forbid_change()
-- triggers their own migrations installed; the grants here restore
-- access, they do not widen it beyond roles.sql. GRANT is idempotent,
-- so re-applying this migration is a no-op.
--
-- PostgreSQL only: the SQLite side has no roles (single-process
-- embedded database, no role separation), so there is no SQLite
-- counterpart to this migration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON decision_receipts, policy_delegations, policy_documents, policy_evaluations, policy_exceptions, policy_conflict_dispositions, policy_conflict_queue, policy_drafts, policy_simulation_reports, policy_translation_proposals, policy_translation_validations, lineage_packets TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON decision_receipts, policy_delegations, policy_documents, policy_evaluations, policy_exceptions, policy_conflict_dispositions, policy_conflict_queue, policy_drafts, policy_simulation_reports, policy_translation_proposals, policy_translation_validations, lineage_packets TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON decision_receipts, policy_delegations, policy_documents, policy_evaluations, policy_exceptions, policy_conflict_dispositions, policy_conflict_queue, policy_drafts, policy_simulation_reports, policy_translation_proposals, policy_translation_validations, lineage_packets TO aletheia_migrator';
  END IF;
END $$;
