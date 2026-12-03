import type { AppConfig } from "./config.js";
import type { Database } from "./db/database.js";
import type { Store } from "./db/store.js";
import type { KeyStore } from "./crypto/keystore.js";
import type { AsyncSigner } from "./crypto/signer.js";
import type { PgGateDeps } from "./proofspine/execution-pg.js";
import type { Clock } from "./util.js";
import type { Advisor } from "./advisor/types.js";
import type { Transport } from "./transports/types.js";
import type { Mailer } from "./mail/mailer.js";
import type { HttpMetrics } from "./http/metrics.js";

export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

/** Structured JSON logs on stdout. Never pass secrets, tokens or document bodies in `fields`. */
export function jsonLogger(stream: NodeJS.WritableStream = process.stdout, silent = false): Logger {
  const write = (level: string, message: string, fields?: Record<string, unknown>) => {
    if (silent) return;
    stream.write(`${JSON.stringify({ ts: new Date().toISOString(), level, message, ...fields })}\n`);
  };
  return {
    info: (m, f) => write("info", m, f),
    warn: (m, f) => write("warn", m, f),
    error: (m, f) => write("error", m, f),
  };
}

export interface AppContext {
  readonly config: AppConfig;
  /**
   * The SQLite database behind the store when — and only when — the store
   * is a test-only SqliteStore. In Postgres mode this is `null` and NO
   * SQLite file is created at startup (v23 Phase 8, F15, ADR 050: the
   * former migrated-SQLite "test-assertion surface" file was removed from
   * the runtime path; production mode creates no SQLite file). Tests that
   * asserted against that file were ported to `store` (the supported
   * surface) or to asserting the file's absence. Production code must NOT
   * read app.db: the store (app.store) is the system of record. New code
   * MUST use `store`. Do not add new `app.db` call sites.
   */
  readonly db: Database | null;
  /**
   * Async system-of-record store (v21 cutover, V18-OPS-001). Postgres by
   * default (see db/store.ts openStore — fail closed when Postgres is
   * unreachable or no URL is configured; there is no SQLite runtime
   * path any more). A SqliteStore exists only as the test-only store
   * implementation (db/store.ts), used by the test harness directly.
   * Domain `*Async` functions run on this store.
   */
  readonly store: Store;
  readonly keystore: KeyStore;
  /**
   * WP2: the signer for every RELEASE record (gate evaluations, receipts,
   * manifests, ledger/replay records, transparency-log tree heads).
   * Built once at startup (app.ts): the KeyServiceSigner when the key
   * service is selected — the SAME instance used for event signing — or
   * the file-keystore async adapter outside production. In production a
   * file-backed releaseSigner is refused at startup, and `keystore` is
   * opened verify-only, so no release record can be file-signed.
   */
  readonly releaseSigner: AsyncSigner;
  readonly clock: Clock;
  readonly log: Logger;
  readonly advisors: ReadonlyMap<string, Advisor>;
  readonly transport: Transport;
  /** Outbound mail (password reset). Absent in tests that do not inject one. */
  readonly mailer?: Mailer;
  /** In-memory HTTP metrics (V18-OPS-005). Absent when metrics are disabled. */
  readonly metrics?: HttpMetrics;
  /**
   * Postgres release-gate deps when the production gate is attached (see
   * db/pg-gate.ts attachPostgresGate). When set, the release gate — execute,
   * gate-preview, scheduled-job execution and the dispatch recheck — runs on
   * PostgreSQL (SERIALIZABLE, execution-pg.ts). When absent the gate is not
   * attached and protected actions return 503 (there is no SQLite gate any
   * more — v21 full cutover). The domain, auth, jobs, retention and Proof
   * Spine all run on Postgres through `store` (the *Async variants).
   */
  pgGate?: PgGateDeps;
  /** Ask the dispatcher to look at the outbox now instead of waiting for its next tick. */
  wakeDispatcher(): void;
}

export function nowIso(app: Pick<AppContext, "clock">): string {
  return app.clock.now().toISOString();
}
