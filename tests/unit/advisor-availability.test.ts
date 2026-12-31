// Credential-rotation readiness: the Anthropic advisor's availability
// probe and its health-surface reporting (Stack Completion Phase 9).
//
// The property under test: an expired or replaced API key is visible to
// an operator on /api/health — classified, logged, and never fatal —
// instead of surfacing first as a user's failed recommendation. The
// probe never throws, never logs the key, costs no generation, and its
// result is cached so health polling does not poll the upstream. The
// health endpoint reports the advisor separately and does NOT let an
// advisory-only upstream mark the deployment degraded.

import { test } from "node:test";
import assert from "node:assert/strict";

import { AnthropicAdvisor } from "../../src/server/advisor/anthropic-advisor.js";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";
import type { Advisor, AdvisorAvailability } from "../../src/server/advisor/types.js";
import type { Logger } from "../../src/server/context.js";
import { startTestEnv } from "../helpers/harness.js";

const silentLogger: Logger = { info() {}, warn() {}, error() {} };

type FetchCall = { url: string; init: { method?: string; headers?: Record<string, string> } };

function advisorWithFetch(fetchImpl: (url: string, init: FetchCall["init"]) => Promise<unknown>, calls: FetchCall[], extra: { availabilityCacheMs?: number } = {}): AnthropicAdvisor {
  return new AnthropicAdvisor({
    apiKey: "test-key-not-a-real-secret",
    model: "claude-sonnet-5-5",
    baseUrl: "https://api.anthropic.com",
    logger: silentLogger,
    fetchImpl: (async (url: string, init: FetchCall["init"]) => {
      calls.push({ url, init });
      return fetchImpl(url, init);
    }) as typeof fetch,
    ...extra,
  });
}

function upstreamResponse(status: number): unknown {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify({ type: "error", error: { type: status === 401 ? "authentication_error" : "api_error", message: "stubbed upstream failure" } }),
    json: async () => ({}),
  };
}

test("availability probe: a live key reports ok, via the model list, with the key in the documented header", async () => {
  const calls: FetchCall[] = [];
  const advisor = advisorWithFetch(async () => upstreamResponse(200), calls);
  assert.equal(await advisor.checkAvailability(), "ok");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "https://api.anthropic.com/v1/models");
  assert.equal(calls[0]!.init.method, "GET");
  assert.equal(calls[0]!.init.headers?.["x-api-key"], "test-key-not-a-real-secret");
  assert.equal(calls[0]!.init.headers?.["anthropic-version"], "2023-06-01");
});

test("availability probe: a rejected key is classified auth_failed (401 and 403)", async () => {
  for (const status of [401, 403]) {
    const calls: FetchCall[] = [];
    const advisor = advisorWithFetch(async () => upstreamResponse(status), calls);
    assert.equal(await advisor.checkAvailability(), "auth_failed", `HTTP ${status}`);
  }
});

test("availability probe: other upstream failures are classified error, transport failure unreachable", async () => {
  const callsA: FetchCall[] = [];
  assert.equal(await advisorWithFetch(async () => upstreamResponse(500), callsA).checkAvailability(), "error");
  const callsB: FetchCall[] = [];
  assert.equal(
    await advisorWithFetch(async () => {
      throw new Error("connect ECONNREFUSED");
    }, callsB).checkAvailability(),
    "unreachable",
  );
});

test("availability probe: results are cached inside the window and re-probed after it", async () => {
  const calls: FetchCall[] = [];
  const advisor = advisorWithFetch(async () => upstreamResponse(200), calls, { availabilityCacheMs: 40 });
  assert.equal(await advisor.checkAvailability(), "ok");
  assert.equal(await advisor.checkAvailability(), "ok");
  assert.equal(calls.length, 1, "second call inside the window must not reach the upstream");
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(await advisor.checkAvailability(), "ok");
  assert.equal(calls.length, 2, "call after the window re-probes");
});

test("availability probe: rotation is configuration only — the old key fails, the replacement key passes", async () => {
  // Rotation is a secret replacement plus a restart. This stands in for
  // the restart by constructing the advisor the way app.ts does — from
  // configuration alone — first with the old key, then with its
  // replacement. Nothing but the configured key differs.
  const upstreamAccepts = "replacement-key";
  const fetchImpl = (async (_url: string, init: FetchCall["init"]) =>
    upstreamResponse(init.headers?.["x-api-key"] === upstreamAccepts ? 200 : 401)) as typeof fetch;
  const fromConfig = (apiKey: string) =>
    new AnthropicAdvisor({
      apiKey,
      model: "claude-sonnet-5-5",
      baseUrl: "https://api.anthropic.com",
      logger: silentLogger,
      fetchImpl,
      availabilityCacheMs: 0,
    });
  assert.equal(await fromConfig("expired-key").checkAvailability(), "auth_failed");
  assert.equal(await fromConfig("replacement-key").checkAvailability(), "ok");
});

function stubAdvisor(availability: AdvisorAvailability): Advisor {
  return {
    id: "anthropic",
    label: "Stub Anthropic advisor (availability fixture)",
    isAiModel: true,
    recommend: async () => {
      throw new Error("the stub advisor never recommends");
    },
    checkAvailability: async () => availability,
  };
}

test("health reports advisor not_configured when no AI advisor is configured", async () => {
  const env = await startTestEnv();
  try {
    const health = await env.client().get("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.advisor, "not_configured");
  } finally {
    await env.close().catch(() => {});
  }
});

test("health reports an unavailable advisor WITHOUT marking the deployment degraded", async () => {
  const env = await startTestEnv({
    advisors: new Map<string, Advisor>([
      ["template", new TemplateAdvisor()],
      ["anthropic", stubAdvisor("auth_failed")],
    ]),
  });
  try {
    const health = await env.client().get("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.status, "ok");
    assert.equal(health.body.advisor, "unavailable");
  } finally {
    await env.close().catch(() => {});
  }
});

test("health reports advisor ok when the probe succeeds", async () => {
  const env = await startTestEnv({
    advisors: new Map<string, Advisor>([
      ["template", new TemplateAdvisor()],
      ["anthropic", stubAdvisor("ok")],
    ]),
  });
  try {
    const health = await env.client().get("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.advisor, "ok");
  } finally {
    await env.close().catch(() => {});
  }
});
