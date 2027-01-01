import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { AppConfig } from "./config.js";
import { jsonLogger, type AppContext, type Logger } from "./context.js";
import { Database, migrate } from "./db/database.js";
import { migratePostgres, postgresSchemaCurrency } from "./db/postgres.js";
import { attachPostgresGate } from "./db/pg-gate.js";
import { openStore, PostgresStore, SqliteStore, appendEventStore, resolvePostgresUrl, type Store } from "./db/store.js";
import { KeyStore } from "./crypto/keystore.js";
import { assertEventSignerTrusted, recordLocalEventSignerAtStartup } from "./crypto/startup-trust.js";
import { signerFromConfig, signerFromEnv, FileKeyStoreAsyncSigner, isFileBackedSigner, type AsyncSigner } from "./crypto/signer.js";
import { KeyServiceSigner } from "./crypto/key-service.js";
import { packageRoot, systemClock, type Clock } from "./util.js";

export { packageRoot } from "./util.js";
import type { Advisor } from "./advisor/types.js";
import { TemplateAdvisor } from "./advisor/template-advisor.js";
import { AnthropicAdvisor } from "./advisor/anthropic-advisor.js";
import type { Delivery, Transport } from "./transports/types.js";
import { FileTransport, WebhookTransport } from "./transports/transports.js";
import { Dispatcher } from "./proofspine/dispatcher.js";
import { runDueJobsAsync } from "./proofspine/jobs.js";
import { buildRouter } from "./routes.js";
import type { Router } from "./http/router.js";
import { createHttpServer } from "./http/server.js";
import { HttpMetrics } from "./http/metrics.js";
import { LogOnlyMailer, type Mailer } from "./mail/mailer.js";
import { SmtpMailer } from "./mail/smtp.js";
import { SYSTEM_SCOPE } from "./events.js";
import { createUserAsync } from "./auth/users.js";
import { installDefaultPolicyAsync } from "./domain/policies.js";

export interface AppOptions {
  config: AppConfig;
  clock?: Clock;
  logger?: Logger;
  transport?: Transport;
  advisors?: Map<string, Advisor>;
  /** Outbound mail. Defaults to SMTP from config, else a log-only mailer. */
  mailer?: Mailer;
  /** Run the dispatcher/job loop inside this process (default: config.runWorkerInProcess). */
  worker?: boolean;
  dispatcherHooks?: { beforeSend?: (delivery: Delivery) => Promise<void> | void };
  workerId?: string;
  /**
   * TEST-ONLY store override. When set, openAppAsync uses this store instead
   * of opening Postgres via openStore() — this is how the test harness runs
   * non-gate tests on a SqliteStore constructed directly. Production entry
   * points never pass it; without it a Postgres URL is required.
   */
  storeOverride?: Store;
}

export interface RunningApp {
  context: AppContext;
  router: Router;
  dispatcher: Dispatcher;
  server: Server;
  listen(port?: number, host?: string): Promise<{ port: number; url: string }>;
  /** Run due scheduled jobs and dispatch due outbox messages once. */
  tick(): Promise<void>;
  close(): Promise<void>;
}

function defaultAdvisors(config: AppConfig): Map<string, Advisor> {
  const advisors = new Map<string, Advisor>();
  advisors.set("template", new TemplateAdvisor());
  if (config.anthropicApiKey) {
    advisors.set(
      "anthropic",
      new AnthropicAdvisor({ apiKey: config.anthropicApiKey, model: config.anthropicModel, baseUrl: config.anthropicBaseUrl, apiVersion: config.anthropicApiVersion }),
    );
  }
  return advisors;
}

function defaultTransport(config: AppConfig): Transport {
  if (config.transport === "webhook") return new WebhookTransport(config.webhookUrl as string, config.webhookSecret, config.webhookTimeoutMs);
  return new FileTransport(config.deliveryDir);
}

/** Outbound mail: real SMTP when configured, otherwise log-only (never claims delivery). */
function defaultMailer(config: AppConfig, log: Logger): Mailer {
  if (config.smtpHost) {
    return new SmtpMailer({
      host: config.smtpHost,
      port: config.smtpPort,
      tls: config.smtpTls,
      user: config.smtpUser,
      password: config.smtpPassword,
      from: config.smtpFrom,
      timeoutMs: config.smtpTimeoutMs,
    });
  }
  return new LogOnlyMailer(log);
}

