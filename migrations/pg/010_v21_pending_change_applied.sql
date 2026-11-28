-- Aletheia ProofOS v21 — pending-change status guard correction.
--
-- migrations/pg/003_identity_v19.sql transcribed the SQLite guard
-- (migrations/003_identity_v19.sql) without the 'applied' target: it
-- allowed pending -> approved/rejected/expired and approved -> applied,
-- but NOT pending -> applied. The domain applies an approved change in the
-- same transaction that decides it (decidePendingChangeAsync in
-- src/server/domain/pending-changes.ts: pending -> applied in one UPDATE),
-- so every two-person approval failed closed in Postgres with
-- 'illegal pending-change status transition' while the same flow passed on
-- SQLite. This migration restores the SQLite transition set verbatim:
-- pending -> approved/rejected/expired/applied, and approved -> applied.
-- The existing trigger (pending_changes_status_guard) calls this function,
-- so replacing the function is the whole fix; the trigger is untouched.
CREATE OR REPLACE FUNCTION pending_changes_status_guard() RETURNS trigger AS $$
BEGIN
  IF NOT (
    (OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected', 'expired', 'applied')) OR
    (OLD.status = 'approved' AND NEW.status = 'applied')
  ) THEN
    RAISE EXCEPTION 'illegal pending-change status transition';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
