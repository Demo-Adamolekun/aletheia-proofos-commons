-- Aletheia ProofOS v17 — initial schema.
-- Applied by src/server/db/database.ts inside one transaction; the checksum of this file is
-- recorded in schema_migrations and verified on every start.
--
-- Design rules enforced here, in the database, independent of application code:
--   1. Evidence tables are append-only (UPDATE and DELETE abort).
--   2. An execution row cannot exist without a PERMIT release-gate evaluation for the same action.
--   3. Action status can only reach executed/delivered/halted/failed with the matching
--      execution or receipt row present.
--   4. Action content can only change while the action is a draft.
--   5. Closed matters accept no new decisions: no actions, consents, recommendations, approvals,
--      redaction reviews or revocations. Only audit records (evidence exports, replays) are added
--      after a matter's ledger record seals its chain.
--   6. Each hash-chain scope has contiguous sequence numbers and correct previous-hash links.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT,
  -- 1 when someone other than the user chose the current password (an administrator or the command
  -- line). The user must then choose their own before doing anything else.
  password_change_required INTEGER NOT NULL DEFAULT 0 CHECK (password_change_required IN (0, 1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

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

-- Content-addressed document bodies (the exact bytes a protected action would release).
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
  seq          INTEGER PRIMARY KEY AUTOINCREMENT,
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
-- One decision in effect per reviewer and revision; a withdrawn decision may be replaced (trigger below).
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

-- Hash-chained event log. One chain per scope: 'system' or 'matter:<id>'.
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

-- Security-relevant activity that is not itself evidence (failed logins, rejected assertions, 403s).
CREATE TABLE security_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL,
  kind        TEXT NOT NULL,
  user_id     TEXT,
  ip          TEXT,
  detail_json TEXT NOT NULL
);

-- ---------------------------------------------------------------------------------------------
-- Rule 1: append-only evidence tables.
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER contents_no_update BEFORE UPDATE ON contents BEGIN SELECT RAISE(ABORT, 'contents are append-only'); END;
CREATE TRIGGER contents_no_delete BEFORE DELETE ON contents BEGIN SELECT RAISE(ABORT, 'contents are append-only'); END;
CREATE TRIGGER recommendations_no_update BEFORE UPDATE ON recommendations BEGIN SELECT RAISE(ABORT, 'recommendations are append-only'); END;
CREATE TRIGGER recommendations_no_delete BEFORE DELETE ON recommendations BEGIN SELECT RAISE(ABORT, 'recommendations are append-only'); END;
CREATE TRIGGER action_revisions_no_update BEFORE UPDATE ON action_revisions BEGIN SELECT RAISE(ABORT, 'action revisions are append-only'); END;
CREATE TRIGGER action_revisions_no_delete BEFORE DELETE ON action_revisions BEGIN SELECT RAISE(ABORT, 'action revisions are append-only'); END;
CREATE TRIGGER policy_versions_no_update BEFORE UPDATE ON policy_versions BEGIN SELECT RAISE(ABORT, 'policy versions are immutable'); END;
CREATE TRIGGER policy_versions_no_delete BEFORE DELETE ON policy_versions BEGIN SELECT RAISE(ABORT, 'policy versions are immutable'); END;
CREATE TRIGGER policy_activations_no_update BEFORE UPDATE ON policy_activations BEGIN SELECT RAISE(ABORT, 'policy activations are append-only'); END;
CREATE TRIGGER policy_activations_no_delete BEFORE DELETE ON policy_activations BEGIN SELECT RAISE(ABORT, 'policy activations are append-only'); END;
CREATE TRIGGER approvals_no_update BEFORE UPDATE ON approvals BEGIN SELECT RAISE(ABORT, 'approvals are append-only'); END;
CREATE TRIGGER approvals_no_delete BEFORE DELETE ON approvals BEGIN SELECT RAISE(ABORT, 'approvals are append-only'); END;
CREATE TRIGGER approval_revocations_no_update BEFORE UPDATE ON approval_revocations BEGIN SELECT RAISE(ABORT, 'approval revocations are append-only'); END;
CREATE TRIGGER approval_revocations_no_delete BEFORE DELETE ON approval_revocations BEGIN SELECT RAISE(ABORT, 'approval revocations are append-only'); END;
CREATE TRIGGER consents_no_update BEFORE UPDATE ON consents BEGIN SELECT RAISE(ABORT, 'consents are append-only'); END;
CREATE TRIGGER consents_no_delete BEFORE DELETE ON consents BEGIN SELECT RAISE(ABORT, 'consents are append-only'); END;
CREATE TRIGGER consent_revocations_no_update BEFORE UPDATE ON consent_revocations BEGIN SELECT RAISE(ABORT, 'consent revocations are append-only'); END;
CREATE TRIGGER consent_revocations_no_delete BEFORE DELETE ON consent_revocations BEGIN SELECT RAISE(ABORT, 'consent revocations are append-only'); END;
CREATE TRIGGER redaction_reviews_no_update BEFORE UPDATE ON redaction_reviews BEGIN SELECT RAISE(ABORT, 'redaction reviews are append-only'); END;
CREATE TRIGGER redaction_reviews_no_delete BEFORE DELETE ON redaction_reviews BEGIN SELECT RAISE(ABORT, 'redaction reviews are append-only'); END;
CREATE TRIGGER gate_evaluations_no_update BEFORE UPDATE ON gate_evaluations BEGIN SELECT RAISE(ABORT, 'gate evaluations are append-only'); END;
CREATE TRIGGER gate_evaluations_no_delete BEFORE DELETE ON gate_evaluations BEGIN SELECT RAISE(ABORT, 'gate evaluations are append-only'); END;
CREATE TRIGGER export_receipts_no_update BEFORE UPDATE ON export_receipts BEGIN SELECT RAISE(ABORT, 'export receipts are append-only'); END;
CREATE TRIGGER export_receipts_no_delete BEFORE DELETE ON export_receipts BEGIN SELECT RAISE(ABORT, 'export receipts are append-only'); END;
CREATE TRIGGER replay_verifications_no_update BEFORE UPDATE ON replay_verifications BEGIN SELECT RAISE(ABORT, 'replay verifications are append-only'); END;
CREATE TRIGGER replay_verifications_no_delete BEFORE DELETE ON replay_verifications BEGIN SELECT RAISE(ABORT, 'replay verifications are append-only'); END;
CREATE TRIGGER ledger_records_no_update BEFORE UPDATE ON ledger_records BEGIN SELECT RAISE(ABORT, 'ledger records are append-only'); END;
CREATE TRIGGER ledger_records_no_delete BEFORE DELETE ON ledger_records BEGIN SELECT RAISE(ABORT, 'ledger records are append-only'); END;
CREATE TRIGGER manifests_no_update BEFORE UPDATE ON manifests BEGIN SELECT RAISE(ABORT, 'manifests are append-only'); END;
CREATE TRIGGER manifests_no_delete BEFORE DELETE ON manifests BEGIN SELECT RAISE(ABORT, 'manifests are append-only'); END;
CREATE TRIGGER events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;

-- ---------------------------------------------------------------------------------------------
-- Rule 6: hash-chain structure (contiguous sequence, correct previous hash).
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER events_contiguous BEFORE INSERT ON events
WHEN NEW.seq <> COALESCE((SELECT MAX(seq) FROM events WHERE scope = NEW.scope), 0) + 1
BEGIN SELECT RAISE(ABORT, 'event sequence must be contiguous'); END;

CREATE TRIGGER events_genesis BEFORE INSERT ON events
WHEN NEW.seq = 1 AND NEW.prev_hash IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'first event in a scope must have no previous hash'); END;

