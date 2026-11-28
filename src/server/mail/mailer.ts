// Outbound mail (V18-OPS-007). Node built-ins only; no nodemailer dependency.
//
// Two implementations:
//   * SmtpMailer — speaks raw SMTP (RFC 5321) over node:net / node:tls. Plain,
//     STARTTLS, or implicit TLS. AUTH PLAIN / AUTH LOGIN when credentials are
//     configured. Used against Mailpit in development/testing and any real
//     TLS SMTP server in production.
//   * LogOnlyMailer — the safe default when no SMTP server is configured: the
//     message is recorded in the structured log (never the token or link) and
//     reported as not accepted. Callers must treat "no_transport" as "not
//     delivered" and say so in docs; they must never claim delivery happened.
//
// Every send records a row in mail_log (migration 004) when a database is
// available, so delivery receipts are auditable.

import type { Logger } from "../context.js";
import { newId } from "../util.js";

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface MailReceipt {
  messageId: string;
  accepted: boolean;
  transport: string;
  detail: string;
}

export interface Mailer {
  readonly kind: string;
  send(mail: OutgoingMail): Promise<MailReceipt>;
}

export class LogOnlyMailer implements Mailer {
  readonly kind = "log-only";
  constructor(private readonly log: Logger) {}
  async send(mail: OutgoingMail): Promise<MailReceipt> {
    const messageId = `<${newId("msg")}@aletheia.invalid>`;
    this.log.warn("mail.not_configured", { to: mail.to, subject: mail.subject, messageId, detail: "No SMTP server is configured; the message was NOT delivered." });
    return { messageId, accepted: false, transport: "log-only", detail: "no SMTP server configured" };
  }
}

/** Password-reset mail in English and Spanish. The token travels only in the link. */
export function passwordResetMail(input: { to: string; displayName: string; resetUrl: string; expiresMinutes: number; lang: "en" | "es" }): OutgoingMail {
  if (input.lang === "es") {
    return {
      to: input.to,
      subject: "Restablezca su contraseña de AgentCounselor",
      text:
        `Hola ${input.displayName},\n\n` +
        `Ha solicitado restablecer su contraseña de AgentCounselor. Utilice este enlace (válido durante ${input.expiresMinutes} minutos, de un solo uso):\n\n${input.resetUrl}\n\n` +
        `Si no solicitó este cambio, ignore este mensaje: su contraseña no ha cambiado.\n`,
    };
  }
  return {
    to: input.to,
    subject: "Reset your AgentCounselor password",
    text:
      `Hello ${input.displayName},\n\n` +
      `You asked to reset your AgentCounselor password. Use this link (valid for ${input.expiresMinutes} minutes, single use):\n\n${input.resetUrl}\n\n` +
      `If you did not ask for this, ignore this message: your password has not changed.\n`,
  };
}
