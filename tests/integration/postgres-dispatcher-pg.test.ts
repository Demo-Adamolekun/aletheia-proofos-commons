// PostgreSQL outbox dispatcher branches (v21 testing slice, V18-TEST-001).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database
// (e.g. postgres://aletheia_migrator:PASSWORD@127.0.0.1:5432/aletheia_test).
// Otherwise each test passes with a recorded skip.
//
// What this proves against real PostgreSQL 16, using the direct PG fixture
// (seedPgGateFixture) plus executeProtectedActionPg — no HTTP mirror:
//   * a failing transport retries with backoff (pending + dispatch.attempt_failed)
//     and delivers on the next run once the backoff has elapsed;
//   * attempts at the max turn a failed send into a signed FAILED receipt
//     (execution/action failed, dispatch.failed event);
//   * a revoked approval HALTs at dispatch (signed HALTED receipt, no delivery);
//   * a tampered authorizing evaluation is refused at release by replay
//     (recheckDispatchPg rejects; no receipt is issued, the outbox is untouched);
//   * an expired claimed lease is reclaimed and the message still delivers;
//   * an already-receipted execution is settled without a second send/receipt;
//   * recheckDispatchPg fails closed on a missing execution / evaluation;
//   * a post-claim throw re-queues the message instead of stranding it
//     behind its 120s lease (regression: run #32 multiprocess flake);
//   * runPgOutbox is a no-op (0) with no gate attached.
// The transport is a stub (no network): failures are returned, not raised,
// except for one case where send() itself throws (TRANSPORT_EXCEPTION).

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { sealRecord } from "../../src/server/crypto/hash.js";
import { appendEventPg } from "../../src/server/proofspine/events-pg.js";
import { ManualClock, newId } from "../../src/server/util.js";
import { executeProtectedActionPg, type PgGateDeps } from "../../src/server/proofspine/execution-pg.js";
import { seedPgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";
import { recheckDispatchPg, runPgOutbox } from "../../src/server/proofspine/dispatcher-pg.js";
import type { Delivery, Transport, TransportResult } from "../../src/server/transports/types.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

interface Ctx {
  pg: PostgresDatabase;
  keystore: KeyStore;
  eventKeys: KeyStore;
  kek: NonNullable<ReturnType<typeof loadContentKek>>;
  clock: ManualClock;
}

let ctxPromise: Promise<Ctx> | null = null;

async function setup(t: { skip: (msg: string) => void }): Promise<Ctx | null> {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  if (!ctxPromise) {
    ctxPromise = (async () => {
      const pg = new PostgresDatabase({ connectionString: url, max: 12 });
      await pg.connect();
      await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      const migrations = await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
      assert.ok(migrations.applied.length + migrations.verified.length >= 5);
      const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-dispatch-"));
      const keystore = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString()).store;
      const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, new Date().toISOString()).store;
      const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
      assert.ok(kek);
      return { pg, keystore, eventKeys, kek, clock: new ManualClock("2026-11-20T15:00:00.000Z") };
    })();
  }
  return ctxPromise;
}

function depsFor(ctx: Ctx): PgGateDeps {
  return {
    pg: ctx.pg,
    keys: { releaseSigner: new FileKeyStoreAsyncSigner(ctx.keystore), eventKeys: ctx.eventKeys },
    contentKek: ctx.kek,
    now: () => ctx.clock.now(),
  };
}

function stubTransport(behaviour: (d: Delivery) => Promise<TransportResult> | TransportResult): { transport: Transport; sent: Delivery[] } {
  const sent: Delivery[] = [];
  const transport: Transport = {
    kind: "webhook",
    target: "https://example.invalid/hook",
    send: async (d) => {
      sent.push(d);
      return behaviour(d);
    },
  };
  return { transport, sent };
}

function fakeApp(ctx: Ctx, transport: Transport) {
  return {
    pgGate: depsFor(ctx),
    transport,
    // runPgOutbox logs re-queued attempts via app.log; the fake app needs
    // the stub so that path does not throw on a missing logger.
    log: { info: () => {}, warn: () => {}, error: () => {} },
    config: { webhookTimeoutMs: 5000, dispatchMaxAttempts: 3, institutionName: "Test Legal Aid (synthetic)" },
  } as unknown as Parameters<typeof runPgOutbox>[0];
}

