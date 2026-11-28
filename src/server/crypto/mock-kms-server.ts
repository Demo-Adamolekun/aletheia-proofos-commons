// TEST-ONLY mock cloud KMS HTTP server (never used in production code paths).
// Endpoints:
//   GET  /keys/:keyId   -> { publicKey: base64url raw Ed25519 public key, validFrom }
//   POST /sign          { keyId, messageB64u } -> { signatureB64u }
//   GET  /health        -> { ok: true, keyId }
// The server holds its key in memory; it exists so CloudKmsSigner is exercised
// over real HTTP in tests. It binds 127.0.0.1 only and must never be exposed.

import { createServer, type Server } from "node:http";
import { generateKeyPairSync, sign as edSign } from "node:crypto";
import { keyIdFor } from "./keystore.js";

export interface MockKmsServer {
  server: Server;
  url: string;
  keyId: string;
  publicKeyB64u: string;
  requests: number;
  close(): Promise<void>;
}

export async function startMockKmsServer(): Promise<MockKmsServer> {
  const pair = generateKeyPairSync("ed25519");
  const jwk = pair.publicKey.export({ format: "jwk" });
  const publicKeyB64u = String(jwk.x);
  const raw = Buffer.from(publicKeyB64u, "base64url");
  const keyId = keyIdFor(raw);
  const validFrom = new Date().toISOString();
  let requests = 0;
  const server = createServer((req, res) => {
    requests += 1;
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && url.pathname === "/health") return send(200, { ok: true, keyId });
    if (req.method === "GET" && url.pathname === `/keys/${encodeURIComponent(keyId)}`) {
      return send(200, { publicKey: publicKeyB64u, validFrom });
    }
    if (req.method === "GET" && url.pathname.startsWith("/keys/")) return send(404, { error: "unknown key" });
    if (req.method === "POST" && url.pathname === "/sign") {
      let data = "";
      req.on("data", (c) => {
        data += c;
      });
      req.on("end", () => {
        try {
          const body = JSON.parse(data) as { keyId?: string; messageB64u?: string };
          if (body.keyId !== keyId || typeof body.messageB64u !== "string") return send(400, { error: "bad request" });
          const sig = edSign(null, Buffer.from(body.messageB64u, "base64url"), pair.privateKey);
          return send(200, { signatureB64u: sig.toString("base64url") });
        } catch {
          return send(400, { error: "bad request" });
        }
      });
      return;
    }
    return send(404, { error: "not found" });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock KMS server failed to bind");
  return {
    server,
    url: `http://127.0.0.1:${address.port}`,
    keyId,
    publicKeyB64u,
    get requests() {
      return requests;
    },
    close: () =>
      new Promise<void>((ok) => {
        server.close(() => ok());
      }),
  };
}
