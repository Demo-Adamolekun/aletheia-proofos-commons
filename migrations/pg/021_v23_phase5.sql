-- SPDX-License-Identifier: MPL-2.0
-- v23 Phase 5 (F10/F11/F12): Postgres-backed rate limiting counters,
-- single-use enrolment tokens, and WebAuthn attestation provenance columns.
-- rate_limit_counters already exists (migrations/pg/007): key/window_start/count/updated_at.
CREATE TABLE IF NOT EXISTS enrolment_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS enrolment_tokens_user ON enrolment_tokens(user_id, expires_at);
ALTER TABLE webauthn_credentials ADD COLUMN attestation_fmt TEXT;
ALTER TABLE webauthn_credentials ADD COLUMN attestation_type TEXT;
