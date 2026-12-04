-- SPDX-License-Identifier: MPL-2.0
-- Minimum Sufficient Action Proposals for Advisory Output (RFC-077):
-- a bounded advisory object — the smallest next action that stays within
-- authority, evidence, and consent — with recorded human decisions.
-- Mirrors migrations/023_action_proposals.sql.
--
-- action_proposals holds the proposal itself: one bounded action with its
-- purpose, required artifacts and approvals, consent and evidence basis,
-- blockers, expected benefit, and risks reduced/introduced. A proposal
-- whose evidence basis is empty carries the derived label "unsupported".
-- action_proposal_decisions is the append-only record of human decisions
-- (accepted / rejected / superseded), each with a reason; accepting an
-- unsupported proposal requires the decision to record an explicit
-- override of the label. A proposal is advisory only: it can never
-- authorize, approve, or release anything, and no row here is read by
-- the release gate.
--
-- Migration numbering: SQLite 023 / PG 028 — the next pair above every
-- claim in the migration claim map (main to 018/023, clause batches at
-- 019-020 / 024-025, RFC-075 programme at 021/026, RFC-076 at 022/027).
-- The merge coordinator re-verifies at merge time.
CREATE TABLE IF NOT EXISTS action_proposals (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,
  matter_id         TEXT NOT NULL REFERENCES matters(id),
  proposed_action   TEXT NOT NULL,
  purpose           TEXT NOT NULL,
  required_artifacts TEXT NOT NULL,
  required_approvals TEXT NOT NULL,
  consent_basis     TEXT NOT NULL,
  evidence_basis    TEXT NOT NULL,
  blocked_until     TEXT NOT NULL,
  expected_benefit  TEXT NOT NULL,
  risks_reduced     TEXT NOT NULL,
  risks_introduced  TEXT NOT NULL,
  action_type       TEXT,
  status            TEXT NOT NULL DEFAULT 'proposed',
  created_by        TEXT NOT NULL REFERENCES users(id),
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS action_proposals_matter ON action_proposals(matter_id, created_at);
CREATE INDEX IF NOT EXISTS action_proposals_tenant ON action_proposals(tenant_id, status);
CREATE TABLE IF NOT EXISTS action_proposal_decisions (
  id                  TEXT PRIMARY KEY,
  proposal_id         TEXT NOT NULL REFERENCES action_proposals(id),
  tenant_id           TEXT NOT NULL,
  decision            TEXT NOT NULL,
  decided_by          TEXT NOT NULL REFERENCES users(id),
  reason              TEXT NOT NULL,
  overrides_unsupported INTEGER NOT NULL DEFAULT 0,
  decided_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS action_proposal_decisions_proposal ON action_proposal_decisions(proposal_id, decided_at);
