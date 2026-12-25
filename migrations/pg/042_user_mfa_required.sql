-- SPDX-License-Identifier: MPL-2.0
-- PRV-1 (provisioning hardening, closes staging gap G2). Mirrors
-- migrations/035_user_mfa_required.sql; see that file for the model.
-- Migration numbering: SQLite 035 / PG 042 (034 / 041 belong to the
-- Section 10 financial workflow on its own branch).

ALTER TABLE users ADD COLUMN mfa_required INTEGER NOT NULL DEFAULT 0 CHECK (mfa_required IN (0, 1));
