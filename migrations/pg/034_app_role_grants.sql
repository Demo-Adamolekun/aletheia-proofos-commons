-- SPDX-License-Identifier: MPL-2.0
-- Aletheia ProofOS — app-role grants for the PG 013–033 tables that were
-- created without inline role grants.
--
-- Migrations 013 (enrolment), 014 (retrieval snapshots), 015 (proof
-- objects), 016 (matter risk mode), 017 (rule template registry), 023
-- (learning reports), 029 (release preflights), 030 (refused action
-- records), 032 (control library) and 033 (constitution lifecycle)
-- created their tables without the inline role grants that 026
-- (legal_analyses) carries and that PG 031 later restored for 027/028.
-- roles.sql's blanket grants only cover tables that exist when it is
-- applied, so any deployment bootstrapped before those migrations and
-- then migrated forward — including the public demo deployment, whose
-- database was migrated only through PG 031 with 032/033 still pending —
-- holds tables the aletheia_app role cannot read or write: every query
-- fails with "permission denied", surfacing per-request (the RFC-079
-- Preflight panel and the RFC-080 Refusals tab are the visible cases)
-- rather than at startup. A forward migration is the durable fix:
-- applied migrations are immutable (checksums are verified at startup),
-- so the grants cannot be added to the original migrations themselves.
--
-- This migration changes no data and no schema. Following PG 031, it
-- asserts exactly the privileges roles.sql would have granted had the
-- tables existed at bootstrap time: full CRUD for aletheia_app and
-- aletheia_migrator, SELECT for aletheia_auditor, plus sequence usage
-- for the one BIGSERIAL in the set (constitution_version_events).
-- Append-only tables in the set keep their immutability from the
-- forbid_change() triggers their own migrations installed; the grants
-- here restore access, they do not widen it beyond roles.sql.
-- GRANT is idempotent, so re-applying this migration is a no-op.
--
-- PostgreSQL only: the SQLite side has no roles (single-process
-- embedded database, no role separation), so there is no SQLite
-- counterpart to this migration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON enrolment_tokens, retrieval_snapshots, contradiction_records, contradiction_dispositions, manual_path_selections, dissent_overrides, matter_risk_mode_records, matter_risk_mode_proposals, matter_risk_stabilisation_reviews, rule_template_registrations, rule_template_history, matter_rule_citations, learning_reports, release_preflights, refused_action_records, control_library, constitution_proposals, constitution_versions, constitution_version_events, constitution_ratifications TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON enrolment_tokens, retrieval_snapshots, contradiction_records, contradiction_dispositions, manual_path_selections, dissent_overrides, matter_risk_mode_records, matter_risk_mode_proposals, matter_risk_stabilisation_reviews, rule_template_registrations, rule_template_history, matter_rule_citations, learning_reports, release_preflights, refused_action_records, control_library, constitution_proposals, constitution_versions, constitution_version_events, constitution_ratifications TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON enrolment_tokens, retrieval_snapshots, contradiction_records, contradiction_dispositions, manual_path_selections, dissent_overrides, matter_risk_mode_records, matter_risk_mode_proposals, matter_risk_stabilisation_reviews, rule_template_registrations, rule_template_history, matter_rule_citations, learning_reports, release_preflights, refused_action_records, control_library, constitution_proposals, constitution_versions, constitution_version_events, constitution_ratifications TO aletheia_migrator';
  END IF;
  -- constitution_version_events.event_seq is a BIGSERIAL (PG 033): the
  -- app needs sequence usage to insert event rows. Guarded on the
  -- sequence existing, matching roles.sql's conditional pattern.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app')
     AND EXISTS (SELECT 1 FROM pg_class WHERE relkind = 'S' AND relname = 'constitution_version_events_event_seq_seq') THEN
    EXECUTE 'GRANT USAGE, SELECT, UPDATE ON SEQUENCE constitution_version_events_event_seq_seq TO aletheia_app';
  END IF;
END $$;
