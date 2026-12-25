-- SPDX-License-Identifier: MPL-2.0
-- PRV-1 (provisioning hardening, closes staging gap G2): record on the
-- account itself that a second factor is REQUIRED — set at creation time
-- by pilot provisioning for reviewer accounts (the provision plan's
-- mfaRequired flag, previously recorded only in the plan and the
-- provisioning record). The sign-in path enforces it: an account with
-- mfa_required = 1 and no enrolled second factor (enabled TOTP secret
-- or a registered passkey credential) receives a restricted session
-- that can reach only the MFA enrolment routes until a factor is
-- enrolled (see src/server/auth/users.ts and the dispatcher gate in
-- src/server/http/server.ts). Accounts created without the flag —
-- every existing account, including all public-demo accounts — are
-- byte-for-byte unaffected (DEFAULT 0).
--
-- Migration numbering: SQLite 035 / PG 042. 034 / 041 belong to the
-- Section 10 financial workflow (PR #224, separate branch); numbering
-- gaps are tolerated by the migration runner (filename order, per-
-- version checksums; precedent: 032 / 039 reserved and skipped).

ALTER TABLE users ADD COLUMN mfa_required INTEGER NOT NULL DEFAULT 0 CHECK (mfa_required IN (0, 1));
