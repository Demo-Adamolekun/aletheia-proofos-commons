-- PostgreSQL port of migrations/003_identity_v19.sql (identity stream, v19).
-- Mechanical port: INTEGER 0/1 flags kept; SQLite AUTOINCREMENT n/a here.
-- See the SQLite file for the design notes (OIDC linkage, TOTP, WebAuthn,
-- two-person pending changes, matter ethical walls).

ALTER TABLE users ADD COLUMN auth_source TEXT NOT NULL DEFAULT 'local' CHECK (auth_source IN ('local', 'oidc'));

ALTER TABLE sessions ADD COLUMN last_auth_at TEXT;
ALTER TABLE sessions ADD COLUMN auth_methods TEXT NOT NULL DEFAULT '[]';

ALTER TABLE matters ADD COLUMN ethical_wall INTEGER NOT NULL DEFAULT 0 CHECK (ethical_wall IN (0, 1));

CREATE TABLE oidc_accounts (
  user_id    TEXT NOT NULL REFERENCES users(id),
  issuer     TEXT NOT NULL,
  subject    TEXT NOT NULL,
  email      TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (issuer, subject),
  UNIQUE (user_id, issuer)
);
CREATE INDEX oidc_accounts_user ON oidc_accounts(user_id);

CREATE TABLE oidc_states (
  state      TEXT PRIMARY KEY,
  nonce      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE user_totp (
  user_id    TEXT PRIMARY KEY REFERENCES users(id),
  secret     TEXT NOT NULL,
  enabled    INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  verified_at TEXT
);

CREATE TABLE webauthn_credentials (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id),
  credential_id TEXT NOT NULL UNIQUE,
  public_key_jwk TEXT NOT NULL,
  sign_count   INTEGER NOT NULL DEFAULT 0,
  transports   TEXT NOT NULL DEFAULT '[]',
  aaguid       TEXT,
  created_at   TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX webauthn_credentials_user ON webauthn_credentials(user_id);

CREATE TABLE webauthn_challenges (
  challenge  TEXT PRIMARY KEY,
  user_id    TEXT,
  purpose    TEXT NOT NULL CHECK (purpose IN ('register', 'authenticate', 'step_up')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE pending_changes (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('account', 'role', 'policy', 'key')),
  action         TEXT NOT NULL,
  target_user_id TEXT REFERENCES users(id),
  payload_json   TEXT NOT NULL,
  payload_hash   TEXT NOT NULL,
  requested_by   TEXT NOT NULL REFERENCES users(id),
  requested_at   TEXT NOT NULL,
  expires_at     TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'applied', 'expired')),
  decided_by     TEXT REFERENCES users(id),
  decided_at     TEXT,
  decision_reason TEXT,
  applied_at     TEXT,
  applied_detail TEXT
);
CREATE INDEX pending_changes_status ON pending_changes(status, expires_at);
CREATE INDEX pending_changes_requested_by ON pending_changes(requested_by);

CREATE TABLE matter_acl (
  matter_id  TEXT NOT NULL REFERENCES matters(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  granted_by TEXT,
  granted_at TEXT NOT NULL,
  PRIMARY KEY (matter_id, user_id)
);
CREATE INDEX matter_acl_user ON matter_acl(user_id);

CREATE OR REPLACE FUNCTION pending_changes_status_guard() RETURNS trigger AS $$
BEGIN
  IF NOT (
    (OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected', 'expired')) OR
    (OLD.status = 'approved' AND NEW.status = 'applied')
  ) THEN
    RAISE EXCEPTION 'illegal pending-change status transition';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER pending_changes_no_delete BEFORE DELETE ON pending_changes FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER pending_changes_status_guard BEFORE UPDATE OF status ON pending_changes FOR EACH ROW EXECUTE FUNCTION pending_changes_status_guard();

CREATE TRIGGER matter_acl_no_update BEFORE UPDATE ON matter_acl FOR EACH ROW EXECUTE FUNCTION forbid_change();
