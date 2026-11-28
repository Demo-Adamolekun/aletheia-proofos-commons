-- Aletheia ProofOS v21 — app-role hardening for append-only tables (V18-OPS-001).
--
-- Defence in depth, on top of the forbid_change() triggers in 001 (which
-- already abort any UPDATE/DELETE on these tables for every role):
--   * aletheia_app keeps SELECT + INSERT on append-only evidence tables
--     (it must append events, evaluations, approvals, ...) but loses
--     UPDATE and DELETE, so a compromised app process cannot even attempt
--     a rewrite — the denial happens at the privilege check (42501),
--     before any trigger runs.
--   * aletheia_app keeps full CRUD on lifecycle tables the dispatcher and
--     domain must update: executions and outbox (status transitions),
--     actions, matters, users, sessions, scheduled_jobs, etc.
--   * schema_migrations stays SELECT-only for the app (already revoked in
--     roles.sql); migrations run only as aletheia_migrator.
--   * event_attestations is append-only with the events it attests.
--
-- There is no `matter_events` table and no Postgres table for the
-- transparency log (transparency-log.ts writes a signed JSON file under
-- the data dir): "matter events" are rows in `events` with scope
-- `matter:<id>` plus `event_attestations`, both covered here.
--
-- Safe to re-run: REVOKE/GRANT are idempotent. Applied by
-- migratePostgres() as the migrator role (the app role cannot run DDL).

REVOKE UPDATE, DELETE ON TABLE
  events, event_attestations, contents, recommendations, action_revisions,
  policy_versions, policy_activations, approvals, approval_revocations,
  consents, consent_revocations, redaction_reviews, gate_evaluations,
  export_receipts, replay_verifications, ledger_records, manifests
FROM aletheia_app;

GRANT SELECT, INSERT ON TABLE
  events, event_attestations, contents, recommendations, action_revisions,
  policy_versions, policy_activations, approvals, approval_revocations,
  consents, consent_revocations, redaction_reviews, gate_evaluations,
  export_receipts, replay_verifications, ledger_records, manifests
TO aletheia_app;
