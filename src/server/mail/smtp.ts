// Raw SMTP client (RFC 5321) over node:net / node:tls. No dependencies.
//
// Conversation: EHLO → [STARTTLS → EHLO] → [AUTH PLAIN|LOGIN] → MAIL FROM →
// RCPT TO → DATA → message → QUIT. Every server reply is read as a (possibly
// multi-line) SMTP reply; any 4xx/5xx aborts the send and is reported, never
// retried silently. The client never logs the message body (it may contain a
// password-reset token).

import { connect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { newId } from "../util.js";
import type { Mailer, MailReceipt, OutgoingMail } from "./mailer.js";

export type SmtpTlsMode = "off" | "starttls" | "implicit";

export interface SmtpConfig {
  host: string;
  port: number;
  tls: SmtpTlsMode;
  user: string | null;
  password: string | null;
  from: string;
  timeoutMs: number;
  /** Override the EHLO hostname (defaults to the SMTP host). */
  ehloHost?: string;
}

interface Reply {
  code: number;
  text: string;
}

type AnySocket = Socket | TLSSocket;

export class SmtpMailer implements Mailer {
  readonly kind = "smtp";
  constructor(private readonly config: SmtpConfig) {}

  async send(mail: OutgoingMail): Promise<MailReceipt> {
    const messageId = `<${newId("msg")}@${this.config.ehloHost ?? this.config.host}>`;
    const date = new Date().toUTCString();
    const lines = [
      `From: ${this.config.from}`,
      `To: ${mail.to}`,
      `Subject: ${mail.subject}`,
      `Date: ${date}`,
      `Message-ID: ${messageId}`,
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      mail.text.replace(/\r?\n/g, "\r\n"),
    ];
    const data = `${lines.join("\r\n")}\r\n`;
    try {
      await this.deliver(mail, data);
      return { messageId, accepted: true, transport: `smtp:${this.config.host}:${this.config.port}:${this.config.tls}`, detail: "250 accepted" };
    } catch (error) {
      return { messageId, accepted: false, transport: `smtp:${this.config.host}:${this.config.port}:${this.config.tls}`, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  private async deliver(mail: OutgoingMail, data: string): Promise<void> {
    let socket: AnySocket = await this.connect();
    try {
      this.expect(await this.readReply(socket), 220, "greeting");
      await this.ehlo(socket);
      if (this.config.tls === "starttls") {
        this.expect(await this.command(socket, "STARTTLS"), 220, "STARTTLS");
        socket = await this.upgrade(socket);
        await this.ehlo(socket);
      }
      if (this.config.user) await this.authenticate(socket);
      this.expect(await this.command(socket, `MAIL FROM:<${this.config.from}>`), 250, "MAIL FROM");
      this.expect(await this.command(socket, `RCPT TO:<${mail.to}>`), [250, 251], "RCPT TO");
      this.expect(await this.command(socket, "DATA"), 354, "DATA");
      const dotStuffed = data.replace(/^\./gm, "..");
      this.expect(await this.command(socket, `${dotStuffed}.`), 250, "message body");
      try {
        await this.command(socket, "QUIT");
      } catch {
        // QUIT is best-effort after acceptance.
      }
    } finally {
      socket.destroy();
    }
  }

  private connect(): Promise<AnySocket> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("SMTP connect timed out")), this.config.timeoutMs);
      const onError = (error: Error) => {
        clearTimeout(timer);
        reject(new Error(`SMTP connect failed: ${error.message}`));
      };
      if (this.config.tls === "implicit") {
        const socket = tlsConnect({ host: this.config.host, port: this.config.port, servername: this.config.host });
        socket.once("error", onError);
        socket.once("secureConnect", () => {
          clearTimeout(timer);
          socket.removeListener("error", onError);
          socket.on("error", () => undefined);
          resolve(socket);
        });
      } else {
        const socket = connect({ host: this.config.host, port: this.config.port });
        socket.once("error", onError);
        socket.once("connect", () => {
          clearTimeout(timer);
          socket.removeListener("error", onError);
          socket.on("error", () => undefined);
          resolve(socket);
        });
      }
    });
  }

  /** Upgrade a plain connection to TLS in place (STARTTLS). Returns the TLSSocket. */
  private upgrade(socket: AnySocket): Promise<TLSSocket> {
    return new Promise((resolve, reject) => {
      const tlsSocket = tlsConnect({ socket: socket as Socket, host: this.config.host, servername: this.config.host });
      const timer = setTimeout(() => reject(new Error("STARTTLS timed out")), this.config.timeoutMs);
      tlsSocket.once("secureConnect", () => {
        clearTimeout(timer);
        tlsSocket.on("error", () => undefined);
        resolve(tlsSocket);
      });
      tlsSocket.once("error", (error: Error) => {
        clearTimeout(timer);
        reject(new Error(`STARTTLS failed: ${error.message}`));
      });
    });
  }

  private async ehlo(socket: AnySocket): Promise<void> {
    this.expect(await this.command(socket, `EHLO ${this.config.ehloHost ?? this.config.host}`), 250, "EHLO");
  }

  private async authenticate(socket: AnySocket): Promise<void> {
    const user = this.config.user as string;
    const pass = this.config.password ?? "";
    // Try AUTH PLAIN first; fall back to AUTH LOGIN on a 504/535/500.
    const plain = Buffer.from(`\0${user}\0${pass}`, "utf8").toString("base64");
    let reply = await this.command(socket, `AUTH PLAIN ${plain}`);
    if (reply.code === 504 || reply.code === 535 || reply.code === 500) {
      reply = await this.command(socket, "AUTH LOGIN");
      if (reply.code === 334) {
        reply = await this.command(socket, Buffer.from(user, "utf8").toString("base64"));
        if (reply.code === 334) reply = await this.command(socket, Buffer.from(pass, "utf8").toString("base64"));
      }
    }
    this.expect(reply, 235, "AUTH");
  }

  private expect(reply: Reply, codes: number | number[], what: string): void {
    const list = Array.isArray(codes) ? codes : [codes];
    if (!list.includes(reply.code)) throw new Error(`SMTP ${what} failed: ${reply.code} ${reply.text}`);
  }

  private write(socket: AnySocket, text: string): Promise<void> {
    return new Promise((resolve, reject) => {
      socket.write(text, (error) => (error ? reject(error) : resolve()));
    });
  }

  private command(socket: AnySocket, text: string): Promise<Reply> {
    return this.write(socket, `${text}\r\n`).then(() => this.readReply(socket));
  }

  private readReply(socket: AnySocket): Promise<Reply> {
    return new Promise((resolve, reject) => {
      let buffer = "";
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("SMTP reply timed out"));
      }, this.config.timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        socket.removeListener("data", onData);
        socket.removeListener("error", onError);
      };
      const onError = (error: Error) => {
        cleanup();
        reject(new Error(`SMTP read failed: ${error.message}`));
      };
      const onData = (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        // A reply ends when a line starts with a 3-digit code followed by a space.
        const lines = buffer.split("\r\n");
        for (let i = 0; i < lines.length - 1; i += 1) {
          const line = lines[i] as string;
          const match = /^(\d{3}) (.*)$/.exec(line);
          if (match) {
            cleanup();
            resolve({ code: Number(match[1]), text: lines.slice(0, i + 1).join(" ") });
            return;
          }
        }
      };
      socket.on("data", onData);
      socket.once("error", onError);
    });
  }
}
