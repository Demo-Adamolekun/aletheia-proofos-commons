-- SPDX-License-Identifier: MPL-2.0
--
-- GS-1 independent review — Postgres counterpart of SQLite
-- migration 041 (grievance_review_finding). Same column, same
-- semantics; the dialect is identical for a nullable TEXT column.
--
-- Migration numbering: SQLite 041 / PG 049 — the next numbers free
-- at landing time (main through SQLite 040 / PG 048).

ALTER TABLE grievance_review_requests ADD COLUMN finding TEXT;
