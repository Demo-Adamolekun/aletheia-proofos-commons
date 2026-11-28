-- Aletheia ProofOS v21 — TOTP single-use (replay protection).
--
-- Records the last accepted TOTP time-step per user in `user_totp`, so a
-- code cannot be presented twice (login, step-up, disable). See
-- src/server/auth/totp-store.ts consumeTotpStep(): a code whose step is at or
-- below the recorded step is refused with TOTP_REUSED. NULL means no code has
-- been accepted yet; re-enrollment resets it (storeTotpSecret), because a
-- fresh secret starts a new step space.
ALTER TABLE user_totp ADD COLUMN last_totp_step INTEGER;
