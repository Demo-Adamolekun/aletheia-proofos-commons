-- V19 migration 005: signed system-event attestations are stored in the
-- existing event_attestations table (keyed by scope, so "system" rows fit
-- without a schema change); this migration adds the tables v19 needs for
-- transparency, revocation and legacy-migration checkpoints. All new tables
-- are append-only by trigger, like the v17 evidence tables.
--
--   migration_checkpoints: admin-signed checkpoints over legacy (v17)
--     pre-signature chain prefixes. A checkpoint records an observed head;
--     it does NOT re-sign history (see src/server/proofspine/migration-checkpoint.ts).
--   transparency_log: one row per appended leaf (leaf = manifest envelope hash).
--     The signed tree head for each append is stored as JSON; inclusion and
--     consistency proofs are recomputed from the leaf list.
--   key_revocation_lists: signed revocation lists as published to verifiers.

CREATE TABLE migration_checkpoints (
  id            TEXT PRIMARY KEY,
  scope         TEXT NOT NULL,
  envelope_json TEXT NOT NULL,
  envelope_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE TRIGGER migration_checkpoints_no_update BEFORE UPDATE ON migration_checkpoints
BEGIN SELECT RAISE(ABORT, 'migration checkpoints are append-only'); END;
CREATE TRIGGER migration_checkpoints_no_delete BEFORE DELETE ON migration_checkpoints
BEGIN SELECT RAISE(ABORT, 'migration checkpoints are append-only'); END;

CREATE TABLE transparency_log (
  leaf_index    INTEGER PRIMARY KEY,
  leaf_hash     TEXT NOT NULL CHECK (length(leaf_hash) = 64),
  root_hash     TEXT NOT NULL CHECK (length(root_hash) = 64),
  tree_size     INTEGER NOT NULL CHECK (tree_size >= 1),
  sth_json      TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE TRIGGER transparency_log_no_update BEFORE UPDATE ON transparency_log
BEGIN SELECT RAISE(ABORT, 'transparency log entries are append-only'); END;
CREATE TRIGGER transparency_log_no_delete BEFORE DELETE ON transparency_log
BEGIN SELECT RAISE(ABORT, 'transparency log entries are append-only'); END;

CREATE TABLE key_revocation_lists (
  id            TEXT PRIMARY KEY,
  issued_at     TEXT NOT NULL,
  list_json     TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE TRIGGER key_revocation_lists_no_update BEFORE UPDATE ON key_revocation_lists
BEGIN SELECT RAISE(ABORT, 'revocation lists are append-only'); END;
CREATE TRIGGER key_revocation_lists_no_delete BEFORE DELETE ON key_revocation_lists
BEGIN SELECT RAISE(ABORT, 'revocation lists are append-only'); END;
