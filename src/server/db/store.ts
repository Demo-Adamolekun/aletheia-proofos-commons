// Async database store (v21 Postgres cutover, V18-OPS-001 / V18-ID-006).
//
// The v20 tree had two database APIs that could not meet in the middle:
//   * `Database` (db/database.ts) — synchronous, SQLite-only, used by every
//     domain and proofspine module through `app.db`;
//   * `PostgresDatabase` (db/postgres.ts) — async, Postgres-only, used by the
//     release gate through `ctx.app.pgGate`.
//
// This module is the bridge that makes Postgres the system of record for the
// domain without rewriting every call site twice:
//
//   Store — one async interface (`get` / `all` / `run` / `exec` /
//     `transaction`) with two implementations:
//       PostgresStore — the DEFAULT. Backed by `PostgresDatabase` (pg Pool).
//         SQL is written with SQLite-style `?` placeholders and translated
//         to Postgres `$1, $2, ...` (see translateSqlForPostgres), booleans
//         become 0/1 (the PG schema keeps INTEGER 0/1 flags, like SQLite),
//         `INSERT OR IGNORE` becomes `INSERT ... ON CONFLICT DO NOTHING`,
//         and `ORDER BY ... rowid` becomes `ORDER BY ... id` (Postgres has
//         no rowid; ties are broken by the primary key, as the PG 001
//         migration header prescribes). Transactions are SERIALIZABLE with
//         retry on 40001 / 40P01 / 23505, exactly the gate pattern.
//       SqliteStore — TEST-ONLY. Wraps the synchronous `Database` behind
//         the async `Store` interface so the test suite (and only the test
//         suite) can run domain code without Postgres. It is never built
//         by a production path: `openStore()` below has no SQLite fallback
//         (v21 full cutover), and the server/CLI/init entry points require
//         a Postgres URL. Tests construct it directly
//         (`new SqliteStore(db)`) and pass it in as a store override.
//
// `openStore()` resolves the Postgres URL in this order and FAILS CLOSED:
//   1. `config.postgresUrl` (ALETHEIA_POSTGRES_URL),
//   2. `DATABASE_URL`,
//   3. `PGDATABASE` / `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD`.
// If no URL resolves, or Postgres does not answer, it throws. There is no
// SQLite fallback here any more (v21 full cutover): the former
// ALETHEIA_DB_FALLBACK_SQLITE=1 escape hatch was deleted. Tests that need
// SQLite construct a SqliteStore directly and pass it in as a store
// override (see app.ts openAppAsync / tests/helpers/harness.ts).
//
// `appendEventStore()` is the async mirror of `appendEvent` in
// src/server/events.ts (which takes the sync `Database` and cannot be used
// from an async store). Same hash-chain math, same detached Ed25519
// attestation, same "must run inside a transaction" rule — the only
// difference is that reads/writes go through the async store/tx. It is
// defined here (not in events.ts) because events.ts is outside this
// slice's files and because the store is what owns the tx client.
//
// Row locking: `Store.transaction` takes `{ lock }` — a list of
// `SELECT ... FOR UPDATE` statements run first inside the transaction, the
// same explicit-lock pattern the PG gate uses for the action row
// (execution-pg.ts). SERIALIZABLE alone does not lock rows; callers that
// read-then-write a single row (e.g. optimistic-concurrency updates) pass
// their lock reads here so a concurrent writer serializes instead of
// silently overwriting.

import { canonicalize } from "../../../core/canonical.js";
import { computeEventHash, resolveAsyncEventSigner, SYSTEM_SCOPE, type Actor, type AsyncSigner, type ChainEvent, type EventAttestation } from "../events.js";
import { sha256Hex } from "../crypto/hash.js";
import { signPayload, signPayloadAsync, type Envelope } from "../crypto/signing.js";
import type { KeyStore } from "../crypto/keystore.js";
import { isDatabaseUnavailableError, ServiceUnavailableError } from "../util.js";
import { Database, type Param, type Row } from "./database.js";
import { PostgresDatabase, type PgIsolation } from "./postgres.js";
import type { AppConfig } from "../config.js";
import { newId } from "../util.js";

export type { Row };

