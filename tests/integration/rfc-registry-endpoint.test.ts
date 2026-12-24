// GET /api/rfcs — the specification registry endpoint.
//
// Session-gated read-only reference data (same access class as /api/meta):
// the registry generated from docs/rfcs/, served exactly as generated. The
// endpoint presents specifications and their RFC-031 maturity — every RFC at
// M1, Specified, not implemented — and nothing else.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

test("GET /api/rfcs requires a session", async () => {
  const env = await startTestEnv();
  try {
    const res = await env.client().get("/api/rfcs");
    assert.equal(res.status, 401);
  } finally {
    await env.close();
  }
});

test("GET /api/rfcs serves the generated registry with M1 discipline intact", async () => {
  const env = await startTestEnv();
  try {
    const c = await env.as("caseworker");
    const res = await c.get("/api/rfcs");
    assert.equal(res.status, 200);
    const registry = res.body.registry;
    assert.equal(registry.rfcs.length, 68);
    assert.equal(registry.rfcs[0].id, "RFC-001");
    assert.equal(registry.rfcs[61].id, "RFC-062");
    assert.equal(registry.rfcs[62].id, "RFC-063");
    assert.equal(registry.rfcs[63].id, "RFC-067");
    assert.equal(registry.rfcs[64].id, "RFC-069");
    assert.equal(registry.rfcs[65].id, "RFC-071");
    assert.equal(registry.rfcs[66].id, "RFC-073");
    assert.equal(registry.rfcs[67].id, "RFC-075");
    for (const rfc of registry.rfcs) {
      assert.equal(rfc.maturity, "M1", `${rfc.id} served at M1`);
      assert.equal(rfc.maturityLabel, "M1 — Specified");
    }
    assert.deepEqual(
      registry.concepts.map((x: { name: string }) => x.name),
      ["Pattern Integrity Score", '"fractal indexing"', "Compliance Load Index"],
    );
    assert.match(registry.governingNote, /not implemented in v22/);
  } finally {
    await env.close();
  }
});
