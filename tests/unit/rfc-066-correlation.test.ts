// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-066 — Correlation identifiers across the custody chain (unit level).
//
// The identifier is issued at the edge (or honoured from a trusted internal
// caller and recorded as supplied), stamped into the payload of every chain
// event — the payload is inside the event hash, so correlation is part of
// what the chain attests — inherited by asynchronous work from the record
// that caused it, and enumerated in every export's VerificationManifest.
// The identifier authorises nothing; these tests pin the mechanics and the
// verifier's enumeration check (JS core here; the Python mirror carries the
// same vectors in verifier/python/test_aletheia_verify.py).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkCorrelationScope,
  correlationCoverage,
  eventCorrelation,
  findInheritedScope,
  isCorrelationId,
  newCorrelationScope,
  stampCorrelation,
  withCorrelation,
  currentCorrelation,
  type CorrelationScope,
} from "../../src/server/correlation.js";
import type { ChainEvent } from "../../src/server/events.js";
import { verifyPackage } from "../../core/verify-core.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}
const repoRoot = findRoot();
const syntheticPkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
const syntheticKeys = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-public-keys.json"), "utf8"));

function fakeEvent(payload: Record<string, unknown>, seq = 1): ChainEvent {
  return {
    scope: "system",
    seq,
    eventId: `evt_${seq}`,
    type: "test.event",
    actorId: null,
    subjectType: "system",
    subjectId: "sys",
    subjectHash: null,
    payload,
    prevHash: null,
    eventHash: "0".repeat(64),
    createdAt: "2026-12-02T00:00:00.000Z",
  } as unknown as ChainEvent;
}

test("RFC-066: correlation identifiers are well-formed and origins are a closed set", () => {
  const edge = newCorrelationScope("edge");
  assert.equal(isCorrelationId(edge.correlationId), true);
  assert.equal(edge.origin, "edge");
  assert.equal(edge.parentCorrelationId, null);
  assert.equal(edge.originatingRecordRef, null);
  assert.deepEqual(checkCorrelationScope(edge), edge);
  assert.equal(isCorrelationId("corr_short"), false);
  assert.equal(isCorrelationId("req_12345678"), false);
  assert.equal(isCorrelationId(""), false);
  assert.equal(isCorrelationId(42), false);
  assert.throws(() => checkCorrelationScope({ correlationId: "corr_12345678", origin: "guessed" }), /origin/);
  assert.throws(() => checkCorrelationScope({ correlationId: "nope", origin: "edge" }), /malformed/);
  assert.throws(() => checkCorrelationScope(null), /object/);
  assert.throws(() => checkCorrelationScope({ correlationId: "corr_12345678", origin: "edge", parentCorrelationId: "bad" }), /parentCorrelationId/);
});

test("RFC-066: stamping never overwrites an identifier already on the record", () => {
  const scope = newCorrelationScope("edge");
  const stamped = stampCorrelation({ kind: "x" }, scope);
  assert.equal((stamped["correlation"] as CorrelationScope).correlationId, scope.correlationId);
  const again = stampCorrelation(stamped, newCorrelationScope("edge"));
  assert.equal((again["correlation"] as CorrelationScope).correlationId, scope.correlationId);
  // A pre-existing value stays untouched even when malformed; readers then
  // report the event as carrying no valid scope rather than papering over it.
  const malformed = stampCorrelation({ correlation: { correlationId: "bad" } }, scope);
  assert.equal(eventCorrelation(fakeEvent(malformed)), null);
  assert.equal(eventCorrelation(fakeEvent(stamped))?.correlationId, scope.correlationId);
  assert.equal(eventCorrelation(fakeEvent({})), null);
});

test("RFC-066: the ambient context is what the event writers stamp", async () => {
  const scope = newCorrelationScope("internal_caller");
  const payload = await withCorrelation(scope, async () => {
    const ambientScope = currentCorrelation();
    assert.equal(ambientScope?.correlationId, scope.correlationId);
    return stampCorrelation({ a: 1 }, ambientScope!);
  });
  assert.equal((payload["correlation"] as CorrelationScope).origin, "internal_caller");
  assert.equal(currentCorrelation(), null, "context does not leak outside the request");
});

