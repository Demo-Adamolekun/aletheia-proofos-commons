// Authentication, session and HTTP hardening.

import { test } from "node:test";
import assert from "node:assert/strict";
import { PASSWORD, startTestEnv } from "../helpers/harness.js";

test("security headers are present on API and static responses", async () => {
  const env = await startTestEnv();
  try {
    const res = await env.client().get("/api/health");
    for (const h of ["content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy", "x-request-id"]) {
      assert.ok(res.headers.get(h), `missing ${h}`);
    }
    assert.match(res.headers.get("content-security-policy") ?? "", /script-src 'self'/);
    assert.equal(res.headers.get("cache-control"), "no-store");
  } finally {
    await env.close();
  }
});

test("login sets an HttpOnly SameSite=Strict cookie and never returns the session token", async () => {
  const env = await startTestEnv();
  try {
    const c = env.client();
    const res = await c.login(env.users.caseworker.email);
    assert.equal(res.status, 200);
    const cookie = res.headers.get("set-cookie") ?? "";
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    const token = cookie.split(";")[0]?.split("=")[1] ?? "";
    assert.ok(token.length > 20);
    assert.ok(!res.text.includes(token), "token not exposed to JavaScript");
    assert.equal(res.body.user.email, env.users.caseworker.email);
    assert.ok(!("passwordHash" in res.body.user));
  } finally {
    await env.close();
  }
});

test("state-changing requests require the CSRF token", async () => {
  const env = await startTestEnv();
  try {
    const c = await env.as("caseworker");
    const missing = await c.post("/api/matters", { title: "t", category: "other", clientName: "c", description: "d" }, { "x-csrf-token": "" });
    assert.equal(missing.status, 403);
    assert.equal(missing.body.error.code, "CSRF_TOKEN_INVALID");
    const wrong = await c.post("/api/matters", { title: "t", category: "other", clientName: "c", description: "d" }, { "x-csrf-token": "x".repeat(32) });
    assert.equal(wrong.status, 403);
    const right = await c.post("/api/matters", { title: "t", category: "other", clientName: "c", description: "d" });
    assert.equal(right.status, 201);
  } finally {
    await env.close();
  }
});

test("non-JSON bodies are refused (blocks cross-site form posts)", async () => {
  const env = await startTestEnv();
  try {
    const c = await env.as("caseworker");
    const res = await c.request("POST", "/api/matters", "title=x", { "content-type": "application/x-www-form-urlencoded" });
    assert.equal(res.status, 415);
  } finally {
    await env.close();
  }
});

test("wrong passwords lock the account; the error never reveals whether an account exists", async () => {
  const env = await startTestEnv({ configOverrides: { loginMaxFailures: 3, loginLockMinutes: 15 } });
  try {
    const c = env.client();
    const unknown = await c.login("nobody@test.invalid", "whatever-password");
    const wrong = await c.login(env.users.reviewer1.email, "wrong-password-123");
    assert.equal(unknown.status, 401);
    assert.equal(wrong.status, 401);
    assert.equal(unknown.body.error.message, wrong.body.error.message);
    await c.login(env.users.reviewer1.email, "wrong-password-123");
    await c.login(env.users.reviewer1.email, "wrong-password-123");
    const locked = await c.login(env.users.reviewer1.email, PASSWORD);
    assert.equal(locked.status, 401, "correct password refused while locked");
    env.clock.advanceSeconds(15 * 60 + 1);
    assert.equal((await c.login(env.users.reviewer1.email, PASSWORD)).status, 200);
    const log = env.app.context.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM security_log WHERE kind = 'login.lockout'");
    assert.equal(log?.n, 1);
  } finally {
    await env.close();
  }
});

// v19 two-person rule: account changes take effect only after a second
// distinct administrator approves the pending change (request: 202).
async function approvePending(env: any, pendingChangeId: string) {
  const admin2 = await env.as("admin2");
  const res = await admin2.post(`/api/admin/pending-changes/${pendingChangeId}/approve`, { reason: "Second-admin approval (test)." });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.pendingChange.status, "applied");
  return res.body.pendingChange;
}

