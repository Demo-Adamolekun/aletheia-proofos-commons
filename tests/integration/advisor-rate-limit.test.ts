// Advisor-generation rate limit over HTTP.
//
// POST /api/matters/:matterId/recommendations/generate is the only route
// that calls an advisor; with the Anthropic-backed advisor each call costs
// money, so the public demo caps it per user and per client IP. These tests
// pin the observable contract: the cap triggers with a plain-language 429,
// the window resets, the per-IP cap is shared across users, an unreachable
// counter store refuses generation (never unbounded), and no other route
// is affected.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

async function matterWithClient(env: Awaited<ReturnType<typeof startTestEnv>>, user: "caseworker" | "caseworker2") {
  const client = await env.as(user);
  const m = await client.post("/api/matters", { title: "SYNTHETIC rate-limit matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test matter.", isSynthetic: true });
  assert.equal(m.status, 201);
  return { client, matterId: m.body.matter.id as string };
}

test("the per-user cap triggers: 429 with a plain-language message and Retry-After; other routes untouched", async () => {
  const env = await startTestEnv({ configOverrides: { advisorRateLimitPerUser: 3, advisorRateLimitPerIp: 1000, advisorRateLimitWindowMinutes: 60 } });
  try {
    const { client: cw, matterId } = await matterWithClient(env, "caseworker");
    for (let i = 0; i < 3; i += 1) {
      const res = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
      assert.equal(res.status, 201, `generation ${i + 1} should succeed`);
    }
    const refused = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(refused.status, 429);
    assert.equal(refused.body.error.code, "ADVISOR_RATE_LIMITED");
    assert.match(refused.body.error.message, /limit/i);
    assert.ok(!/sql|stack|internal/i.test(refused.body.error.message), "message stays plain-language");
    assert.equal(refused.body.error.details.scope, "user");
    assert.equal(refused.body.error.details.limit, 3);
    const retryAfter = Number(refused.headers.get("retry-after"));
    assert.ok(Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 3600, `Retry-After=${refused.headers.get("retry-after")}`);

    // Nothing extra was recorded, and non-generation routes are unaffected.
    const list = await cw.get(`/api/matters/${matterId}/recommendations`);
    assert.equal(list.status, 200);
    assert.equal(list.body.recommendations.length, 3);
    const human = await cw.post(`/api/matters/${matterId}/recommendations`, {
      summary: "Human note",
      rationale: "Written by the caseworker, no advisor involved.",
      proposedActionType: null,
      proposedRecipientKind: null,
      draftContent: null,
      risks: [],
    });
    assert.equal(human.status, 201, "recording a human recommendation is not advisor generation and is not capped");
    assert.equal((await cw.get("/api/matters")).status, 200);
  } finally {
    await env.close();
  }
});

test("the window resets: generation succeeds again after the window passes", async () => {
  const env = await startTestEnv({ configOverrides: { advisorRateLimitPerUser: 2, advisorRateLimitPerIp: 1000, advisorRateLimitWindowMinutes: 60 } });
  try {
    const { client: cw, matterId } = await matterWithClient(env, "caseworker");
    assert.equal((await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" })).status, 201);
    assert.equal((await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" })).status, 201);
    assert.equal((await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" })).status, 429);
    env.clock.advanceSeconds(61 * 60);
    assert.equal((await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" })).status, 201, "a new window has opened");
  } finally {
    await env.close();
  }
});

test("the per-IP cap is shared across users of one address", async () => {
  const env = await startTestEnv({ configOverrides: { advisorRateLimitPerUser: 1000, advisorRateLimitPerIp: 2, advisorRateLimitWindowMinutes: 60 } });
  try {
    const a = await matterWithClient(env, "caseworker");
    const b = await matterWithClient(env, "caseworker2");
    assert.equal((await a.client.post(`/api/matters/${a.matterId}/recommendations/generate`, { advisor: "template" })).status, 201);
    assert.equal((await b.client.post(`/api/matters/${b.matterId}/recommendations/generate`, { advisor: "template" })).status, 201);
    const refused = await a.client.post(`/api/matters/${a.matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(refused.status, 429);
    assert.equal(refused.body.error.code, "ADVISOR_RATE_LIMITED");
    assert.equal(refused.body.error.details.scope, "ip");
  } finally {
    await env.close();
  }
});

test("an unreachable counter store refuses generation (never unbounded) and leaves other routes working", async () => {
  const env = await startTestEnv({ configOverrides: { advisorRateLimitPerUser: 5, advisorRateLimitPerIp: 1000, advisorRateLimitWindowMinutes: 60 } });
  try {
    const { client: cw, matterId } = await matterWithClient(env, "caseworker");
    env.app.context.db.exec("DROP TABLE rate_limit_counters"); // the limiter's store is gone
    const refused = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(refused.status, 429, "generation is refused, not allowed unbounded");
    assert.equal(refused.body.error.code, "ADVISOR_RATE_LIMIT_UNAVAILABLE");
    const list = await cw.get(`/api/matters/${matterId}/recommendations`);
    assert.equal(list.status, 200);
    assert.equal(list.body.recommendations.length, 0, "nothing was generated while the limit could not be checked");
    assert.equal((await cw.get("/api/matters")).status, 200, "other routes are unaffected");
  } finally {
    await env.close();
  }
});