test("RFC-066: inheritance is found by record, newest first, never by clock", () => {
  const older = newCorrelationScope("edge");
  const newer = newCorrelationScope("internal_caller");
  const rows = [
    { payload: { executionId: "exe_1", correlation: { ...newer } }, eventId: "evt_9" },
    { payload: { executionId: "exe_2" }, eventId: "evt_8" },
    { payload: { executionId: "exe_1", correlation: { ...older } }, eventId: "evt_7" },
    { payload: { note: "no correlation here" }, eventId: "evt_6" },
  ];
  const found = findInheritedScope(rows, "exe_1", ["executionId"]);
  assert.equal(found?.correlationId, newer.correlationId);
  assert.equal(found?.origin, "inherited");
  assert.equal(found?.originatingRecordRef, "evt_9");
  assert.equal(findInheritedScope(rows, "exe_missing", ["executionId"]), null);
  assert.equal(findInheritedScope(rows, "exe_2", ["executionId"]), null, "a referencing event without a scope inherits nothing");
  assert.equal(findInheritedScope([], "exe_1", ["executionId"]), null);
});

test("RFC-066: coverage separates carried from pre-adoption events honestly", () => {
  const scope = newCorrelationScope("edge");
  const events = [fakeEvent({ correlation: { ...scope } }, 1), fakeEvent({}, 2), fakeEvent({ correlation: { correlationId: "bad" } }, 3)];
  const cov = correlationCoverage(events);
  assert.equal(cov.total, 3);
  assert.equal(cov.withCorrelation, 1);
  assert.deepEqual(
    cov.withoutCorrelation.map((e) => e.seq),
    [2, 3],
  );
  assert.deepEqual(cov.correlationIds, [scope.correlationId]);
  assert.equal(correlationCoverage([fakeEvent({ correlation: { ...scope } })]).withoutCorrelation.length, 0);
});

test("RFC-066 verifier: a package predating adoption reports correlation unchecked, never passed", async () => {
  const r = await verifyPackage(structuredClone(syntheticPkg), { trustedKeys: syntheticKeys });
  const corr = r.checks.filter((c) => c.id === "correlation");
  assert.equal(corr.length, 1);
  assert.equal(corr[0]!.severity, "warning");
  assert.match(corr[0]!.message, /unchecked/);
});

test("RFC-066 verifier: an event carrying an unlisted identifier is an error; listing it passes", async () => {
  const id = "corr_verifier066aa";
  const carriedScope = { correlationId: id, origin: "edge", parentCorrelationId: null, originatingRecordRef: null };
  const withCarried = structuredClone(syntheticPkg);
  withCarried.records.events[0].payload.correlation = carriedScope;
  withCarried.manifest.payload.correlationIds = [];
  const r1 = await verifyPackage(withCarried, { trustedKeys: syntheticKeys });
  assert.ok(r1.checks.some((c) => c.id === "correlation" && c.severity === "error"), "unlisted carried identifier must error");

  const listed = structuredClone(syntheticPkg);
  listed.records.events[0].payload.correlation = carriedScope;
  listed.manifest.payload.correlationIds = [id];
  const r2 = await verifyPackage(listed, { trustedKeys: syntheticKeys });
  assert.ok(r2.checks.some((c) => c.id === "correlation" && c.severity === "info"), "listed identifier must pass the enumeration check");
  assert.ok(!r2.checks.some((c) => c.id === "correlation" && c.severity === "error"));

  const malformed = structuredClone(syntheticPkg);
  malformed.manifest.payload.correlationIds = ["not-an-id"];
  const r3 = await verifyPackage(malformed, { trustedKeys: syntheticKeys });
  assert.ok(r3.checks.some((c) => c.id === "correlation" && c.severity === "error" && /malformed/.test(c.message)));
});
