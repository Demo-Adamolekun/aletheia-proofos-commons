-- PostgreSQL port of migrations/004_ops_interface_v19.sql (Workstream 5).
-- Mechanical port: INTEGER PRIMARY KEY AUTOINCREMENT -> IDENTITY; the
-- token-guard and hold-release triggers are plpgsql functions.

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
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  to_address  TEXT NOT NULL,
  subject     TEXT NOT NULL,
  message_id  TEXT,
  status      TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'no_transport')),
  detail      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);

INSERT INTO retention_policies (id, scope, retain_years, note, updated_at)
VALUES ('retention-default', 'matter', 7, 'Default: retain closed-matter records for 7 years unless a legal hold applies.', '2026-11-21T00:00:00.000Z');

CREATE OR REPLACE FUNCTION password_reset_tokens_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.used_at IS NOT NULL
    OR NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
    OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
    OR NEW.requested_ip IS DISTINCT FROM OLD.requested_ip THEN
    RAISE EXCEPTION 'password reset tokens are single-use and otherwise immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER password_reset_tokens_guard BEFORE UPDATE ON password_reset_tokens FOR EACH ROW EXECUTE FUNCTION password_reset_tokens_guard();

CREATE TRIGGER legal_holds_no_delete BEFORE DELETE ON legal_holds FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE OR REPLACE FUNCTION legal_holds_release_once() RETURNS trigger AS $$
BEGIN
  IF OLD.released_at IS NOT NULL
    OR NEW.id IS DISTINCT FROM OLD.id OR NEW.matter_id IS DISTINCT FROM OLD.matter_id
    OR NEW.reason IS DISTINCT FROM OLD.reason
    OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a legal hold may only be released once';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER legal_holds_release_once BEFORE UPDATE ON legal_holds FOR EACH ROW EXECUTE FUNCTION legal_holds_release_once();

CREATE TRIGGER content_envelopes_no_change BEFORE UPDATE OR DELETE ON content_envelopes FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER mail_log_no_change BEFORE UPDATE OR DELETE ON mail_log FOR EACH ROW EXECUTE FUNCTION forbid_change();
