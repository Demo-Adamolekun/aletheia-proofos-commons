// SMTP unit tests (v19 WS5, V18-OPS-007): raw SmtpMailer against the local
// test SMTP server. The Mailpit end-to-end delivery is a separate live test
// (evidence/v19/ops-ws5-mailpit-delivery.log), not this file.

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { SmtpMailer } from "../../src/server/mail/smtp.js";
import { LogOnlyMailer, passwordResetMail } from "../../src/server/mail/mailer.js";
import { jsonLogger } from "../../src/server/context.js";
import { SmtpTestServer } from "../helpers/smtp-test-server.js";

describe("SmtpMailer against a local test server", () => {
  const server = new SmtpTestServer();
  before(async () => server.start());
  after(async () => server.stop());

  test("delivers a password-reset message with the reset link intact", async () => {
    const mailer = new SmtpMailer({ host: "127.0.0.1", port: server.port, tls: "off", user: null, password: null, from: "noreply@test.invalid", timeoutMs: 5000 });
    const mail = passwordResetMail({ to: "caseworker@test.invalid", displayName: "Casey", resetUrl: "http://127.0.0.1/#/reset-password?token=abc123", expiresMinutes: 60, lang: "en" });
    const receipt = await mailer.send(mail);
    assert.equal(receipt.accepted, true);
    assert.equal(server.messages.length, 1);
    const msg = server.messages[0]!;
    assert.equal(msg.to[0], "caseworker@test.invalid");
    assert.match(msg.data, /Subject: Reset your AgentCounselor password/);
    assert.match(msg.data, /reset-password\?token=abc123/);
  });

  test("Spanish reset mail uses the Spanish subject and body", () => {
    const mail = passwordResetMail({ to: "x@test.invalid", displayName: "X", resetUrl: "http://127.0.0.1/#/reset-password?token=t", expiresMinutes: 60, lang: "es" });
    assert.equal(mail.subject, "Restablezca su contraseña de AgentCounselor");
    assert.match(mail.text, /válido durante 60 minutos/);
  });

  test("delivery to a closed port reports failure instead of claiming success", async () => {
    const dead = new SmtpMailer({ host: "127.0.0.1", port: 1, tls: "off", user: null, password: null, from: "noreply@test.invalid", timeoutMs: 1000 });
    const receipt = await dead.send({ to: "x@test.invalid", subject: "s", text: "b" });
    assert.equal(receipt.accepted, false);
    assert.ok(receipt.detail.length > 0);
  });
});

describe("LogOnlyMailer", () => {
  test("never claims delivery", async () => {
    const mailer = new LogOnlyMailer(jsonLogger(process.stdout, true));
    const receipt = await mailer.send({ to: "x@test.invalid", subject: "s", text: "b" });
    assert.equal(receipt.accepted, false);
    assert.equal(receipt.transport, "log-only");
  });
});
