-- SPDX-License-Identifier: MPL-2.0
-- Control Libraries and Evidence Coverage Mapping (RFC-098): the library
-- of control definitions an institution holds itself to — each control
-- names the record types that evidence it and carries mapping references
-- to external frameworks (EU AI Act, NIST AI RMF, ISO/IEC 42001). A
-- mapping reference is a pointer for reviewers, never a certification.
--
-- Coverage is a computed projection over the matter's own records (see
-- src/server/domain/control-library.ts); it is never stored, and there is
-- no write path anywhere that marks a control satisfied. This table holds
-- only the definitions. Definitions are append-only in the database, as
-- with the other governance record tables: a control is corrected by
-- adding a new control, never by rewriting one in place.
--
-- Migration numbering: SQLite 026 / PG 032 — the next free pair above
-- every claim in the migration claim map (main to SQLite 025 / PG 030 via
-- RFC-080; PG 031 is claimed by the deployment schema-currency fix,
-- PR #183). The merge coordinator re-verifies at merge time.
CREATE TABLE IF NOT EXISTS control_library (
  id                    TEXT PRIMARY KEY,
  tenant_id             TEXT NOT NULL,
  control_key           TEXT NOT NULL,
  name                  TEXT NOT NULL,
  description           TEXT NOT NULL,
  evidence_object_types TEXT NOT NULL,
  framework_refs        TEXT NOT NULL,
  origin                TEXT NOT NULL CHECK (origin IN ('standard', 'institution')),
  record_hash           TEXT NOT NULL,
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  UNIQUE (tenant_id, control_key)
);
CREATE INDEX IF NOT EXISTS control_library_tenant ON control_library(tenant_id, control_key);
CREATE TRIGGER control_library_no_update BEFORE UPDATE ON control_library BEGIN SELECT RAISE(ABORT, 'control library definitions are append-only'); END;
CREATE TRIGGER control_library_no_delete BEFORE DELETE ON control_library BEGIN SELECT RAISE(ABORT, 'control library definitions are append-only'); END;
