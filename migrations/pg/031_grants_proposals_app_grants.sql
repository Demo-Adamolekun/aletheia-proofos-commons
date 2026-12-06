-- Aletheia ProofOS — app-role grants for the RFC-076 / RFC-077 tables.
--
-- Migrations 027 (reviewer access grants) and 028 (action proposals)
-- created their tables without the inline role grants that 026
-- (legal_analyses) carries. Deployments bootstrapped before those
-- migrations and then migrated forward therefore hold tables the
-- aletheia_app role cannot read: every query fails with "permission
-- denied", which surfaces per-request (matter detail 500s on
-- action_proposals) rather than at startup. roles.sql's blanket grants
-- only cover tables that exist when it is applied, so a forward
-- migration is the durable fix. This migration changes no data and no
-- schema — it asserts exactly the privileges roles.sql would have
-- granted had the tables existed at bootstrap time, following 026's
-- role-existence-guarded pattern. (Applied migrations are immutable —
-- checksums are verified at startup — so the grants cannot be added
-- to 027/028 themselves.)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON reviewer_access_grants, reviewer_access_receipts, reviewer_access_refusals, action_proposals, action_proposal_decisions TO aletheia_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_auditor') THEN
    EXECUTE 'GRANT SELECT ON reviewer_access_grants, reviewer_access_receipts, reviewer_access_refusals, action_proposals, action_proposal_decisions TO aletheia_auditor';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aletheia_migrator') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON reviewer_access_grants, reviewer_access_receipts, reviewer_access_refusals, action_proposals, action_proposal_decisions TO aletheia_migrator';
  END IF;
END $$;
