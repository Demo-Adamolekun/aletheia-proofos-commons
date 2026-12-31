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
import { verifyChain, type ChainEvent } from "../../src/server/events.js";
import { initTelemetry, PolicySpanProcessor, shutdownTelemetry, telemetryEnabled } from "../../src/server/instrumentation.js";
import { SPAN_VERIFY, withSpan } from "../../src/server/telemetry.js";
import { sanitizeAttributes, sanitizeEventAttributes } from "../../src/server/telemetry-policy.js";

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


// --- Phase 6: telemetry attribute policy (exclusion mechanism) ---

test("attribute policy keeps allowlisted codes and drops credentials, content, and unknown keys", () => {
  const cleaned = sanitizeAttributes({
    "aletheia.authorized": true,
    "aletheia.event_type": "release.approved",
    "aletheia.evidence_hash": "abc123",
    "aletheia.matter_title": "Smith v. Jones",
    authorization: "Bearer xyz",
    "http.request.header.authorization": "Bearer xyz",
    "user.email": "a@example.com",
    "http.route": "/api/matters/:matterId",
    "http.response.status_code": 200,
    "db.system": "postgresql",
    "db.statement": "SELECT * FROM matters WHERE id = 'm-123'",
    "some.future.attr": "x",
    "exception.message": "record content",
    "exception.type": "Error",
  });
  assert.equal(cleaned["aletheia.authorized"], true);
  assert.equal(cleaned["aletheia.event_type"], "release.approved");
  assert.equal(cleaned["http.route"], "/api/matters/:matterId");
  assert.equal(cleaned["db.system"], "postgresql");
  // SQL text is reduced to its operation keyword: no literal values.
  assert.equal(cleaned["db.statement"], "SELECT …");
  for (const dropped of [
    "aletheia.evidence_hash",
    "aletheia.matter_title",
    "authorization",
    "http.request.header.authorization",
    "user.email",
    "some.future.attr",
    "exception.message",
  ]) {
    assert.equal(cleaned[dropped], undefined, `${dropped} must be dropped`);
  }
  assert.equal(cleaned["exception.type"], "Error");
});

test("event attribute policy keeps only exception.type", () => {
  assert.deepEqual(
    sanitizeEventAttributes({
      "exception.type": "TypeError",
      "exception.message": "sensitive record text",
      "exception.stacktrace": "at somewhere",
    }),
    { "exception.type": "TypeError" },
  );
});

test("PolicySpanProcessor sanitizes spans and events before delegating", async () => {
  const seen: Array<{ attributes: Record<string, unknown>; events: Array<{ attributes?: Record<string, unknown> }> }> = [];
  const delegate = {
    onStart: () => undefined,
    onEnd: (span: never) => {
      seen.push(span);
    },
    forceFlush: async () => undefined,
    shutdown: async () => undefined,
  };
  const processor = new PolicySpanProcessor(delegate as never);
  const fakeSpan = {
    attributes: {
      "aletheia.authorized": true,
      "aletheia.payload_json": "{\"secret\":1}",
      "http.route": "/api/matters/:matterId",
    } as Record<string, unknown>,
    events: [
      {
        name: "exception",
        attributes: {
          "exception.type": "Error",
          "exception.message": "sensitive",
          "exception.stacktrace": "stack",
        } as Record<string, unknown>,
      },
    ],
  };
  processor.onEnd(fakeSpan as never);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0]!.attributes, {
    "aletheia.authorized": true,
    "http.route": "/api/matters/:matterId",
  });
  assert.deepEqual(seen[0]!.events[0]!.attributes, { "exception.type": "Error" });
  await processor.shutdown();
});

test("withSpan records OTEL operation metrics when a MeterProvider is registered", async () => {
  // Child process: the global MeterProvider is set-once per process and
  // the initTelemetry test above legitimately registers the SDK's, so
  // the metric path is verified in isolation (same pattern as the
  // server-boot integration tests).
  const { execFileSync } = await import("node:child_process");
  const script = `
    import { metrics } from "@opentelemetry/api";
    import { MeterProvider, PeriodicExportingMetricReader, InMemoryMetricExporter, AggregationTemporality } from "@opentelemetry/sdk-metrics";
    const { withSpan, SPAN_VERIFY } = await import("file://" + process.cwd() + "/dist/src/server/telemetry.js");
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60000 });
    const provider = new MeterProvider({ readers: [reader] });
    metrics.setGlobalMeterProvider(provider);
    withSpan(SPAN_VERIFY, {}, () => 7);
    await provider.forceFlush();
    const names = exporter.getMetrics().flatMap((rm) => rm.scopeMetrics.flatMap((sm) => sm.metrics.map((m) => m.descriptor.name)));
    console.log(names.join(","));
    await provider.shutdown();
  `;
  const out = execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", script], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.ok(out.includes("aletheia.operation.duration_ms"), `expected operation metric, got: ${out}`);
});
