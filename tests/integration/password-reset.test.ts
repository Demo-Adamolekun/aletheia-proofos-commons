// Password-reset integration tests (v19 WS5, V18-UI-003).
// Full flow through HTTP with a capture mailer: request -> emailed link ->
// reset -> sign in with the new password. Also expiry, single-use,
// supersede, rate limit, unknown-email genericity, and the no-SMTP 503.

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PASSWORD, startTestEnv, type TestEnv, testDb } from "../helpers/harness.js";
import type { Mailer, MailReceipt, OutgoingMail } from "../../src/server/mail/mailer.js";
import { liveTokenCountAsync } from "../../src/server/auth/password-reset.js";

class CaptureMailer implements Mailer {
  readonly kind = "capture";
  readonly sent: OutgoingMail[] = [];
  async send(mail: OutgoingMail): Promise<MailReceipt> {
    this.sent.push(mail);
    return { messageId: `<capture-${this.sent.length}@test.invalid>`, accepted: true, transport: "capture", detail: "250 accepted" };
  }
}

function tokenFrom(mail: OutgoingMail): string {
  const m = mail.text.match(/reset-password\?token=([A-Za-z0-9_-]+)/);
  assert.ok(m, `no reset token in mail body: ${mail.text}`);
  return m[1]!;
}

describe("password reset", () => {
  let env: TestEnv;
  let mailer: CaptureMailer;
  before(async () => {
    mailer = new CaptureMailer();
    env = await startTestEnv({ mailer });
  });
  after(async () => env.close());

  test("request -> link -> reset -> sign in with the new password", async () => {
    const anon = env.client();
    const req = await anon.post("/api/auth/password-reset/request", { email: "caseworker@test.invalid" });
    assert.equal(req.status, 200);
    assert.deepEqual(req.body, { ok: true });
    assert.equal(mailer.sent.length, 1);
    assert.equal(mailer.sent[0]!.to, "caseworker@test.invalid");
    const token = tokenFrom(mailer.sent[0]!);

    const reset = await anon.post("/api/auth/password-reset/reset", { token, newPassword: "brand-new-password-123" });
    assert.equal(reset.status, 200);
    assert.equal(reset.body.ok, true);

    const login = await anon.login("caseworker@test.invalid", "brand-new-password-123");
    assert.equal(login.status, 200);
    const oldLogin = await env.client().login("caseworker@test.invalid", PASSWORD);
    assert.equal(oldLogin.status, 401);
  });

  test("a token is single-use: the second reset fails as invalid", async () => {
    const anon = env.client();
    await anon.post("/api/auth/password-reset/request", { email: "reviewer1@test.invalid" });
    const token = tokenFrom(mailer.sent.at(-1)!);
    const first = await anon.post("/api/auth/password-reset/reset", { token, newPassword: "first-reset-password-1" });
    assert.equal(first.status, 200);
    const second = await anon.post("/api/auth/password-reset/reset", { token, newPassword: "second-reset-pass-22" });
    assert.equal(second.status, 400);
    assert.equal(second.body.error.code, "RESET_TOKEN_INVALID");
  });

  test("a new request supersedes the previous unused link", async () => {
    const anon = env.client();
    await anon.post("/api/auth/password-reset/request", { email: "reviewer2@test.invalid" });
    const oldToken = tokenFrom(mailer.sent.at(-1)!);
    await anon.post("/api/auth/password-reset/request", { email: "reviewer2@test.invalid" });
    const newToken = tokenFrom(mailer.sent.at(-1)!);
    assert.notEqual(oldToken, newToken);
    const stale = await anon.post("/api/auth/password-reset/reset", { token: oldToken, newPassword: "stale-token-password-1" });
    assert.equal(stale.status, 400);
    assert.equal(stale.body.error.code, "RESET_TOKEN_INVALID");
    const fresh = await anon.post("/api/auth/password-reset/reset", { token: newToken, newPassword: "fresh-token-password-1" });
    assert.equal(fresh.status, 200);
  });

  test("an expired token fails as expired, and the row is deleted", async () => {
    const anon = env.client();
    await anon.post("/api/auth/password-reset/request", { email: "reviewer3@test.invalid" });
    const token = tokenFrom(mailer.sent.at(-1)!);
    // 60-minute TTL: move the controllable clock 61 minutes forward.
    env.clock.advanceSeconds(61 * 60);
    const res = await anon.post("/api/auth/password-reset/reset", { token, newPassword: "expired-token-pass-1" });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "RESET_TOKEN_EXPIRED");
    assert.equal(await liveTokenCountAsync(env.app.context, env.users.reviewer3.id, env.clock.now().toISOString()), 0);
  });

  test("unknown email gets the same generic response and no mail", async () => {
    const anon = env.client();
    const before = mailer.sent.length;
    const res = await anon.post("/api/auth/password-reset/request", { email: "nobody@test.invalid" });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
    assert.equal(mailer.sent.length, before);
  });

  test("per-email rate limit still returns the generic response", async () => {
    const anon = env.client();
    const email = "auditor@test.invalid";
    for (let i = 0; i < 6; i++) {
      const res = await anon.post("/api/auth/password-reset/request", { email });
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { ok: true });
    }
    // The 6th request was rate-limited: no new live token was created for it.
    assert.equal(await liveTokenCountAsync(env.app.context, env.users.auditor.id, env.clock.now().toISOString()), 1);
  });

  test("reset mail is logged in mail_log", async () => {
    const rows = testDb(env.app.context).all<{ to_address: string; status: string }>("SELECT to_address, status FROM mail_log WHERE to_address = 'caseworker@test.invalid'");
    assert.ok(rows.length >= 1);
    assert.ok(rows.every((r) => r.status === "sent"));
  });
});

describe("password reset without mail configured", () => {
  let env: TestEnv;
  before(async () => {
    env = await startTestEnv(); // default log-only mailer
  });
  after(async () => env.close());

  test("request fails loudly with MAIL_NOT_CONFIGURED instead of pretending delivery", async () => {
    const anon = env.client();
    const res = await anon.post("/api/auth/password-reset/request", { email: "caseworker@test.invalid" });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, "MAIL_NOT_CONFIGURED");
  });
});
