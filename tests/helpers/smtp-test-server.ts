// Minimal SMTP test server for unit tests (not Mailpit; Mailpit is exercised
// separately in the live delivery test, evidence/v19/ops-ws5-mailpit-*.log).
// Speaks just enough RFC 5321 to accept one message per connection: greeting,
// EHLO, MAIL FROM, RCPT TO, DATA, QUIT. Records the DATA payload per message.

import { createServer, type Server, type Socket } from "node:net";

export interface CapturedMessage {
  from: string;
  to: string[];
  data: string;
}

export class SmtpTestServer {
  readonly messages: CapturedMessage[] = [];
  private server: Server | null = null;
  port = 0;

  async start(): Promise<void> {
    this.server = createServer((socket: Socket) => {
      socket.setEncoding("utf8");
      let from = "";
      let to: string[] = [];
      let inData = false;
      let data = "";
      socket.write("220 localhost test SMTP\r\n");
      let buffer = "";
      socket.on("data", (chunk: string) => {
        buffer += chunk;
        let idx: number;
        while ((idx = buffer.indexOf("\r\n")) >= 0) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          if (inData) {
            if (line === ".") {
              inData = false;
              this.messages.push({ from, to, data });
              socket.write("250 OK: message accepted\r\n");
            } else {
              data += `${line}\n`;
            }
            continue;
          }
          const [verbRaw, ...rest] = line.split(" ");
          const verb = (verbRaw ?? "").toUpperCase();
          const arg = rest.join(" ");
          if (verb === "EHLO" || verb === "HELO") {
            socket.write("250-localhost\r\n250 AUTH PLAIN LOGIN\r\n");
          } else if (verb === "MAIL") {
            from = arg.replace(/^FROM:\s*/i, "").replace(/[<>]/g, "");
            socket.write("250 OK\r\n");
          } else if (verb === "RCPT") {
            to.push(arg.replace(/^TO:\s*/i, "").replace(/[<>]/g, ""));
            socket.write("250 OK\r\n");
          } else if (verb === "DATA") {
            inData = true;
            data = "";
            socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
          } else if (verb === "QUIT") {
            socket.write("221 Bye\r\n");
            socket.end();
          } else if (verb === "RSET") {
            from = "";
            to = [];
            socket.write("250 OK\r\n");
          } else {
            socket.write("502 Command not implemented\r\n");
          }
        }
      });
    });
    await new Promise<void>((resolve) => {
      this.server!.listen(0, "127.0.0.1", () => {
        this.port = (this.server!.address() as { port: number }).port;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()) ?? resolve());
  }
}
