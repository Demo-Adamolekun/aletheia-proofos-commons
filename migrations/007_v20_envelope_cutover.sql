-- Aletheia ProofOS v20 — distributed rate limiting (SQLite side).
--
-- RENUMBERED 2026-11-22: formerly migrations/005_v20_envelope_cutover.sql.
-- Version 5 collided with the v19 migration migrations/005_v19_evidence.sql:
-- migrate() applies 005_v19, records version 5, then refuses to start on the
-- second version-5 file (checksum mismatch). Renumbered to 007 so it applies
-- after 006_totp_envelope.sql. No other content changed except the
-- secret_envelope ALTER, which was REMOVED here: 006 already adds that column,
-- and a second ALTER TABLE user_totp ADD COLUMN secret_envelope would fail on
-- SQLite ("duplicate column name"), which has no ADD COLUMN IF NOT EXISTS.
-- See evidence/v20/migration-005-fix.log.
--
-- NOTE: unlike migrations/pg/007, this file does NOT drop the
-- actions.payload_hash / content_envelopes foreign keys to `contents`.
-- SQLite is the dev/test backend in v20; its FKs keep the plaintext
-- `contents` row as the hash-addressed record and the envelope as an
-- additional copy (the v19 arrangement). The envelope-REPLACES-plaintext
-- cutover applies to the production-shaped PostgreSQL config only, where
-- migrations/pg/007 drops those FKs and contents-pg.ts writes envelope-only.
-- See src/server/crypto/envelope.ts and evidence/v20/ops-envelope-verify.json.

CREATE TABLE IF NOT EXISTS rate_limit_counters (
  key          TEXT PRIMARY KEY,
  window_start TEXT NOT NULL,
  count        INTEGER NOT NULL CHECK (count >= 0),
  updated_at   TEXT NOT NULL
);
