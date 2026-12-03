// Release-chain ordering invariants (B6) — the canon §21 chain, stated as
// named must-fail tests mapped to Appendix C #10–#12 in the vocabulary this
// codebase actually has (gate evaluation → execution → dispatch
// re-evaluation → receipt → ledger finalization; the evidence package's
// manifest is verified against the whole chain by the offline verifiers):
//
//   #10 "manifest before gate success fails" → no execution and no receipt
//       may exist for an action whose execute-phase evaluation DENIED; the
//       database itself refuses an execution row citing a DENY evaluation.
//   #11 "receipt before manifest validation fails" → a receipt is issued
//       only after the dispatch-phase re-evaluation; when that re-evaluation
//       DENIES, the only receipt is a HALTED one and nothing is delivered.
//   #12 "ledger finalization before receipt fails" → finalizeMatterAsync
//       refuses while any action is non-terminal; the ledger record exists
//       only after the chain has completed.
//
// Driven on both store trees like the other proofspine suites. Synthetic
// data only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decide } from "../../core/gate-decision.js";
import { loadConfig, type AppConfig } from "../../src/server/config.js";
import { jsonLogger, type AppContext } from "../../src/server/context.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { PostgresStore, SqliteStore, type Store } from "../../src/server/db/store.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { FileTransport } from "../../src/server/transports/transports.js";
import { ManualClock, newId } from "../../src/server/util.js";
import type { SessionUser } from "../../src/server/auth/users.js";
import { installDefaultPolicyAsync } from "../../src/server/domain/policies.js";
import { createMatterAsync } from "../../src/server/domain/matters.js";
import { createActionAsync, submitActionAsync } from "../../src/server/domain/actions.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { recordApprovalAsync, revokeApprovalAsync } from "../../src/server/domain/approvals.js";
import { buildSnapshotAsync } from "../../src/server/proofspine/snapshot.js";
import { persistEvaluationAsync } from "../../src/server/proofspine/records.js";
import { finalizeMatterAsync } from "../../src/server/proofspine/ledger.js";
import { Dispatcher } from "../../src/server/proofspine/dispatcher.js";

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
  dir: string;
  cleanup: () => Promise<void>;
}

