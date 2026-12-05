// ProofSpine Async cutover tests (v21 full cutover).
//
// The synchronous proofspine modules are deleted; these tests drive the
// Async replacements (snapshot / records / export / export-v2 / ledger /
// replay / dispatcher / events.appendEventAsync) against the v21 store on
// BOTH trees: a fresh SqliteStore per test, and — when
// ALETHEIA_TEST_POSTGRES_URL is set to a disposable database — a shared
// PostgresStore (schema reset once per file, as in postgres-gate.test.ts).
// Synthetic data only. The key-service tests run against a REAL SoftHSM2
// token via startKeyService (same provisioning as tests/unit/key-service.test.ts).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decide } from "../../core/gate-decision.js";
import { loadConfig, type AppConfig } from "../../src/server/config.js";
import type { AppContext } from "../../src/server/context.js";
import { jsonLogger } from "../../src/server/context.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { PostgresStore, SqliteStore, type Store } from "../../src/server/db/store.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { verifyEnvelope } from "../../src/server/crypto/signing.js";
import { startKeyService, type KeyServiceHandle } from "../../src/server/crypto/key-service.js";
import { FileTransport } from "../../src/server/transports/transports.js";
import type { Transport } from "../../src/server/transports/types.js";
import { ManualClock, newId } from "../../src/server/util.js";
import type { SessionUser } from "../../src/server/auth/users.js";
import { installDefaultPolicyAsync } from "../../src/server/domain/policies.js";
import { createMatterAsync } from "../../src/server/domain/matters.js";
import { createActionAsync, submitActionAsync } from "../../src/server/domain/actions.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { recordApprovalAsync, revokeApprovalAsync } from "../../src/server/domain/approvals.js";
import { buildSnapshotAsync } from "../../src/server/proofspine/snapshot.js";
import { persistEvaluationAsync, issueReceiptAsync } from "../../src/server/proofspine/records.js";
import { buildEvidencePackageAsync } from "../../src/server/proofspine/export.js";
import { buildEvidencePackageV2 } from "../../src/server/proofspine/export-v2.js";
import { finalizeMatterAsync } from "../../src/server/proofspine/ledger.js";
import { loadEvaluationAsync, replayEvaluationAsync } from "../../src/server/proofspine/replay.js";
import { Dispatcher } from "../../src/server/proofspine/dispatcher.js";
import { executeProtectedActionAsync } from "../../src/server/proofspine/execution.js";
import {
  appendEventAsync,
  chainHeadAsync,
  clearAsyncEventSignerCache,
  listEventsAsync,
  matterScope,
  requireAuthenticatedChainAsync,
  requireAuthenticatedChainsAsync,
} from "../../src/server/events.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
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

interface StoreApp {
  app: AppContext;
  store: Store;
  keystore: KeyStore;
  eventKeys: KeyStore;
  dir: string;
  cleanup: () => Promise<void>;
}

