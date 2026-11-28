// V19 fault-injection tests (V18-TEST-005 / V18-OPS-010): the dispatcher is
// killed or starved mid-send, authorization is revoked between execution and
// dispatch, and the database fails during dispatch. In every case the release
// must fail closed — nothing unauthorised is sent, no receipt claims a
// delivery that did not happen, and a retry after recovery is deduplicated.

import { test } from "node:test";
import assert from "node:assert/strict";
import { effectCountsAsync, preparedNotice, startTestEnv } from "../helpers/harness.js";
import { AppError } from "../../src/server/util.js";

// Every test in this file executes a protected action (or simulates the
// database failing mid-dispatch), so all of them run in Postgres mode: the
// release gate is PG-only and returns 503 without it.
const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function pgGuard(t: { skip: (message: string) => void }): void {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
  }
}

test("revocation between execute and dispatch halts the release: nothing is sent", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, rv, actionId } = await preparedNotice(env);
    assert.equal((await cw.execute(actionId)).body.decision, "PERMIT");
    // Authorization is withdrawn after the execute-time PERMIT but before dispatch.
    const approval = (await env.app.context.store.get<{ id: string }>("SELECT id FROM approvals WHERE action_id = ?", actionId))!;
    const revoked = await rv.post(`/api/approvals/${approval.id}/revoke`, { reason: "Withdrawn before dispatch." });
    assert.equal(revoked.status, 200, revoked.text);
    await env.app.tick();
    assert.equal(env.deliveries().length, 0, "revoked authorization must not be dispatched");
    const detail = await cw.get(`/api/actions/${actionId}`);
    assert.equal(detail.body.action.status, "halted");
    assert.equal(detail.body.receipt.payload.outcome, "HALTED");
    assert.equal(detail.body.receipt.payload.outcomeDetail.code, "DISPATCH_GATE_DENIED", "first attempt: nothing was sent");
    assert.equal(detail.body.receipt.payload.outcomeDetail.attempts, 1);
    assert.equal((await effectCountsAsync(env)).executions, 1);
  } finally {
    await env.close();
  }
});

test("crash mid-send followed by revocation: the halt receipt honestly says tries happened", async (t) => {
  pgGuard(t);
  let crash = true;
  const env = await startTestEnv({
    postgresUrl: PG_URL,
    dispatcherHooks: {
      beforeSend: () => {
        if (crash) {
          crash = false;
          throw new Error("simulated worker crash after the dispatch gate, before the send completed");
        }
      },
    },
  });
  try {
    const { cw, rv, actionId } = await preparedNotice(env);
    await cw.execute(actionId);
    await env.app.tick(); // attempt 1: gate passed, send crashed (unconfirmed)
    assert.equal(env.deliveries().length, 0);
    // Authorization is withdrawn before the retry.
    const approval = (await env.app.context.store.get<{ id: string }>("SELECT id FROM approvals WHERE action_id = ?", actionId))!;
    const revoked = await rv.post(`/api/approvals/${approval.id}/revoke`, { reason: "Withdrawn before the retry." });
    assert.equal(revoked.status, 200, revoked.text);
    env.clock.advanceSeconds(5);
    await env.app.tick(); // attempt 2: gate now DENYs
    const detail = await cw.get(`/api/actions/${actionId}`);
    assert.equal(detail.body.receipt.payload.outcome, "HALTED");
    assert.equal(detail.body.receipt.payload.outcomeDetail.code, "DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS", "a halt after unconfirmed tries must not claim nothing was sent");
    assert.equal(detail.body.receipt.payload.outcomeDetail.attempts, 2);
    assert.equal(env.deliveries().length, 0);
  } finally {
    await env.close();
  }
});

