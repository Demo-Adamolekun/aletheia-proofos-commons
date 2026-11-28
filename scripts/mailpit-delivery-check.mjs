// Live Mailpit delivery check (v19 WS5, V18-OPS-007).
// Boots the real app with SmtpMailer pointed at a local Mailpit
// (SMTP 127.0.0.1:1025, API 127.0.0.1:8025), requests a password reset for
// the test caseworker, then verifies the message arrived in Mailpit AND a
// `sent` row exists in mail_log. Run: node scripts/mailpit-delivery-check.mjs
// Requires: Mailpit running; `npm run build` first (imports dist/).

import { startTestEnv } from "../dist/tests/helpers/harness.js";
import { SmtpMailer } from "../dist/src/server/mail/smtp.js";

const MAILPIT_API = "http://127.0.0.1:8025/api/v1";

async function mailpitMessages() {
  const res = await fetch(`${MAILPIT_API}/messages`);
  if (!res.ok) throw new Error(`Mailpit API ${res.status}`);
  return res.json();
}

async function main() {
  const before = await mailpitMessages();
  console.log(`[mailpit] messages before: ${before.total}`);
  const mailer = new SmtpMailer({ host: "127.0.0.1", port: 1025, tls: "off", user: null, password: null, from: "noreply@test.invalid", timeoutMs: 5000 });
  const env = await startTestEnv({ mailer });
  try {
    const anon = env.client();
    const req = await anon.post("/api/auth/password-reset/request", { email: "caseworker@test.invalid" });
    console.log(`[app] POST /api/auth/password-reset/request -> ${req.status} ${JSON.stringify(req.body)}`);
    if (req.status !== 200) throw new Error("reset request failed");

    let after = null;
    for (let i = 0; i < 20; i++) {
      after = await mailpitMessages();
      if (after.total > before.total) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    console.log(`[mailpit] messages after: ${after.total}`);
    if (after.total !== before.total + 1) throw new Error(`expected exactly one new message, got ${after.total - before.total}`);
    const msg = after.messages[0];
    console.log(`[mailpit] message id=${msg.ID} to=${JSON.stringify(msg.To)} subject=${JSON.stringify(msg.Subject)}`);
    if (!msg.To.some((t) => t.Address === "caseworker@test.invalid")) throw new Error("message not addressed to the caseworker");
    if (msg.Subject !== "Reset your AgentCounselor password") throw new Error(`unexpected subject: ${msg.Subject}`);

    const detail = await (await fetch(`${MAILPIT_API}/message/${msg.ID}`)).json();
    const body = detail.Text ?? "";
    if (!/reset-password\?token=/.test(body)) throw new Error("reset link missing from message body");
    console.log("[mailpit] body contains the reset link (token not printed)");

    const rows = env.app.context.db.all("SELECT to_address, subject, status FROM mail_log WHERE to_address = 'caseworker@test.invalid'");
    console.log(`[app] mail_log rows: ${JSON.stringify(rows)}`);
    if (!rows.some((r) => r.status === "sent")) throw new Error("no sent row in mail_log");
    console.log("[mailpit] DELIVERY VERIFIED: SmtpMailer -> Mailpit -> mail_log(sent)");
  } finally {
    await env.close();
  }
}

main().catch((e) => {
  console.error(`[mailpit] FAILED: ${e.message}`);
  process.exit(1);
});
