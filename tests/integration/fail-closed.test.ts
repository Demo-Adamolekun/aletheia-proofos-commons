// Build prompt §3 item 17: secure behavior when the database, the policy engine or the authorization
// service is unavailable. In every case the protected action must not run, and the client must get
// an error that says so — never a false success.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { effectCountsAsync, preparedNotice, startTestEnv } from "../helpers/harness.js";
import { WebhookTransport } from "../../src/server/transports/transports.js";
import { PostgresDatabase } from "../../src/server/db/postgres.js";

// Every test in this file executes a protected action (or simulates the
// database being unavailable), so all of them run in Postgres mode: the
// release gate is PG-only and returns 503 without it.
const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function pgGuard(t: { skip: (message: string) => void }): void {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
  }
}

test("database closed: requests fail with 503 and nothing executes", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    await env.app.context.store.close();
    const res = await cw.execute(actionId);
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, "DATABASE_UNAVAILABLE");
    const health = await env.client().get("/api/health");
    assert.equal(health.status, 503);
  } finally {
    await env.close().catch(() => {});
  }
});

test("database locked by another writer: 503, no partial state, then recovers", async (t) => {
  pgGuard(t);
  // The app connections carry a short lock_timeout so a blocked gate
  // transaction fails fast with DATABASE_UNAVAILABLE instead of waiting.
  const lockedUrl = `${PG_URL}${PG_URL.includes("?") ? "&" : "?"}options=${encodeURIComponent("-c lock_timeout=200")}`;
  const env = await startTestEnv({ postgresUrl: lockedUrl });
  try {
    const { cw, actionId } = await preparedNotice(env);
    // A second connection holds an exclusive lock on the table the gate
    // writes its evaluation to; the gate transaction hits the app's
    // lock_timeout and fails closed instead of waiting.
    const locker = new PostgresDatabase({ connectionString: PG_URL, max: 1 });
    await locker.connect();
    let releaseLock!: () => void;
    const lockHeld = new Promise<void>((resolve) => (releaseLock = resolve));
    const lockTx = locker.transaction(async (client) => {
      await client.query("LOCK TABLE gate_evaluations IN ACCESS EXCLUSIVE MODE");
      await lockHeld;
    });
    try {
      const blocked = await cw.execute(actionId);
      assert.equal(blocked.status, 503, blocked.text);
      assert.equal(blocked.body.error.code, "DATABASE_UNAVAILABLE", blocked.text);
    } finally {
      // Always release the lock, even when the assertions above fail, or the
      // open locker transaction keeps the test file's event loop alive and
      // the runner cancels the remaining tests.
      releaseLock();
      await lockTx.catch(() => undefined);
      await locker.close();
    }
    assert.equal((await effectCountsAsync(env)).executions, 0);
    assert.equal((await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM gate_evaluations"))?.n, 0, "no evaluation half-written");
    const retried = await cw.execute(actionId);
    assert.equal(retried.body.decision, "PERMIT", "the same request succeeds once the lock is released");
  } finally {
    await env.close();
  }
});

test("signing key unavailable: no evaluation can be signed, so nothing executes (503)", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    const ks = env.app.context.keystore;
    ks.revoke(ks.activeKeyId, "simulated compromise", env.clock.now().toISOString());
    const res = await cw.execute(actionId);
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, "SIGNING_KEY_UNAVAILABLE");
    assert.equal((await effectCountsAsync(env)).executions, 0);
    assert.equal((await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM gate_evaluations"))?.n, 0);
    const health = await env.client().get("/api/health");
    assert.equal(health.body.signing, "unavailable");
    // Recovery: rotate to a fresh key and the same action can be authorized.
    ks.rotate(env.clock.now().toISOString());
    assert.equal((await cw.execute(actionId)).body.decision, "PERMIT");
  } finally {
    await env.close();
  }
});

test("signing key file deleted on disk while running: fails closed after the keyset changes", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    rmSync(join(env.config.keyDir, "private"), { recursive: true, force: true });
    rmSync(join(env.config.keyDir, "keyset.json"), { force: true });
    const res = await cw.execute(actionId);
    assert.equal(res.status, 503);
    assert.equal((await effectCountsAsync(env)).executions, 0);
  } finally {
    await env.close();
  }
});

test("no active policy: 503 POLICY_UNAVAILABLE and nothing executes", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    const store = env.app.context.store;
    await store.exec("DROP TRIGGER policy_activations_no_change ON policy_activations");
    await store.run("DELETE FROM policy_activations");
    const res = await cw.execute(actionId);
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, "POLICY_UNAVAILABLE");
    assert.equal((await effectCountsAsync(env)).executions, 0);
  } finally {
    await env.close();
  }
});

test("dispatcher with signing unavailable leaves the message undelivered and retries later", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    assert.equal((await cw.execute(actionId)).body.decision, "PERMIT");
    const ks = env.app.context.keystore;
    ks.revoke(ks.activeKeyId, "simulated outage", env.clock.now().toISOString());
    // The dispatch recheck cannot sign without a key, so the attempt fails —
    // but the failure is re-queued with backoff, not stranded behind the
    // 120s lease: no throw escapes runPgOutbox (the worker loop logs the
    // re-queue instead). The old `assert.rejects` here asserted the
    // stranding behaviour this fix removes.
    await env.app.tick();
    assert.equal(env.deliveries().length, 0, "nothing is sent without a signed dispatch-time evaluation");
    ks.rotate(env.clock.now().toISOString());
    env.clock.advanceSeconds(5); // past the 2s re-queue backoff, well inside the 120s lease the old code stranded the row behind — delivering here proves the re-queue, not just lease expiry
    await env.app.tick();
    assert.equal(env.deliveries().length, 1);
  } finally {
    await env.close();
  }
});