/**
 * Open an initialized deployment on the Postgres system of record (v21
 * full cutover). The synchronous openApp() was deleted: there is no
 * SQLite runtime path any more, so startup is async. Resolves the store
 * via openStore(): Postgres, fail closed when no URL is configured or
 * Postgres does not answer — unless the test-only `storeOverride` is
 * passed, in which case that store is used instead. Applies the Postgres
 * migrations as the configured role unless ALETHEIA_PG_AUTO_MIGRATE=0
 * (deployments that migrate separately as aletheia_migrator must then
 * prove the applied schema is CURRENT — every shipped migration
 * recorded in schema_migrations, verified here via
 * postgresSchemaCurrency — or startup fails closed naming the missing
 * migrations; a merely non-empty schema_migrations is not enough,
 * because a database one migration behind starts cleanly and then
 * fails per-request on the first query touching the missing table). When the store is Postgres, startup also (a) attaches
 * the production release gate to the same database (skipMigrate: the
 * migration above already ran), handing it the key-service signer when
 * KEY_SERVICE_URL is set so the gate can attach without a file
 * matter-event key, so execute / gate-preview read the domain rows the
 * HTTP routes just wrote instead of an empty SQLite gate; and (b)
 * installs the default release policy into Postgres when it has no
 * activations yet (a fresh Postgres database has no policy, and the gate
 * cannot decide without one). Users live in Postgres natively since the
 * v21 auth cutover (auth *Async variants on app.store); there is no user
 * mirror any more.
 */
export async function openAppAsync(options: AppOptions): Promise<RunningApp> {
  const clock = options.clock ?? systemClock;
  const { store, kind } = options.storeOverride
    ? { store: options.storeOverride, kind: options.storeOverride.kind }
    : await openStore(options.config);
  if (kind === "postgres") {
    if (process.env["ALETHEIA_PG_AUTO_MIGRATE"] !== "0") {
      try {
        await migratePostgres((store as PostgresStore).adapter, join(packageRoot(), "migrations", "pg"), clock.now().toISOString());
      } catch (error) {
        await store.close().catch(() => undefined);
        throw new Error(`Postgres migrations failed (${(error as Error).message}). Run migrations/pg/*.sql as aletheia_migrator first, or set ALETHEIA_PG_AUTO_MIGRATE=0 after migrating.`);
      }
    } else {
      const currency = await postgresSchemaCurrency((store as PostgresStore).adapter, join(packageRoot(), "migrations", "pg"));
      if (currency.missing.length > 0) {
        await store.close().catch(() => undefined);
        throw new Error(
          `Postgres schema is behind the shipped migrations and ALETHEIA_PG_AUTO_MIGRATE=0: missing ${currency.missing.map((m) => m.file).join(", ")}. Run migrations/pg/*.sql as aletheia_migrator (npm run db:migrate) before starting.`,
        );
      }
    }
  }
  let running: RunningApp;
  let asyncEventSigner: KeyServiceSigner | null = null;
  try {
    // A3 key-service cutover (ADR 009): when KEY_SERVICE_URL is set, the
    // matter-event attestation key lives in the separate key service — the
    // application process must never load a file matter-event key. The
    // signer is initialized here (fail closed when the service does not
    // answer) and handed to buildApp, which skips the file keystore and
    // lets the async event path (events.appendEventAsync) resolve it from
    // the environment, and to attachPostgresGate, which arms the gate on
    // it. No KEY_SERVICE_URL: the file keystore, as before.
    const selected = signerFromEnv();
    if (selected.backend === "key-service") {
      asyncEventSigner = selected.signer;
      if (!(await asyncEventSigner.initialize())) {
        throw new Error("Key service did not initialize (KEY_SERVICE_URL unreachable or key unknown). Refusing to start; event signing is unavailable.");
      }
    }
    running = buildApp(options, store, asyncEventSigner);
  } catch (error) {
    await store.close().catch(() => undefined);
    throw error;
  }
  if (kind === "postgres") {
    try {
      const url = resolvePostgresUrl(options.config);
      await attachPostgresGate(running.context, join(packageRoot(), "migrations", "pg"), { url: url ?? undefined, skipMigrate: true, asyncEventSigner });
      const activations = await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM policy_activations");
      if (Number(activations?.n ?? 0) === 0) {
        await installDefaultPolicyAsync(running.context, { kind: "system", userId: null });
      }
      running.context.log.info("postgres system of record attached", { store: kind });
    } catch (error) {
      await running.close().catch(() => undefined);
      throw error;
    }
  }
  return running;
}

