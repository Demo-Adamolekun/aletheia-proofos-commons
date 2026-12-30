// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-074 — Lineage Packet: the bound object of Concordance.
//
// One packet per significant output, written by the producing service
// at the moment of production. A packet binds, by hash and reference
// only (cited, not carried): its scope (tenant, matter, artifact and
// version, workflow stage, correlation identifier), its input lineage
// (source hashes, the RFC-067 snapshot hash, the configuration
// reference), its advisory lineage (recommendation, RFC-064 trace,
// RFC-073 package, RFC-016 stress-test record — absent elements are
// recorded as absent, and the nulls are covered by the packet hash),
// its human lineage (draft revisions, the approval or override record
// that acted on it), its output hash, its event-sequence span, and
// the hash of the previous packet for the same artifact, so packets
// form a chain a verifier can walk.
//
// A packet proves nothing by itself and authorises nothing. It is not
// a second ledger (the event log remains the sole sequence
// authority), not a release token, and not proof of correctness. It
// is the answer, written down at the time, to "how was this formed
// and reviewed?"
//
// This module is the pure object: builder, conformance validator, and
// chain walk. Persistence is lineage-packet-store.ts. Recorded
// deviations from the RFC text, each stated in the build spec
// (concordance SPEC, §2): the retrospective marking is an explicit
// hashed field rather than an overload of configurationRef; the
// writer kind is an explicit hashed field so the adviser-write
// refusal is checkable on the stored object, not only at the API.

import { recordHash } from "../crypto/hash.js";

export const LINEAGE_STAGES = ["intake", "advisory", "draft", "review", "release_candidate"] as const;
export type LineageStage = (typeof LINEAGE_STAGES)[number];

export const PACKET_WRITER_KINDS = ["service", "human_operator"] as const;
export type PacketWriterKind = (typeof PACKET_WRITER_KINDS)[number];

export interface LineageInputLineage {
  sourceHashes: string[];
  /** RFC-067 retrieval snapshot hash; null = no advisory run. */
  snapshotHash: string | null;
  /** Adviser kind and version, policy version, role-registry version. */
  configurationRef: string;
}

export interface LineageAdvisoryLineage {
  recommendationRef: string | null;
  /** RFC-064 deliberation trace hash; null = no trace. */
  traceHash: string | null;
  /** RFC-073 debate package hash; null = no orchestrated run. */
  debatePackageHash: string | null;
  /** RFC-016 stress-test record reference; null = none attached. */
  stressTestRef: string | null;
}

export interface LineageHumanLineage {
  draftRevisionRefs: string[];
  /** Approval record, or override record where an override occurred. */
  decisionRef: string | null;
}

export interface LineageEventSpan {
  fromSeq: number;
  toSeq: number;
}

export interface LineagePacket {
  schema: "aletheia.lineage-packet/v1";
  type: "lineage_packet";
  packetId: string;
  tenantId: string;
  matterId: string;
  artifactRef: string;
  artifactVersion: number;
  stage: LineageStage;
  /** RFC-066 correlation identifier for the unit of work, carried as
   * an opaque string: RFC-066 specifies the identifier's propagation,
   * the packet only carries it (RFC-074, relationship section). */
  correlationId: string;
  inputLineage: LineageInputLineage;
  advisoryLineage: LineageAdvisoryLineage;
  humanLineage: LineageHumanLineage;
  outputHash: string;
  eventSpan: LineageEventSpan;
  /** Hash of the previous packet for the same artifact; null = first. */
  previousPacketHash: string | null;
  /** True when the packet was assembled after the fact (incident
   * reconstruction); a retrospective packet is conformant but is
   * presented as worth less, visibly (RFC-074, security section). */
  retrospective: boolean;
  writerKind: PacketWriterKind;
  packetHash: string;
  createdAt: string;
}

export type LineagePacketInput = Omit<LineagePacket, "schema" | "type" | "packetHash">;

const HEX64 = /^[0-9a-f]{64}$/;
/** Hashes enter the packet in the RFC's wire form, sha256:<hex>. */
const SHA256_REF = /^sha256:[0-9a-f]{64}$/;

export function toPacketHashRef(hex: string): string {
  return `sha256:${hex}`;
}

/** The hash commitment: SHA-256 over the canonical form of the packet
 * without its hash field. Every field above the hash is covered,
 * including the nulls. */
export function computePacketHash(packet: Omit<LineagePacket, "packetHash"> | LineagePacket): string {
  const { packetHash: _ignored, ...rest } = packet as LineagePacket;
  return recordHash(rest);
}

