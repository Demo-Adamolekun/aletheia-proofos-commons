-- SPDX-License-Identifier: MPL-2.0
-- v23 pilot provisioning (Aletheia AI Pilot port): single-use enrolment
-- tokens. New accounts are created with an unusable random password and
-- issued one single-use enrolment token each; only the token's SHA-256
-- is stored. (DDL identical to the Phase 5 design's enrolment_tokens
-- table; the WebAuthn attestation columns of that design are not part
-- of this change.)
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
