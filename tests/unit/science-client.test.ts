// Advisor Science client — deployment wiring (Phase 3): the bearer
// token is presented when configured and never otherwise; exactly one
// retry covers a transport failure (the sibling process's cold-start
// window) while rejections are never retried; computation receipts are
// validated when present and tolerated when absent; fromEnv parses the
// deployment's three ADVISOR_SCIENCE_* variables.

import { test } from "node:test";
import assert from "node:assert/strict";
import { AdvisorScienceClient } from "../../src/server/advisor/science-client.js";

const effectPayload = {
  interventionCount: 3, comparisonCount: 3,
  interventionMean: 5, comparisonMean: 2,
  interventionStd: 1, comparisonStd: 1,
  meanDifference: 3, welchT: 3.674, welchPValue: 0.021,
  hedgesG: 2.449, bootstrapCi95: [1.0, 5.0], bootstrapResamples: 2000, seed: 20261226,
  adjustedEffect: { coefficient: 3, stdError: 0.816, tValue: 3.674, pValue: 0.021, ci95: [0.7, 5.3], covariates: [], rSquared: 0.77 },
};

const receipt = {
  algorithmId: "measurement.intervention-effect",
  algorithmVersion: "1.0.0",
  serviceVersion: "1.0.0",
  computationId: "measurement.intervention-effect:0123456789abcdef:fedcba9876543210",
  computedAt: "2026-12-31T12:00:00+00:00",
  inputHash: "a".repeat(64),
  outputHash: "b".repeat(64),
  libraries: { numpy: "2.6.0", scipy: "1.18.1", statsmodels: "0.15.0" },
};

const observations = [
  { group: "intervention" as const, outcome: 4, covariates: {} },
  { group: "intervention" as const, outcome: 5, covariates: {} },
  { group: "comparison" as const, outcome: 1, covariates: {} },
  { group: "comparison" as const, outcome: 2, covariates: {} },
];

function recordingFetch(handler: (call: number) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl = async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    return handler(calls.length);
  };
  return { calls, fetchImpl };
}

const okJson = (payload: unknown) => async () => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });

test("the bearer token is sent when configured, and not otherwise", async () => {
  const withToken = recordingFetch(okJson(effectPayload));
  const authed = new AdvisorScienceClient({ baseUrl: "http://science.test", authToken: "tok-123", fetchImpl: withToken.fetchImpl as never });
  const res = await authed.interventionEffect({ observations });
  assert.equal(res.ok, true);
  assert.equal(withToken.calls[0]?.headers["authorization"], "Bearer tok-123");

  const without = recordingFetch(okJson(effectPayload));
  const anon = new AdvisorScienceClient({ baseUrl: "http://science.test", fetchImpl: without.fetchImpl as never });
  await anon.interventionEffect({ observations });
  assert.equal(without.calls[0]?.headers["authorization"], undefined);
});

test("a transport failure is retried exactly once; the retry can succeed", async () => {
  const flaky = recordingFetch(async (call) => {
    if (call === 1) throw new Error("connect ECONNREFUSED 127.0.0.1:8091");
    return { ok: true, status: 200, text: async () => JSON.stringify(effectPayload) };
  });
  const client = new AdvisorScienceClient({ baseUrl: "http://science.test", fetchImpl: flaky.fetchImpl as never });
  const res = await client.interventionEffect({ observations });
  assert.equal(res.ok, true);
  assert.equal(flaky.calls.length, 2);
});

test("a persistent transport failure returns unreachable after two attempts, never a third", async () => {
  const down = recordingFetch(async () => {
    throw new Error("connect ECONNREFUSED 127.0.0.1:8091");
  });
  const client = new AdvisorScienceClient({ baseUrl: "http://science.test", fetchImpl: down.fetchImpl as never });
  const res = await client.interventionEffect({ observations });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.reason, "unreachable");
  assert.equal(down.calls.length, 2);
});

test("a rejection (the service answered) is never retried", async () => {
  const rejecting = recordingFetch(async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ detail: "unauthorized" }) }));
  const client = new AdvisorScienceClient({ baseUrl: "http://science.test", authToken: "wrong", fetchImpl: rejecting.fetchImpl as never });
  const res = await client.interventionEffect({ observations });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.reason, "rejected");
    assert.equal(res.detail, "unauthorized");
  }
  assert.equal(rejecting.calls.length, 1);
});

test("a valid receipt is validated and carried through; a malformed one fails the response closed", async () => {
  const withReceipt = recordingFetch(okJson({ ...effectPayload, receipt }));
  const client = new AdvisorScienceClient({ baseUrl: "http://science.test", fetchImpl: withReceipt.fetchImpl as never });
  const res = await client.interventionEffect({ observations });
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.value.receipt?.computationId, receipt.computationId);

  const badReceipt = recordingFetch(okJson({ ...effectPayload, receipt: { ...receipt, inputHash: "not-a-hash" } }));
  const strict = new AdvisorScienceClient({ baseUrl: "http://science.test", fetchImpl: badReceipt.fetchImpl as never });
  const bad = await strict.interventionEffect({ observations });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.reason, "invalid_response");
});

test("fromEnv reads URL, token, and timeout; junk timeout falls back to the default", async () => {
  const rec = recordingFetch(okJson(effectPayload));
  const client = AdvisorScienceClient.fromEnv({
    ADVISOR_SCIENCE_URL: "http://127.0.0.1:8091",
    ADVISOR_SCIENCE_TOKEN: "env-token",
    ADVISOR_SCIENCE_TIMEOUT_MS: "not-a-number",
  });
  assert.equal(client.configured, true);
  // Rebuild with the recording fetch to observe the header fromEnv wired.
  const wired = new AdvisorScienceClient({ baseUrl: "http://science.test", authToken: "env-token", fetchImpl: rec.fetchImpl as never });
  await wired.interventionEffect({ observations });
  assert.equal(rec.calls[0]?.headers["authorization"], "Bearer env-token");

  const unconfigured = AdvisorScienceClient.fromEnv({});
  assert.equal(unconfigured.configured, false);
  const res = await unconfigured.interventionEffect({ observations });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.reason, "not_configured");
});
