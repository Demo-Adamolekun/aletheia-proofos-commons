// RFC-074 — Lineage Packet: the conformance vectors the RFC's Tests &
// conformance section names, run against the pure builder, validator
// and chain walk. Hash vectors, chain vectors, citation vectors, and
// honesty vectors. Persistence and API behaviour are covered by the
// integration suite at landing (tests/integration/lineage-packet-api
// .test.ts, a PATCH-POINTS item — the store's transaction discipline
// needs the app harness).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildLineagePacket,
  computePacketHash,
  toPacketHashRef,
  validateLineagePacket,
  verifyLineagePacketChain,
  verifyPacketCitations,
  type LineagePacket,
  type LineagePacketInput,
} from "../../src/server/domain/lineage-packet.js";

const H = (c: string) => `sha256:${c.repeat(64)}`;

const baseInput: LineagePacketInput = {
  packetId: "packet_11111111-1111-4111-8111-111111111111",
  tenantId: "tenant_default",
  matterId: "matter_22222222-2222-4222-8222-222222222222",
  artifactRef: "record_33333333-3333-4333-8333-333333333333",
  artifactVersion: 1,
  stage: "intake",
  correlationId: "corr_44444444-4444-4444-8444-444444444444",
  inputLineage: { sourceHashes: [H("a")], snapshotHash: null, configurationRef: "template:template@1.0.0; policy:v1" },
  advisoryLineage: { recommendationRef: null, traceHash: null, debatePackageHash: null, stressTestRef: null },
  humanLineage: { draftRevisionRefs: [], decisionRef: null },
  outputHash: H("b"),
  eventSpan: { fromSeq: 1, toSeq: 4 },
  previousPacketHash: null,
  retrospective: false,
  writerKind: "service",
  createdAt: "2026-12-27T00:00:00.000Z",
};

function packet(overrides: Partial<LineagePacketInput>): LineagePacket {
  return buildLineagePacket({ ...baseInput, ...overrides });
}

function chainOfThree(): LineagePacket[] {
  const p1 = packet({});
  const p2 = packet({
    packetId: "packet_55555555-5555-4555-8555-555555555555",
    artifactVersion: 2,
    stage: "advisory",
    advisoryLineage: { recommendationRef: "record_rec1", traceHash: H("c"), debatePackageHash: null, stressTestRef: null },
    inputLineage: { sourceHashes: [H("a")], snapshotHash: H("d"), configurationRef: "template:template@1.0.0; policy:v1" },
    outputHash: H("e"),
    eventSpan: { fromSeq: 5, toSeq: 9 },
    previousPacketHash: p1.packetHash,
    createdAt: "2026-12-27T01:00:00.000Z",
  });
  const p3 = packet({
    packetId: "packet_66666666-6666-4666-8666-666666666666",
    artifactVersion: 3,
    stage: "review",
    humanLineage: { draftRevisionRefs: ["record_rev1"], decisionRef: "record_dec1" },
    outputHash: H("f"),
    eventSpan: { fromSeq: 10, toSeq: 12 },
    previousPacketHash: p2.packetHash,
    createdAt: "2026-12-27T02:00:00.000Z",
  });
  return [p1, p2, p3];
}

// --- Hash vectors ---

test("a built packet validates and its hash recomputes", () => {
  const p = packet({});
  assert.equal(p.packetHash, toPacketHashRef(computePacketHash(p)));
  const v = validateLineagePacket(p);
  assert.equal(v.ok, true, JSON.stringify(v));
});

test("any lineage field altered breaks the hash (non-conformant)", () => {
  const p = packet({});
  const tampered: LineagePacket = { ...p, outputHash: H("9") };
  const v = validateLineagePacket(tampered);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("hash")), JSON.stringify(v.errors));
});

test("a null flipped to a reference after writing breaks the hash — the nulls are covered", () => {
  const p = packet({});
  const tampered: LineagePacket = {
    ...p,
    advisoryLineage: { ...p.advisoryLineage, recommendationRef: "record_late" },
  };
  const v = validateLineagePacket(tampered);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("hash")), JSON.stringify(v.errors));
});

test("a malformed hash reference is rejected at build time", () => {
  assert.throws(() => packet({ outputHash: "not-a-hash" }), /output hash/);
});

// --- Honesty vectors ---

