// Unit tests for the Clause Integrity Graph's pure rules (RFC-014) and the
// Source Anchor span/stale rules (RFC-052): deterministic chain resolution,
// sensitivity redaction, span extraction, and the derived anchor-stale set.
// Pure: no I/O — the store-level behaviour is covered by
// tests/integration/clause-graph-api.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chainOf,
  latestPerChain,
  redactNodeFields,
  resolveAt,
  resolveLatest,
  stricterSensitivity,
  type GraphNodeRecord,
} from "../../src/server/graph/integrity-graph.js";
import {
  deriveAnchorStale,
  extractSpan,
  SourceAnchorError,
  type AnchorCitationRecord,
  type SourceAnchorRecord,
  type SourceSupersessionRecord,
} from "../../src/server/graph/source-anchors.js";

function node(nodeId: string, versionId: number, lineageParent: string | null, createdAt: string): GraphNodeRecord {
  return {
    tenantId: "default",
    nodeId,
    versionId,
    nodeType: "clause",
    lineageParent,
    sensitivity: "internal",
    tags: [],
    fields: {},
    fieldSensitivity: {},
    recordedBy: "admin",
    createdAt,
    updatedAt: createdAt,
  };
}

// A four-version chain: v1 → v2 → v3, with v4 branching from v2 (a forked
// redraft). Resolution must still be deterministic.
const CHAIN: GraphNodeRecord[] = [
  node("CL_1_v1", 1, null, "2026-01-01T00:00:00.000Z"),
  node("CL_1_v2", 2, "CL_1_v1", "2026-02-01T00:00:00.000Z"),
  node("CL_1_v3", 3, "CL_1_v2", "2026-03-01T00:00:00.000Z"),
  node("CL_1_v4", 4, "CL_1_v2", "2026-04-01T00:00:00.000Z"),
  node("PK_1_v1", 1, null, "2026-01-15T00:00:00.000Z"),
];

test("chain resolution: the chain contains every version reachable through lineage", () => {
  const chain = chainOf(CHAIN, "CL_1_v3");
  assert.deepEqual(
    chain.map((n) => n.nodeId),
    ["CL_1_v1", "CL_1_v2", "CL_1_v3", "CL_1_v4"],
  );
  assert.deepEqual(chainOf(CHAIN, "MISSING"), []);
});

test("chain resolution: latest is the greatest version, from any starting version", () => {
  assert.equal(resolveLatest(CHAIN, "CL_1_v1")?.nodeId, "CL_1_v4");
  assert.equal(resolveLatest(CHAIN, "CL_1_v3")?.nodeId, "CL_1_v4");
  assert.equal(resolveLatest(CHAIN, "PK_1_v1")?.nodeId, "PK_1_v1");
  assert.equal(resolveLatest(CHAIN, "MISSING"), null);
});

test("chain resolution: a time-bound read returns the version current at that time", () => {
  assert.equal(resolveAt(CHAIN, "CL_1_v1", "2026-01-15T00:00:00.000Z")?.nodeId, "CL_1_v1");
  assert.equal(resolveAt(CHAIN, "CL_1_v1", "2026-02-15T00:00:00.000Z")?.nodeId, "CL_1_v2");
  assert.equal(resolveAt(CHAIN, "CL_1_v1", "2025-12-31T00:00:00.000Z"), null);
});

test("chain resolution: latest per chain groups distinct chains", () => {
  const latest = latestPerChain(CHAIN);
  assert.deepEqual(
    latest.map((n) => n.nodeId).sort(),
    ["CL_1_v4", "PK_1_v1"],
  );
});

test("redaction: the stricter of node ceiling and field label wins", () => {
  assert.equal(stricterSensitivity("public", "restricted"), "restricted");
  assert.equal(stricterSensitivity("confidential", "internal"), "confidential");
  const { fields, redactedFields } = redactNodeFields({
    sensitivity: "internal",
    fieldSensitivity: { secret: "restricted", note: "public" },
    fields: { title: "Fees clause", secret: "account 123", note: "see policy", ceiling: "internal value" },
  });
  assert.equal(fields.title, "Fees clause");
  assert.equal(fields.secret, "[redacted]");
  assert.equal(fields.note, "see policy");
  assert.equal(fields.ceiling, "internal value");
  assert.deepEqual(redactedFields, ["secret"]);
});

