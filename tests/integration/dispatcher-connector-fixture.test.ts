// Synthetic-connector execution fixture (Milestone 06 acceptance
// residue, R-04).
//
// The dispatcher test estate already proves the Governed Execution
// mechanics piece by piece (PERMIT dispatch, halt on revocation,
// replay refusal, retry exhaustion, lease-expiry reclaim). What it
// did not have is one connector-shaped test double — a receiver with
// its own delivery log, honouring the stable idempotency key the way
// a real connector endpoint must — driven through the existing Proof
// Spine dispatcher path to pin the three end-to-end properties an
// integrating institution cares about:
//
//   1. Concurrent retry: two workers racing one message execute it
//      EXACTLY ONCE at the receiver.
//   2. Crash recovery: a worker that dies after the connector has the
//      delivery but before the outcome is recorded reconciles to
//      exactly one delivery and exactly one receipt — including when
//      the "dead" worker's send later completes and it tries to
//      record a second outcome (the first receipt wins).
//   3. Uncertain outcome: a delivery whose acknowledgement is lost is
//      recorded as an unconfirmed attempt and retried with the SAME
//      idempotency key; the receiver suppresses the duplicate, so the
//      execution is recorded once (DELIVERED, ALREADY_DELIVERED) and
//      never delivered twice — and after any terminal record (a
//      DELIVERED or a HALTED receipt) nothing is sent or recorded
//      again.
//
// The receiver-side log is the ground truth throughout: send() call
// counts alone would credit attempts, not executions. No new
// authorization path is introduced — every case flows through the
// dispatcher's recorded-authorization replay and dispatch-phase gate
// re-evaluation, seeded exactly as the production gate seeds an
// execution. Synthetic data only; the store loop runs on SqliteStore
// so the fixture runs everywhere the unit/integration suites run.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { decide } from "../../core/gate-decision.js";
import { loadConfig, type AppConfig } from "../../src/server/config.js";
import type { AppContext } from "../../src/server/context.js";
import { jsonLogger } from "../../src/server/context.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore, type Store } from "../../src/server/db/store.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import type { Delivery, Transport, TransportResult } from "../../src/server/transports/types.js";
import { ManualClock, newId } from "../../src/server/util.js";
import type { SessionUser } from "../../src/server/auth/users.js";
import { installDefaultPolicyAsync } from "../../src/server/domain/policies.js";
import { createMatterAsync } from "../../src/server/domain/matters.js";
import { createActionAsync, submitActionAsync } from "../../src/server/domain/actions.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { recordApprovalAsync, revokeApprovalAsync } from "../../src/server/domain/approvals.js";
import { buildSnapshotAsync } from "../../src/server/proofspine/snapshot.js";
import { persistEvaluationAsync } from "../../src/server/proofspine/records.js";
import { Dispatcher } from "../../src/server/proofspine/dispatcher.js";
import { listEventsAsync, matterScope } from "../../src/server/events.js";

const CONTENT =
  "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.";
const NOW = "2026-11-20T15:00:00.000Z";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();

function testConfig(dir: string): AppConfig {
  return loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    {
      passwordHash: { N: 1024, r: 8, p: 1 },
      cookieSecure: false,
      runWorkerInProcess: false,
      dbBusyTimeoutMs: 2000,
      sessionTtlMinutes: 7 * 24 * 60,
      sessionIdleMinutes: 24 * 60,
      institutionName: "Test Legal Aid (synthetic)",
    },
  );
}

// --------------------------------------------------------------------
// The connector-shaped test double.
//
// A webhook-kind Transport standing in for an external connector
// endpoint. The receiver side keeps a delivery log keyed by the
// delivery's idempotency key: a repeat presentation of a key it
// already holds is suppressed (ALREADY_DELIVERED), and the same key
// with a different payload is a conflict — the contract the
// transports module documents for receivers. Faults are scripted per
// send() call; once the script is exhausted the connector delivers
// normally.
// --------------------------------------------------------------------

