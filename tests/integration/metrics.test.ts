// Metrics integration + unit tests (v19 WS5, V18-OPS-005).
// /api/metrics serves Prometheus text to auditors; counters and latency
// percentiles come from real requests handled by the test server.

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { HttpMetrics } from "../../src/server/http/metrics.js";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";

describe("HttpMetrics (unit)", () => {
  test("counts requests, 5xx errors, and p50/p95 latency per route template", () => {
    const m = new HttpMetrics();
    for (let i = 0; i < 10; i++) m.record("GET", "/api/matters/:matterId", 200, 10 + i);
    m.record("GET", "/api/matters/:matterId", 500, 400);
    assert.equal(m.totalRequests(), 11);
    assert.equal(m.totalErrors(), 1);
    const stats = m.latencyStats("/api/matters/:matterId");
    assert.equal(stats.count, 11);
    assert.equal(stats.max, 400);
    assert.ok(stats.p50 !== null && stats.p50 >= 10 && stats.p50 <= 20);
    assert.equal(stats.p95, 400);
    const empty = m.latencyStats("/api/never");
    assert.deepEqual(empty, { count: 0, p50: null, p95: null, max: null });
    const text = m.renderPrometheus();
    assert.match(text, /aletheia_http_requests_total\{method="GET",route="\/api\/matters\/:matterId",status="200"\} 10/);
    assert.match(text, /aletheia_http_errors_total\{method="GET",route="\/api\/matters\/:matterId"\} 1/);
    assert.match(text, /aletheia_uptime_seconds \d+/);
  });
});

describe("GET /api/metrics", () => {
  let env: TestEnv;
  before(async () => {
    env = await startTestEnv();
  });
  after(async () => env.close());

  test("auditors see Prometheus text that includes requests already served", async () => {
    const auditor = await env.as("auditor");
    await auditor.get("/api/audit/chains");
    await auditor.get("/api/metrics");
    const res = await auditor.get("/api/metrics");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/plain/);
    assert.match(res.text, /aletheia_http_requests_total\{method="GET",route="\/api\/audit\/chains",status="200"\} \d+/);
    assert.match(res.text, /aletheia_http_request_duration_milliseconds_bucket\{route="\/api\/metrics"/);
  });

  test("users without audit.read cannot read metrics", async () => {
    const cw = await env.as("caseworker");
    const res = await cw.get("/api/metrics");
    assert.equal(res.status, 403);
  });
});

describe("GET /api/metrics when disabled", () => {
  let env: TestEnv;
  before(async () => {
    env = await startTestEnv({ configOverrides: { metricsEnabled: false } });
  });
  after(async () => env.close());

  test("returns 503 METRICS_DISABLED", async () => {
    const auditor = await env.as("auditor");
    const res = await auditor.get("/api/metrics");
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, "METRICS_DISABLED");
  });
});
