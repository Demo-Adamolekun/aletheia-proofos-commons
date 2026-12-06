-- SPDX-License-Identifier: MPL-2.0
-- Control Libraries and Evidence Coverage Mapping (RFC-098): the library
-- of control definitions an institution holds itself to — each control
-- names the record types that evidence it and carries mapping references
-- to external frameworks (EU AI Act, NIST AI RMF, ISO/IEC 42001). A
-- mapping reference is a pointer for reviewers, never a certification.
-- Mirrors migrations/026_control_library.sql.
--
-- Coverage is a computed projection over the matter's own records; it is
-- never stored, and there is no write path anywhere that marks a control
-- satisfied. Definitions are append-only in the database: the trigger
-- below aborts any UPDATE or DELETE via the forbid_change() function
-- defined in pg migration 001.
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
CREATE TRIGGER control_library_no_change BEFORE UPDATE OR DELETE ON control_library FOR EACH ROW EXECUTE FUNCTION forbid_change();
