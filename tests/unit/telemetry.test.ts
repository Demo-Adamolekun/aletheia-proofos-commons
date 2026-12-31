// OpenTelemetry off-safe tests (January build, workstream 3).
//
// Acceptance property from the research: with no OTEL_* env set and no
// collector running, every instrumented path behaves exactly as it did
// before instrumentation — no throw, no header added, no result changed.
// These tests run with no SDK registered (the test harness never calls
// initTelemetry with an endpoint), which is precisely that configuration.

import assert from "node:assert/strict";
import test from "node:test";

import { AdvisorScienceClient } from "../../src/server/advisor/science-client.js";
import { telemetryOptimizeReceiptFixture } from "../helpers/science-receipts.js";
import { verifyChain, type ChainEvent } from "../../src/server/events.js";
import { initTelemetry, shutdownTelemetry, telemetryEnabled } from "../../src/server/instrumentation.js";
import { SPAN_VERIFY, withSpan } from "../../src/server/telemetry.js";

test("telemetry is disabled when OTEL_EXPORTER_OTLP_ENDPOINT is unset or blank", async () => {
  assert.equal(telemetryEnabled({}), false);
  assert.equal(telemetryEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: "  " }), false);
  assert.equal(telemetryEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel-collector:4318" }), true);
  // init with no endpoint is a no-op and does not throw.
  assert.equal(await initTelemetry({}), false);
});

test("withSpan returns the callback value and rethrows errors unchanged (no SDK)", async () => {
  assert.equal(withSpan(SPAN_VERIFY, {}, () => 42), 42);
  assert.equal(await withSpan(SPAN_VERIFY, {}, async () => "ok"), "ok");
  const boom = new Error("boom");
  assert.throws(() => withSpan(SPAN_VERIFY, {}, () => { throw boom; }), (e: unknown) => e === boom);
  await assert.rejects(withSpan(SPAN_VERIFY, {}, async () => { throw boom; }), (e: unknown) => e === boom);
});

test("verifyChain result is unchanged with no SDK registered", () => {
  assert.deepEqual(verifyChain([]), { valid: true, errors: [], head: { seq: 0, eventHash: null } });
  const bogus = [
    {
      scope: "matter:x",
      seq: 9,
      eventId: "e1",
      type: "t",
      occurredAt: "2026-12-26T00:00:00.000Z",
      actor: { kind: "system", userId: null },
      payload: {},
      payloadHash: "0".repeat(64),
      subjectHash: null,
      prevHash: null,
      eventHash: "0".repeat(64),
    } as ChainEvent,
  ];
  assert.equal(verifyChain(bogus).valid, false);});

test("science client sends no traceparent header when telemetry is off", async () => {
  let seenHeaders: Record<string, string> | null = null;
  const client = new AdvisorScienceClient({
    baseUrl: "http://science.invalid",
    fetchImpl: async (_url, init) => {
      seenHeaders = init.headers;
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            status: "optimal",
            selectedIds: [],
            objectiveValue: null,
            totalBenefit: 0,
            totalAdjustedBenefit: 0,
            totalCost: 0,
            totalRisk: 0,
            budget: 1,
            riskCap: 1,
            uncertaintyPenalty: 1,
            candidates: [],
            receipt: telemetryOptimizeReceiptFixture,
          }),
      };
    },
  });
  const result = await client.resolutionOptimize({
    candidates: [{ id: "a", benefit: 1, cost: 1, risk: 0, uncertainty: 0 }],
    budget: 1,
    riskCap: 1,
  });
  assert.equal(result.ok, true);
  assert.ok(seenHeaders);
  assert.equal((seenHeaders as Record<string, string>)["traceparent"], undefined);
});

test("initTelemetry with an unreachable collector endpoint does not throw", async () => {
  // SDK construction/startup must never abort app startup. An endpoint
  // that refuses connections is an exporter-time failure, not init-time.
  const logs: string[] = [];
  const result = await initTelemetry(
    { OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:1", OTEL_SERVICE_NAME: "aletheia-test" },
    (m) => logs.push(m),
  );
  assert.equal(typeof result, "boolean");
  // Restore the no-SDK state for the remaining tests in this file.
  await shutdownTelemetry();
});

