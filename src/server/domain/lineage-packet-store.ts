// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-074 — Lineage Packet persistence (migration 039 / pg 046).
//
// One append-only table holds the sealed packets. The store enforces
// the two mechanical disciplines the RFC's security section names:
//
//   Chain denial — packet writes are transactional with the chain
//   head check: a packet is appended only when its
//   previousPacketHash names the current head for its artifact (or
//   null, when the artifact has no packet yet). A writer who could
//   suppress a packet cannot quietly re-head the chain; the next
//   honest write fails against the moved head, and the chain walk
//   reports the break at the missing link.
//
//   Sealed reads — every read verifies the stored record hash before
//   use and fails closed on a mismatch, in the manner of
//   policy-pc3-store.ts; the packet's own packetHash is then
//   re-validated by the pure conformance check.
//
// Packets are matter-confidential: this store serves tenant-scoped
// reads only. The only fact a public surface may report is that a
// released artifact's packet chain exists and recomputes (RFC-074);
// no route in this slice exposes packet contents publicly.

import { openRecord, sealRecord } from "../crypto/hash.js";
import type { Store, TxStore } from "../db/store.js";
import { AppError, conflict } from "../util.js";
import {
  buildLineagePacket,
  validateLineagePacket,
  verifyLineagePacketChain,
  type LineagePacket,
  type LineagePacketInput,
} from "./lineage-packet.js";

interface PacketRow {
  record_json: string;
  record_hash: string;
}

function parseSealed(row: PacketRow): LineagePacket {
  const opened = openRecord<LineagePacket>(row.record_json, row.record_hash);
  if (!opened.valid) {
    throw new AppError(500, "LINEAGE_PACKET_INTEGRITY", "A stored lineage packet failed its integrity check; the lineage layer refuses to load from altered records.");
  }
  const v = validateLineagePacket(opened.record);
  if (!v.ok) {
    throw new AppError(500, "LINEAGE_PACKET_INTEGRITY", `A stored lineage packet is non-conformant: ${v.errors.join("; ")}`);
  }
  return opened.record;
}

async function packetsForArtifact(store: Store | TxStore, tenantId: string, artifactRef: string): Promise<LineagePacket[]> {
  const rows = await store.all<PacketRow>(
    "SELECT record_json, record_hash FROM lineage_packets WHERE tenant_id = ? AND artifact_ref = ? ORDER BY created_at, rowid",
    tenantId,
    artifactRef,
  );
  return rows.map(parseSealed);
}

/** The current chain head for an artifact: the packet no other packet
 * names as its predecessor, or null when the artifact has no packet. */
export function packetChainHead(packets: LineagePacket[]): LineagePacket | null {
  if (packets.length === 0) return null;
  const named = new Set(packets.map((p) => p.previousPacketHash).filter((h) => h !== null));
  const heads = packets.filter((p) => !named.has(p.packetHash));
  if (heads.length !== 1) {
    throw new AppError(500, "LINEAGE_CHAIN_BROKEN", `The packet chain does not have exactly one head (found ${heads.length}); appending is refused until the chain is examined.`);
  }
  return heads[0]!;
}

/**
 * Append a packet. Runs in one transaction: read the artifact's
 * chain, require the new packet's previousPacketHash to name the
 * current head exactly, insert the sealed packet. The producing
 * service calls this in the same transaction as the output's own
 * write wherever the output is store-backed (RFC-074 rollout step
 * 2's transactional discipline, applied at the store boundary here).
 */
/** The append itself, for callers already inside a transaction — the
 * producing paths (LP-2) call this in the same transaction as the
 * output's own write, which is the RFC's chain-denial discipline:
 * the output does not exist in its next stage until its packet does. */