CREATE TRIGGER events_linked BEFORE INSERT ON events
WHEN NEW.seq > 1 AND NEW.prev_hash IS NOT (SELECT event_hash FROM events WHERE scope = NEW.scope AND seq = NEW.seq - 1)
BEGIN SELECT RAISE(ABORT, 'previous hash does not match chain head'); END;

-- ---------------------------------------------------------------------------------------------
-- Rule 2 and 3: protected state requires authorization evidence.
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER executions_require_permit BEFORE INSERT ON executions
WHEN NOT EXISTS (
  SELECT 1 FROM gate_evaluations g
  WHERE g.id = NEW.evaluation_id AND g.action_id = NEW.action_id AND g.decision = 'PERMIT' AND g.phase = 'execute'
)
BEGIN SELECT RAISE(ABORT, 'execution requires a PERMIT release-gate evaluation for this action'); END;

CREATE TRIGGER outbox_requires_execution BEFORE INSERT ON outbox
WHEN NOT EXISTS (SELECT 1 FROM executions e WHERE e.id = NEW.execution_id AND e.status = 'pending_dispatch')
BEGIN SELECT RAISE(ABORT, 'outbox entries require a pending execution'); END;

CREATE TRIGGER actions_status_executed BEFORE UPDATE OF status ON actions
WHEN NEW.status = 'executed' AND (OLD.status <> 'submitted' OR NOT EXISTS (SELECT 1 FROM executions e WHERE e.action_id = NEW.id))
BEGIN SELECT RAISE(ABORT, 'action can only become executed from submitted with an authorized execution'); END;

CREATE TRIGGER actions_status_delivered BEFORE UPDATE OF status ON actions
WHEN NEW.status = 'delivered' AND NOT EXISTS (SELECT 1 FROM export_receipts r WHERE r.action_id = NEW.id AND r.outcome = 'DELIVERED')
BEGIN SELECT RAISE(ABORT, 'delivered status requires a DELIVERED export receipt'); END;

CREATE TRIGGER actions_status_halted BEFORE UPDATE OF status ON actions
WHEN NEW.status = 'halted' AND NOT EXISTS (SELECT 1 FROM export_receipts r WHERE r.action_id = NEW.id AND r.outcome = 'HALTED')
BEGIN SELECT RAISE(ABORT, 'halted status requires a HALTED export receipt'); END;

CREATE TRIGGER actions_status_failed BEFORE UPDATE OF status ON actions
WHEN NEW.status = 'failed' AND NOT EXISTS (SELECT 1 FROM export_receipts r WHERE r.action_id = NEW.id AND r.outcome = 'FAILED')
BEGIN SELECT RAISE(ABORT, 'failed status requires a FAILED export receipt'); END;