function buildApp(options: AppOptions, store: Store, asyncEventSigner: KeyServiceSigner | null = null): RunningApp {
  const { config } = options;
  const clock = options.clock ?? systemClock;
  const log = options.logger ?? jsonLogger();
  mkdirSync(dirname(config.dbPath), { recursive: true });
  // context.db: the SQLite database behind the store when the store is a
  // test-only SqliteStore (its Database, already migrated by the caller);
  // otherwise a migrated SQLite file kept ONLY as the test-assertion
  // surface (no production code reads app.db after the v21 full cutover —
  // the store is the system of record). Removing the field entirely is
  // follow-up work: ~30 tests read ctx.db directly (forged-event tests,
  // effect counts, the PG wiring test's SQLite-zero counter).
  const db = store.kind === "sqlite" ? (store as SqliteStore).database : new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(packageRoot(), "migrations"), clock.now().toISOString());
  // WP2 (finish F4, Build 7): the env-presence guard is REPLACED by an
  // assertion on the signer actually built. The file keystore is opened
  // verify-only in production (Build 6: public-key/list/verify duties
  // keep working; sign() throws). The release signer is built ONCE here:
  // the SAME KeyServiceSigner instance already initialised for event
  // signing when the key service is selected, otherwise the file async
  // adapter (non-production only). In production, a file-backed (or
  // missing) release signer refuses startup before anything is served.
  // NOTE: AWS KMS / PKCS#11 release signers are NOT built here — those
  // backends count only once live-tested (WP2 work order); a production
  // deployment without KEY_SERVICE_URL therefore refuses to start.
  const production = process.env["NODE_ENV"] === "production";
  // Refuse BEFORE any key material is loaded when production has no
  // key-service signer: the release signer built below would be the
  // file adapter, which the assertion after construction also refuses.
  if (production && !asyncEventSigner) {
    throw new Error("refusing file keystore in production (NODE_ENV=production) at app startup: no key-service release signer was built; configure KEY_SERVICE_URL (key-service backend) — see docs/KEYS.md");
  }
  const keystore = KeyStore.open(config.keyDir, config.keyPassphrase, { verifyOnly: production });
  const releaseSigner: AsyncSigner = asyncEventSigner ?? new FileKeyStoreAsyncSigner(keystore);
  if (production && isFileBackedSigner(releaseSigner)) {
    throw new Error("refusing file keystore in production (NODE_ENV=production) at app startup: the release signer actually built is file-backed; configure KEY_SERVICE_URL (key-service backend) — see docs/KEYS.md");
  }
  // Matter-event attestation signer (A3 key-service cutover, ADR 009).
  // KEY_SERVICE_URL set: the key service is the signer — no file
  // matter-event key is created or loaded, and nothing is bound to the
  // store (a KeyServiceSigner cannot sign synchronously; the async event
  // path resolves it from the environment instead). Reaching here
  // without an initialised signer while the service is configured is a
  // startup error, not a silent fallback to file keys. No KEY_SERVICE_URL:
  // the file keystore, as before — and signerFromConfig refuses it
  // outright when NODE_ENV=production (the production guard).
  const keyServiceSelected = signerFromEnv().backend === "key-service";
  if (keyServiceSelected) {
    if (!asyncEventSigner) {
      throw new Error(
        "KEY_SERVICE_URL is set: matter-event signing requires the key service, which was not initialised. Refusing to start.",
      );
    }
    // Startup trust validation (Phase 1 durable fix): the key service's
    // key must be in the effective trust set — the service's own list
    // merged with the keyDir history, the merge the release path uses —
    // before anything is served. Production: a mismatch refuses
    // startup; other postures warn loudly (crypto/startup-trust.ts).
    assertEventSignerTrusted({
      keyDir: config.keyDir,
      keyId: asyncEventSigner.activeKeyId,
      // The service's key list as this process knows it: the active
      // key initialize() fetched and derive-compared (ADR 015), plus
      // the list() cache (populated by listAsync() at gate attach).
      liveServiceKeys: [asyncEventSigner.activeKeyMetadata(), ...asyncEventSigner.list()],
      production,
      log,
      signerKind: "key service",
    });
    log.info("matter-event signing via key service (no file matter-event key loaded)");
  } else {
    // Independent key lifecycle: revoking the release-signature key does not erase
    // the ability to authenticate historical matter-event signatures.
    const matterEventInit = KeyStore.initialize(join(config.keyDir, "matter-events"), config.keyPassphrase, clock.now().toISOString());
    const matterEventKeys = matterEventInit.store;
    void signerFromConfig({ backend: "file", fileStore: matterEventKeys });
    // Startup trust recording (Phase 1 durable fix): persist the file
    // event signer's public metadata into <keyDir>/event-key-history.json
    // NOW, not only when the Postgres gate attaches — an instance that
    // signs without attaching the gate (or with an ephemeral keyDir)
    // otherwise leaves no durable record of its key, and every event it
    // signed is orphaned. A key minted by this startup is announced
    // loudly; the signer is then validated against the recorded trust
    // set (crypto/startup-trust.ts).
    recordLocalEventSignerAtStartup({
      keyDir: config.keyDir,
      signer: matterEventKeys,
      created: matterEventInit.created,
      issuer: config.institutionName,
      nowIso: clock.now().toISOString(),
      production,
      log,
    });
    db.bindMatterEventSigner(matterEventKeys);
    if (store.kind === "postgres") store.bindMatterEventSigner(matterEventKeys);
    return buildAppWithStore(options, config, clock, log, db, keystore, store, releaseSigner);
  }
  return buildAppWithStore(options, config, clock, log, db, keystore, store, releaseSigner);
}