test("sessions expire after inactivity and when the account is disabled", async () => {
  const env = await startTestEnv({ configOverrides: { sessionIdleMinutes: 30 } });
  try {
    const c = await env.as("caseworker");
    assert.equal((await c.get("/api/matters")).status, 200);
    env.clock.advanceSeconds(31 * 60);
    assert.equal((await c.get("/api/matters")).status, 401);
    const c2 = await env.as("caseworker");
    const admin = await env.as("admin");
    const change = await admin.patch(`/api/admin/users/${env.users.caseworker.id}`, { status: "disabled" });
    assert.equal(change.status, 202, change.text);
    await approvePending(env, change.body.pendingChange.id);
    assert.equal((await c2.get("/api/matters")).status, 401);
  } finally {
    await env.close();
  }
});

test("role boundaries: each role is refused routes outside its permissions", async () => {
  const env = await startTestEnv();
  try {
    const cases: [keyof typeof env.users, string, string, unknown][] = [
      ["caseworker", "GET", "/api/admin/users", undefined],
      ["caseworker", "GET", "/api/audit/events", undefined],
      ["reviewer1", "POST", "/api/matters", { title: "t", category: "other", clientName: "c", description: "d" }],
      ["auditor", "POST", "/api/matters", { title: "t", category: "other", clientName: "c", description: "d" }],
      ["auditor", "GET", "/api/admin/users", undefined],
      ["admin", "POST", "/api/matters", { title: "t", category: "other", clientName: "c", description: "d" }],
      ["reviewer1", "POST", "/api/admin/users", { email: "x@test.invalid", displayName: "x", roles: ["admin"], password: PASSWORD }],
    ];
    for (const [who, method, path, body] of cases) {
      const c = await env.as(who);
      const res = await c.request(method, path, body);
      assert.equal(res.status, 403, `${who} ${method} ${path} → ${res.status}`);
    }
    const anon = env.client();
    assert.equal((await anon.get("/api/matters")).status, 401);
  } finally {
    await env.close();
  }
});

test("administrators cannot lock themselves out or escalate through the API body", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    assert.equal((await admin.patch(`/api/admin/users/${env.users.admin.id}`, { roles: ["auditor"] })).status, 403);
    assert.equal((await admin.patch(`/api/admin/users/${env.users.admin.id}`, { status: "disabled" })).status, 403);
    const weird = await admin.post("/api/admin/users", { email: "y@test.invalid", displayName: "y", roles: ["superuser"], password: PASSWORD });
    assert.equal(weird.status, 400);
  } finally {
    await env.close();
  }
});

test("oversized bodies, malformed JSON and prototype keys are rejected", async () => {
  const env = await startTestEnv();
  try {
    const c = await env.as("caseworker");
    const big = await c.post("/api/matters", { title: "t", category: "other", clientName: "c", description: "x".repeat(70 * 1024) });
    assert.equal(big.status, 413);
    const bad = await c.request("POST", "/api/matters", "{not json");
    assert.equal(bad.status, 400);
    const proto = await c.request("POST", "/api/matters", '{"title":"t","category":"other","clientName":"c","description":"d","__proto__":{"admin":true}}');
    assert.equal(proto.status, 400);
  } finally {
    await env.close();
  }
});

test("internal errors do not leak stack traces or SQL", async () => {
  const env = await startTestEnv();
  try {
    const c = await env.as("caseworker");
    env.app.context.db.exec("DROP TABLE recommendations"); // force an unexpected failure
    const m = await c.post("/api/matters", { title: "t", category: "other", clientName: "c", description: "d" });
    const res = await c.post(`/api/matters/${m.body.matter.id}/recommendations/generate`, { advisor: "template" });
    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, "INTERNAL_ERROR");
    assert.ok(!/SELECT|INSERT|sqlite|at \w+ \(/i.test(res.text), res.text);
  } finally {
    await env.close();
  }
});

test("static file serving cannot escape the web root", async () => {
  const env = await startTestEnv();
  try {
    for (const path of ["/../package.json", "/%2e%2e/%2e%2e/etc/passwd", "/assets/../../migrations/001_initial.sql"]) {
      const res = await fetch(env.url + path);
      const text = await res.text();
      assert.ok(!text.includes("CREATE TABLE") && !text.includes('"devDependencies"') && !text.includes("root:"), `${path} leaked`);
    }
  } finally {
    await env.close();
  }
});

test("the anthropic advisor is unavailable unless explicitly configured", async () => {
  const env = await startTestEnv();
  try {
    const c = await env.as("caseworker");
    const m = await c.post("/api/matters", { title: "t", category: "other", clientName: "c", description: "d" });
    const res = await c.post(`/api/matters/${m.body.matter.id}/recommendations/generate`, { advisor: "anthropic" });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "ADVISOR_NOT_CONFIGURED");
  } finally {
    await env.close();
  }
});