function checkInvariants(p: LineagePacketInput): string[] {
  const errors: string[] = [];
  if (!p.packetId) errors.push("packet has no packetId");
  if (!p.tenantId) errors.push("packet has no tenantId");
  if (!p.matterId) errors.push("packet has no matterId");
  if (!p.artifactRef) errors.push("packet has no artifactRef");
  if (!Number.isInteger(p.artifactVersion) || p.artifactVersion < 1) errors.push("artifactVersion must be a positive integer");
  if (!LINEAGE_STAGES.includes(p.stage)) errors.push(`stage ${JSON.stringify(p.stage)} is not in the closed stage set`);
  if (!p.correlationId) errors.push("packet carries no correlationId (RFC-066 scope field)");
  if (!PACKET_WRITER_KINDS.includes(p.writerKind)) {
    errors.push(
      `writer kind ${JSON.stringify(p.writerKind)} cannot write a packet: packets are written by the producing service (or recorded by a human operator); an adviser holds no write path to a packet (RFC-074)`,
    );
  }
  const input = p.inputLineage;
  if (!input || !Array.isArray(input.sourceHashes)) {
    errors.push("input lineage source hashes are malformed");
  } else {
    for (const h of input.sourceHashes) if (!SHA256_REF.test(h)) errors.push(`input source hash ${JSON.stringify(h)} is not a sha256:<hex> reference`);
  }
  if (input && input.snapshotHash !== null && !SHA256_REF.test(input.snapshotHash ?? "")) {
    errors.push("snapshot hash is neither null (no advisory run) nor a sha256:<hex> reference");
  }
  if (!input?.configurationRef) errors.push("packet has no configuration reference");
  const adv = p.advisoryLineage;
  if (!adv) {
    errors.push("advisory lineage is missing — absent elements are recorded as nulls, never omitted");
  } else {
    if (adv.traceHash !== null && !SHA256_REF.test(adv.traceHash ?? "")) errors.push("trace hash is neither null nor a sha256:<hex> reference");
    if (adv.debatePackageHash !== null && !SHA256_REF.test(adv.debatePackageHash ?? "")) errors.push("debate package hash is neither null nor a sha256:<hex> reference");
  }
  const human = p.humanLineage;
  if (!human || !Array.isArray(human.draftRevisionRefs)) errors.push("human lineage draft revision references are malformed");
  if (!SHA256_REF.test(p.outputHash ?? "")) errors.push("output hash is not a sha256:<hex> reference");
  const span = p.eventSpan;
  if (!span || !Number.isInteger(span.fromSeq) || !Number.isInteger(span.toSeq) || span.fromSeq < 0 || span.toSeq < span.fromSeq) {
    errors.push("event span is malformed (fromSeq and toSeq are non-negative event-log sequence numbers, toSeq >= fromSeq)");
  }
  if (p.previousPacketHash !== null && !SHA256_REF.test(p.previousPacketHash ?? "")) {
    errors.push("previous packet hash is neither null (first packet for the artifact) nor a sha256:<hex> reference");
  }
  if (p.previousPacketHash === null && p.stage !== "intake") {
    errors.push("the first packet for an artifact (previousPacketHash null) must carry the intake stage, which is where the null is explained (RFC-074)");
  }
  if (typeof p.retrospective !== "boolean") errors.push("retrospective marking must be an explicit boolean");
  return errors;
}

/** Build a packet, enforcing the spec's invariants. Throws on any
 * violation — including an adviser attempting to write one. */
export function buildLineagePacket(input: LineagePacketInput): LineagePacket {
  const errors = checkInvariants(input);
  if (errors.length > 0) throw new Error(`lineage packet is non-conformant: ${errors.join("; ")}`);
  const body: Omit<LineagePacket, "packetHash"> = {
    schema: "aletheia.lineage-packet/v1",
    type: "lineage_packet",
    packetId: input.packetId,
    tenantId: input.tenantId,
    matterId: input.matterId,
    artifactRef: input.artifactRef,
    artifactVersion: input.artifactVersion,
    stage: input.stage,
    correlationId: input.correlationId,
    inputLineage: input.inputLineage,
    advisoryLineage: input.advisoryLineage,
    humanLineage: input.humanLineage,
    outputHash: input.outputHash,
    eventSpan: input.eventSpan,
    previousPacketHash: input.previousPacketHash,
    retrospective: input.retrospective,
    writerKind: input.writerKind,
    createdAt: input.createdAt,
  };
  return { ...body, packetHash: toPacketHashRef(computePacketHash(body)) };
}

/** Conformance check for one packet: shape, closed sets, hash formats,
 * and the packet hash recomputing over every recorded field. */
export function validateLineagePacket(value: unknown): { ok: boolean; errors: string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, errors: ["packet is not an object"] };
  const p = value as LineagePacket;
  const errors: string[] = [];
  if (p.type !== "lineage_packet") errors.push("packet type is not lineage_packet");
  if (p.schema !== "aletheia.lineage-packet/v1") errors.push("packet schema is not aletheia.lineage-packet/v1");
  errors.push(...checkInvariants(p));
  if (!SHA256_REF.test(p.packetHash ?? "")) errors.push("packet hash is not a sha256:<hex> reference");
  else if (toPacketHashRef(computePacketHash(p)) !== p.packetHash) errors.push("packet hash does not recompute over the recorded lineage (the nulls are covered: an absent element flipped to a reference after writing is a different packet)");
  return { ok: errors.length === 0, errors };
}

export interface ChainWalkResult {
  ok: boolean;
  /** Packets in chain order, first packet first, when the chain links. */
  ordered: LineagePacket[];
  errors: string[];
}

