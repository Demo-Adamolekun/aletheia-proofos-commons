-- Aletheia ProofOS v20 — TOTP secrets encrypted at rest (PostgreSQL mirror of 006).
--
-- NOTE 2026-11-22: IF NOT EXISTS added — 007_v20_envelope_cutover.sql
-- (formerly 005) already adds this column conditionally, so the unconditional
-- ADD COLUMN here failed with 42701 "column secret_envelope already exists"
-- on every pg gate-test run (evidence/v20/ops-pg-gate-test.log, 0/5 RED).
-- 006 was never successfully applied (its transaction rolled back each time),
-- so changing its text cannot break any recorded checksum.
ALTER TABLE user_totp ADD COLUMN IF NOT EXISTS secret_envelope TEXT;
