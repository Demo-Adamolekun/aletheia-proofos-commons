-- SPDX-License-Identifier: MPL-2.0
-- RFC-074 — Lineage Packets (Concordance): mirrors
-- migrations/038_lineage_packets.sql — one append-only table
-- (lineage_packets) holding sealed Lineage Packet records whose
-- hashes are verified on every read. Immutability is enforced by
-- the forbid_change() function defined in pg migration 001.
--
-- Migration numbering: SQLite 038 / PG 045 — the next free numbers
-- on main 3f567e88 (PR #292) at staging time (latest: SQLite 037 /
-- PG 044, Policy as Code PC3). Re-verify at landing; renumber this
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
