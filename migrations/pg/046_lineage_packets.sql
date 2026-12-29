-- SPDX-License-Identifier: MPL-2.0
-- RFC-074 — Lineage Packets (Concordance): mirrors
-- migrations/039_lineage_packets.sql — one append-only table
-- (lineage_packets) holding sealed Lineage Packet records whose
-- hashes are verified on every read. Immutability is enforced by
-- the forbid_change() function defined in pg migration 001.
--
-- Migration numbering: SQLite 039 / PG 046 — the next free numbers
-- on main 9b32999 (PR #331) at landing time (latest before this change: SQLite 038 /
-- PG 045, the grievance workflow). Renumber this
-- file, its SQLite pair, and every reference if main has moved.
CREATE TABLE IF NOT EXISTS lineage_packets (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  matter_id   TEXT NOT NULL,
  artifact_ref TEXT NOT NULL,
  packet_hash TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS lineage_packets_tenant_artifact ON lineage_packets(tenant_id, artifact_ref, created_at);
CREATE INDEX IF NOT EXISTS lineage_packets_tenant_matter ON lineage_packets(tenant_id, matter_id, created_at);
CREATE TRIGGER lineage_packets_no_change BEFORE UPDATE OR DELETE ON lineage_packets FOR EACH ROW EXECUTE FUNCTION forbid_change();