function buildAppWithStore(
  options: AppOptions,
  config: AppConfig,
  clock: Clock,
  log: Logger,
  db: Database,
  keystore: KeyStore,
  store: Store,
  releaseSigner: AsyncSigner,
): RunningApp {
  let dispatcher: Dispatcher | null = null;
  let tick: () => Promise<void> = async () => {};
  const workerEnabled = options.worker ?? config.runWorkerInProcess;
  const context: AppContext = {
    config,
    db,
    store,
    keystore,
    releaseSigner,
    clock,
    log,
    advisors: options.advisors ?? defaultAdvisors(config),
    transport: options.transport ?? defaultTransport(config),
    mailer: options.mailer ?? defaultMailer(config, log),
    metrics: config.metricsEnabled ? new HttpMetrics() : undefined,
    wakeDispatcher: () => {
      if (dispatcher && workerEnabled) dispatcher.wake(tick);
    },
  };
  dispatcher = new Dispatcher(context, options.workerId ?? `worker-${process.pid}`, options.dispatcherHooks ?? {});
  const d = dispatcher;
  tick = async () => {
    await runDueJobsAsync(context);
    await d.runOnce();
  };
  const router = buildRouter();
  const webRoot = config.webRoot ?? (existsSync(join(packageRoot(), "dist", "web", "index.html")) ? join(packageRoot(), "dist", "web") : null);
  const server = createHttpServer(context, router, webRoot);
  return {
    context,
    router,
    dispatcher: d,
    server,
    async listen(port = config.port, host = config.host) {
      await new Promise<void>((ok, fail) => {
        server.once("error", fail);
        server.listen(port, host, () => ok());
      });
      const address = server.address() as AddressInfo;
      if (workerEnabled) d.start(tick);
      return { port: address.port, url: `http://${host.includes(":") ? `[${host}]` : host}:${address.port}` };
    },
    tick,
    async close() {
      d.stop();
      await new Promise<void>((ok) => server.close(() => ok()));
      server.closeAllConnections?.();
      await store.close().catch(() => undefined);
      // In test-only SqliteStore mode db IS the store's database, already
      // closed by store.close() above; closing it twice throws.
      if (!(store.kind === "sqlite" && (store as SqliteStore).database === db)) db.close();
    },
  };
}

export interface InitResult {
  keyCreated: boolean;
  activeKeyId: string;
  policyInstalled: boolean;
  admin: { email: string; password: string | null } | null;
}