/** A store bound to one transaction. `transaction()` on a tx joins it. */
export interface TxStore {
  readonly kind: "postgres" | "sqlite";
  readonly inTransaction: true;
  get<T = Row>(sql: string, ...params: Param[]): Promise<T | undefined>;
  all<T = Row>(sql: string, ...params: Param[]): Promise<T[]>;
  run(sql: string, ...params: Param[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: TxStore) => Promise<T>): Promise<T>;
}

/** The async store interface every domain module uses in v21. */
export interface Store extends Omit<TxStore, "inTransaction" | "transaction"> {
  readonly inTransaction: boolean;
  transaction<T>(
    fn: (tx: TxStore) => Promise<T>,
    options?: { isolation?: PgIsolation; retries?: number; lock?: { sql: string; params?: Param[] }[] },
  ): Promise<T>;
  /** SERIALIZABLE with the gate retry budget (15); see postgres.ts runGateTransaction. */
  runGateTransaction<T>(fn: (tx: TxStore) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  get isClosed(): boolean;
  /** The matter/system event signer, if bound (openAppAsync binds one). */
  readonly eventKeys: KeyStore | null;
  bindMatterEventSigner(store: KeyStore): void;
}

/**
 * Translate SQLite-flavoured SQL to Postgres. `?` placeholders become
 * `$1..$n` (skipping `?` inside single-quoted literals and double-quoted
 * identifiers), `INSERT OR IGNORE` becomes `INSERT ... ON CONFLICT DO
 * NOTHING`, and `rowid` in ORDER BY becomes the primary-key column `id`.
 * Anything else is passed through unchanged; callers must not write
 * SQLite-only functions (strftime, datetime(), last_insert_rowid()).
 */
export function translateSqlForPostgres(sql: string): string {
  let out = "";
  let param = 0;
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'") {
      // Single-quoted literal; '' is an escaped quote.
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") { j += 2; continue; }
          break;
        }
        j += 1;
      }
      out += sql.slice(i, Math.min(j + 1, sql.length));
      i = Math.min(j + 1, sql.length);
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < sql.length && sql[j] !== '"') j += 1;
      out += sql.slice(i, Math.min(j + 1, sql.length));
      i = Math.min(j + 1, sql.length);
      continue;
    }
    if (ch === "?") {
      param += 1;
      out += `$${param}`;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  out = out.replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, "INSERT INTO");
  // ON CONFLICT DO NOTHING must follow the VALUES list, i.e. the end of the
  // statement (INSERT OR IGNORE is only ever used for whole-row inserts here).
  if (/INSERT\s+OR\s+IGNORE\s+INTO/i.test(sql)) {
    out = out.replace(/;?\s*$/, " ON CONFLICT DO NOTHING");
  }
  out = out.replace(/\b([A-Za-z_][\w]*\.)?rowid\b/g, (_m, prefix?: string) => `${prefix ?? ""}id`);
  return out;
}

function normalizeParams(params: readonly Param[]): unknown[] {
  return params.map((p) => {
    if (typeof p === "boolean") return p ? 1 : 0;
    if (p === undefined) throw new Error("undefined query parameter: Postgres and SQLite both refuse undefined; pass null instead");
    return p;
  });
}

/** pg returns COUNT(*) (int8) as a string; the domain reads it as `{ n: number }`. */
function normalizeRow<T>(row: T): T {
  if (row === null || typeof row !== "object") return row;
  const rec = row as Record<string, unknown>;
  for (const key of ["n", "count", "cnt"]) {
    const v = rec[key];
    if (typeof v === "string" && /^-?\d+$/.test(v)) rec[key] = Number(v);
  }
  return row;
}

function isUnavailable(error: unknown): boolean {
  // Shared with the Postgres adapter (PostgresDatabase maps the same
  // conditions); a closed database is unavailable, matching the SQLite
  // Database class, which throws DATABASE_UNAVAILABLE when closed.
  return isDatabaseUnavailableError(error);
}

function wrapUnavailable<T>(fn: () => Promise<T>): Promise<T> {
  return fn().catch((error: unknown) => {
    if (isUnavailable(error)) {
      throw new ServiceUnavailableError("DATABASE_UNAVAILABLE", "The database is temporarily unavailable. No action was taken.");
    }
    throw error;
  });
}

