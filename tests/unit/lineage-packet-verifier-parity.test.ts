// SPDX-License-Identifier: MPL-2.0
// RFC-074 LP-2 — verifier parity for the Lineage Packet chain walk:
// the shared conformance vectors (tests/fixtures/lineage-packets/
// chain.json) are run through the server module and the JS offline
// verifier (core/verify-core.js) and both must return the recorded
// verdict, with the recorded error wording, on every case. The
// Python verifier runs the same fixture in
// verifier/python/test_aletheia_verify.py.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyLineagePacketChain, type LineagePacket } from "../../src/server/domain/lineage-packet.js";
import { verifyLineagePacketChain as verifyLineagePacketChainJs } from "../../core/verify-core.js";

interface FixtureCase {
  name: string;
  packets: LineagePacket[];
  expectedOk: boolean;
  expectedErrorIncludes: string | null;
}

const fixture = JSON.parse(readFileSync("tests/fixtures/lineage-packets/chain.json", "utf8")) as { cases: FixtureCase[] };

test("verifier parity: server and JS offline verifier agree on every shared vector", async () => {
  assert.ok(fixture.cases.length >= 4);
  for (const c of fixture.cases) {
    const server = verifyLineagePacketChain(c.packets);
    assert.equal(server.ok, c.expectedOk, `server: ${c.name}: ${JSON.stringify(server.errors)}`);
    if (c.expectedErrorIncludes) assert.ok(server.errors.some((e) => e.includes(c.expectedErrorIncludes!)), `server: ${c.name}`);
    const js = await verifyLineagePacketChainJs(c.packets);
    assert.equal(js.ok, c.expectedOk, `js verifier: ${c.name}: ${JSON.stringify(js.errors)}`);
    if (c.expectedErrorIncludes) assert.ok(js.errors.some((e: string) => e.includes(c.expectedErrorIncludes!)), `js verifier: ${c.name}`);
    assert.deepEqual(js.errors, server.errors, `verdict wording must agree exactly: ${c.name}`);
  }
});