/** First-time setup: data directory, schema, signing key, default policy, first administrator. Idempotent.
 *
 * Postgres is the system of record (v21 full cutover): the policy install
 * and the first-admin creation run on `app.store` — Postgres, resolved via
 * openStore(), which fails closed when no Postgres URL is configured. The
 * only exception is the test-only `opts.storeOverride` (a SqliteStore built
 * directly by the test harness), which init uses instead of opening
 * Postgres. With a Postgres URL the PG migrations run here unless
 * ALETHEIA_PG_AUTO_MIGRATE=0, in which case the applied schema must be
 * current — every shipped migration recorded (same fail-closed rule as
 * openAppAsync). The `keys.initialized`
 * system event is appended through the store, so it lands in the same hash
 * chain the deployment will serve from. */
export async function initializeDeploymentAsync(
  config: AppConfig,
  admin: { email: string; displayName: string; password: string; passwordChangeRequired?: boolean } | null,
  clock: Clock = systemClock,
  logger: Logger = jsonLogger(process.stderr, true),
  opts: { storeOverride?: Store } = {},
): Promise<InitResult> {
  mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  mkdirSync(dirname(resolve(config.dbPath)), { recursive: true });
  // Phase 1 durable fix: in production posture, init signs the
  // keys.initialized system event with the matter-event signer; without
  // the key service that signer would be a file keystore. Refuse BEFORE
  // any key material is created or loaded — init previously initialized
  // the file keystores first and refused only at the release-signer
  // step below, minting production key material on a startup that was
  // going to fail. The serve path refuses at the same posture in
  // buildApp (and loadConfig gates the CLI entry); this is the same
  // refusal at init's own front door.
  if (process.env["NODE_ENV"] === "production" && signerFromEnv().backend !== "key-service") {
    throw new Error(
      "refusing to start in production (NODE_ENV=production) at deployment init: KEY_SERVICE_URL is not set — production event signing requires the key service, not a file keystore; configure KEY_SERVICE_URL (key-service backend) — see docs/KEYS.md",
    );
  }
  const now = clock.now().toISOString();
  // Test-only override: the harness passes its SqliteStore in, and init
  // works on that store's database (which init must NOT close: the caller
  // still owns it). Otherwise init opens its own SQLite database for the
  // context (test-assertion surface only; production code never reads it).
  const overrideSqlite = opts.storeOverride?.kind === "sqlite" ? (opts.storeOverride as SqliteStore) : null;
  const db = overrideSqlite ? overrideSqlite.database : new Database(config.dbPath, config.dbBusyTimeoutMs);
  const ownsDb = overrideSqlite === null;
  let pgStore: Store | null = null;
  try {
    migrate(db, join(packageRoot(), "migrations"), now);
    const { store, created } = KeyStore.initialize(config.keyDir, config.keyPassphrase, now);
    // A3 key-service cutover (ADR 009/020): when KEY_SERVICE_URL is set,
    // the key service is the matter-event signer — do NOT create a file
    // matter-event keystore, or the `keys.initialized` system event below
    // would be signed by a file key the gate's trust list (the service's
    // keys) does not contain, and the system chain would fail verification
    // with SYSTEM_EVENT_BAD_SIGNATURE at first execution. With no key
    // service configured, the file keystore, as before. appendEventStore
    // resolves the async signer from the environment when no file signer
    // is bound, so the event is signed by the service.
    const keyServiceSelected = signerFromEnv().backend === "key-service";
    const matterEventInit = keyServiceSelected
      ? null
      : KeyStore.initialize(join(config.keyDir, "matter-events"), config.keyPassphrase, now);
    const matterEventKeys = matterEventInit?.store ?? null;
    if (matterEventInit) {
      // Startup trust recording, as in buildApp (Phase 1 durable fix):
      // the file event signer's public metadata goes into
      // <keyDir>/event-key-history.json at startup, a freshly minted key
      // is announced loudly, and the signer is validated against the
      // recorded trust set before init signs anything with it.
      recordLocalEventSignerAtStartup({
        keyDir: config.keyDir,
        signer: matterEventInit.store,
        created: matterEventInit.created,
        issuer: config.institutionName,
        nowIso: now,
        production: process.env["NODE_ENV"] === "production",
        log: logger,
      });
    }
    if (matterEventKeys) db.bindMatterEventSigner(matterEventKeys);
    let appStore: Store;
    if (opts.storeOverride) {
      appStore = opts.storeOverride;
    } else {
      const opened = await openStore(config);
      pgStore = opened.store;
      appStore = pgStore;
      if (matterEventKeys) appStore.bindMatterEventSigner(matterEventKeys);
      if (process.env["ALETHEIA_PG_AUTO_MIGRATE"] !== "0") {
        try {
          await migratePostgres((appStore as PostgresStore).adapter, join(packageRoot(), "migrations", "pg"), now);
        } catch (error) {
          throw new Error(`Postgres migrations failed (${(error as Error).message}). Run migrations/pg/*.sql as aletheia_migrator first, or set ALETHEIA_PG_AUTO_MIGRATE=0 after migrating.`);
        }
      } else {
        const currency = await postgresSchemaCurrency((appStore as PostgresStore).adapter, join(packageRoot(), "migrations", "pg"));
        if (currency.missing.length > 0) {
          throw new Error(
            `Postgres schema is behind the shipped migrations and ALETHEIA_PG_AUTO_MIGRATE=0: missing ${currency.missing.map((m) => m.file).join(", ")}. Run migrations/pg/*.sql as aletheia_migrator (npm run db:migrate) before starting.`,
          );
        }
      }
    }
    // WP2: init's context carries a release signer like every other
    // context. Key service selected: an initialised KeyServiceSigner
    // (fail closed when the service does not answer). Otherwise the file
    // adapter over the just-initialised keystore — and production
    // refuses a file-backed release signer here exactly as at serve time.
    let initReleaseSigner: AsyncSigner;
    if (keyServiceSelected) {
      const selected = signerFromEnv();
      if (selected.backend !== "key-service") throw new Error("KEY_SERVICE_URL is set but no key-service signer could be built");
      const ksSigner = selected.signer;
      if (!(await ksSigner.initialize())) {
        throw new Error("Key service did not initialize (KEY_SERVICE_URL unreachable or key unknown). Refusing to initialize; release signing is unavailable.");
      }
      // Startup trust validation, as in buildApp (Phase 1 durable fix).
      assertEventSignerTrusted({
        keyDir: config.keyDir,
        keyId: ksSigner.activeKeyId,
        liveServiceKeys: [ksSigner.activeKeyMetadata(), ...ksSigner.list()],
        production: process.env["NODE_ENV"] === "production",
        log: logger,
        signerKind: "key service",
      });
      initReleaseSigner = ksSigner;
    } else {
      initReleaseSigner = new FileKeyStoreAsyncSigner(store);
      if (process.env["NODE_ENV"] === "production" && isFileBackedSigner(initReleaseSigner)) {
        throw new Error("refusing file keystore in production (NODE_ENV=production) at deployment init: the release signer actually built is file-backed; configure KEY_SERVICE_URL (key-service backend) — see docs/KEYS.md");
      }
    }
    const context: AppContext = {
      config,
      db,
      store: appStore,
      keystore: store,
      releaseSigner: initReleaseSigner,
      clock,
      log: logger,
      advisors: new Map(),
      transport: new FileTransport(config.deliveryDir),
      wakeDispatcher: () => {},
    };
    if (created) {
      await appStore.transaction(async (tx) => {
        await appendEventStore(tx, appStore.eventKeys, { scope: SYSTEM_SCOPE, type: "keys.initialized", actor: { kind: "system", userId: null }, occurredAt: now, payload: { keyId: store.activeKeyId } });
      });
    }
    let policyInstalled = false;
    const activations = await appStore.get<{ n: number }>("SELECT COUNT(*) AS n FROM policy_activations");
    if (Number(activations?.n ?? 0) === 0) {
      await installDefaultPolicyAsync(context, { kind: "system", userId: null });
      policyInstalled = true;
    }
    let adminResult: InitResult["admin"] = null;
    const userCount = await appStore.get<{ n: number }>("SELECT COUNT(*) AS n FROM users");
    if (Number(userCount?.n ?? 0) === 0 && admin) {
      await createUserAsync(
        context,
        { email: admin.email, displayName: admin.displayName, roles: ["admin"], password: admin.password, passwordChangeRequired: admin.passwordChangeRequired ?? false },
        { kind: "system", userId: null },
      );
      adminResult = { email: admin.email, password: admin.password };
    }
    return { keyCreated: created, activeKeyId: store.activeKeyId, policyInstalled, admin: adminResult };
  } finally {
    if (pgStore) await pgStore.close().catch(() => undefined);
    if (ownsDb) db.close();
  }
}
