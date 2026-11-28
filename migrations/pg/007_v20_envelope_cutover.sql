-- Aletheia ProofOS v20 — envelope cutover + distributed rate limiting (V20-OPS-001/003/009).
--
-- RENUMBERED 2026-11-22: formerly migrations/pg/005_v20_envelope_cutover.sql.
-- Version 5 collided with the v19 migration migrations/005_v19_evidence.sql
-- in the SQLite tree (the pg tree had no 005_v19, so there the collision was a
-- numbering gap rather than a duplicate — but the number is kept consistent
-- across both trees). Renumbered to 007 so it applies after
-- 006_totp_envelope.sql. Content unchanged except this header: the
-- secret_envelope ALTER below is already conditional (IF NOT EXISTS), so it
-- is a no-op now that 006 adds the column first. See
-- evidence/v20/migration-005-fix.log.
--
-- 1. Envelope encryption REPLACES the plaintext contents row in
--    production-shaped (PostgreSQL) config. Two foreign keys forced a
--    plaintext `contents` row to exist before any envelope could be stored:
--      * content_envelopes.sha256 REFERENCES contents(sha256)
--      * actions.payload_hash REFERENCES contents(sha256)
--    Both are dropped here. Payload addressing stays hash-based: the gate
--    verifies SHA-256(decrypted body) against the hash at evaluation time
--    (snapshot-pg.ts), so the FK added no integrity the gate does not
--    already check. The `contents` table itself is kept for legacy rows;
--    no NEW plaintext row is written when envelope mode is on (see
--    src/server/domain/contents-pg.ts). Existing plaintext rows are NOT
--    deleted by this migration — deleting them is an operator decision,
--    recorded by scripts/ops-envelope-verify.mjs.
-- 2. Distributed rate limiting counters (fixed window, one row per key).
--    The per-process in-memory throttle in src/server/auth/users.ts is
--    replaced by this table when a Postgres limiter is configured
--    (src/server/http/pg-rate-limit.ts). Counters are operational data,
--    not evidence: no append-only trigger.
-- 3. TOTP secrets: envelope-wrapped column. The plaintext `secret`
--    column remains until the auth workstream migrates the write path;
--    the wrapper helper lives in src/server/crypto/envelope.ts and the
--    verification script is scripts/ops-verify-totp-envelope.mjs.

ALTER TABLE content_envelopes DROP CONSTRAINT IF EXISTS content_envelopes_sha256_fkey;
ALTER TABLE actions DROP CONSTRAINT IF EXISTS actions_payload_hash_fkey;

CREATE TABLE IF NOT EXISTS rate_limit_counters (
  key          TEXT PRIMARY KEY,
  window_start TEXT NOT NULL,
  count        INTEGER NOT NULL CHECK (count >= 0),
  updated_at   TEXT NOT NULL
);

ALTER TABLE user_totp ADD COLUMN IF NOT EXISTS secret_envelope TEXT;