test("a human-only output's packet (advisory lineage all null) is conformant", () => {
  const p = packet({});
  assert.equal(p.advisoryLineage.recommendationRef, null);
  assert.equal(validateLineagePacket(p).ok, true);
});

test("a retrospectively written packet is conformant and carries its marking in the hashed body", () => {
  const p = packet({ retrospective: true });
  assert.equal(p.retrospective, true);
  assert.equal(validateLineagePacket(p).ok, true);
  const unmarked: LineagePacket = { ...p, retrospective: false };
  assert.equal(validateLineagePacket(unmarked).ok, false);
});

test("an adviser attempting to write a packet is refused at build time", () => {
  assert.throws(
    () => packet({ writerKind: "advisor" as never }),
    /adviser holds no write path/,
  );
});

test("the first packet for an artifact must carry the intake stage", () => {
  assert.throws(() => packet({ stage: "draft" }), /intake/);
});

// --- Chain vectors ---

test("a three-packet chain for one artifact walks clean, in order", () => {
  const chain = chainOfThree();
  const walk = verifyLineagePacketChain([chain[2]!, chain[0]!, chain[1]!]);
  assert.equal(walk.ok, true, JSON.stringify(walk.errors));
  assert.deepEqual(walk.ordered.map((p) => p.packetId), chain.map((p) => p.packetId));
});

test("the middle packet removed: the walk reports the break at the correct link", () => {
  const [p1, , p3] = chainOfThree() as [LineagePacket, LineagePacket, LineagePacket];
  const walk = verifyLineagePacketChain([p1, p3]);
  assert.equal(walk.ok, false);
  assert.ok(walk.errors.some((e) => e.includes(p3.packetId) && e.includes("broken at that link")), JSON.stringify(walk.errors));
});

test("a packet citing another artifact's chain head is non-conformant in that chain's walk", () => {
  const [p1] = chainOfThree() as [LineagePacket];
  const foreign = packet({
    packetId: "packet_77777777-7777-4777-8777-777777777777",
    artifactRef: "record_99999999-9999-4999-8999-999999999999",
    stage: "advisory",
    previousPacketHash: p1.packetHash,
    eventSpan: { fromSeq: 5, toSeq: 6 },
    createdAt: "2026-12-27T03:00:00.000Z",
  });
  const walk = verifyLineagePacketChain([p1, foreign]);
  assert.equal(walk.ok, false);
  assert.ok(walk.errors.some((e) => e.includes("per artifact")), JSON.stringify(walk.errors));
});

test("a forked chain (two packets naming the same predecessor) is non-conformant", () => {
  const [p1, p2] = chainOfThree() as [LineagePacket, LineagePacket];
  const fork = packet({
    packetId: "packet_88888888-8888-4888-8888-888888888888",
    artifactVersion: 2,
    stage: "advisory",
    outputHash: H("7"),
    eventSpan: { fromSeq: 5, toSeq: 8 },
    previousPacketHash: p1.packetHash,
    createdAt: "2026-12-27T01:30:00.000Z",
  });
  const walk = verifyLineagePacketChain([p1, p2, fork]);
  assert.equal(walk.ok, false);
  assert.ok(walk.errors.some((e) => e.includes("forks")), JSON.stringify(walk.errors));
});

// --- Citation vectors ---

test("every cited record resolving: citation check passes", async () => {
  const [, , p3] = chainOfThree() as [LineagePacket, LineagePacket, LineagePacket];
  const known = new Set(["record_rev1", "record_dec1"]);
  const r = await verifyPacketCitations(p3, async (ref) => (known.has(ref) ? "0".repeat(64) : null));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
});

test("a cited record that does not exist is non-conformant, naming the reference", async () => {
  const [, , p3] = chainOfThree() as [LineagePacket, LineagePacket, LineagePacket];
  const r = await verifyPacketCitations(p3, async () => null);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("record_dec1")), JSON.stringify(r.errors));
});

// --- No-score / quarantine guard ---

test("a packet carries no score-shaped fields (synthetic lineage only; no per-person scores, no quarantined indices)", () => {
  const p = packet({});
  const keys = JSON.stringify(Object.keys(p)).toLowerCase();
  for (const banned of ["score", "index", "person"]) {
    assert.ok(!keys.includes(banned), `packet field set must not contain ${banned}`);
  }
});