type ConnectorBehavior = "deliver" | "fail-before-delivery" | "deliver-report-failure" | "deliver-then-hang";

class SyntheticConnector implements Transport {
  readonly kind = "webhook" as const;
  readonly target = "https://connector.example.invalid/hooks/deliveries";
  /** Every idempotency key presented to send(), in order. */
  readonly keysSeen: string[] = [];
  /** Receiver-side ground truth: key -> what the receiver holds. */
  private readonly receiverLog = new Map<string, { payloadHash: string }>();
  private script: ConnectorBehavior[];
  private releaseCurrentHang: (() => void) | null = null;
  private hangEnteredResolve: (() => void) | null = null;
  /** Resolves when a "deliver-then-hang" send has recorded its delivery and is hanging. */
  readonly hangEntered: Promise<void>;

  constructor(script: ConnectorBehavior[] = []) {
    this.script = [...script];
    this.hangEntered = new Promise((resolve) => {
      this.hangEnteredResolve = resolve;
    });
  }

  get sendCalls(): number {
    return this.keysSeen.length;
  }

  /** Deliveries the receiver actually holds (duplicates suppressed). */
  get deliveredCount(): number {
    return this.receiverLog.size;
  }

  releaseHang(): void {
    this.releaseCurrentHang?.();
  }

  async send(delivery: Delivery): Promise<TransportResult> {
    this.keysSeen.push(delivery.idempotencyKey);
    const behavior = this.script.shift() ?? "deliver";
    if (behavior === "fail-before-delivery") {
      throw new Error("synthetic connector: connection refused before delivery");
    }
    const prior = this.receiverLog.get(delivery.idempotencyKey);
    if (prior) {
      if (prior.payloadHash !== delivery.payloadHash) {
        return { ok: false, code: "IDEMPOTENCY_CONFLICT", httpStatus: 409, responseSha256: null, message: "same idempotency key, different payload" };
      }
      return { ok: true, code: "ALREADY_DELIVERED", httpStatus: 200, responseSha256: null, message: "duplicate suppressed by the idempotency key" };
    }
    this.receiverLog.set(delivery.idempotencyKey, { payloadHash: delivery.payloadHash });
    if (behavior === "deliver-then-hang") {
      // The receiver has the delivery; the sending worker never
      // learns the outcome (it is about to be declared dead).
      const gate = new Promise<void>((resolve) => {
        this.releaseCurrentHang = resolve;
      });
      this.hangEnteredResolve?.();
      await gate;
      return { ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: null, message: "accepted (acknowledgement arrived after the worker was declared dead)" };
    }
    if (behavior === "deliver-report-failure") {
      return { ok: false, code: "CONNECTOR_TIMEOUT", httpStatus: null, responseSha256: null, message: "delivered; the acknowledgement was lost" };
    }
    return { ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: null, message: "accepted" };
  }
}

// --------------------------------------------------------------------
// Harness (the v21-proofspine-async pattern): a fresh SqliteStore app
// per test, the connector double as the app's transport.
// --------------------------------------------------------------------

interface StoreApp {
  app: AppContext;
  store: Store;
  dir: string;
  cleanup: () => Promise<void>;
}