async function makeSqliteApp(transport?: Transport): Promise<StoreApp> {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-proofspine-async-"));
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
    transport: transport ?? new FileTransport(join(dir, "deliveries")),
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  return {
    app,
    store,
    keystore,
    eventKeys,
    dir,
    cleanup: async () => {
      await store.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

let pgShared: { store: Store; keystore: KeyStore; eventKeys: KeyStore; dir: string } | null = null;

async function makePgApp(t: { skip: (msg: string) => void }): Promise<StoreApp | null> {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  if (!pgShared) {
    const dir = mkdtempSync(join(tmpdir(), "aletheia-proofspine-async-pg-"));
    const pg = new PostgresDatabase({ connectionString: PG_URL, max: 12 });
    await pg.connect();
    await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await migratePostgres(pg, join(ROOT, "migrations", "pg"), new Date().toISOString());
    await pg.close();
    const keystore = KeyStore.initialize(join(dir, "keys"), null, NOW).store;
    const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, NOW).store;
    const store = new PostgresStore(PG_URL);
    await store.connect();
    store.bindMatterEventSigner(eventKeys);
    pgShared = { store, keystore, eventKeys, dir };
  }
  const config = testConfig(pgShared.dir);
  const clock = new ManualClock(NOW);
  const dummyDb = new Database(join(pgShared.dir, "unused.db"), 2000);
  const app = {
    config,
    db: dummyDb,
    store: pgShared.store,
    keystore: pgShared.keystore,
    releaseSigner: new FileKeyStoreAsyncSigner(pgShared.keystore),
    clock,
    log: jsonLogger(process.stdout, true),
    advisors: new Map(),
    transport: new FileTransport(join(pgShared.dir, "deliveries")),
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  return {
    app,
    store: pgShared.store,
    keystore: pgShared.keystore,
    eventKeys: pgShared.eventKeys,
    dir: pgShared.dir,
    cleanup: async () => {
      dummyDb.close();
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

/** Drive a matter/action to submitted + redaction-cleared + approved (PERMIT-shaped). */
async function seedPrepared(app: AppContext, suffix: string, opts: { approve?: boolean } = {}) {
  const users = await seedUsers(app.store, suffix);
  const actor = { kind: "user" as const, userId: users.caseworker };
  await installDefaultPolicyAsync(app, { kind: "system", userId: null });
  const matter = await createMatterAsync(
    app,
    { title: `Async cutover matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic cutover matter.", isSynthetic: true },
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
  let approvalId: string | null = null;
  if (opts.approve !== false) {
    const approval = await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewer);
    approvalId = approval.id;
  }
  return { ...users, matterId: matter.id, actionId: action.id, reviewer, approvalId };
}

/** Build a snapshot, decide, and persist the evaluation (PERMIT expected). Returns the evaluation id. */
async function persistPermitEvaluation(app: AppContext, actionId: string, requesterId: string, phase: "execute" | "dispatch" = "execute"): Promise<string> {
  const { snapshot, policy } = await buildSnapshotAsync(app, { actionId, phase, requesterId });
  const result = decide(snapshot, policy.definition);
  assert.equal(result.decision, "PERMIT", `expected PERMIT, got ${result.decision}: ${result.reasons.join(", ")}`);
  const evaluationId = await app.store.transaction(async (tx) => {
    const persisted = await persistEvaluationAsync(tx, app.releaseSigner, app.store.eventKeys, { snapshot, result, origin: "api", requestId: `test:${actionId}` });
    return persisted.evaluationId;
  });
  return evaluationId;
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
  // The production gate (execution-pg.ts) moves the action to 'executed' when
  // it creates the execution; the dispatch-phase gate check requires
  // action 'executed' + execution 'pending_dispatch'. A seed that leaves the
  // action 'submitted' makes dispatch DENY with DISPATCH_STATE_INVALID.
  await app.store.run("UPDATE actions SET status = 'executed', updated_at = ? WHERE id = ?", NOW, actionId);
  return { executionId, outboxId };
}

// -------------------------------------------------------------------------------------------
// snapshot + records
// -------------------------------------------------------------------------------------------

for (const kind of ["sqlite", "postgres"] as const) {
  test(`snapshot+records (${kind}): buildSnapshotAsync PERMITs a prepared action; persist + receipt round-trip`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seedPrepared(app, `${kind}-${Date.now()}`);
      const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
      assert.equal(snapshot.action.payloadIntact, true);
      assert.equal(snapshot.approvals.length, 1);
      const result = decide(snapshot, policy.definition);
      assert.equal(result.decision, "PERMIT");
      const evaluationId = await app.store.transaction(async (tx) => {
        const persisted = await persistEvaluationAsync(tx, app.releaseSigner, app.store.eventKeys, { snapshot, result, origin: "api", requestId: "test-1" });
        return persisted.evaluationId;
      });
      assert.ok(evaluationId);
      const { executionId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
      const { envelopeHash } = await app.store.transaction(async (tx) => {
        const receipt = await issueReceiptAsync(tx, app.releaseSigner, app.store.eventKeys, {
          matterId: fx.matterId,
          actionId: fx.actionId,
          executionId,
          actionRevision: 1,
          payloadHash: snapshot.action.payloadHash,
          recipient: snapshot.action.recipient,
          authorization: { evaluationId, envelopeHash: (await app.store.get<{ envelope_hash: string }>("SELECT envelope_hash FROM gate_evaluations WHERE id = ?", evaluationId))!.envelope_hash },
          dispatchAuthorization: { evaluationId, envelopeHash: (await app.store.get<{ envelope_hash: string }>("SELECT envelope_hash FROM gate_evaluations WHERE id = ?", evaluationId))!.envelope_hash, decision: "PERMIT" },
          transport: { kind: "file", target: "file:deliveries" },
          idempotencyKey: `aletheia-${executionId}`,
          outcome: "DELIVERED",
          outcomeDetail: { code: "DELIVERED", attempts: 1, reasons: [], httpStatus: null, responseSha256: null },
          executedAt: NOW,
          completedAt: NOW,
        });
        return { envelopeHash: receipt.envelopeHash };
      });
      assert.ok(envelopeHash);
      // Both chains still authenticate after the Async writes.
      await requireAuthenticatedChainsAsync(app.store, app.store.eventKeys as NonNullable<typeof app.store.eventKeys>, matterScope(fx.matterId));
      const evalRow = await app.store.get<{ envelope_json: string }>("SELECT envelope_json FROM gate_evaluations WHERE id = ?", evaluationId);
      assert.ok(evalRow);
      assert.equal(verifyEnvelope(JSON.parse(evalRow.envelope_json), app.keystore.list()).valid, true);
    } finally {
      await made.cleanup();
    }
  });

  test(`snapshot (${kind}): an action without approval DENYs`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seedPrepared(app, `${kind}-noap-${Date.now()}`, { approve: false });
      const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
      const result = decide(snapshot, policy.definition);
      assert.equal(result.decision, "DENY");
      assert.ok(result.reasons.length > 0);
    } finally {
      await made.cleanup();
    }
  });
}

// -------------------------------------------------------------------------------------------
// export / export-v2 / replay / ledger
// -------------------------------------------------------------------------------------------

for (const kind of ["sqlite", "postgres"] as const) {
  test(`export+replay+ledger (${kind}): Async package, replay match, finalize seals and closes`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seedPrepared(app, `${kind}-exp-${Date.now()}`);
      const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
      const pkg = await buildEvidencePackageAsync(app, fx.matterId, "full", fx.caseworker);
      assert.equal(pkg.format, "aletheia.evidence-package/v1");
      assert.ok(pkg.records["events"]!.length >= 5);
      assert.ok(Object.keys(pkg.contents).length >= 1, "full mode embeds the payload body");
      assert.equal(verifyEnvelope(pkg.manifest, app.keystore.list()).valid, true);
      const head = await chainHeadAsync(app.store, matterScope(fx.matterId));
      assert.equal(pkg.manifest.payload.chainHead.seq, head.seq - 1, "the exported chain ends just before the evidence.exported event");

      const replay = await replayEvaluationAsync(app, evaluationId, fx.caseworker);
      assert.equal(replay.envelope.payload.matches, true);
      assert.equal(replay.envelope.payload.signatureValid, true);
      assert.equal(replay.envelope.payload.snapshotHashMatches, true);
      assert.equal(replay.envelope.payload.policyDefinitionHashMatches, true);
      const loaded = await loadEvaluationAsync(app, evaluationId);
      assert.equal(loaded.envelope.payload.evaluationId, evaluationId);

      // Finalize refuses while the action is still live, then seals a bare matter.
      await assert.rejects(finalizeMatterAsync(app, fx.matterId, "Closing.", fx.caseworker), (e: unknown) => (e as { code?: string }).code === "OPEN_ACTIONS");
      const users = await seedUsers(app.store, `${kind}-bare-${Date.now()}`);
      const bare = await createMatterAsync(
        app,
        { title: "Bare matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true },
        { kind: "user", userId: users.caseworker },
      );
      const sealed = await finalizeMatterAsync(app, bare.id, "Closing a bare matter.", users.caseworker);
      assert.equal(verifyEnvelope(sealed.envelope, app.keystore.list()).valid, true);
      const row = await app.store.get<{ status: string }>("SELECT status FROM matters WHERE id = ?", bare.id);
      assert.equal(row?.status, "closed");
      await assert.rejects(finalizeMatterAsync(app, bare.id, "Again.", users.caseworker), (e: unknown) => (e as { code?: string }).code === "MATTER_CLOSED");
    } finally {
      await made.cleanup();
    }
  });
}

test("export-v2 (sqlite): Async v2 upgrade carries the system chain, no TSA", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `v2-${Date.now()}`);
    const v2 = await buildEvidencePackageV2(app, fx.matterId, "full", fx.caseworker, {});
    assert.equal(v2.format, "aletheia.evidence-package/v2");
    assert.equal(v2.timestamp, null);
    assert.equal(v2.timestampUnavailableReason, "NO_TSA_CONFIGURED");
    assert.ok(v2.systemChain);
    assert.ok(v2.systemChain.events.length >= 1);
    assert.equal(v2.manifest.payload["schema"], "aletheia.verification-manifest/v2");
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// execution: PG-only, no SQLite fallback
// -------------------------------------------------------------------------------------------

test("execution: executeProtectedActionAsync without a gate fails closed (no SQLite fallback)", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `gate-${Date.now()}`);
    await assert.rejects(
      executeProtectedActionAsync(app, { actionId: fx.actionId, requesterId: fx.caseworker, origin: "api", requestId: "test-gate", idempotencyKey: "test-gate-key-1" }),
      (e: unknown) => (e as { code?: string }).code === "POSTGRES_GATE_UNAVAILABLE",
    );
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// dispatcher on the store
// -------------------------------------------------------------------------------------------

test("dispatcher (sqlite): runOnce on an empty outbox processes 0", async () => {
  const made = await makeSqliteApp();
  try {
    const processed = await new Dispatcher(made.app, "worker-test").runOnce();
    assert.equal(processed, 0);
  } finally {
    await made.cleanup();
  }
});

test("dispatcher (sqlite): PERMIT dispatches, writes a delivery and a DELIVERED receipt", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `disp-ok-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    const processed = await new Dispatcher(app, "worker-test").runOnce();
    assert.equal(processed, 1);
    assert.equal(readdirSync(join(made.dir, "deliveries")).length, 1);
    const receipt = await app.store.get<{ outcome: string }>("SELECT outcome FROM export_receipts WHERE execution_id = ?", executionId);
    assert.equal(receipt?.outcome, "DELIVERED");
    const action = await app.store.get<{ status: string }>("SELECT status FROM actions WHERE id = ?", fx.actionId);
    assert.equal(action?.status, "delivered");
  } finally {
    await made.cleanup();
  }
});

test("dispatcher (postgres): PERMIT dispatches through the store loop", async (t) => {
  const made = await makePgApp(t);
  if (!made) return;
  try {
    const { app } = made;
    // The PG store is shared across this file's PG tests (schema reset once),
    // and earlier PG tests seed outbox rows of their own. Drain those first so
    // the count below is exactly this test's row; the receipt check is by
    // execution id either way.
    await new Dispatcher(app, "worker-test").runOnce();
    const fx = await seedPrepared(app, `disp-pg-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    const processed = await new Dispatcher(app, "worker-test").runOnce();
    assert.equal(processed, 1);
    const receipt = await app.store.get<{ outcome: string }>("SELECT outcome FROM export_receipts WHERE execution_id = ?", executionId);
    assert.equal(receipt?.outcome, "DELIVERED");
  } finally {
    await made.cleanup();
  }
});

test("dispatcher (sqlite): revoked approval halts with DISPATCH_GATE_DENIED and no delivery", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `disp-halt-${Date.now()}`);
    assert.ok(fx.approvalId);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    await revokeApprovalAsync(app, fx.approvalId, "Approval withdrawn.", fx.reviewer);
    const processed = await new Dispatcher(app, "worker-test").runOnce();
    assert.equal(processed, 1);
    assert.equal(readdirSync(join(made.dir, "deliveries")).length, 0);
    const receipt = await app.store.get<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = ?", executionId);
    assert.equal(receipt?.outcome, "HALTED");
    assert.equal((JSON.parse(receipt!.envelope_json).payload.outcomeDetail as { code: string }).code, "DISPATCH_GATE_DENIED");
    const action = await app.store.get<{ status: string }>("SELECT status FROM actions WHERE id = ?", fx.actionId);
    assert.equal(action?.status, "halted");
  } finally {
    await made.cleanup();
  }
});

test("dispatcher (sqlite): a tampered authorizing evaluation is refused at release by replay, nothing sent, no receipt", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `disp-replay-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    // Alter the stored authorizing evaluation after authorization: rewrite one recorded
    // check's code inside the signed payload. The envelope signature no longer verifies
    // and the recorded checks no longer reproduce, while a fresh dispatch snapshot —
    // built from the untouched live records — would still PERMIT. Only the release-time
    // replay of the recorded decision can catch this; the revoked-approval test above
    // covers the other half of the release rule (current-state re-evaluation).
    // gate_evaluations is append-only (migration 001 trigger), so the staging first
    // drops the guard — the writer this rule defends against is one who can write the
    // store despite the trigger (the database-write class docs/AUTHORIZATION.md already
    // discusses); the replay is the second line behind the trigger.
    const row = await app.store.get<{ envelope_json: string }>("SELECT envelope_json FROM gate_evaluations WHERE id = ?", evaluationId);
    await app.store.run("DROP TRIGGER gate_evaluations_no_update");
    const envelope = JSON.parse(row!.envelope_json) as { payload: { checks: { code: string }[] } };
    envelope.payload.checks[0]!.code = "TAMPERED";
    await app.store.run("UPDATE gate_evaluations SET envelope_json = ? WHERE id = ?", JSON.stringify(envelope), evaluationId);
    await app.store.run("CREATE TRIGGER gate_evaluations_no_update BEFORE UPDATE ON gate_evaluations BEGIN SELECT RAISE(ABORT, 'gate evaluations are append-only'); END");
    const processed = await new Dispatcher(app, "worker-test").runOnce();
    assert.equal(processed, 1);
    assert.equal(readdirSync(join(made.dir, "deliveries")).length, 0);
    const receipt = await app.store.get("SELECT outcome FROM export_receipts WHERE execution_id = ?", executionId);
    assert.equal(receipt, undefined);
    const outbox = await app.store.get<{ status: string; last_error: string | null }>("SELECT status, last_error FROM outbox WHERE execution_id = ?", executionId);
    assert.equal(outbox?.status, "pending");
    assert.match(outbox?.last_error ?? "", /does not reproduce on replay/);
    const action = await app.store.get<{ status: string }>("SELECT status FROM actions WHERE id = ?", fx.actionId);
    assert.equal(action?.status, "executed");
  } finally {
    await made.cleanup();
  }
});

test("dispatcher (sqlite): transport failure retries, then fails at max attempts", async () => {
  const failing: Transport = {
    kind: "file",
    target: "test-failing",
    send: async () => {
      throw new Error("synthetic transport failure");
    },
  };
  const made = await makeSqliteApp(failing);
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `disp-fail-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId, outboxId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    // First failure: backoff, still pending.
    assert.equal(await new Dispatcher(app, "worker-test").runOnce(), 1);
    const afterRetry = await app.store.get<{ status: string; attempts: number }>("SELECT status, attempts FROM outbox WHERE id = ?", outboxId);
    assert.equal(afterRetry?.status, "pending");
    assert.equal(Number(afterRetry?.attempts), 1);
    assert.equal((await app.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM export_receipts WHERE execution_id = ?", executionId))?.n, 0);
    // At max attempts the next failure records a FAILED receipt.
    await app.store.run("UPDATE outbox SET attempts = ?, next_attempt_at = ? WHERE id = ?", 5, NOW, outboxId);
    assert.equal(await new Dispatcher(app, "worker-test").runOnce(), 1);
    const receipt = await app.store.get<{ outcome: string }>("SELECT outcome FROM export_receipts WHERE execution_id = ?", executionId);
    assert.equal(receipt?.outcome, "FAILED");
    const action = await app.store.get<{ status: string }>("SELECT status FROM actions WHERE id = ?", fx.actionId);
    assert.equal(action?.status, "failed");
  } finally {
    await made.cleanup();
  }
});

test("dispatcher (sqlite): a post-claim throw re-queues instead of stranding the row behind its lease", async () => {
  // Regression mirror of the Postgres dispatcher's run #32 test
  // (postgres-dispatcher-pg.test.ts): a throw after the claim must re-queue
  // the message with bounded backoff and restore the execution to
  // pending_dispatch, not leave the row `claimed` until its lease expires.
  // The throw is staged after the execution is marked `dispatching`: the
  // wrapped transport first completes the send, then leaves the keystore
  // with no usable signing key, so the receipt transaction in process()
  // throws at signing time — outside the transport try/catch, the exact
  // unhandled post-claim path. The outage is staged by rotating to a fresh
  // key and revoking THAT key, never the authorizing one: revoking the
  // authorizing key is a compromise response, and under the release rule
  // (replay of the recorded authorization at dispatch) a release on a
  // revoked key's authorization is refused, not recovered — see the
  // tampered-evaluation dispatcher test. Every assertion in this test is
  // unchanged from the original staging; only the outage mechanism moved.
  const deliveriesDir = mkdtempSync(join(tmpdir(), "aletheia-requeue-deliveries-"));
  const fileTransport = new FileTransport(deliveriesDir);
  let sabotage: (() => void) | null = null;
  const transport: Transport = {
    kind: "file",
    target: fileTransport.target,
    send: async (delivery) => {
      const result = await fileTransport.send(delivery);
      if (sabotage) {
        const run = sabotage;
        sabotage = null;
        run();
      }
      return result;
    },
  };
  const made = await makeSqliteApp(transport);
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `disp-requeue-${Date.now()}`);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId, outboxId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    sabotage = () => {
      made.keystore.rotate(NOW);
      made.keystore.revoke(made.keystore.activeKeyId, "simulated signing outage after the send", NOW);
    };
    // No throw escapes runOnce: the failure is logged and re-queued.
    const processed = await new Dispatcher(app, "worker-test").runOnce();
    assert.equal(processed, 1);
    assert.equal(readdirSync(deliveriesDir).length, 1, "the first send did reach the transport (an unconfirmed attempt)");
    const row = await app.store.get<{ status: string; lease_owner: string | null; next_attempt_at: string; last_error: string | null }>(
      "SELECT status, lease_owner, next_attempt_at, last_error FROM outbox WHERE id = ?",
      outboxId,
    );
    assert.equal(row?.status, "pending", "the message is re-queued, not left claimed");
    assert.equal(row?.lease_owner, null, "no lease is held after the re-queue");
    assert.match(row?.last_error ?? "", /No usable signing key is available/);
    // Backoff is 2 ** attempts (2s for attempt 1) from the frozen clock:
    // due in the near future, not at the lease expiry (leaseSeconds >= 120s)
    // the old code stranded the row behind.
    assert.equal(row?.next_attempt_at, "2026-11-20T15:00:02.000Z");
    const exe = await app.store.get<{ status: string }>("SELECT status FROM executions WHERE id = ?", executionId);
    assert.equal(exe?.status, "pending_dispatch", "the execution is restored from dispatching to pending_dispatch");
    assert.equal(
      (await app.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM export_receipts WHERE execution_id = ?", executionId))?.n,
      0,
      "no receipt is issued for a re-queued message",
    );
    // And the message is NOT immediately due again: the next run finds
    // nothing before the backoff elapses.
    assert.equal(await new Dispatcher(app, "worker-test").runOnce(), 0);
    // Recovery: rotate to a fresh signing key, advance past the 2s backoff
    // (well inside the lease the old code stranded the row behind —
    // delivering here proves the re-queue, not just lease expiry), and the
    // next tick delivers. The file transport dedupes the re-send by
    // idempotency key, so the recipient still holds exactly one copy.
    made.keystore.rotate(app.clock.now().toISOString());
    (app.clock as ManualClock).advanceSeconds(5);
    assert.equal(await new Dispatcher(app, "worker-test").runOnce(), 1);
    assert.equal(readdirSync(deliveriesDir).length, 1, "the re-send is deduplicated: exactly one delivery file");
    const receipt = await app.store.get<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = ?", executionId);
    assert.equal(receipt?.outcome, "DELIVERED");
    assert.equal((JSON.parse(receipt!.envelope_json).payload.outcomeDetail as { code: string }).code, "ALREADY_DELIVERED");
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM executions WHERE id = ?", executionId))?.status, "delivered");
    assert.equal((await app.store.get<{ status: string }>("SELECT status FROM outbox WHERE id = ?", outboxId))?.status, "done");
  } finally {
    await made.cleanup();
    rmSync(deliveriesDir, { recursive: true, force: true });
  }
});

// -------------------------------------------------------------------------------------------
// events.appendEventAsync: file path + key-service path
// -------------------------------------------------------------------------------------------

test("appendEventAsync (sqlite): file-keystore attestations verify on the chain", async () => {
  const made = await makeSqliteApp();
  try {
    const { app, store } = made;
    const scope = "matter:mat_async_test_00000000000000000000000001";
    const e1 = await appendEventAsync(store, { scope, type: "test.first", actor: { kind: "system", userId: null }, occurredAt: NOW, payload: { n: 1 } });
    const e2 = await appendEventAsync(store, { scope, type: "test.second", actor: { kind: "system", userId: null }, occurredAt: NOW, payload: { n: 2 } });
    assert.equal(e1.seq, 1);
    assert.equal(e2.seq, 2);
    assert.equal(e2.prevHash, e1.eventHash);
    const head = await chainHeadAsync(store, scope);
    assert.equal(head.seq, 2);
    assert.equal(head.eventHash, e2.eventHash);
    const events = await listEventsAsync(store, scope);
    assert.equal(events.length, 2);
    // Authenticate the matter chain alone (the system chain is empty here).
    await requireAuthenticatedChainAsync(store, made.eventKeys, scope);
    // A non-matter/system scope carries no attestation but still chains.
    const other = await appendEventAsync(store, { scope: "custom:thing", type: "test.custom", actor: { kind: "system", userId: null }, occurredAt: NOW, payload: {} });
    assert.equal(other.seq, 1);
    assert.equal((await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM event_attestations WHERE scope = 'custom:thing'"))?.n, 0);
  } finally {
    await made.cleanup();
  }
});

// --- key-service-backed appendEventAsync (real SoftHSM2 token) ---

const KS_LIBRARY = "/usr/lib/softhsm/libsofthsm2.so";
const KS_PIN = "4242";
const KS_SO_PIN = "4343";
const KS_TOKEN = "ks-test-bearer-token-do-not-use-in-production";
const KS_PROVIDER = join(ROOT, "dist", "src", "server", "crypto", "pkcs11-cli-provider.js");

let ksWorkDir = "";
let ksSlot = 0;
let ksService: KeyServiceHandle | null = null;

before(async () => {
  if (!existsSync(KS_LIBRARY)) return;
  ksWorkDir = mkdtempSync(join(tmpdir(), "aletheia-ks-async-"));
  mkdirSync(join(ksWorkDir, "tokens"), { recursive: true });
  writeFileSync(
    join(ksWorkDir, "softhsm2.conf"),
    `directories.tokendir = ${join(ksWorkDir, "tokens")}\nobjectstore.backend = file\nlog.level = ERROR\nslots.phantom = false\nslots.removable = false\n`,
  );
  process.env["SOFTHSM2_CONF"] = join(ksWorkDir, "softhsm2.conf");
  const initOut = execFileSync("softhsm2-util", ["--init-token", "--slot", "0", "--label", "ks-async-token", "--pin", KS_PIN, "--so-pin", KS_SO_PIN], {
    encoding: "utf8",
    env: { ...process.env, SOFTHSM2_CONF: join(ksWorkDir, "softhsm2.conf") },
  }) as string;
  const slotMatch = /slot (\d+)/.exec(initOut);
  assert.ok(slotMatch, `could not parse slot id: ${initOut}`);
  ksSlot = Number(slotMatch[1]);
  execFileSync(
    "pkcs11-tool",
    ["--module", KS_LIBRARY, "--slot", String(ksSlot), "--login", "--pin", KS_PIN, "--keypairgen", "--key-type", "EC:edwards25519", "--usage-sign", "--label", "ks-key", "--id", "01"],
    { encoding: "utf8", env: { ...process.env, SOFTHSM2_CONF: join(ksWorkDir, "softhsm2.conf") }, stdio: "pipe" },
  );
  ksService = await startKeyService({ libraryPath: KS_LIBRARY, slot: ksSlot, pin: KS_PIN, keyLabel: "ks-key", providerModulePath: KS_PROVIDER, authToken: KS_TOKEN });
});

after(async () => {
  if (ksService) await ksService.close();
  if (ksWorkDir) rmSync(ksWorkDir, { recursive: true, force: true });
  delete process.env["SOFTHSM2_CONF"];
  clearAsyncEventSignerCache();
});

test("appendEventAsync (key service): attestation is signed by the service key, before the transaction", async (t) => {
  if (!ksService) t.skip("SoftHSM2 library not present; no real key service was run.");
  const service = ksService;
  if (!service) return;
  const made = await makeSqliteApp();
  try {
    const { store } = made;
    const env = { ...process.env, KEY_SERVICE_URL: service.url, KEY_SERVICE_TOKEN: KS_TOKEN, KEY_SERVICE_KEY_ID: service.keyId };
    const scope = "matter:mat_async_ks_00000000000000000000000001";
    // occurredAt is real now, not the frozen test NOW: the service key was
    // provisioned today, so its validFrom postdates the frozen Nov 20 test
    // time and verifyEnvelope would reject a Nov 20 signature as
    // SIGNED_OUTSIDE_KEY_VALIDITY. Production events are signed at real time.
    const occurredAt = new Date().toISOString();
    const event = await appendEventAsync(
      store,
      { scope, type: "test.ks", actor: { kind: "system", userId: null }, occurredAt, payload: { via: "key-service" } },
      { env },
    );
    assert.equal(event.seq, 1);
    const row = await store.get<{ envelope_json: string }>("SELECT envelope_json FROM event_attestations WHERE scope = ? AND seq = ?", scope, 1);
    assert.ok(row);
    const envelope = JSON.parse(row.envelope_json) as { signature: { keyId: string } };
    assert.equal(envelope.signature.keyId, service.keyId, "the attestation keyId is the service key, not a file key");
    // The attestation verifies against the service's own public key list.
    const { KeyServiceSigner } = await import("../../src/server/crypto/key-service.js");
    const client = new KeyServiceSigner({ url: service.url, authToken: KS_TOKEN, keyId: service.keyId });
    assert.equal(await client.initialize(), true);
    const keys = await client.listAsync();
    assert.equal(verifyEnvelope(JSON.parse(row.envelope_json), keys).valid, true);
    // And the chain authenticates against those keys.
    await requireAuthenticatedChainAsync(store, { list: () => keys }, scope);
  } finally {
    await made.cleanup();
  }
});

test("appendEventAsync (key service): an unreachable service fails closed, nothing is written", async () => {
  const made = await makeSqliteApp();
  try {
    const { store } = made;
    const env = { ...process.env, KEY_SERVICE_URL: "http://127.0.0.1:1", KEY_SERVICE_TOKEN: KS_TOKEN, KEY_SERVICE_KEY_ID: "ed25519:00000000000000000000000000000000" };
    await assert.rejects(
      appendEventAsync(store, { scope: "matter:mat_async_down_0000000000000000000001", type: "test.down", actor: { kind: "system", userId: null }, occurredAt: NOW, payload: {} }, { env }),
      (e: unknown) => (e as { code?: string }).code === "EVENT_SIGNING_UNAVAILABLE",
    );
    assert.equal((await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE scope = 'matter:mat_async_down_0000000000000000000001'"))?.n, 0);
  } finally {
    await made.cleanup();
  }
});

test("openAppAsync with KEY_SERVICE_URL attaches the gate on the async event signer (A3 wiring)", async (t) => {
  if (!PG_URL) t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
  if (!ksService) t.skip("SoftHSM2 library not present; no real key service was run.");
  const service = ksService;
  if (!service) return;
  const dir = mkdtempSync(join(tmpdir(), "aletheia-ks-openapp-"));
  const prev = {
    KEY_SERVICE_URL: process.env["KEY_SERVICE_URL"],
    KEY_SERVICE_TOKEN: process.env["KEY_SERVICE_TOKEN"],
    KEY_SERVICE_KEY_ID: process.env["KEY_SERVICE_KEY_ID"],
  };
  let app: Awaited<ReturnType<typeof import("../../src/server/app.js").openAppAsync>> | null = null;
  try {
    process.env["KEY_SERVICE_URL"] = service.url;
    process.env["KEY_SERVICE_TOKEN"] = KS_TOKEN;
    process.env["KEY_SERVICE_KEY_ID"] = service.keyId;
    KeyStore.initialize(join(dir, "keys"), null, NOW);
    const config = loadConfig(
      { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test", ALETHEIA_POSTGRES_URL: PG_URL },
      { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false, institutionName: "Test Legal Aid (synthetic)" },
    );
    // Dynamic import: app.js pulls routes.js, which the routes slice is
    // converting concurrently; a static import would fail this whole file
    // to load until that lands. This test only needs openAppAsync itself.
    const { openAppAsync } = await import("../../src/server/app.js");
    // openAppAsync initialises the key-service signer (no file matter-event
    // key is loaded) and attaches the Postgres gate on it: the gate's
    // event attestations are signed with signPayloadAsync inside the gate
    // transaction (pg-gate.ts / events-pg.ts).
    app = await openAppAsync({ config, clock: new ManualClock(NOW), logger: jsonLogger(process.stdout, true), worker: false });
    assert.ok(app.context.pgGate, "gate attached");
    assert.equal(app.context.store.eventKeys, null, "no file matter-event key bound to the store");
    // The file matter-event keystore was NOT created for this data dir.
    assert.equal(existsSync(join(dir, "keys", "matter-events")), false);
  } finally {
    if (app) await app.close().catch(() => undefined);
    if (prev.KEY_SERVICE_URL === undefined) delete process.env["KEY_SERVICE_URL"];
    else process.env["KEY_SERVICE_URL"] = prev.KEY_SERVICE_URL;
    if (prev.KEY_SERVICE_TOKEN === undefined) delete process.env["KEY_SERVICE_TOKEN"];
    else process.env["KEY_SERVICE_TOKEN"] = prev.KEY_SERVICE_TOKEN;
    if (prev.KEY_SERVICE_KEY_ID === undefined) delete process.env["KEY_SERVICE_KEY_ID"];
    else process.env["KEY_SERVICE_KEY_ID"] = prev.KEY_SERVICE_KEY_ID;
    clearAsyncEventSignerCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

after(async () => {
  if (pgShared) {
    await pgShared.store.close().catch(() => undefined);
    rmSync(pgShared.dir, { recursive: true, force: true });
    pgShared = null;
  }
});