async function executeOnce(ctx: Ctx) {
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  // The fixture stamps rows with the wall clock; pin the test clock to wall
  // time so the gate does not see approvals "from the future".
  ctx.clock.set(new Date());
  const res = await executeProtectedActionPg(depsFor(ctx), {
    actionId: fx.actionId,
    requesterId: fx.caseworkerId,
    origin: "api",
    requestId: `req-pg-dispatch-${fx.actionId.slice(4, 12)}`,
    idempotencyKey: `pg-dispatch-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "PERMIT", JSON.stringify(res.reasons));
  assert.ok(res.executionId);
  return { fx, res };
}

async function outboxRow(ctx: Ctx, executionId: string) {
  return ctx.pg.get<{ id: string; status: string; attempts: number; next_attempt_at: string; last_error: string | null }>(
    "SELECT * FROM outbox WHERE execution_id = $1",
    [executionId],
  );
}

async function eventTypes(ctx: Ctx, matterId: string) {
  const rows = await ctx.pg.query<{ event_type: string }>("SELECT event_type FROM events WHERE scope = $1 ORDER BY seq", [`matter:${matterId}`]);
  return rows.map((r) => r.event_type);
}

test("pg dispatcher: failing transport retries with backoff, then delivers", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { fx, res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  let calls = 0;
  const { transport, sent } = stubTransport(() => {
    calls += 1;
    if (calls === 1) return { ok: false, code: "HTTP_500", httpStatus: 500, responseSha256: null, message: "synthetic failure" };
    return { ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "a".repeat(64), message: "" };
  });
  const processed1 = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processed1, 1);
  assert.equal(sent.length, 1, "first run attempts the send once");
  const afterFail = await outboxRow(ctx, executionId);
  assert.equal(afterFail?.status, "pending", "failed send returns the message to pending");
  assert.equal(afterFail?.last_error, "HTTP_500");
  assert.ok((await eventTypes(ctx, fx.matterId)).includes("dispatch.attempt_failed"));
  // Backoff has not elapsed yet (2s for attempt 1): nothing is due.
  const processedEarly = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processedEarly, 0, "message is not due again before its backoff elapses");
  assert.equal(sent.length, 1);
  ctx.clock.advanceSeconds(10);
  const processed2 = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processed2, 1);
  assert.equal(sent.length, 2, "second run retries the send");
  const afterOk = await outboxRow(ctx, executionId);
  assert.equal(afterOk?.status, "done");
  const exec = await ctx.pg.get<{ status: string }>("SELECT status FROM executions WHERE id = $1", [executionId]);
  assert.equal(exec?.status, "delivered");
  const receipts = await ctx.pg.query("SELECT outcome FROM export_receipts WHERE execution_id = $1", [executionId]);
  assert.deepEqual(receipts.map((r) => r.outcome), ["DELIVERED"]);
  assert.ok((await eventTypes(ctx, fx.matterId)).includes("dispatch.delivered"));
});

test("pg dispatcher: a throwing transport is recorded as TRANSPORT_EXCEPTION and retried", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { fx, res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  const { transport, sent } = stubTransport(() => {
    throw new Error("synthetic transport crash");
  });
  const processed = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processed, 1);
  assert.equal(sent.length, 1);
  const row = await outboxRow(ctx, executionId);
  assert.equal(row?.status, "pending");
  assert.equal(row?.last_error, "TRANSPORT_EXCEPTION");
  assert.ok((await eventTypes(ctx, fx.matterId)).includes("dispatch.attempt_failed"));
});

test("pg dispatcher: attempts at the max turn a failed send into a FAILED receipt", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { fx, res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  await ctx.pg.exec(`UPDATE outbox SET attempts = 3 WHERE execution_id = '${executionId}'`);
  const { transport, sent } = stubTransport(() => ({ ok: false, code: "HTTP_500", httpStatus: 500, responseSha256: null, message: "still failing" }));
  const processed = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processed, 1);
  assert.equal(sent.length, 1, "the final attempt is still sent once");
  const row = await outboxRow(ctx, executionId);
  assert.equal(row?.status, "done");
  assert.equal(row?.last_error, "HTTP_500");
  const exec = await ctx.pg.get<{ status: string }>("SELECT status FROM executions WHERE id = $1", [executionId]);
  assert.equal(exec?.status, "failed");
  const action = await ctx.pg.get<{ status: string }>("SELECT status FROM actions WHERE id = $1", [fx.actionId]);
  assert.equal(action?.status, "failed");
  const receipts = await ctx.pg.query<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = $1", [executionId]);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]?.outcome, "FAILED");
  const failPayload = JSON.parse(receipts[0]?.envelope_json ?? "{}").payload as { outcomeDetail?: { code?: string; attempts?: number } };
  assert.equal(failPayload.outcomeDetail?.code, "HTTP_500");
  assert.ok((await eventTypes(ctx, fx.matterId)).includes("dispatch.failed"));
});

test("pg dispatcher: revoked approval HALTs at dispatch with a signed receipt and no delivery", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { fx, res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  const approval = await ctx.pg.get<{ id: string }>("SELECT id FROM approvals WHERE action_id = $1", [fx.actionId]);
  assert.ok(approval);
  const now = new Date().toISOString();
  const revocation = {
    schema: "aletheia.approval-revocation/v1",
    id: newId("arv"),
    approvalId: approval.id,
    matterId: fx.matterId,
    revokedBy: fx.reviewerId,
    reason: "Withdrawn before dispatch.",
    revokedAt: now,
  };
  const sealed = sealRecord(revocation);
  await ctx.pg.transaction(async (client) => {
    await client.query(
      "INSERT INTO approval_revocations (id, approval_id, matter_id, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6)",
      [revocation.id, approval.id, fx.matterId, sealed.json, sealed.hash, now],
    );
    await appendEventPg(client, ctx.eventKeys, {
      scope: `matter:${fx.matterId}`,
      type: "approval.revoked",
      actor: { kind: "user", userId: fx.reviewerId },
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { approvalId: approval.id, revocationId: revocation.id, recordHash: sealed.hash },
    });
  });
  const { transport, sent } = stubTransport(() => ({ ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "b".repeat(64), message: "" }));
  const processed = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processed, 1);
  assert.equal(sent.length, 0, "a HALTed release is never sent");
  const row = await outboxRow(ctx, executionId);
  assert.equal(row?.status, "cancelled");
  const exec = await ctx.pg.get<{ status: string }>("SELECT status FROM executions WHERE id = $1", [executionId]);
  assert.equal(exec?.status, "halted");
  const receipts = await ctx.pg.query<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = $1", [executionId]);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]?.outcome, "HALTED");
  const haltPayload = JSON.parse(receipts[0]?.envelope_json ?? "{}").payload as { outcomeDetail?: { code?: string } };
  assert.equal(haltPayload.outcomeDetail?.code, "DISPATCH_GATE_DENIED");
  assert.ok((await eventTypes(ctx, fx.matterId)).includes("dispatch.halted"));
});

test("pg dispatcher: a tampered authorizing evaluation is refused at release by replay", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  const exe = await ctx.pg.get<{ evaluation_id: string }>("SELECT evaluation_id FROM executions WHERE id = $1", [executionId]);
  assert.ok(exe);
  // Alter the stored authorizing evaluation after authorization: rewrite one recorded
  // check's code inside the signed payload. The envelope signature no longer verifies
  // and the recorded checks no longer reproduce, while a fresh dispatch snapshot —
  // built from the untouched live records — would still PERMIT. Only the release-time
  // replay of the recorded decision can catch this; the revoked-approval test above
  // covers the other half of the release rule (current-state re-evaluation).
  // gate_evaluations is append-only (migration 001 trigger), so the staging first
  // drops the guard — the writer this rule defends against is one who can write the
  // store despite the trigger; the replay is the second line behind the trigger.
  const row = await ctx.pg.get<{ envelope_json: string }>("SELECT envelope_json FROM gate_evaluations WHERE id = $1", [exe.evaluation_id]);
  await ctx.pg.run("DROP TRIGGER gate_evaluations_no_change ON gate_evaluations");
  const envelope = JSON.parse(row!.envelope_json) as { payload: { checks: { code: string }[] } };
  envelope.payload.checks[0]!.code = "TAMPERED";
  await ctx.pg.run("UPDATE gate_evaluations SET envelope_json = $1 WHERE id = $2", [JSON.stringify(envelope), exe.evaluation_id]);
  await ctx.pg.run("CREATE TRIGGER gate_evaluations_no_change BEFORE UPDATE OR DELETE ON gate_evaluations FOR EACH ROW EXECUTE FUNCTION forbid_change()");
  await assert.rejects(recheckDispatchPg(depsFor(ctx), executionId, "req-replay-refusal"), /does not reproduce on replay/);
  const outbox = await outboxRow(ctx, executionId);
  assert.equal(outbox?.status, "pending", "the refused release leaves the outbox row untouched");
  const receipts = await ctx.pg.query("SELECT id FROM export_receipts WHERE execution_id = $1", [executionId]);
  assert.equal(receipts.length, 0, "no receipt is issued for a replay refusal");
});

test("pg dispatcher: an expired claimed lease is reclaimed and the message delivers", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  const past = new Date(ctx.clock.now().getTime() - 60_000).toISOString();
  await ctx.pg.run("UPDATE outbox SET status = 'claimed', lease_owner = 'worker-dead', lease_expires_at = $1 WHERE execution_id = $2", [past, executionId]);
  await ctx.pg.run("UPDATE executions SET status = 'dispatching' WHERE id = $1", [executionId]);
  const { transport, sent } = stubTransport(() => ({ ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "c".repeat(64), message: "" }));
  const processed = await runPgOutbox(fakeApp(ctx, transport), "worker-test-2");
  assert.equal(processed, 1);
  assert.equal(sent.length, 1, "the reclaimed message is sent");
  const row = await outboxRow(ctx, executionId);
  assert.equal(row?.status, "done");
});

test("pg dispatcher: an already-receipted execution settles without a second send", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { fx, res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  // A receipt recorded by another worker: the settle check only looks for
  // the row's existence, so a direct insert is the honest way to stage it.
  await ctx.pg.run(
    "INSERT INTO export_receipts (id, execution_id, matter_id, action_id, outcome, envelope_json, envelope_hash, created_at) VALUES ($1,$2,$3,$4,'DELIVERED','{}',$5,$6)",
    [`rcp_${executionId.slice(4, 12)}`, executionId, fx.matterId, fx.actionId, "0".repeat(64), new Date().toISOString()],
  );
  const { transport, sent } = stubTransport(() => ({ ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "d".repeat(64), message: "" }));
  const processed = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processed, 1);
  assert.equal(sent.length, 0, "no second send for an already-receipted execution");
  const row = await outboxRow(ctx, executionId);
  assert.equal(row?.status, "done");
  const receipts = await ctx.pg.query("SELECT id FROM export_receipts WHERE execution_id = $1", [executionId]);
  assert.equal(receipts.length, 1, "no second receipt was issued");
});

test("pg dispatcher: recheck fails closed on a missing execution or evaluation", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const deps = depsFor(ctx);
  await assert.rejects(recheckDispatchPg(deps, "exe_does_not_exist", "req-missing"), /not found in Postgres/);
  const { res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  // gate_evaluations is append-only and FK-referenced by executions, so a
  // dangling evaluation_id is only reachable by dropping the guard trigger
  // and the FK in this disposable database, then restoring both. Save the
  // row first so the database is exactly as it was afterwards.
  const evalRow = await ctx.pg.get<Record<string, unknown>>("SELECT * FROM gate_evaluations WHERE id = $1", [res.evaluationId]);
  assert.ok(evalRow);
  try {
    await ctx.pg.exec("DROP TRIGGER gate_evaluations_no_change ON gate_evaluations");
    await ctx.pg.exec("ALTER TABLE executions DROP CONSTRAINT executions_evaluation_id_fkey");
    // v22: release_authorizations.evaluation_id also references
    // gate_evaluations (migration 011), so the evaluation row cannot be
    // deleted while that FK stands. Drop it here; it is restored below.
    await ctx.pg.exec("ALTER TABLE release_authorizations DROP CONSTRAINT release_authorizations_evaluation_id_fkey");
    await ctx.pg.run("DELETE FROM gate_evaluations WHERE id = $1", [res.evaluationId]);
    await assert.rejects(recheckDispatchPg(deps, executionId, "req-missing-eval"), /missing evaluation/);
  } finally {
    await ctx.pg.run(
      "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [evalRow.id, evalRow.matter_id, evalRow.action_id, evalRow.phase, evalRow.origin, evalRow.decision, evalRow.envelope_json, evalRow.envelope_hash, evalRow.evaluated_at],
    );
    await ctx.pg.exec("ALTER TABLE executions ADD CONSTRAINT executions_evaluation_id_fkey FOREIGN KEY (evaluation_id) REFERENCES gate_evaluations(id)");
    await ctx.pg.exec("ALTER TABLE release_authorizations ADD CONSTRAINT release_authorizations_evaluation_id_fkey FOREIGN KEY (evaluation_id) REFERENCES gate_evaluations(id)");
    await ctx.pg.exec("CREATE TRIGGER gate_evaluations_no_change BEFORE UPDATE OR DELETE ON gate_evaluations FOR EACH ROW EXECUTE FUNCTION forbid_change()");
  }
});

test("pg dispatcher: runPgOutbox with no gate attached processes nothing", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { transport } = stubTransport(() => ({ ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "e".repeat(64), message: "" }));
  const noGate = { transport, config: { webhookTimeoutMs: 5000, dispatchMaxAttempts: 3, institutionName: "Test" } } as unknown as Parameters<
    typeof runPgOutbox
  >[0];
  assert.equal(await runPgOutbox(noGate, "worker-test-1"), 0);
});

test("pg dispatcher: a post-claim throw re-queues instead of stranding the row behind its lease", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  const { transport, sent } = stubTransport(() => ({ ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "f".repeat(64), message: "" }));
  // Hermeticity: earlier tests in this shared fixture leave due outbox
  // rows behind — the "recheck fails closed" test never dispatches its
  // execution, and the throwing-transport test's row becomes due once the
  // pinned clock advances past its 2s backoff. runPgOutbox drains the
  // whole due queue, so without this the processed count below would
  // include other tests' messages. Those tests already asserted their
  // outcomes; only their unprocessed outbox rows are removed, and this
  // test runs last in the file.
  await ctx.pg.run("DELETE FROM outbox WHERE execution_id <> $1 AND status IN ('pending', 'claimed')", [executionId]);
  // Delete the execution AFTER executeOnce so the dispatch recheck throws
  // after the claim: the exact run #32 shape (recheck exhausting its
  // SERIALIZABLE retries under contention throws the same way). The outbox
  // FK blocks the delete, so drop it first — same pattern this file already
  // uses for the gate_evaluations FKs — and restore it after cleaning up
  // the orphan outbox row, so the shared fixture is left exactly as found.
  // Placed last in this file so a failure here cannot pollute other tests.
  try {
    await ctx.pg.exec("ALTER TABLE outbox DROP CONSTRAINT outbox_execution_id_fkey");
    await ctx.pg.run("DELETE FROM executions WHERE id = $1", [executionId]);
    const processed = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
    assert.equal(processed, 1);
    assert.equal(sent.length, 0, "nothing is sent when the recheck throws");
    const row = await ctx.pg.get<{ status: string; lease_owner: string | null; next_attempt_at: string; last_error: string | null }>(
      "SELECT status, lease_owner, next_attempt_at, last_error FROM outbox WHERE execution_id = $1",
      [executionId],
    );
    assert.equal(row?.status, "pending", "the message is re-queued, not left claimed");
    assert.equal(row?.lease_owner, null, "no lease is held after the re-queue");
    assert.match(row?.last_error ?? "", /not found in Postgres/);
    // Backoff is 2 ** attempts (2s for attempt 1): due in the near future,
    // not at the 120s lease expiry the old code stranded it behind.
    const nextAt = new Date(row?.next_attempt_at ?? "").getTime();
    assert.ok(nextAt > Date.now() - 5000, `next_attempt_at ${row?.next_attempt_at} is not in the near future`);
    assert.ok(nextAt <= Date.now() + 300_000, `next_attempt_at ${row?.next_attempt_at} is further out than the 300s backoff cap`);
    const receipts = await ctx.pg.query("SELECT id FROM export_receipts WHERE execution_id = $1", [executionId]);
    assert.equal(receipts.length, 0, "no receipt is issued for a re-queued message");
    // And the message is NOT immediately due again: the next run finds
    // nothing before the backoff elapses.
    assert.equal(await runPgOutbox(fakeApp(ctx, transport), "worker-test-1"), 0);
  } finally {
    await ctx.pg.run("DELETE FROM outbox WHERE execution_id = $1", [executionId]);
    await ctx.pg.exec("ALTER TABLE outbox ADD CONSTRAINT outbox_execution_id_fkey FOREIGN KEY (execution_id) REFERENCES executions(id)");
  }
});
