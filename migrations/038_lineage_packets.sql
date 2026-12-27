-- SPDX-License-Identifier: MPL-2.0
-- RFC-074 — Lineage Packets (Concordance): one append-only table
-- holding the sealed Lineage Packet objects built by
-- src/server/domain/lineage-packet.ts and persisted by
-- lineage-packet-store.ts.
--
--   lineage_packets — one sealed row per packet. A packet binds, by
--                     hash and reference only, how one significant
--                     output was formed and reviewed, and names the
--                     previous packet for the same artifact, so the
--                     rows for an artifact form a walkable chain.
--
-- Every row carries its record as canonical JSON plus its SHA-256;
-- reads verify the hash before use and fail closed. Immutability is
-- enforced here: no UPDATE or DELETE on the table.
--
-- Migration numbering: SQLite 038 / PG 045 — the next free numbers
-- on main 3f567e88 (PR #292) at staging time (latest: SQLite 037 /
-- PG 044, Policy as Code PC3). Re-verify at landing; renumber this
-- file, its PG pair, and every reference if main has moved.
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
CREATE TRIGGER lineage_packets_no_update BEFORE UPDATE ON lineage_packets BEGIN SELECT RAISE(ABORT, 'lineage packets are append-only'); END;
CREATE TRIGGER lineage_packets_no_delete BEFORE DELETE ON lineage_packets BEGIN SELECT RAISE(ABORT, 'lineage packets are append-only'); END;
