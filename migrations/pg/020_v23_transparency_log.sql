-- SPDX-License-Identifier: MPL-2.0
-- Aletheia ProofOS v23 (F6) — Postgres transparency log.
--
-- Replaces the single-JSON-file log (transparency-log.json in the data
-- dir) as the system of record for anchoring. The file log remains only
-- as a compatibility read path for existing v2 packages (their STHs and
-- inclusion proofs still verify offline; nothing is re-signed).
--
-- * transparency_log_entries: one row per signed record, appended IN THE
--   SAME TRANSACTION that writes the record (see
--   src/server/proofspine/transparency-log-pg.ts). leaf_index is the
--   Merkle leaf position; record_hash is the record's envelope/record
--   hash (hex); the leaf bytes are the UTF-8 of the canonical JSON
--   {"recordHash":...,"recordId":...,"recordKind":...} (see the TS
--   module — verifiers recompute exactly this).
-- * transparency_checkpoints: one row per signed C2SP checkpoint note
--   (heartbeat checkpoints included — a row is written even when the
--   tree size did not change, with a fresh aletheia-timestamp extension
--   line), plus the RFC 3161 tokens obtained for it (JSON array; empty
--   only outside production — production fails closed without two).
-- * Append-only: BEFORE UPDATE OR DELETE triggers raise on both tables.
--   A history rewrite therefore needs to drop triggers / rewrite the
--   whole log, which a verifier holding an earlier published checkpoint
--   still catches via the consistency check (ADR 041).
--
-- Safe to re-run: IF NOT EXISTS / CREATE OR REPLACE throughout.

CREATE TABLE IF NOT EXISTS transparency_log_entries (
  leaf_index  BIGINT PRIMARY KEY,
  record_kind TEXT NOT NULL,
  record_id   TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  leaf_hash   TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (record_kind, record_id, record_hash)
);

CREATE TABLE IF NOT EXISTS transparency_checkpoints (
  id            TEXT PRIMARY KEY,
  tree_size     BIGINT NOT NULL,
  root_hash     TEXT NOT NULL,
  checkpoint_note TEXT NOT NULL,
  tsa_tokens_json TEXT NOT NULL DEFAULT '[]',
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS transparency_checkpoints_created_idx
  ON transparency_checkpoints (created_at);

CREATE OR REPLACE FUNCTION aletheia_transparency_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'transparency log is append-only: % on % is forbidden', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS transparency_log_entries_append_only ON transparency_log_entries;
CREATE TRIGGER transparency_log_entries_append_only
  BEFORE UPDATE OR DELETE ON transparency_log_entries
  FOR EACH ROW EXECUTE FUNCTION aletheia_transparency_append_only();

DROP TRIGGER IF EXISTS transparency_checkpoints_append_only ON transparency_checkpoints;
CREATE TRIGGER transparency_checkpoints_append_only
  BEFORE UPDATE OR DELETE ON transparency_checkpoints
  FOR EACH ROW EXECUTE FUNCTION aletheia_transparency_append_only();
