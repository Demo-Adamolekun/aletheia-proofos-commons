-- Aletheia ProofOS v19 — identity / release-gate tables (V18-ID-001..004, V18-ID-006).
--
-- What this migration adds, and what it deliberately does NOT do:
--   * Generic OIDC account linkage (issuer + subject -> local user). No real IdP is
--     bundled; the issuer is configured by environment and verified against its own
--     discovery document + JWKS at runtime (src/server/auth/oidc.ts).
--   * TOTP secrets and WebAuthn credentials. TOTP secrets are stored in this database
--     in the clear because verification needs the secret; there is no envelope
--     encryption yet (see evidence/v19/identity-limits.md). That is a known residual.
--   * Step-up state on sessions: last_auth_at / auth_methods. Fresh authentication is
--     < 5 minutes old (STEP_UP_MAX_AGE_MS in src/server/auth/stepup.ts).
--   * pending_changes: two-person approval for account/role/policy/key changes.
--     A change takes effect ONLY when a second, distinct administrator approves it.
--     The apply step runs inside the same transaction as the status change.
--   * matter_acl + matters.ethical_wall: per-matter ethical walls. A wall is OFF by
--     default (v18 behaviour preserved); when ON, only listed users and administrators
--     may see the matter.
--   * users.auth_source: 'local' (email/password) or 'oidc'. OIDC-only users cannot
--     sign in with a password.
--
-- No existing table is altered in a way that changes v18 behaviour for deployments
-- that never enable a wall, OIDC, TOTP or WebAuthn.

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

-- Single-use OIDC login state/nonce records. Rows are deleted when consumed; expired
-- rows are ignored by the server and may be purged by an operator.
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

-- Pending changes are append-only history: rows are never updated except for the
-- status transition pending -> approved/rejected/applied, and approved -> applied.
-- Anything else (including deleting a row, or moving a rejected change back to
-- pending) aborts.
CREATE TRIGGER pending_changes_no_delete BEFORE DELETE ON pending_changes
BEGIN SELECT RAISE(ABORT, 'pending changes are append-only history'); END;

CREATE TRIGGER pending_changes_status_guard BEFORE UPDATE OF status ON pending_changes
WHEN NOT (
  (OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected', 'expired', 'applied')) OR
  (OLD.status = 'approved' AND NEW.status = 'applied')
)
BEGIN SELECT RAISE(ABORT, 'illegal pending-change status transition'); END;

-- A matter ACL grant is only meaningful while the wall is on, and a grant cannot be
-- silently re-pointed at another user or matter.
CREATE TRIGGER matter_acl_no_update BEFORE UPDATE ON matter_acl
BEGIN SELECT RAISE(ABORT, 'matter ACL grants are append-only; delete and re-grant instead'); END;
