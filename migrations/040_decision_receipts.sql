-- SPDX-License-Identifier: MPL-2.0
--
-- Decision Receipt DR-1 — one append-only sealed receipt per
-- authorized, recorded decision, in
-- src/server/domain/decision-receipt.ts and
-- decision-receipt-store.ts. One table:
--
--   decision_receipts — the receipt record
--                       (aletheia.decision-receipt/v1) as canonical
--                       JSON plus its SHA-256, verified on every
--                       read, and its Ed25519 signature by the
--                       tenant event-signing key. Append-only:
--                       immutability is enforced here — no UPDATE
--                       or DELETE. A corrected decision is a new
--                       decision with a new receipt; the original
--                       stands. UNIQUE(tenant_id, decision_id)
--                       makes issuance idempotent: one receipt per
--                       decision, never a duplicate.
--
-- Migration numbering: SQLite 040 / PG 047 — the next numbers free
-- at landing time, re-verified at landing time (main through
-- SQLite 038 / PG 045; SQLite 039 / PG 046 reserved by the open
-- Concordance LP-1 branch).

CREATE TABLE IF NOT EXISTS decision_receipts (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL,
  matter_id     TEXT NOT NULL,
  decision_id   TEXT NOT NULL,
  record_json   TEXT NOT NULL,
  record_hash   TEXT NOT NULL,
  signing_key_id TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  UNIQUE (tenant_id, decision_id)
);

CREATE INDEX IF NOT EXISTS decision_receipts_tenant ON decision_receipts(tenant_id, matter_id, created_at);

CREATE TRIGGER decision_receipts_no_update BEFORE UPDATE ON decision_receipts BEGIN SELECT RAISE(ABORT, 'decision receipts are append-only'); END;

CREATE TRIGGER decision_receipts_no_delete BEFORE DELETE ON decision_receipts BEGIN SELECT RAISE(ABORT, 'decision receipts are append-only'); END;