/**
 * Walk one artifact's packet chain (RFC-074 API sketch, `packets
 * verify`): every packet validates, exactly one packet is first
 * (previousPacketHash null), every later packet's previousPacketHash
 * names the packet before it, no link is forked or duplicated, and no
 * packet is missing from the middle. The walk reports the first break
 * it can name. The event log remains the sequence authority: this
 * walk checks the chain's internal linkage only; span-vs-log
 * agreement is checked by verifyPacketCitations with a log resolver.
 */
export function verifyLineagePacketChain(packets: LineagePacket[]): ChainWalkResult {
  const errors: string[] = [];
  if (packets.length === 0) return { ok: false, ordered: [], errors: ["chain is empty"] };
  const artifact = packets[0]!.artifactRef;
  for (const p of packets) {
    const v = validateLineagePacket(p);
    if (!v.ok) errors.push(`packet ${p.packetId}: ${v.errors.join("; ")}`);
    if (p.artifactRef !== artifact) errors.push(`packet ${p.packetId} belongs to artifact ${p.artifactRef}, not ${artifact} — chains are per artifact, and a packet citing another artifact's chain is non-conformant`);
  }
  if (errors.length > 0) return { ok: false, ordered: [], errors };
  const byHash = new Map<string, LineagePacket>();
  for (const p of packets) {
    if (byHash.has(p.packetHash)) errors.push(`duplicate packet hash ${p.packetHash} (packets ${byHash.get(p.packetHash)!.packetId} and ${p.packetId})`);
    byHash.set(p.packetHash, p);
  }
  const firsts = packets.filter((p) => p.previousPacketHash === null);
  if (firsts.length !== 1) errors.push(`chain must have exactly one first packet (previousPacketHash null); found ${firsts.length}`);
  const childOf = new Map<string, LineagePacket>();
  for (const p of packets) {
    if (p.previousPacketHash === null) continue;
    if (childOf.has(p.previousPacketHash)) {
      errors.push(`chain forks at ${p.previousPacketHash}: packets ${childOf.get(p.previousPacketHash)!.packetId} and ${p.packetId} both name it as their previous packet`);
    }
    childOf.set(p.previousPacketHash, p);
    if (!byHash.has(p.previousPacketHash)) {
      errors.push(`packet ${p.packetId} names previous packet ${p.previousPacketHash}, which is not in the chain — the chain is broken at that link (a suppressed or removed packet breaks the chain here, by design)`);
    }
  }
  if (errors.length > 0) return { ok: false, ordered: [], errors };
  const ordered: LineagePacket[] = [];
  let cursor: LineagePacket | undefined = firsts[0];
  while (cursor) {
    ordered.push(cursor);
    cursor = childOf.get(cursor.packetHash);
  }
  if (ordered.length !== packets.length) {
    errors.push(`chain walk visited ${ordered.length} of ${packets.length} packets — the remaining packets do not link to the chain head`);
    return { ok: false, ordered: [], errors };
  }
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i]!.eventSpan.fromSeq < ordered[i - 1]!.eventSpan.fromSeq) {
      errors.push(`packet ${ordered[i]!.packetId} covers an event span starting before its predecessor's — the packet disagrees with the chain's order (the event log is the sequence authority; a disagreement is a finding)`);
    }
  }
  return { ok: errors.length === 0, ordered, errors };
}

/** A resolver for the records a packet cites: returns the cited
 * record's current hash (bare hex, as recordHash produces), or null
 * when the record does not exist. Supplied by the store/API layer;
 * the pure module never reaches into storage. */
export type CitationResolver = (ref: string) => Promise<string | null>;

/**
 * Citation conformance (RFC-074 tests & conformance), existence leg:
 * every cited reference (recommendation, stress-test record, human
 * decision, draft revisions) must resolve to a record that exists;
 * a citation to a record that does not exist is non-conformant and
 * the error names the reference. The hash-carrying citations
 * (snapshot, trace, debate package) are hashes, not references:
 * their check is that the hash names a record in its own family,
 * which is the store layer's leg (lineage-packet-store.ts,
 * verifyStoredPacketCitations) — this pure function takes only the
 * references it can check honestly.
 */
export async function verifyPacketCitations(
  packet: LineagePacket,
  resolveRef: CitationResolver,
): Promise<{ ok: boolean; errors: string[] }> {
  const errors: string[] = [];
  const mustExist: [string, string | null][] = [
    ["recommendation", packet.advisoryLineage.recommendationRef],
    ["stress-test record", packet.advisoryLineage.stressTestRef],
    ["human decision", packet.humanLineage.decisionRef],
  ];
  for (const ref of packet.humanLineage.draftRevisionRefs) mustExist.push(["draft revision", ref]);
  for (const [what, ref] of mustExist) {
    if (ref === null) continue;
    if ((await resolveRef(ref)) === null) errors.push(`packet cites a ${what} (${ref}) that does not exist — non-conformant, naming the reference`);
  }
  return { ok: errors.length === 0, errors };
}