test("redaction: a confidential node ceiling redacts every field", () => {
  const { fields, redactedFields } = redactNodeFields({
    sensitivity: "confidential",
    fieldSensitivity: {},
    fields: { a: "1", b: "2" },
  });
  assert.deepEqual(fields, { a: "[redacted]", b: "[redacted]" });
  assert.deepEqual(redactedFields, ["a", "b"]);
});

const BODY = "line one\nline two has the fee\nline three";

test("span extraction: character ranges are half-open", () => {
  assert.equal(extractSpan(BODY, { charStart: 9, charEnd: 17 }), "line two");
  assert.equal(extractSpan(BODY, { charStart: 0, charEnd: 4 }), "line");
});

test("span extraction: line ranges are 1-based and inclusive", () => {
  assert.equal(extractSpan(BODY, { lineStart: 2, lineEnd: 2 }), "line two has the fee");
  assert.equal(extractSpan(BODY, { lineStart: 1, lineEnd: 3 }), BODY);
});

test("span extraction: a character range takes precedence over a line range", () => {
  assert.equal(extractSpan(BODY, { charStart: 0, charEnd: 4, lineStart: 3, lineEnd: 3 }), "line");
});

test("span extraction: out-of-range coordinates are refused, never normalised", () => {
  for (const location of [{ charStart: 0, charEnd: 999 }, { charStart: -1, charEnd: 2 }, { charStart: 5, charEnd: 5 }, { lineStart: 0, lineEnd: 1 }, { lineStart: 2, lineEnd: 9 }]) {
    assert.throws(() => extractSpan(BODY, location), (err: unknown) => err instanceof SourceAnchorError && err.code === "ANCHOR_LOCATION_OUT_OF_RANGE");
  }
  assert.throws(() => extractSpan(BODY, {}), (err: unknown) => err instanceof SourceAnchorError && err.code === "ANCHOR_LOCATION_REQUIRED");
});

function anchor(id: string, sourceId: string, hash: string): SourceAnchorRecord {
  return {
    id,
    tenantId: "default",
    matterId: "M1",
    sourceId,
    sourceContentHash: hash,
    location: { charStart: 0, charEnd: 4 },
    extractedTextHash: "x".repeat(64),
    extractionMethod: "human",
    extractedByActorId: "admin",
    modelRunId: null,
    packetId: "PK_1",
    recordedBy: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function citation(id: string, anchorIds: string[]): AnchorCitationRecord {
  return {
    id,
    tenantId: "default",
    matterId: "M1",
    subjectKind: "fact",
    subjectId: `F-${id}`,
    basis: "extracted",
    assertedBasis: null,
    anchorIds,
    recordedBy: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

const SUPERSESSION: SourceSupersessionRecord = {
  id: "sup_1",
  tenantId: "default",
  matterId: "M1",
  sourceId: "contract",
  fromHash: "a".repeat(64),
  toHash: "b".repeat(64),
  rationale: "Corrected contract scan",
  recordedBy: "admin",
  createdAt: "2026-02-01T00:00:00.000Z",
};

test("anchor-stale derivation: exactly the anchors on the superseded version, and their citations", () => {
  const anchors = [anchor("A1", "contract", "a".repeat(64)), anchor("A2", "contract", "b".repeat(64)), anchor("A3", "letter", "a".repeat(64))];
  const citations = [citation("C1", ["A1"]), citation("C2", ["A2"]), citation("C3", ["A1", "A2"])];
  const stale = deriveAnchorStale(anchors, citations, [SUPERSESSION]);
  assert.deepEqual(
    stale.anchors.map((a) => a.id),
    ["A1"],
  );
  assert.deepEqual(
    stale.citations.map((c) => c.id),
    ["C1", "C3"],
  );
});

test("anchor-stale derivation: a supersession for another source or matter marks nothing", () => {
  const anchors = [anchor("A1", "contract", "a".repeat(64))];
  const other: SourceSupersessionRecord = { ...SUPERSESSION, sourceId: "letter" };
  assert.deepEqual(deriveAnchorStale(anchors, [citation("C1", ["A1"])], [other]), { anchors: [], citations: [] });
});
