// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-065 Operational Readiness Mirror: derivation vectors (all current
// = ready; one failed = not_ready; one expired = not_ready; no evidence
// = not_ready), the closed vocabulary guard (no synonyms, no scores,
// the ceiling definition carried verbatim), and the JS verifier's
// independent recomputation of a signed record — including that a
// record's stated state must equal the state derived at its computation
// time, while the read-time state legitimately degrades as checks age.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deriveReadinessState, readinessRecordProblems, readinessRecordHash, READINESS_CHECK_IDS, READINESS_STATE_DEFINITION, type OperationalReadinessPayload, type ReadinessCheck } from "../../src/server/proofspine/readiness.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { signPayloadForPurpose } from "../../src/server/crypto/signing.js";
import { verifyReadinessRecord } from "../../core/verify-core.js";

const NOW = "2026-06-01T12:00:00.000Z";

function check(checkId: ReadinessCheck["checkId"], over: Partial<ReadinessCheck> = {}): ReadinessCheck {
  return { checkId, result: "pass", evidenceRef: `evidence:${checkId}`, checkedAt: NOW, maxAgeSeconds: 86_400, ...over };
}
const allCurrent = (): ReadinessCheck[] => READINESS_CHECK_IDS.map((id) => check(id));

describe("RFC-065 readiness state derivation", () => {
  test("all checks pass and current derives ready", () => {
    assert.equal(deriveReadinessState(allCurrent(), NOW), "ready");
  });

  test("one failed check derives not_ready", () => {
    const checks = allCurrent();
    checks[0] = check(checks[0]!.checkId, { result: "fail" });
    assert.equal(deriveReadinessState(checks, NOW), "not_ready");
  });

  test("one check past its maximum age derives not_ready (expiry is intrinsic)", () => {
    const checks = allCurrent();
    checks[1] = check(checks[1]!.checkId, { checkedAt: "2026-05-30T12:00:00.000Z" }); // 48h old, maxAge 24h
    assert.equal(deriveReadinessState(checks, NOW), "not_ready");
  });

  test("a check with no evidence reference is a failed check", () => {
    const checks = allCurrent();
    checks[2] = check(checks[2]!.checkId, { evidenceRef: null });
    assert.equal(deriveReadinessState(checks, NOW), "not_ready");
  });

  test("a missing check derives not_ready", () => {
    assert.equal(deriveReadinessState(allCurrent().slice(1), NOW), "not_ready");
  });
});

function payload(over: Partial<OperationalReadinessPayload> = {}): OperationalReadinessPayload {
  const draft = {
    schema: "aletheia.operational-readiness/v1" as const,
    type: "operational_readiness_record" as const,
    recordId: "readiness_test",
    scope: "deployment" as const,
    computedAt: NOW,
    checks: allCurrent(),
    state: "ready" as const,
    stateDefinition: READINESS_STATE_DEFINITION,
  };
  const merged = { ...draft, ...over };
  return { ...merged, recordHash: readinessRecordHash(merged) };
}

describe("RFC-065 vocabulary and shape guard", () => {
  test("a conformant record has no problems", () => {
    assert.deepEqual(readinessRecordProblems(payload()), []);
  });

  test("a synonym state is non-conformant", () => {
    const p = payload({ state: "approved" as never });
    assert.ok(readinessRecordProblems(p).some((x) => x.includes("closed vocabulary")));
  });

  test("a dropped ceiling definition is non-conformant", () => {
    const p = payload({ stateDefinition: "ready" });
    assert.ok(readinessRecordProblems(p).some((x) => x.includes("ceiling definition")));
  });

  test("a score-like field is non-conformant — readiness is never a score", () => {
    const p = { ...payload(), readinessScore: 97 } as unknown as OperationalReadinessPayload;
    assert.ok(readinessRecordProblems(p).some((x) => x.includes("no scores")));
  });
});

describe("RFC-065 JS verifier recomputation", () => {
  test("a signed record verifies; its state degrades at a later read time without any edit", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aletheia-readiness-"));
    try {
      const { store } = KeyStore.initialize(dir, null, "2026-01-01T00:00:00.000Z");
      const envelope = signPayloadForPurpose(store, payload(), NOW);
      const trustedKeys = { format: "aletheia.trusted-keys/v1", keys: store.list() };
      const atComputation = await verifyReadinessRecord(envelope, { trustedKeys, atTime: NOW });
      assert.equal(atComputation.valid, true, JSON.stringify(atComputation.checks));
      assert.equal(atComputation.derivedState, "ready");
      assert.equal(atComputation.currentState, "ready");
      const later = await verifyReadinessRecord(envelope, { trustedKeys, atTime: "2026-06-03T12:00:00.000Z" });
      assert.equal(later.valid, true, JSON.stringify(later.checks));
      assert.equal(later.currentState, "not_ready"); // checks aged out; the record itself is untouched

      const lying = signPayloadForPurpose(store, payload({ state: "not_ready" }), NOW);
      const caught = await verifyReadinessRecord(lying, { trustedKeys, atTime: NOW });
      assert.equal(caught.valid, false);
      assert.ok(caught.checks.some((c: { id: string }) => c.id === "readiness.state"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