async function makeApp(connector: SyntheticConnector): Promise<StoreApp> {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-connector-fixture-"));
  const config = testConfig(dir);
  const clock = new ManualClock(NOW);
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(ROOT, "migrations"), NOW);
  const keystore = KeyStore.initialize(join(dir, "keys"), null, NOW).store;
  const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, NOW).store;
  const store = new SqliteStore(db);
  store.bindMatterEventSigner(eventKeys);
  const app = {
    config,
    db,
    store,
    keystore,
    releaseSigner: new FileKeyStoreAsyncSigner(keystore),
    clock,
    log: jsonLogger(process.stdout, true),
    advisors: new Map(),
    transport: connector,
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  return {
    app,
    store,
    dir,
    cleanup: async () => {
      await store.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function seedUsers(store: Store, suffix: string): Promise<{ caseworker: string; reviewer: string }> {
  const cw = `usr_cw_${suffix}`;
  const rv = `usr_rv_${suffix}`;
  for (const [id, email, name, role] of [
    [cw, `cw-${suffix}@test.invalid`, "Case Worker", "caseworker"],
    [rv, `rv-${suffix}@test.invalid`, "Rev One", "reviewer"],
  ] as const) {
    await store.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)", id, email, name, NOW, NOW);
    await store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, id, NOW);
  }
  return { caseworker: cw, reviewer: rv };
}

async function seedPrepared(app: AppContext, suffix: string) {
  const users = await seedUsers(app.store, suffix);
  const actor = { kind: "user" as const, userId: users.caseworker };
  await installDefaultPolicyAsync(app, { kind: "system", userId: null });
  const matter = await createMatterAsync(
    app,
    { title: `Connector fixture matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic connector fixture matter.", isSynthetic: true },
    actor,
  );
  const action = await createActionAsync(
    app,
    matter.id,
    { type: "send_client_notice", title: "Client notice", recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, content: CONTENT, recommendationId: null },
    actor,
  );
  await submitActionAsync(app, action.id, { expectedRevision: 1 }, actor);
  const reviewer = { id: users.reviewer, displayName: "Rev One", roles: ["reviewer"] } as unknown as SessionUser;
  await recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "No findings." }, reviewer);
  const approval = await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewer);
  return { ...users, matterId: matter.id, actionId: action.id, reviewer, approvalId: approval.id };
}

async function persistPermitEvaluation(app: AppContext, actionId: string, requesterId: string): Promise<string> {
  const { snapshot, policy } = await buildSnapshotAsync(app, { actionId, phase: "execute", requesterId });
  const result = decide(snapshot, policy.definition);
  assert.equal(result.decision, "PERMIT", `expected PERMIT, got ${result.decision}: ${result.reasons.join(", ")}`);
  return app.store.transaction(async (tx) => {
    const persisted = await persistEvaluationAsync(tx, app.releaseSigner, app.store.eventKeys, { snapshot, result, origin: "api", requestId: `test:${actionId}` });
    return persisted.evaluationId;
  });
}

async function seedExecution(app: AppContext, actionId: string, matterId: string, evaluationId: string, requesterId: string) {
  const executionId = newId("exe");
  await app.store.run(
    "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_dispatch', ?, ?)",
    executionId, actionId, matterId, evaluationId, requesterId, "api", `aletheia-${executionId}`, NOW, NOW,
  );
  const outboxId = newId("obx");
  await app.store.run(
    "INSERT INTO outbox (id, execution_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, 'pending', 0, ?, ?, ?)",
    outboxId, executionId, NOW, NOW, NOW,
  );
  await app.store.run("UPDATE actions SET status = 'executed', updated_at = ? WHERE id = ?", NOW, actionId);
  return { executionId, outboxId };
}

async function receiptsFor(store: Store, executionId: string) {
  return store.all<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = ?", executionId);
}

function receiptDetail(envelopeJson: string): { code: string; attempts: number } {
  return (JSON.parse(envelopeJson).payload.outcomeDetail ?? {}) as { code: string; attempts: number };
}

function receiptTransport(envelopeJson: string): { kind: string; target: string } {
  return (JSON.parse(envelopeJson).payload.transport ?? {}) as { kind: string; target: string };
}

// --------------------------------------------------------------------

test("connector fixture: two workers racing one message execute it exactly once", async () => {
  const connector = new SyntheticConnector();
  const made = await makeApp(connector);
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `race-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId, outboxId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);

    // Worker A claims the message and is held at the send step;
    // worker B runs a full pass while A is mid-dispatch.
    let releaseSend!: () => void;
    const sendGate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    let signalAtSend!: () => void;
    const atSend = new Promise<void>((resolve) => {
      signalAtSend = resolve;
    });
    const workerA = new Dispatcher(app, "worker-A", {
      beforeSend: async () => {
        signalAtSend();
        await sendGate;
      },
    });
    const runA = workerA.runOnce();
    await atSend;
    const processedB = await new Dispatcher(app, "worker-B").runOnce();
    assert.equal(processedB, 0, "the claimed message is not offered to a second worker while its lease is live");
    releaseSend();
    assert.equal(await runA, 1);

    assert.equal(connector.sendCalls, 1, "the connector was invoked exactly once");
    assert.equal(connector.deliveredCount, 1, "the receiver holds exactly one delivery");
    assert.deepEqual(connector.keysSeen, [`aletheia-${executionId}`]);
    const receipts = await receiptsFor(app.store, executionId);
    assert.equal(receipts.length, 1, "exactly one receipt");
    assert.equal(receipts[0]!.outcome, "DELIVERED");
    assert.deepEqual(receiptTransport(receipts[0]!.envelope_json), { kind: "webhook", target: connector.target });
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM outbox WHERE id = ?", outboxId))?.status, "done");
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM executions WHERE id = ?", executionId))?.status, "delivered");

    // Terminal record: further passes send nothing and record nothing.
    assert.equal(await new Dispatcher(app, "worker-B").runOnce(), 0);
    assert.equal(connector.sendCalls, 1);
    assert.equal((await receiptsFor(app.store, executionId)).length, 1);
  } finally {
    await made.cleanup();
  }
});