export async function recordLineagePacketInTx(tx: TxStore, tenantId: string, input: LineagePacketInput): Promise<LineagePacket> {
  if (input.tenantId !== tenantId) throw new AppError(400, "LINEAGE_TENANT_MISMATCH", "The packet's tenant does not match the recording tenant.");
  const packet = buildLineagePacket(input);
  const existing = await packetsForArtifact(tx, tenantId, packet.artifactRef);
  const head = packetChainHead(existing);
  const expected = head ? head.packetHash : null;
  if (packet.previousPacketHash !== expected) {
    throw conflict(
      "LINEAGE_CHAIN_HEAD_MISMATCH",
      `The packet names previous packet ${packet.previousPacketHash ?? "null"} but the chain head for this artifact is ${expected ?? "null"}; a packet whose previous-hash does not match the current chain head is non-conformant on its face.`,
    );
  }
  const sealed = sealRecord(packet);
  await tx.run(
    "INSERT INTO lineage_packets (id, tenant_id, matter_id, artifact_ref, packet_hash, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    packet.packetId,
    packet.tenantId,
    packet.matterId,
    packet.artifactRef,
    packet.packetHash,
    sealed.json,
    sealed.hash,
    packet.createdAt,
  );
  return packet;
}

export async function recordLineagePacket(store: Store, tenantId: string, input: LineagePacketInput): Promise<LineagePacket> {
  return store.transaction(async (tx) => recordLineagePacketInTx(tx, tenantId, input));
}

/** The artifact's current chain state inside a transaction: packet
 * count and head hash, for a producing path about to append. */
export async function lineageChainStateInTx(tx: TxStore, tenantId: string, artifactRef: string): Promise<{ count: number; headHash: string | null }> {
  const packets = await packetsForArtifact(tx, tenantId, artifactRef);
  if (packets.length === 0) return { count: 0, headHash: null };
  return { count: packets.length, headHash: packetChainHead(packets)!.packetHash };
}

export interface LineagePacketChainView {
  artifactRef: string;
  /** Newest first, as the RFC's API sketch specifies for the chain read. */
  packets: LineagePacket[];
  chainOk: boolean;
  chainErrors: string[];
}

/** Newest-first ordering for the chain read. The chain itself is the
 * authority on order: packets link by previousPacketHash, so walking
 * the links from the genesis packet gives the formation order on any
 * store. Timestamps cannot do this job — formation steps routinely
 * share a createdAt millisecond, and the stores break such ties
 * differently (SQLite by rowid, Postgres by the translated id), which
 * is the divergence the PostgreSQL chain test caught. When the links
 * do not form a single path covering every packet (a broken or forked
 * chain — reported in the verdict, never hidden), fall back to a
 * deterministic createdAt-descending, packetId-descending order. */
function newestFirst(packets: LineagePacket[]): LineagePacket[] {
  const byPrevious = new Map<string | null, LineagePacket>();
  for (const p of packets) {
    if (!byPrevious.has(p.previousPacketHash)) byPrevious.set(p.previousPacketHash, p);
  }
  const genesisFirst: LineagePacket[] = [];
  const seen = new Set<string>();
  let cursor = byPrevious.get(null) ?? null;
  while (cursor !== null && !seen.has(cursor.packetHash)) {
    genesisFirst.push(cursor);
    seen.add(cursor.packetHash);
    cursor = byPrevious.get(cursor.packetHash) ?? null;
  }
  if (genesisFirst.length === packets.length) return genesisFirst.reverse();
  return [...packets].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return a.packetId < b.packetId ? 1 : -1;
  });
}

/** Read one artifact's chain (tenant-scoped), newest first, with the
 * chain walk's verdict attached — a broken chain is reported as a
 * finding, never silently re-ordered into looking whole. */
export async function listLineagePacketChain(store: Store, tenantId: string, matterId: string, artifactRef: string): Promise<LineagePacketChainView> {
  const packets = (await packetsForArtifact(store, tenantId, artifactRef)).filter((p) => p.matterId === matterId);
  if (packets.length === 0) return { artifactRef, packets: [], chainOk: true, chainErrors: [] };
  const walk = verifyLineagePacketChain(packets);
  return {
    artifactRef,
    packets: newestFirst(packets),
    chainOk: walk.ok,
    chainErrors: walk.errors,
  };
}

/** Read one packet by id (tenant-scoped), sealed-hash verified. */
export async function getLineagePacket(store: Store, tenantId: string, packetId: string): Promise<LineagePacket | null> {
  const row = await store.get<PacketRow>("SELECT record_json, record_hash FROM lineage_packets WHERE tenant_id = ? AND id = ?", tenantId, packetId);
  return row ? parseSealed(row) : null;
}
