-- Aletheia ProofOS v21 — TOTP single-use (replay protection).
-- PostgreSQL mirror of migrations/008_v21_totp_replay.sql: records the last
-- accepted TOTP time-step per user so a code cannot be presented twice.
-- See src/server/auth/totp-store.ts consumeTotpStep().
ALTER TABLE user_totp ADD COLUMN IF NOT EXISTS last_totp_step INTEGER;
