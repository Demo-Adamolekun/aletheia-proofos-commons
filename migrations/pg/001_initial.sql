-- Aletheia ProofOS v19 — PostgreSQL port of migrations/001_initial.sql (v17 schema).
--
-- Faithful port, not a redesign. Differences from the SQLite original, all
-- mechanical:
--   * INTEGER PRIMARY KEY AUTOINCREMENT -> GENERATED ALWAYS AS IDENTITY.
--   * INTEGER 0/1 flags are kept as INTEGER with CHECK (x IN (0, 1)) so the
--     port stays diffable against the SQLite file; use BOOLEAN on a future
--     redesign, not in this port.
--   * users.email COLLATE NOCASE -> a UNIQUE index on lower(email) (the
--     column itself keeps a plain UNIQUE constraint as well).
--   * SQLite RAISE(ABORT, ...) triggers -> plpgsql functions raising
--     EXCEPTION (see part 2 below).
--   * SQLite `rowid` ordering used by some v17/v18 queries has no Postgres
--     equivalent; the cutover must replace ORDER BY rowid with created_at
--     (ties broken by the primary key). This schema does not add rowid.
-- Applied by src/server/db/postgres.ts migratePostgres() (checksum-recorded,
-- like the SQLite runner) after migrations/pg/000_roles.sql.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT,
  password_change_required INTEGER NOT NULL DEFAULT 0 CHECK (password_change_required IN (0, 1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE UNIQUE INDEX users_email_ci ON users (lower(email));

CREATE TABLE user_roles (
  user_id    TEXT NOT NULL REFERENCES users(id),
  role       TEXT NOT NULL CHECK (role IN ('admin', 'caseworker', 'reviewer', 'auditor')),
  granted_by TEXT,
  granted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, role)
);

CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  user_id      TEXT NOT NULL REFERENCES users(id),
  csrf_token   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  revoked_at   TEXT
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE matters (
  id           TEXT PRIMARY KEY,
  reference    TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  category     TEXT NOT NULL,
  client_name  TEXT NOT NULL,
  description  TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  is_synthetic INTEGER NOT NULL CHECK (is_synthetic IN (0, 1)),
  created_by   TEXT NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  row_version  INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE contents (
  sha256     TEXT PRIMARY KEY CHECK (length(sha256) = 64),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE recommendations (
  id          TEXT PRIMARY KEY,
  matter_id   TEXT NOT NULL REFERENCES matters(id),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX recommendations_matter ON recommendations(matter_id);

CREATE TABLE actions (
  id                TEXT PRIMARY KEY,
  matter_id         TEXT NOT NULL REFERENCES matters(id),
  action_type       TEXT NOT NULL,
  title             TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('draft', 'submitted', 'executed', 'delivered', 'halted', 'failed', 'cancelled')),
  revision          INTEGER NOT NULL CHECK (revision >= 1),
  payload_hash      TEXT NOT NULL REFERENCES contents(sha256),
  recipient_json    TEXT NOT NULL,
  recommendation_id TEXT REFERENCES recommendations(id),
  proposed_by       TEXT NOT NULL REFERENCES users(id),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX actions_matter ON actions(matter_id);

CREATE TABLE action_revisions (
  action_id   TEXT NOT NULL REFERENCES actions(id),
  revision    INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (action_id, revision)
);

CREATE TABLE policies (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE policy_versions (
  policy_id       TEXT NOT NULL REFERENCES policies(id),
  version         INTEGER NOT NULL CHECK (version >= 1),
  definition_hash TEXT NOT NULL,
  record_json     TEXT NOT NULL,
  record_hash     TEXT NOT NULL,
  created_by      TEXT,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (policy_id, version)
);

CREATE TABLE policy_activations (
  seq          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  policy_id    TEXT NOT NULL,
  version      INTEGER NOT NULL,
  activated_by TEXT,
  activated_at TEXT NOT NULL,
  FOREIGN KEY (policy_id, version) REFERENCES policy_versions(policy_id, version)
);

CREATE TABLE approvals (
  id              TEXT PRIMARY KEY,
  matter_id       TEXT NOT NULL REFERENCES matters(id),
  action_id       TEXT NOT NULL REFERENCES actions(id),
  action_revision INTEGER NOT NULL,
  payload_hash    TEXT NOT NULL,
  policy_id       TEXT NOT NULL,
  policy_version  INTEGER NOT NULL,
  reviewer_id     TEXT NOT NULL REFERENCES users(id),
  decision        TEXT NOT NULL CHECK (decision IN ('approve', 'reject')),
  record_json     TEXT NOT NULL,
  record_hash     TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL
);
CREATE INDEX approvals_action ON approvals(action_id);
CREATE INDEX approvals_reviewer ON approvals(action_id, action_revision, reviewer_id);

CREATE TABLE approval_revocations (
  id          TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL UNIQUE REFERENCES approvals(id),
  matter_id   TEXT NOT NULL REFERENCES matters(id),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE consents (
  id          TEXT PRIMARY KEY,
  matter_id   TEXT NOT NULL REFERENCES matters(id),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX consents_matter ON consents(matter_id);

CREATE TABLE consent_revocations (
  id          TEXT PRIMARY KEY,
  consent_id  TEXT NOT NULL UNIQUE REFERENCES consents(id),
  matter_id   TEXT NOT NULL REFERENCES matters(id),
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE redaction_reviews (
  id              TEXT PRIMARY KEY,
  matter_id       TEXT NOT NULL REFERENCES matters(id),
  action_id       TEXT NOT NULL REFERENCES actions(id),
  action_revision INTEGER NOT NULL,
  payload_hash    TEXT NOT NULL,
  reviewer_id     TEXT NOT NULL REFERENCES users(id),
  decision        TEXT NOT NULL CHECK (decision IN ('cleared', 'changes_required')),
  record_json     TEXT NOT NULL,
  record_hash     TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX redaction_reviews_action ON redaction_reviews(action_id);

CREATE TABLE gate_evaluations (
  id            TEXT PRIMARY KEY,
  matter_id     TEXT NOT NULL REFERENCES matters(id),
  action_id     TEXT NOT NULL REFERENCES actions(id),
  phase         TEXT NOT NULL CHECK (phase IN ('execute', 'dispatch')),
  origin        TEXT NOT NULL CHECK (origin IN ('api', 'admin', 'scheduled-job', 'dispatcher')),
  decision      TEXT NOT NULL CHECK (decision IN ('PERMIT', 'DENY')),
  envelope_json TEXT NOT NULL,
  envelope_hash TEXT NOT NULL,
  evaluated_at  TEXT NOT NULL
);
CREATE INDEX gate_evaluations_action ON gate_evaluations(action_id);
CREATE INDEX gate_evaluations_matter ON gate_evaluations(matter_id);

CREATE TABLE executions (
  id              TEXT PRIMARY KEY,
  action_id       TEXT NOT NULL UNIQUE REFERENCES actions(id),
  matter_id       TEXT NOT NULL REFERENCES matters(id),
  evaluation_id   TEXT NOT NULL UNIQUE REFERENCES gate_evaluations(id),
  requested_by    TEXT NOT NULL REFERENCES users(id),
  origin          TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status          TEXT NOT NULL CHECK (status IN ('pending_dispatch', 'dispatching', 'delivered', 'halted', 'failed')),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE outbox (
  id               TEXT PRIMARY KEY,
  execution_id     TEXT NOT NULL UNIQUE REFERENCES executions(id),
  status           TEXT NOT NULL CHECK (status IN ('pending', 'claimed', 'done', 'cancelled')),
  attempts         INTEGER NOT NULL DEFAULT 0,
  next_attempt_at  TEXT NOT NULL,
  lease_owner      TEXT,
  lease_expires_at TEXT,
  last_error       TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE export_receipts (
  id            TEXT PRIMARY KEY,
  execution_id  TEXT NOT NULL UNIQUE REFERENCES executions(id),
  matter_id     TEXT NOT NULL REFERENCES matters(id),
  action_id     TEXT NOT NULL REFERENCES actions(id),
  outcome       TEXT NOT NULL CHECK (outcome IN ('DELIVERED', 'HALTED', 'FAILED')),
  envelope_json TEXT NOT NULL,
  envelope_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE idempotency_records (
  user_id       TEXT NOT NULL,
  idem_key      TEXT NOT NULL,
  action_id     TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (user_id, idem_key)
);

CREATE TABLE scheduled_jobs (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('execute_action')),
  matter_id    TEXT NOT NULL REFERENCES matters(id),
  action_id    TEXT NOT NULL REFERENCES actions(id),
  requested_by TEXT NOT NULL REFERENCES users(id),
  run_at       TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('scheduled', 'running', 'completed', 'denied', 'failed', 'cancelled')),
  result_json  TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE replay_verifications (
  id            TEXT PRIMARY KEY,
  matter_id     TEXT NOT NULL REFERENCES matters(id),
  evaluation_id TEXT NOT NULL REFERENCES gate_evaluations(id),
  envelope_json TEXT NOT NULL,
  envelope_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE ledger_records (
  id            TEXT PRIMARY KEY,
  matter_id     TEXT NOT NULL UNIQUE REFERENCES matters(id),
  envelope_json TEXT NOT NULL,
  envelope_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE manifests (
  id            TEXT PRIMARY KEY,
  matter_id     TEXT NOT NULL REFERENCES matters(id),
  envelope_json TEXT NOT NULL,
  envelope_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE events (
  scope        TEXT NOT NULL,
  seq          INTEGER NOT NULL CHECK (seq >= 1),
  event_id     TEXT NOT NULL UNIQUE,
  event_type   TEXT NOT NULL,
  occurred_at  TEXT NOT NULL,
  actor_json   TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  subject_hash TEXT,
  prev_hash    TEXT,
  event_hash   TEXT NOT NULL,
  PRIMARY KEY (scope, seq)
);
CREATE INDEX events_subject ON events(scope, event_type, subject_hash);

CREATE TABLE security_log (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at TEXT NOT NULL,
  kind        TEXT NOT NULL,
  user_id     TEXT,
  ip          TEXT,
  detail_json TEXT NOT NULL
);

-- ---------------------------------------------------------------------------------------------
-- Rule 1: append-only evidence tables (part 2 of 001).
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'contents', 'recommendations', 'action_revisions', 'policy_versions',
    'policy_activations', 'approvals', 'approval_revocations', 'consents',
    'consent_revocations', 'redaction_reviews', 'gate_evaluations',
    'export_receipts', 'replay_verifications', 'ledger_records', 'manifests',
    'events'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()', t || '_no_change', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------------------------
-- Rule 6: hash-chain structure (contiguous sequence, correct previous hash).
-- Note: concurrent inserts into the same scope can race on MAX(seq); the
-- application must append events inside a SERIALIZABLE transaction (the
-- gate pattern in src/server/db/postgres.ts) for this to hold under load.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION events_chain_check() RETURNS trigger AS $$
DECLARE
  head_hash text;
  max_seq integer;
BEGIN
  SELECT COALESCE(MAX(seq), 0) INTO max_seq FROM events WHERE scope = NEW.scope;
  IF NEW.seq <> max_seq + 1 THEN
    RAISE EXCEPTION 'event sequence must be contiguous';
  END IF;
  IF NEW.seq = 1 AND NEW.prev_hash IS NOT NULL THEN
    RAISE EXCEPTION 'first event in a scope must have no previous hash';
  END IF;
  IF NEW.seq > 1 THEN
    SELECT event_hash INTO head_hash FROM events WHERE scope = NEW.scope AND seq = NEW.seq - 1;
    IF NEW.prev_hash IS DISTINCT FROM head_hash THEN
      RAISE EXCEPTION 'previous hash does not match chain head';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER events_chain BEFORE INSERT ON events FOR EACH ROW EXECUTE FUNCTION events_chain_check();

-- ---------------------------------------------------------------------------------------------
-- Rules 2 and 3: protected state requires authorization evidence.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION executions_require_permit() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM gate_evaluations g
    WHERE g.id = NEW.evaluation_id AND g.action_id = NEW.action_id AND g.decision = 'PERMIT' AND g.phase = 'execute'
  ) THEN
    RAISE EXCEPTION 'execution requires a PERMIT release-gate evaluation for this action';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER executions_require_permit BEFORE INSERT ON executions FOR EACH ROW EXECUTE FUNCTION executions_require_permit();

CREATE OR REPLACE FUNCTION outbox_requires_execution() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM executions e WHERE e.id = NEW.execution_id AND e.status = 'pending_dispatch') THEN
    RAISE EXCEPTION 'outbox entries require a pending execution';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER outbox_requires_execution BEFORE INSERT ON outbox FOR EACH ROW EXECUTE FUNCTION outbox_requires_execution();

CREATE OR REPLACE FUNCTION actions_status_check() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'executed' AND (OLD.status <> 'submitted' OR NOT EXISTS (SELECT 1 FROM executions e WHERE e.action_id = NEW.id)) THEN
    RAISE EXCEPTION 'action can only become executed from submitted with an authorized execution';
  END IF;
  IF NEW.status = 'delivered' AND NOT EXISTS (SELECT 1 FROM export_receipts r WHERE r.action_id = NEW.id AND r.outcome = 'DELIVERED') THEN
    RAISE EXCEPTION 'delivered status requires a DELIVERED export receipt';
  END IF;
  IF NEW.status = 'halted' AND NOT EXISTS (SELECT 1 FROM export_receipts r WHERE r.action_id = NEW.id AND r.outcome = 'HALTED') THEN
    RAISE EXCEPTION 'halted status requires a HALTED export receipt';
  END IF;
  IF NEW.status = 'failed' AND NOT EXISTS (SELECT 1 FROM export_receipts r WHERE r.action_id = NEW.id AND r.outcome = 'FAILED') THEN
    RAISE EXCEPTION 'failed status requires a FAILED export receipt';
  END IF;
  IF OLD.status IN ('delivered', 'halted', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'action is in a terminal state';
  END IF;
  IF NEW.status IN ('draft', 'submitted', 'cancelled') AND EXISTS (SELECT 1 FROM executions e WHERE e.action_id = NEW.id) THEN
    RAISE EXCEPTION 'an executed action cannot return to an earlier state';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER actions_status_check BEFORE UPDATE OF status ON actions FOR EACH ROW EXECUTE FUNCTION actions_status_check();

-- Rule 4: content is frozen outside draft.
CREATE OR REPLACE FUNCTION actions_content_frozen() RETURNS trigger AS $$
BEGIN
  IF OLD.status <> 'draft' AND (
    NEW.payload_hash IS DISTINCT FROM OLD.payload_hash OR NEW.recipient_json IS DISTINCT FROM OLD.recipient_json OR
    NEW.action_type IS DISTINCT FROM OLD.action_type OR NEW.revision IS DISTINCT FROM OLD.revision OR NEW.proposed_by IS DISTINCT FROM OLD.proposed_by
  ) THEN
    RAISE EXCEPTION 'action content can only change while in draft';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER actions_content_frozen BEFORE UPDATE ON actions FOR EACH ROW EXECUTE FUNCTION actions_content_frozen();

CREATE OR REPLACE FUNCTION approvals_require_submitted() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM actions a
    WHERE a.id = NEW.action_id AND a.status = 'submitted' AND a.revision = NEW.action_revision AND a.payload_hash = NEW.payload_hash
  ) THEN
    RAISE EXCEPTION 'approvals must reference the current revision of a submitted action';
  END IF;
  IF EXISTS (
    SELECT 1 FROM approvals a
    WHERE a.action_id = NEW.action_id AND a.action_revision = NEW.action_revision AND a.reviewer_id = NEW.reviewer_id
      AND NOT EXISTS (SELECT 1 FROM approval_revocations r WHERE r.approval_id = a.id)
  ) THEN
    RAISE EXCEPTION 'this reviewer already has a decision in effect on this revision';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER approvals_require_submitted BEFORE INSERT ON approvals FOR EACH ROW EXECUTE FUNCTION approvals_require_submitted();

CREATE OR REPLACE FUNCTION redaction_reviews_require_current() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM actions a
    WHERE a.id = NEW.action_id AND a.status IN ('draft', 'submitted') AND a.revision = NEW.action_revision AND a.payload_hash = NEW.payload_hash
  ) THEN
    RAISE EXCEPTION 'redaction reviews must reference the current revision of an open action';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER redaction_reviews_require_current BEFORE INSERT ON redaction_reviews FOR EACH ROW EXECUTE FUNCTION redaction_reviews_require_current();

-- Rule 5: closed matters are read-only.
CREATE OR REPLACE FUNCTION matters_closed_check() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'closed matters are read-only';
  END IF;
  IF NEW.status = 'closed' AND NOT EXISTS (SELECT 1 FROM ledger_records l WHERE l.matter_id = NEW.id) THEN
    RAISE EXCEPTION 'closing a matter requires a MatterLedgerRecord';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER matters_closed_check BEFORE UPDATE ON matters FOR EACH ROW EXECUTE FUNCTION matters_closed_check();

CREATE OR REPLACE FUNCTION require_open_matter() RETURNS trigger AS $$
DECLARE
  st text;
BEGIN
  SELECT status INTO st FROM matters WHERE id = NEW.matter_id;
  IF st IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'matter is closed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER actions_open_matter BEFORE INSERT ON actions FOR EACH ROW EXECUTE FUNCTION require_open_matter();
CREATE TRIGGER consents_open_matter BEFORE INSERT ON consents FOR EACH ROW EXECUTE FUNCTION require_open_matter();
CREATE TRIGGER recommendations_open_matter BEFORE INSERT ON recommendations FOR EACH ROW EXECUTE FUNCTION require_open_matter();
CREATE TRIGGER approval_revocations_open_matter BEFORE INSERT ON approval_revocations FOR EACH ROW EXECUTE FUNCTION require_open_matter();
CREATE TRIGGER consent_revocations_open_matter BEFORE INSERT ON consent_revocations FOR EACH ROW EXECUTE FUNCTION require_open_matter();

-- Separation of duties: the admin role cannot be combined with any other role.
CREATE OR REPLACE FUNCTION user_roles_admin_exclusive() RETURNS trigger AS $$
BEGIN
  IF (NEW.role = 'admin' AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = NEW.user_id AND role <> 'admin'))
    OR (NEW.role <> 'admin' AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = NEW.user_id AND role = 'admin')) THEN
    RAISE EXCEPTION 'the admin role cannot be combined with other roles';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER user_roles_admin_exclusive BEFORE INSERT ON user_roles FOR EACH ROW EXECUTE FUNCTION user_roles_admin_exclusive();
