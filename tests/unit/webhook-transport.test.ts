// Webhook delivery semantics (P1-4): delivery is at-least-once, not
// exactly-once. What makes a retry safe is that every attempt of the SAME
// delivery carries the SAME stable Idempotency-Key — the execution's stored
// key, which both dispatchers copy onto the Delivery unchanged on each
// attempt (dispatcher-pg.ts / dispatcher.ts build the Delivery from
// executions.idempotency_key, a UNIQUE column set once at execution time
// and never updated; a re-queued outbox row is the same row, not a new
// execution). A receiver that honours the header can therefore dedupe; a
// receiver that ignores it processes the retry twice. FileTransport is the
// exception: it dedupes by the key itself and guarantees exactly-once.
// These tests pin that behaviour with a recording HTTP receiver so the
// dispatcher comments cannot drift back into a stronger claim.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileTransport, WebhookTransport } from "../../src/server/transports/transports.js";
import type { Delivery } from "../../src/server/transports/types.js";

const DELIVERY: Delivery = {
  idempotencyKey: "exec-key-stable-across-retries",
  executionId: "exec-1",
  institution: "Test Institution",
  matterReference: "MAT-1",
  actionType: "send_client_notice",
  title: "Client notice",
  recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
  body: "hello",
  payloadHash: "a".repeat(64),
};

interface RecordedRequest {
  idempotencyKey: string | string[] | undefined;
  body: string;
}

/** Start a recording receiver; `statusFor(attempt)` decides each response. */
async function startReceiver(statusFor: (attempt: number) => number): Promise<{ server: Server; url: string; seen: RecordedRequest[] }> {
  const seen: RecordedRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      seen.push({ idempotencyKey: req.headers["idempotency-key"], body: Buffer.concat(chunks).toString("utf8") });
      const status = statusFor(seen.length);
      res.writeHead(status, { "content-type": "text/plain" });
      res.end(status < 300 ? "ok" : "try again");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { server, url: `http://127.0.0.1:${address.port}/deliver`, seen };
}

describe("WebhookTransport: stable Idempotency-Key across a forced retry (P1-4)", () => {
  test("a retry of the same delivery reuses the identical Idempotency-Key", async () => {
    // First attempt fails with a 500, so the dispatcher would retry the
    // same delivery; the second attempt succeeds.
    const { server, url, seen } = await startReceiver((attempt) => (attempt === 1 ? 500 : 200));
    try {
      const transport = new WebhookTransport(url, null, 5_000);
      const first = await transport.send(DELIVERY);
      assert.equal(first.ok, false, "first attempt is the forced failure that triggers a retry");
      const second = await transport.send(DELIVERY);
      assert.equal(second.ok, true);
      assert.equal(seen.length, 2, "the receiver was POSTed to twice: webhook delivery is at-least-once");
      assert.equal(seen[0]!.idempotencyKey, DELIVERY.idempotencyKey);
      assert.equal(seen[1]!.idempotencyKey, DELIVERY.idempotencyKey, "the retry carries the same stable Idempotency-Key, not a fresh one");
      assert.equal(seen[0]!.idempotencyKey, seen[1]!.idempotencyKey);
      assert.equal(seen[0]!.body, seen[1]!.body, "the retry sends the same delivery body");
    } finally {
      server.close();
    }
  });

  test("a receiver that ignores Idempotency-Key processes a retry twice; one that honours it processes it once", async () => {
    const { server, url, seen } = await startReceiver(() => 200);
    try {
      const transport = new WebhookTransport(url, "test-secret", 5_000);
      await transport.send(DELIVERY);
      await transport.send(DELIVERY); // the retry after an unconfirmed first send
      assert.equal(seen.length, 2, "the transport itself never suppresses the second POST");

      // Ignoring receiver: every POST is processed.
      const ignoringProcessed = seen.length;
      assert.equal(ignoringProcessed, 2, "a receiver that ignores the header processes the delivery twice — no exactly-once guarantee");

      // Honouring receiver: dedupe on the (stable) key.
      const honouredKeys = new Set<string>();
      let honouringProcessed = 0;
      for (const req of seen) {
        const key = String(req.idempotencyKey);
        if (honouredKeys.has(key)) continue;
        honouredKeys.add(key);
        honouringProcessed += 1;
      }
      assert.equal(honouringProcessed, 1, "a receiver that honours the stable key can dedupe the retry");
    } finally {
      server.close();
    }
  });
});

describe("FileTransport: exactly-once by idempotency key (P1-4 contrast)", () => {
  test("re-sending the same delivery is suppressed as ALREADY_DELIVERED and writes one file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aletheia-deliveries-"));
    try {
      const transport = new FileTransport(dir);
      const first = await transport.send(DELIVERY);
      assert.equal(first.code, "DELIVERED");
      const second = await transport.send(DELIVERY);
      assert.equal(second.ok, true);
      assert.equal(second.code, "ALREADY_DELIVERED");
      assert.deepEqual(readdirSync(dir), [`${DELIVERY.idempotencyKey}.json`], "exactly one copy on disk");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
