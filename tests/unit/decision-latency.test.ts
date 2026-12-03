// Decision latency: the raw-hours interval from matter intake to the
// finalized draft (canon §23's one adopted operational measure). It is a
// recorded interval, never an index or a score; these tests pin the pure
// computation's edges.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { decisionLatencyHours } from "../../src/server/proofspine/ledger.js";

describe("decision latency (raw hours)", () => {
  test("exact intervals", () => {
    assert.equal(decisionLatencyHours("2026-01-01T00:00:00.000Z", "2026-01-02T12:00:00.000Z"), 36);
    assert.equal(decisionLatencyHours("2026-01-01T00:00:00.000Z", "2026-01-01T00:30:00.000Z"), 0.5);
    assert.equal(decisionLatencyHours("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"), 0);
  });

  test("missing or unparseable endpoints give null, never an estimate", () => {
    assert.equal(decisionLatencyHours("", "2026-01-01T00:00:00.000Z"), null);
    assert.equal(decisionLatencyHours("2026-01-01T00:00:00.000Z", "not-a-date"), null);
    assert.equal(decisionLatencyHours("not-a-date", "also-not-a-date"), null);
  });

  test("a finalized time before intake gives null, never a negative value", () => {
    assert.equal(decisionLatencyHours("2026-01-02T00:00:00.000Z", "2026-01-01T00:00:00.000Z"), null);
  });
});