test("webhook delivery: idempotency key and HMAC header sent; failures retry then produce a FAILED receipt", async (t) => {
  pgGuard(t);
  const received: { headers: Record<string, unknown>; body: string }[] = [];
  let fail = true;
  const receiver = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ headers: req.headers, body });
      res.writeHead(fail ? 500 : 200).end(fail ? "down" : "ok");
    });
  });
  await new Promise<void>((ok) => receiver.listen(0, "127.0.0.1", () => ok()));
  const port = (receiver.address() as { port: number }).port;
  let env: Awaited<ReturnType<typeof startTestEnv>> | null = null;
  try {
    env = await startTestEnv({
      postgresUrl: PG_URL,
      transport: new WebhookTransport(`http://127.0.0.1:${port}/inbox`, "webhook-shared-secret", 2000),
      configOverrides: { dispatchMaxAttempts: 2 },
    });
    const first = await preparedNotice(env);
    await first.cw.execute(first.actionId);
    await env.app.tick(); // attempt 1 fails
    env.clock.advanceSeconds(5);
    await env.app.tick(); // attempt 2 fails → FAILED
    const failed = await first.cw.get(`/api/actions/${first.actionId}`);
    assert.equal(failed.body.action.status, "failed");
    assert.equal(failed.body.receipt.payload.outcome, "FAILED");
    assert.equal(failed.body.receipt.payload.outcomeDetail.httpStatus, 500);
    assert.equal(received.length, 2);
    assert.equal(received[0]?.headers["idempotency-key"], received[1]?.headers["idempotency-key"], "retries reuse the idempotency key");
    assert.match(String(received[0]?.headers["x-aletheia-signature"]), /^[a-f0-9]{64}$/);

    fail = false;
    const second = await preparedNotice(env);
    await second.cw.execute(second.actionId);
    await env.app.tick();
    const ok = await second.cw.get(`/api/actions/${second.actionId}`);
    assert.equal(ok.body.receipt.payload.outcome, "DELIVERED");
    assert.equal(ok.body.receipt.payload.transport.kind, "webhook");
    assert.equal(ok.body.receipt.payload.transport.target, `http://127.0.0.1:${port}/inbox`);
  } finally {
    await env?.close();
    receiver.close();
  }
});

test("a worker that dies after sending but before recording: lease expires, retry is deduplicated", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    const exec = await cw.execute(actionId);
    const store = env.app.context.store;
    const exe = (await store.get<{ id: string; idempotency_key: string }>("SELECT id, idempotency_key FROM executions WHERE id = ?", exec.body.executionId))!;
    const action = (await store.get<{ payload_hash: string }>("SELECT payload_hash FROM actions WHERE id = ?", actionId))!;
    const body = (await store.get<{ body: string }>("SELECT body FROM contents WHERE sha256 = ?", action.payload_hash))!.body;
    // Simulate: worker A claimed the message, passed the dispatch gate, sent it, then crashed.
    const past = new Date(env.clock.now().getTime() - 1000).toISOString();
    await store.run("UPDATE outbox SET status = 'claimed', lease_owner = 'dead-worker', lease_expires_at = ?, attempts = 1", past);
    await store.run("UPDATE executions SET status = 'dispatching' WHERE id = ?", exe.id);
    const sent = await env.app.context.transport.send({
      idempotencyKey: exe.idempotency_key, executionId: exe.id, institution: "x", matterReference: "x", actionType: "send_client_notice",
      title: "Advice letter", recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, body, payloadHash: action.payload_hash,
    });
    assert.equal(sent.ok, true);
    assert.equal(env.deliveries().length, 1);
    // Worker B picks up the expired lease.
    await env.app.tick();
    const detail = await cw.get(`/api/actions/${actionId}`);
    assert.equal(detail.body.receipt.payload.outcome, "DELIVERED");
    assert.equal(detail.body.receipt.payload.outcomeDetail.code, "ALREADY_DELIVERED");
    assert.equal(env.deliveries().length, 1, "the recipient received exactly one copy");
  } finally {
    await env.close();
  }
});

test("a failure while sending is retried with the same idempotency key", async (t) => {
  pgGuard(t);
  let crash = true;
  const env = await startTestEnv({
    postgresUrl: PG_URL,
    dispatcherHooks: {
      beforeSend: () => {
        if (crash) {
          crash = false;
          throw new Error("simulated crash before send completes");
        }
      },
    },
  });
  try {
    const { cw, actionId } = await preparedNotice(env);
    await cw.execute(actionId);
    await env.app.tick(); // send throws → recorded as a failed attempt, scheduled for retry
    env.clock.advanceSeconds(5);
    await env.app.tick();
    const detail = await cw.get(`/api/actions/${actionId}`);
    assert.equal(detail.body.receipt.payload.outcome, "DELIVERED");
    assert.equal(detail.body.receipt.payload.outcomeDetail.attempts, 2);
    assert.equal(env.deliveries().length, 1);
  } finally {
    await env.close();
  }
});