async function makeSqliteApp(): Promise<StoreApp> {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-chain-order-"));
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
    transport: new FileTransport(join(dir, "deliveries")),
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

let pgShared: { store: Store; dir: string; keystore: KeyStore; eventKeys: KeyStore } | null = null;

async function makePgApp(t: { skip: (msg: string) => void }): Promise<StoreApp | null> {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  if (!pgShared) {
    const dir = mkdtempSync(join(tmpdir(), "aletheia-chain-order-pg-"));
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
    pgShared = { store, dir, keystore, eventKeys };
  }
  const shared = pgShared;
  const config = testConfig(shared.dir);
  const clock = new ManualClock(NOW);
  const dummyDb = new Database(join(shared.dir, `unused-${Date.now()}.db`), 2000);
  const app = {
    config,
    db: dummyDb,
    store: shared.store,
    keystore: shared.keystore,
    releaseSigner: new FileKeyStoreAsyncSigner(shared.keystore),
    clock,
    log: jsonLogger(process.stdout, true),
    advisors: new Map(),
    transport: new FileTransport(join(shared.dir, "deliveries")),
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  return {
    app,
    store: shared.store,
    dir: shared.dir,
    cleanup: async () => {
      dummyDb.close();
    },
  };
}

function asUser(id: string, displayName: string, roles: string[]): SessionUser {
  return { id, displayName, roles } as unknown as SessionUser;
}

interface Fixture {
  matterId: string;
  actionId: string;
  caseworker: string;
  reviewerUser: SessionUser;
  approvalId: string | null;
}

async function seed(app: AppContext, suffix: string, approve: boolean): Promise<Fixture> {
  const cw = `usr_cw_${suffix}`;
  const rv = `usr_rv_${suffix}`;
  for (const [id, email, name, role] of [
    [cw, `cw-${suffix}@test.invalid`, "Case Worker", "caseworker"],
    [rv, `rv-${suffix}@test.invalid`, "Rev One", "reviewer"],
  ] as const) {
    await app.store.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)", id, email, name, NOW, NOW);
    await app.store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, id, NOW);
  }
  const actor = { kind: "user" as const, userId: cw };
  await installDefaultPolicyAsync(app, { kind: "system", userId: null });
  const matter = await createMatterAsync(
    app,
    { title: `Chain order matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic chain-order matter.", isSynthetic: true },
    actor,
  );
  const action = await createActionAsync(
    app,
    matter.id,
    { type: "send_client_notice", title: "Client notice", recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, content: CONTENT, recommendationId: null },
    actor,
  );
  await submitActionAsync(app, action.id, { expectedRevision: 1 }, actor);
  const reviewerUser = asUser(rv, "Rev One", ["reviewer"]);
  await recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "No findings." }, reviewerUser);
  let approvalId: string | null = null;
  if (approve) {
    approvalId = (await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewerUser)).id;
  }
  return { matterId: matter.id, actionId: action.id, caseworker: cw, reviewerUser, approvalId };
}

async function evaluateAndPersist(app: AppContext, fx: Fixture, phase: "execute" | "dispatch") {
  const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase, requesterId: fx.caseworker });
  const result = decide(snapshot, policy.definition);
  const persisted = await app.store.transaction(async (tx) =>
    persistEvaluationAsync(tx, app.releaseSigner, app.store.eventKeys, { snapshot, result, origin: "api", requestId: `test:${fx.actionId}:${phase}` }),
  );
  return { snapshot, result, evaluationId: persisted.evaluationId, envelopeHash: persisted.envelopeHash };
}

async function seedExecution(app: AppContext, fx: Fixture, evaluationId: string): Promise<string> {
  const executionId = newId("exe");
  await app.store.run(
    "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_dispatch', ?, ?)",
    executionId,
    fx.actionId,
    fx.matterId,
    evaluationId,
    fx.caseworker,
    "api",
    `aletheia-${executionId}`,
    NOW,
    NOW,
  );
  await app.store.run("INSERT INTO outbox (id, execution_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, 'pending', 0, ?, ?, ?)", newId("obx"), executionId, NOW, NOW, NOW);
  await app.store.run("UPDATE actions SET status = 'executed', updated_at = ? WHERE id = ?", NOW, fx.actionId);
  return executionId;
}

async function countRows(app: AppContext, table: string, matterId: string): Promise<number> {
  const row = await app.store.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE matter_id = ?`, matterId);
  return Number(row?.n ?? 0);
}

for (const kind of ["sqlite", "postgres"] as const) {
  test(`B6/#10 (${kind}): no execution and no receipt exist for an action whose gate evaluation DENIED`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seed(app, `${kind}-deny-${Date.now()}`, false);
      const { result, evaluationId } = await evaluateAndPersist(app, fx, "execute");
      assert.equal(result.decision, "DENY", "no approval was recorded, so the gate must DENY");
      assert.equal(await countRows(app, "executions", fx.matterId), 0);
      assert.equal(await countRows(app, "export_receipts", fx.matterId), 0);

      // The ordering is enforced at the storage layer too: a rogue execution
      // row citing the DENY evaluation is refused by the database itself
      // (trigger executions_require_permit, both trees), and a receipt
      // cannot exist without an execution (foreign key). The offline
      // verifiers carry the same rule as a third layer (a receipt whose
      // authorizing evaluation is not an execute-phase PERMIT is invalid).
      const executionId = newId("exe");
      await assert.rejects(
        app.store.run(
          "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_dispatch', ?, ?)",
          executionId,
          fx.actionId,
          fx.matterId,
          evaluationId,
          fx.caseworker,
          "api",
          `aletheia-${executionId}`,
          NOW,
          NOW,
        ),
        /execution requires a PERMIT release-gate evaluation/,
      );
      assert.equal(await countRows(app, "executions", fx.matterId), 0);
      assert.equal(await countRows(app, "export_receipts", fx.matterId), 0);
    } finally {
      await made.cleanup();
    }
  });

  test(`B6/#11 (${kind}): when the dispatch re-evaluation DENIES, the only receipt is HALTED and nothing is delivered`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seed(app, `${kind}-halt-${Date.now()}`, true);
      const { result, evaluationId } = await evaluateAndPersist(app, fx, "execute");
      assert.equal(result.decision, "PERMIT");
      const executionId = await seedExecution(app, fx, evaluationId);
      // The approval is revoked after execution: the dispatch-phase
      // re-evaluation must now DENY, before any receipt for a delivery.
      await revokeApprovalAsync(app, fx.approvalId!, "Approval withdrawn before dispatch.", fx.reviewerUser);
      const dispatcher = new Dispatcher(app, `b6-${kind}`);
      await dispatcher.runOnce();
      const receipt = await app.store.get<{ outcome: string }>("SELECT outcome FROM export_receipts WHERE execution_id = ?", executionId);
      assert.equal(receipt?.outcome, "HALTED");
      assert.equal(await countRows(app, "export_receipts", fx.matterId), 1, "exactly the HALTED receipt exists");
      const execution = await app.store.get<{ status: string }>("SELECT status FROM executions WHERE id = ?", executionId);
      assert.equal(execution?.status, "halted");
      const deliveriesDir = join(made.dir, "deliveries");
      const delivered = existsSync(deliveriesDir) ? readdirSync(deliveriesDir) : [];
      assert.deepEqual(delivered, [], "nothing may be delivered when the dispatch re-evaluation denies");
    } finally {
      await made.cleanup();
    }
  });

  test(`B6/#12 (${kind}): ledger finalization before the chain completes fails; after delivery it seals`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seed(app, `${kind}-fin-${Date.now()}`, true);
      // Action still submitted (non-terminal): finalization must refuse.
      await assert.rejects(finalizeMatterAsync(app, fx.matterId, "Too early.", fx.caseworker), (e: unknown) => (e as { code?: string }).code === "OPEN_ACTIONS");
      assert.equal(await countRows(app, "ledger_records", fx.matterId), 0);
      const { evaluationId } = await evaluateAndPersist(app, fx, "execute");
      await seedExecution(app, fx, evaluationId);
      // Action executed but not yet delivered: still non-terminal.
      await assert.rejects(finalizeMatterAsync(app, fx.matterId, "Still too early.", fx.caseworker), (e: unknown) => (e as { code?: string }).code === "OPEN_ACTIONS");
      const dispatcher = new Dispatcher(app, `b6-fin-${kind}`);
      await dispatcher.runOnce();
      const action = await app.store.get<{ status: string }>("SELECT status FROM actions WHERE id = ?", fx.actionId);
      assert.equal(action?.status, "delivered");
      assert.equal(await countRows(app, "export_receipts", fx.matterId), 1, "the DELIVERED receipt precedes finalization");
      const sealed = await finalizeMatterAsync(app, fx.matterId, "Chain complete.", fx.caseworker);
      assert.ok(sealed.envelope.payload.ledgerRecordId);
      assert.equal(await countRows(app, "ledger_records", fx.matterId), 1);
    } finally {
      await made.cleanup();
    }
  });
}