test("transport that throws on every attempt: FAILED receipt, no delivery, no false success", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({
    postgresUrl: PG_URL,
    transport: {
      kind: "webhook",
      target: "http://127.0.0.1:9/unreachable",
      send: () => {
        throw new Error("simulated transport outage");
      },
    },
    configOverrides: { dispatchMaxAttempts: 2 },
  });
  try {
    const { cw, actionId } = await preparedNotice(env);
    await cw.execute(actionId);
    await env.app.tick(); // attempt 1 fails
    env.clock.advanceSeconds(5);
    await env.app.tick(); // attempt 2 fails -> FAILED
    assert.equal(env.deliveries().length, 0);
    const detail = await cw.get(`/api/actions/${actionId}`);
    assert.equal(detail.body.action.status, "failed");
    assert.equal(detail.body.receipt.payload.outcome, "FAILED");
    assert.equal(detail.body.receipt.payload.outcomeDetail.code, "TRANSPORT_EXCEPTION");
    assert.equal(detail.body.receipt.payload.outcomeDetail.attempts, 2);
  } finally {
    await env.close();
  }
});

test("transport that sends and then throws: retry is deduplicated to exactly one delivery", async (t) => {
  pgGuard(t);
  let firstSend = true;
  let deliveryDir = "";
  const env = await startTestEnv({
    postgresUrl: PG_URL,
    transport: {
      kind: "file",
      target: "fault-injection-wrap",
      send: async (delivery) => {
        // Delegate to the default file transport, then simulate a crash after the send.
        const { FileTransport } = await import("../../src/server/transports/transports.js");
        const inner = new FileTransport(deliveryDir);
        const result = await inner.send(delivery);
        if (firstSend) {
          firstSend = false;
          throw new Error("simulated crash after sending, before the receipt was recorded");
        }
        return result;
      },
    },
  });
  deliveryDir = env.config.deliveryDir;
  try {
    const { cw, actionId } = await preparedNotice(env);
    await cw.execute(actionId);
    await env.app.tick(); // sent once, then crashed before receipt
    assert.equal(env.deliveries().length, 1);
    env.clock.advanceSeconds(200); // past the lease and the retry backoff
    await env.app.tick(); // retry: the file transport dedupes by idempotency key
    const detail = await cw.get(`/api/actions/${actionId}`);
    assert.equal(detail.body.receipt.payload.outcome, "DELIVERED");
    assert.equal(detail.body.receipt.payload.outcomeDetail.code, "ALREADY_DELIVERED");
    // The file transport writes one file per idempotency key, so the recipient has exactly one copy.
    assert.equal(env.deliveries().length, 1, "the recipient received exactly one copy despite the crash");
  } finally {
    await env.close();
  }
});

test("database fails during dispatch: no receipt claims a delivery, tick reports the failure", async (t) => {
  pgGuard(t);
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    await cw.execute(actionId);
    await env.app.context.store.close();
    await assert.rejects(
      () => env.app.tick(),
      (e: unknown) => e instanceof AppError && e.code === "DATABASE_UNAVAILABLE",
    );
    assert.equal(env.deliveries().length, 0, "no delivery without a working database");
    const health = await env.client().get("/api/health");
    assert.equal(health.status, 503);
  } finally {
    await env.close().catch(() => {});
  }
});

test("matter cannot be closed out-of-band while an action is executed: the database refuses", async (t) => {
  pgGuard(t);
  // The dispatch gate checks MATTER_NOT_OPEN, but a matter cannot reach that
  // state with an executed action pending dispatch: finalizeMatter refuses
  // while actions are 'executed', and a database trigger refuses a direct
  // status change without a sealed MatterLedgerRecord. This test proves the
  // second half of that joint guarantee: a direct close is rejected, the
  // matter stays open, and the authorised dispatch then proceeds normally.
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId, matterId } = await preparedNotice(env);
    await cw.execute(actionId);
    await assert.rejects(
      () => env.app.context.store.run("UPDATE matters SET status = 'closed' WHERE id = ?", matterId),
      /closing a matter requires a MatterLedgerRecord/,
    );
    assert.equal((await env.app.context.store.get<{ status: string }>("SELECT status FROM matters WHERE id = ?", matterId))?.status, "open");
    await env.app.tick();
    assert.equal(env.deliveries().length, 1, "the authorised dispatch proceeds once the illicit close is refused");
    const detail = await cw.get(`/api/actions/${actionId}`);
    assert.equal(detail.body.receipt.payload.outcome, "DELIVERED");
  } finally {
    await env.close();
  }
});