class PgTxStore implements TxStore {
  readonly kind = "postgres" as const;
  readonly inTransaction = true as const;
  constructor(
    private readonly client: { query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }> },
  ) {}

  async get<T = Row>(sql: string, ...params: Param[]): Promise<T | undefined> {
    const rows = await this.all<T>(sql, ...params);
    return rows[0];
  }

  async all<T = Row>(sql: string, ...params: Param[]): Promise<T[]> {
    const result = await this.client.query<T>(translateSqlForPostgres(sql), normalizeParams(params));
    return result.rows.map(normalizeRow);
  }

  async run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
    const result = await this.client.query(translateSqlForPostgres(sql), normalizeParams(params));
    return { changes: result.rowCount ?? 0 };
  }

  async exec(sql: string): Promise<void> {
    await this.client.query(translateSqlForPostgres(sql));
  }

  async transaction<T>(fn: (tx: TxStore) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

export class PostgresStore implements Store {
  readonly kind = "postgres" as const;
  private readonly pg: PostgresDatabase;
  private signer: KeyStore | null = null;
  private closed = false;

  constructor(connectionString: string, max = 10) {
    this.pg = new PostgresDatabase({ connectionString, max });
  }

  /** The underlying adapter (gate code that needs raw `pg` access). */
  get adapter(): PostgresDatabase {
    return this.pg;
  }

  async connect(): Promise<void> {
    await wrapUnavailable(() => this.pg.connect());
  }

  get inTransaction(): boolean {
    return false;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get eventKeys(): KeyStore | null {
    return this.signer;
  }

  bindMatterEventSigner(store: KeyStore): void {
    if (this.signer !== null) throw new Error("matter event signer already bound");
    this.signer = store;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.pg.close();
  }

  async get<T = Row>(sql: string, ...params: Param[]): Promise<T | undefined> {
    const rows = await this.all<T>(sql, ...params);
    return rows[0];
  }

  async all<T = Row>(sql: string, ...params: Param[]): Promise<T[]> {
    return wrapUnavailable(async () => {
      const rows = await this.pg.query<T>(translateSqlForPostgres(sql), normalizeParams(params));
      return rows.map(normalizeRow);
    });
  }

  async run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
    return wrapUnavailable(() => this.pg.run(translateSqlForPostgres(sql), normalizeParams(params)));
  }

  async exec(sql: string): Promise<void> {
    return wrapUnavailable(() => this.pg.exec(translateSqlForPostgres(sql)));
  }

  async transaction<T>(
    fn: (tx: TxStore) => Promise<T>,
    options: { isolation?: PgIsolation; retries?: number; lock?: { sql: string; params?: Param[] }[] } = {},
  ): Promise<T> {
    return wrapUnavailable(() =>
      this.pg.transaction(async (client) => {
        const tx = new PgTxStore(client);
        for (const lock of options.lock ?? []) {
          await tx.get(lock.sql, ...(lock.params ?? []));
        }
        return fn(tx);
      }, { isolation: options.isolation ?? "SERIALIZABLE", retries: options.retries ?? 8 }),
    );
  }

  async runGateTransaction<T>(fn: (tx: TxStore) => Promise<T>): Promise<T> {
    return wrapUnavailable(() =>
      this.pg.runGateTransaction(async (client) => fn(new PgTxStore(client))),
    );
  }
}

class SqliteTxStore implements TxStore {
  readonly kind = "sqlite" as const;
  readonly inTransaction = true as const;
  constructor(private readonly db: Database) {}

  async get<T = Row>(sql: string, ...params: Param[]): Promise<T | undefined> {
    return this.db.get<T>(sql, ...params);
  }

  async all<T = Row>(sql: string, ...params: Param[]): Promise<T[]> {
    return this.db.all<T>(sql, ...params);
  }

  async run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
    return this.db.run(sql, ...params);
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async transaction<T>(fn: (tx: TxStore) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

/**
 * TEST-ONLY store. Wraps the synchronous SQLite `Database` behind
 * the async `Store` interface so code written against the store runs
 * unchanged on SQLite in tests. Transactions are explicit BEGIN IMMEDIATE / COMMIT
 * (not `Database.transaction`, which refuses async callbacks) so an `await`
 * inside the callback keeps the write lock for the whole decision — the
 * same isolation argument the sync path makes, with the await made
 * explicit. Never built by a production path: `openStore` has no SQLite
 * fallback (v21 full cutover); tests construct this directly and pass it
 * in as a store override.
 */
export class SqliteStore implements Store {
  readonly kind = "sqlite" as const;
  private depth = 0;

  constructor(private readonly db: Database) {}

  /** The wrapped synchronous database (legacy sync callers). */
  get database(): Database {
    return this.db;
  }

  get inTransaction(): boolean {
    return this.depth > 0;
  }

  get isClosed(): boolean {
    return this.db.isClosed;
  }

  get eventKeys(): KeyStore | null {
    return this.db.signedEventKeyStore;
  }

  bindMatterEventSigner(store: KeyStore): void {
    this.db.bindMatterEventSigner(store);
  }

  async close(): Promise<void> {
    this.db.close();
  }

  async get<T = Row>(sql: string, ...params: Param[]): Promise<T | undefined> {
    return this.db.get<T>(sql, ...params);
  }

  async all<T = Row>(sql: string, ...params: Param[]): Promise<T[]> {
    return this.db.all<T>(sql, ...params);
  }

  async run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
    return this.db.run(sql, ...params);
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async transaction<T>(fn: (tx: TxStore) => Promise<T>): Promise<T> {
    if (this.depth > 0) {
      this.depth += 1;
      try {
        return await fn(new SqliteTxStore(this.db));
      } finally {
        this.depth -= 1;
      }
    }
    this.db.exec("BEGIN IMMEDIATE");
    this.depth = 1;
    try {
      const result = await fn(new SqliteTxStore(this.db));
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // The connection may already be unusable; the original error matters.
      }
      throw error;
    } finally {
      this.depth = 0;
    }
  }

  async runGateTransaction<T>(fn: (tx: TxStore) => Promise<T>): Promise<T> {
    // No SERIALIZABLE on SQLite; BEGIN IMMEDIATE is the equivalent
    // single-writer critical section. No retry: a SQLite write conflict
    // surfaces as SQLITE_BUSY -> DATABASE_UNAVAILABLE, never a silent retry.
    return this.transaction(fn);
  }
}

/** Resolve the Postgres URL: config first, then DATABASE_URL, then PG* env. */
export function resolvePostgresUrl(config: Pick<AppConfig, "postgresUrl">, env: NodeJS.ProcessEnv = process.env): string | null {
  if (config.postgresUrl) return config.postgresUrl;
  const direct = env["DATABASE_URL"];
  if (direct) return direct;
  const db = env["PGDATABASE"];
  const user = env["PGUSER"];
  const password = env["PGPASSWORD"];
  if (db && user) {
    const host = env["PGHOST"] ?? "127.0.0.1";
    const port = env["PGPORT"] ?? "5432";
    const auth = password ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}@` : `${encodeURIComponent(user)}@`;
    return `postgres://${auth}${host}:${port}/${encodeURIComponent(db)}`;
  }
  return null;
}

export interface OpenStoreResult {
  store: Store;
  kind: "postgres" | "sqlite";
  /** Always false since the v21 full cutover (no SQLite fallback); kept so existing callers keep compiling. */
  fallback: boolean;
}

/**
 * Open the system-of-record store. Postgres only; fail closed when
 * no URL resolves or Postgres does not answer. There is no SQLite
 * fallback: a missing URL in production is a startup error, not a
 * silent downgrade to a single-host file. Tests that need SQLite
 * construct a SqliteStore directly (test-only) and pass it in as a
 * store override instead of calling this.
 */
export async function openStore(
  config: Pick<AppConfig, "postgresUrl" | "dbPath" | "dbBusyTimeoutMs">,
  opts: { env?: NodeJS.ProcessEnv } = {},
): Promise<OpenStoreResult> {
  const env = opts.env ?? process.env;
  const url = resolvePostgresUrl(config, env);
  if (!url) {
    throw new Error(
      "No Postgres connection string: set ALETHEIA_POSTGRES_URL (or DATABASE_URL / PG* env). " +
        "Refusing to start without Postgres; there is no SQLite runtime path any more.",
    );
  }
  const store = new PostgresStore(url);
  try {
    await store.connect();
  } catch (error) {
    await store.close().catch(() => undefined);
    throw new Error(`PostgreSQL is unreachable at the configured URL (${(error as Error).message}). Refusing to start; the SQLite fallback is not used when a Postgres URL is configured.`);
  }
  return { store, kind: "postgres", fallback: false };
}

// ---------------------------------------------------------------------------------------------
// Async event append (mirror of appendEvent in src/server/events.ts).
// ---------------------------------------------------------------------------------------------

/**
 * Append a hash-chained event through an async store. Must run inside a
 * transaction (`store.inTransaction` / a tx) so the head read and the
 * insert are atomic. `eventKeys` is the matter/system event signer (from
 * `store.eventKeys`); without it, matter/system events fail closed — unless
 * an async signer is available: `opts.asyncSigner`, or the key service
 * resolved from the environment (KEY_SERVICE_URL), signs with
 * signPayloadAsync instead, so domain Async functions can use the key
 * service instead of in-transaction sync signPayload. The async sign runs
 * inside the caller's transaction (same as appendEventAsync's in-transaction
 * branch); a signing failure commits nothing.
 */
export async function appendEventStore(
  db: Store | TxStore,
  eventKeys: KeyStore | null,
  input: { scope: string; type: string; actor: Actor; payload: Record<string, unknown>; subjectHash?: string | null; occurredAt: string },
  opts: { asyncSigner?: AsyncSigner | null; env?: NodeJS.ProcessEnv } = {},
): Promise<ChainEvent> {
  if (!db.inTransaction) throw new Error("appendEventStore must run inside a transaction");
  const head = await db.get<{ seq: number; event_hash: string }>(
    "SELECT seq, event_hash FROM events WHERE scope = ? ORDER BY seq DESC LIMIT 1",
    input.scope,
  );
  const payloadJson = canonicalize(input.payload);
  const base = {
    scope: input.scope,
    seq: head ? Number(head.seq) + 1 : 1,
    eventId: newId("evt"),
    type: input.type,
    occurredAt: input.occurredAt,
    actor: input.actor,
    payloadHash: sha256Hex(payloadJson),
    subjectHash: input.subjectHash ?? null,
    prevHash: head ? head.event_hash : null,
  };
  const event: ChainEvent = { ...base, payload: input.payload, eventHash: computeEventHash(base) };
  let attestation: Envelope<EventAttestation> | null = null;
  if (event.scope.startsWith("matter:") || event.scope === SYSTEM_SCOPE) {
    const payload = {
      schema: event.scope === SYSTEM_SCOPE ? "aletheia.system-event-attestation/v1" : "aletheia.matter-event-attestation/v1",
      scope: event.scope,
      seq: event.seq,
      eventId: event.eventId,
      eventHash: event.eventHash,
    } as EventAttestation;
    if (eventKeys) {
      attestation = signPayload(eventKeys, payload, event.occurredAt);
    } else {
      // No file signer bound (openAppAsync with KEY_SERVICE_URL binds none):
      // use the key service when one is configured, else fail closed.
      const asyncSigner = opts.asyncSigner ?? (await resolveAsyncEventSigner(opts.env));
      if (!asyncSigner) throw new ServiceUnavailableError("EVENT_SIGNING_UNAVAILABLE", "Event signing is unavailable. No action was taken.");
      attestation = await signPayloadAsync(asyncSigner, payload, event.occurredAt);
    }
  }
  // F13: stamp the audit tenant column for matter-scoped events (best
  // effort: a pre-015 database has no events.tenant_id column).
  let eventTenantId: string | null = null;
  if (event.scope.startsWith("matter:")) {
    try {
      const t = await db.get<{ tenant_id?: string }>("SELECT tenant_id FROM matters WHERE id = ?", event.scope.slice("matter:".length));
      eventTenantId = t?.tenant_id ?? null;
    } catch {
      eventTenantId = null;
    }
  }
  await db.run(
    `INSERT INTO events (scope, seq, event_id, event_type, occurred_at, actor_json, payload_json, payload_hash, subject_hash, prev_hash, event_hash, tenant_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    event.scope,
    event.seq,
    event.eventId,
    event.type,
    event.occurredAt,
    canonicalize(event.actor),
    payloadJson,
    event.payloadHash,
    event.subjectHash,
    event.prevHash,
    event.eventHash,
    eventTenantId,
  );
  if (attestation) {
    await db.run(
      "INSERT INTO event_attestations (scope, seq, event_hash, envelope_json) VALUES (?, ?, ?, ?)",
      event.scope,
      event.seq,
      event.eventHash,
      canonicalize(attestation),
    );
  }
  return event;
}