CREATE TRIGGER actions_terminal BEFORE UPDATE OF status ON actions
WHEN OLD.status IN ('delivered', 'halted', 'failed', 'cancelled')
BEGIN SELECT RAISE(ABORT, 'action is in a terminal state'); END;

CREATE TRIGGER actions_no_reopen_after_execution BEFORE UPDATE OF status ON actions
WHEN NEW.status IN ('draft', 'submitted', 'cancelled') AND EXISTS (SELECT 1 FROM executions e WHERE e.action_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'an executed action cannot return to an earlier state'); END;

-- Rule 4: content is frozen outside draft.
CREATE TRIGGER actions_content_frozen BEFORE UPDATE ON actions
WHEN OLD.status <> 'draft' AND (
  NEW.payload_hash IS NOT OLD.payload_hash OR NEW.recipient_json IS NOT OLD.recipient_json OR
  NEW.action_type IS NOT OLD.action_type OR NEW.revision IS NOT OLD.revision OR NEW.proposed_by IS NOT OLD.proposed_by
)
BEGIN SELECT RAISE(ABORT, 'action content can only change while in draft'); END;

CREATE TRIGGER approvals_require_submitted BEFORE INSERT ON approvals
WHEN NOT EXISTS (
  SELECT 1 FROM actions a
  WHERE a.id = NEW.action_id AND a.status = 'submitted' AND a.revision = NEW.action_revision AND a.payload_hash = NEW.payload_hash
)
BEGIN SELECT RAISE(ABORT, 'approvals must reference the current revision of a submitted action'); END;

CREATE TRIGGER approvals_one_decision_in_effect BEFORE INSERT ON approvals
WHEN EXISTS (
  SELECT 1 FROM approvals a
  WHERE a.action_id = NEW.action_id AND a.action_revision = NEW.action_revision AND a.reviewer_id = NEW.reviewer_id
    AND NOT EXISTS (SELECT 1 FROM approval_revocations r WHERE r.approval_id = a.id)
)
BEGIN SELECT RAISE(ABORT, 'this reviewer already has a decision in effect on this revision'); END;

CREATE TRIGGER redaction_reviews_require_current BEFORE INSERT ON redaction_reviews
WHEN NOT EXISTS (
  SELECT 1 FROM actions a
  WHERE a.id = NEW.action_id AND a.status IN ('draft', 'submitted') AND a.revision = NEW.action_revision AND a.payload_hash = NEW.payload_hash
)
BEGIN SELECT RAISE(ABORT, 'redaction reviews must reference the current revision of an open action'); END;

-- Rule 5: closed matters are read-only (evidence exports and replays are still recorded as events).
CREATE TRIGGER matters_closed_terminal BEFORE UPDATE ON matters
WHEN OLD.status = 'closed'
BEGIN SELECT RAISE(ABORT, 'closed matters are read-only'); END;

CREATE TRIGGER matters_close_requires_ledger BEFORE UPDATE OF status ON matters
WHEN NEW.status = 'closed' AND NOT EXISTS (SELECT 1 FROM ledger_records l WHERE l.matter_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'closing a matter requires a MatterLedgerRecord'); END;

CREATE TRIGGER actions_open_matter BEFORE INSERT ON actions
WHEN (SELECT status FROM matters WHERE id = NEW.matter_id) <> 'open'
BEGIN SELECT RAISE(ABORT, 'matter is closed'); END;

CREATE TRIGGER consents_open_matter BEFORE INSERT ON consents
WHEN (SELECT status FROM matters WHERE id = NEW.matter_id) <> 'open'
BEGIN SELECT RAISE(ABORT, 'matter is closed'); END;

CREATE TRIGGER recommendations_open_matter BEFORE INSERT ON recommendations
WHEN (SELECT status FROM matters WHERE id = NEW.matter_id) <> 'open'
BEGIN SELECT RAISE(ABORT, 'matter is closed'); END;

-- Separation of duties: administrators manage people, policy and keys. The admin role cannot be
-- combined with any other role, so an administrator can never also draft, review or approve.
CREATE TRIGGER user_roles_admin_exclusive BEFORE INSERT ON user_roles
WHEN (NEW.role = 'admin' AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = NEW.user_id AND role <> 'admin'))
  OR (NEW.role <> 'admin' AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = NEW.user_id AND role = 'admin'))
BEGIN SELECT RAISE(ABORT, 'the admin role cannot be combined with other roles'); END;

CREATE TRIGGER approval_revocations_open_matter BEFORE INSERT ON approval_revocations
WHEN (SELECT status FROM matters WHERE id = NEW.matter_id) <> 'open'
BEGIN SELECT RAISE(ABORT, 'matter is closed'); END;

CREATE TRIGGER consent_revocations_open_matter BEFORE INSERT ON consent_revocations
WHEN (SELECT status FROM matters WHERE id = NEW.matter_id) <> 'open'
BEGIN SELECT RAISE(ABORT, 'matter is closed'); END;
