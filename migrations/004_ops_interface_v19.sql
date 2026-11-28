-- Aletheia ProofOS v19 — Workstream 5 (Interface / Ops): password reset, retention /
-- legal hold, envelope-encryption store, mail log.
--
-- Ownership: V18-UI-003 (password reset), V18-OPS-003 (envelope encryption store),
-- V18-OPS-006 (retention / legal hold), V18-OPS-007 (SMTP receipts).
-- Migration 003 is owned by the identity stream; this file only adds new tables and
-- one seeded retention-policy row. No existing table is altered.
--
-- Notes:
--   * password_reset_tokens stores only the SHA-256 of the token. The raw token is
--     emailed once and never stored or logged. A token is single-use (used_at) and
--     expires 60 minutes after creation (enforced in code; expires_at is recorded).
--   * legal_holds never delete rows: releasing a hold sets released_at/released_by.
--     Nothing in the product deletes a matter; the hold is enforced by
--     assertNotUnderHold() in src/server/domain/retention.ts, which any future
--     purge/delete path must call, and by retentionStatus() exposed to admins.
--   * content_envelopes holds the AES-256-GCM envelope for a content body whose
--     SHA-256 is the key. The plaintext contents row is still the hash-addressed
--     record the release gate verifies; the envelope is an additional at-rest
--     copy. Removing the plaintext row is a separate, deliberately unmade cutover
--     (see docs/V19_EVIDENCE_MATRIX.md, V19-OPS-003).
--   * mail_log is append-only audit of outbound mail (password-reset mail today).

CREATE TABLE password_reset_tokens (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  requested_ip TEXT
);
CREATE INDEX password_reset_tokens_user ON password_reset_tokens(user_id, expires_at);

CREATE TABLE legal_holds (
  id           TEXT PRIMARY KEY,
  matter_id    TEXT NOT NULL REFERENCES matters(id),
  reason       TEXT NOT NULL,
  created_by   TEXT NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  released_at  TEXT,
  released_by  TEXT REFERENCES users(id)
);
CREATE INDEX legal_holds_matter ON legal_holds(matter_id, released_at);

CREATE TABLE retention_policies (
  id           TEXT PRIMARY KEY,
  scope        TEXT NOT NULL UNIQUE,
  retain_years INTEGER NOT NULL CHECK (retain_years >= 0),
  note         TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL,
  updated_by   TEXT REFERENCES users(id)
);

CREATE TABLE content_envelopes (
  sha256       TEXT PRIMARY KEY REFERENCES contents(sha256),
  envelope_json TEXT NOT NULL,
  kek_id       TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE mail_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  to_address  TEXT NOT NULL,
  subject     TEXT NOT NULL,
  message_id  TEXT,
  status      TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'no_transport')),
  detail      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);

INSERT INTO retention_policies (id, scope, retain_years, note, updated_at)
VALUES ('retention-default', 'matter', 7, 'Default: retain closed-matter records for 7 years unless a legal hold applies.', '2026-11-21T00:00:00.000Z');

-- Tokens: only used_at may change, once, from NULL to a timestamp. Nothing else.
-- Rows may be deleted by the server when superseded or expired; tokens are
-- short-lived secrets, not evidence (the request/completion are system events).
CREATE TRIGGER password_reset_tokens_guard BEFORE UPDATE ON password_reset_tokens
WHEN OLD.used_at IS NOT NULL
  OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.token_hash IS NOT OLD.token_hash
  OR NEW.created_at IS NOT OLD.created_at OR NEW.expires_at IS NOT OLD.expires_at
  OR NEW.requested_ip IS NOT OLD.requested_ip
BEGIN SELECT RAISE(ABORT, 'password reset tokens are single-use and otherwise immutable'); END;

-- Holds: a hold row is never deleted; it may only be released once.
CREATE TRIGGER legal_holds_no_delete BEFORE DELETE ON legal_holds
BEGIN SELECT RAISE(ABORT, 'legal holds are audit history'); END;

CREATE TRIGGER legal_holds_release_once BEFORE UPDATE ON legal_holds
WHEN OLD.released_at IS NOT NULL
  OR NEW.id IS NOT OLD.id OR NEW.matter_id IS NOT OLD.matter_id OR NEW.reason IS NOT OLD.reason
  OR NEW.created_by IS NOT OLD.created_by OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT, 'a legal hold may only be released once'); END;

-- Envelopes and mail log are append-only.
CREATE TRIGGER content_envelopes_no_update BEFORE UPDATE ON content_envelopes
BEGIN SELECT RAISE(ABORT, 'content envelopes are append-only'); END;

CREATE TRIGGER content_envelopes_no_delete BEFORE DELETE ON content_envelopes
BEGIN SELECT RAISE(ABORT, 'content envelopes are append-only'); END;

CREATE TRIGGER mail_log_no_update BEFORE UPDATE ON mail_log
BEGIN SELECT RAISE(ABORT, 'mail log is append-only'); END;

CREATE TRIGGER mail_log_no_delete BEFORE DELETE ON mail_log
BEGIN SELECT RAISE(ABORT, 'mail log is append-only'); END;