test("connector fixture: a worker that dies mid-send reconciles to one delivery and one receipt", async () => {
  const connector = new SyntheticConnector(["deliver-then-hang"]);
  const made = await makeApp(connector);
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `crash-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId, outboxId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);

    // Worker A claims, passes the gate, and its send delivers to the
    // connector — then hangs: the worker is dead before the outcome
    // can be recorded.
    const runA = new Dispatcher(app, "worker-A").runOnce();
    await connector.hangEntered;
    const midOutbox = await app.store.get<{ status: string; lease_owner: string | null }>("SELECT status, lease_owner FROM outbox WHERE id = ?", outboxId);
    assert.equal(midOutbox?.status, "claimed");
    assert.equal(midOutbox?.lease_owner, "worker-A");
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM executions WHERE id = ?", executionId))?.status, "dispatching");
    assert.equal(connector.deliveredCount, 1, "the delivery landed before the crash");
    assert.equal((await receiptsFor(app.store, executionId)).length, 0, "no outcome was recorded");

    // The lease (120s at the default webhook timeout) expires; worker
    // B reclaims the message and reconciles it.
    (app.clock as ManualClock).advanceSeconds(600);
    const processedB = await new Dispatcher(app, "worker-B").runOnce();
    assert.equal(processedB, 1);
    assert.equal(connector.sendCalls, 2, "the retry presented the delivery again");
    assert.deepEqual(connector.keysSeen, [`aletheia-${executionId}`, `aletheia-${executionId}`], "the retry carries the same idempotency key");
    assert.equal(connector.deliveredCount, 1, "the receiver suppressed the duplicate: still exactly one delivery");
    const receipts = await receiptsFor(app.store, executionId);
    assert.equal(receipts.length, 1, "exactly one receipt");
    assert.equal(receipts[0]!.outcome, "DELIVERED");
    assert.equal(receiptDetail(receipts[0]!.envelope_json).code, "ALREADY_DELIVERED");
    assert.equal(receiptDetail(receipts[0]!.envelope_json).attempts, 2);
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM executions WHERE id = ?", executionId))?.status, "delivered");
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM outbox WHERE id = ?", outboxId))?.status, "done");

    // The dead worker's send finally completes and it tries to
    // record its own outcome: the first receipt wins, the second
    // records nothing, and the settled state does not move.
    connector.releaseHang();
    assert.equal(await runA, 1);
    assert.equal((await receiptsFor(app.store, executionId)).length, 1, "still exactly one receipt after the late completion");
    assert.equal(connector.deliveredCount, 1);
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM outbox WHERE id = ?", outboxId))?.status, "done");
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM executions WHERE id = ?", executionId))?.status, "delivered");
  } finally {
    await made.cleanup();
  }
});

test("connector fixture: an uncertain outcome is recorded as an attempt and never re-delivered", async () => {
  const connector = new SyntheticConnector(["deliver-report-failure"]);
  const made = await makeApp(connector);
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `uncertain-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId, outboxId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);

    // Pass 1: the connector delivers but the acknowledgement is lost.
    // The attempt is recorded (outbox last_error + the matter chain's
    // dispatch.attempt_failed event), no receipt is issued, and the
    // execution returns to pending_dispatch for a retry.
    assert.equal(await new Dispatcher(app, "worker-A").runOnce(), 1);
    assert.equal(connector.deliveredCount, 1, "the receiver holds the delivery");
    assert.equal((await receiptsFor(app.store, executionId)).length, 0, "an unconfirmed outcome issues no receipt");
    const afterFail = await app.store.get<{ status: string; last_error: string | null }>("SELECT status, last_error FROM outbox WHERE id = ?", outboxId);
    assert.equal(afterFail?.status, "pending");
    assert.equal(afterFail?.last_error, "CONNECTOR_TIMEOUT");
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM executions WHERE id = ?", executionId))?.status, "pending_dispatch");
    const events = await listEventsAsync(app.store, matterScope(fx.matterId));
    const attemptEvents = events.filter((e) => e.type === "dispatch.attempt_failed");
    assert.equal(attemptEvents.length, 1, "the unconfirmed attempt is on the matter chain");
    assert.equal((attemptEvents[0]!.payload as { code?: string }).code, "CONNECTOR_TIMEOUT");

    // Pass 2 (after the 2s backoff): the retry carries the same
    // idempotency key; the receiver suppresses the duplicate and the
    // execution is recorded exactly once, as delivered.
    (app.clock as ManualClock).advanceSeconds(5);
    assert.equal(await new Dispatcher(app, "worker-A").runOnce(), 1);
    assert.equal(connector.sendCalls, 2);
    assert.deepEqual(connector.keysSeen, [`aletheia-${executionId}`, `aletheia-${executionId}`]);
    assert.equal(connector.deliveredCount, 1, "the retry did not deliver a second copy");
    const receipts = await receiptsFor(app.store, executionId);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0]!.outcome, "DELIVERED");
    assert.equal(receiptDetail(receipts[0]!.envelope_json).code, "ALREADY_DELIVERED");
    assert.equal(receiptDetail(receipts[0]!.envelope_json).attempts, 2);

    // Terminal record: a further pass sends nothing, records nothing.
    assert.equal(await new Dispatcher(app, "worker-A").runOnce(), 0);
    assert.equal(connector.sendCalls, 2);
    assert.equal((await receiptsFor(app.store, executionId)).length, 1);
  } finally {
    await made.cleanup();
  }
});

test("connector fixture: a halted release is recorded once and never retried", async () => {
  const connector = new SyntheticConnector();
  const made = await makeApp(connector);
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `halt-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    await revokeApprovalAsync(app, fx.approvalId, "Approval withdrawn.", fx.reviewer);

    assert.equal(await new Dispatcher(app, "worker-A").runOnce(), 1);
    assert.equal(connector.sendCalls, 0, "nothing was sent");
    assert.equal(connector.deliveredCount, 0);
    const receipts = await receiptsFor(app.store, executionId);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0]!.outcome, "HALTED");
    assert.equal(receiptDetail(receipts[0]!.envelope_json).code, "DISPATCH_GATE_DENIED");
    assert.equal(receiptDetail(receipts[0]!.envelope_json).attempts, 1);

    assert.equal(await new Dispatcher(app, "worker-A").runOnce(), 0, "a halted execution is never offered again");
    assert.equal(connector.sendCalls, 0);
    assert.equal((await receiptsFor(app.store, executionId)).length, 1, "the halt is recorded exactly once");
  } finally {
    await made.cleanup();
  }
});
