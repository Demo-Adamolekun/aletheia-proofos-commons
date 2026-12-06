// PostgreSQL adapter (V18-OPS-001).
//
// What this is: an async adapter over the `pg` driver (dependency `pg`
// 8.16.3 — NOT in package.json; the build stream owns package.json, so the
// adapter loads `pg` through a dynamic import and this file compiles against
// the minimal declarations in pg-types.d.ts), a migration runner for
// migrations/pg/*.sql, separate database roles (migrations/pg/roles.sql),
// and a SERIALIZABLE transaction helper with retry on serialization failure
// (SQLSTATE 40001) for the release gate.
//
// What this is NOT: a drop-in replacement for src/server/db/database.ts.
// The SQLite Database is synchronous by design — the release gate reads
// authorization state, evaluates, and writes inside one BEGIN IMMEDIATE
// transaction with no await in between. PostgreSQL is async, so a full
// cutover of the gate path requires an async refactor of execution.ts and
// its callers. That refactor IS done for the gate path in v20, in
// src/server/proofspine/execution-pg.ts (+ snapshot-pg.ts, records-pg.ts,
// events-pg.ts, dispatcher-pg.ts): the production gate runs on this adapter
// via runGateTransaction (SERIALIZABLE, retry on 40001/40P01/23505),
// building its inputs from stored Postgres records inside the same
// transaction as the protected effect. The gate is WIRED into the HTTP
// routes in v20 (routes.ts calls executeProtectedActionAsync with
// ctx.app.pgGate when attachPostgresGate in db/pg-gate.ts has attached it;
// the dispatch recheck and scheduled jobs are wired the same way). The
// rest of the application (users, policies, matters CRUD, HTTP reads)
// still runs on SQLite in v20; a Postgres-gated action must exist in
// Postgres too until the domain writes are dual-written (see
// evidence/v20/gate-wiring.log). The adapter proves the Postgres side
// instead: migrations apply, roles exist, and the exact SERIALIZABLE
// pattern the gate uses runs against real PostgreSQL in
// tests/integration/postgres-adapter.test.ts, tests/integration/postgres-gate.test.ts
// and tests/integration/postgres-http-gate.test.ts.
//
// Placeholders are Postgres-style ($1, $2); SQLite "?" placeholders are not
// translated. Callers of this adapter write Postgres SQL.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDatabaseUnavailableError, ServiceUnavailableError } from "../util.js";

export type PgIsolation = "SERIALIZABLE" | "REPEATABLE READ" | "READ COMMITTED";

/** A client bound to one Postgres transaction (pool client or equivalent). */
export interface PgTxClient {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}

export interface PostgresOptions {
  connectionString: string;
  /** Max pool connections. Default 5. */
  max?: number;
  connectionTimeoutMs?: number;
}

interface PgPoolLike {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
  connect(): Promise<{
    query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
    release(): void;
  }>;
  end(): Promise<void>;
}

async function loadPg(): Promise<{ Pool: new (config: Record<string, unknown>) => PgPoolLike }> {
  // Dynamic import: `pg` is an optional runtime dependency for the Postgres
  // deployment flavour. The SQLite path never loads it.
  const mod = (await import("pg")) as unknown as { Pool: new (config: Record<string, unknown>) => PgPoolLike };
  if (!mod.Pool) throw new Error("The 'pg' package is installed but does not export Pool. Install pg@8.16.3.");
  return mod;
}

/**
 * Map a database-unavailable failure (connection lost, lock/statement
 * timeout, closed pool) to DATABASE_UNAVAILABLE, the same code the store
 * layer and the SQLite Database class produce. Any other error — including
 * AppErrors the gate callback throws for validation — passes through.
 */
function asUnavailable(error: unknown): unknown {
  if (error instanceof ServiceUnavailableError) return error;
  if (isDatabaseUnavailableError(error)) {
    return new ServiceUnavailableError("DATABASE_UNAVAILABLE", "The database is temporarily unavailable. No action was taken.");
  }
  return error;
}

export class PostgresDatabase {
  private pool: PgPoolLike | null = null;
  private readonly options: PostgresOptions;

  constructor(options: PostgresOptions) {
    this.options = options;
  }

  async connect(): Promise<void> {
    if (this.pool) return;
    const { Pool } = await loadPg();
    this.pool = new Pool({
      connectionString: this.options.connectionString,
      max: this.options.max ?? 5,
      connectionTimeoutMillis: this.options.connectionTimeoutMs ?? 5000,
    });
    await this.pool.query("SELECT 1 AS ok");
  }

  async close(): Promise<void> {
    await this.pool?.end();
    this.pool = null;
  }

  private requirePool(): PgPoolLike {
    if (!this.pool) throw new Error("PostgresDatabase is not connected. Call connect() first.");
    return this.pool;
  }

  async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
    try {
      const result = await this.requirePool().query<T>(text, params);
      return result.rows;
    } catch (error) {
      throw asUnavailable(error);
    }
  }

  async get<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | undefined> {
    const rows = await this.query<T>(text, params);
    return rows[0];
  }

  async all<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
    return this.query<T>(text, params);
  }

  async run(text: string, params: unknown[] = []): Promise<{ changes: number }> {
    const result = await this.requirePool().query(text, params);
    return { changes: result.rowCount ?? 0 };
  }

  async exec(text: string): Promise<void> {
    await this.requirePool().query(text);
  }

  /**
   * Run `fn` inside one transaction at the given isolation level.
   * On serialization failure (40001), deadlock (40P01), or a unique
   * violation (23505) the whole transaction is retried, up to `retries`
   * times, with a small backoff — the standard pattern for SERIALIZABLE.
   * 23505 is retried because the append-only event chain assigns its next
   * sequence from MAX(seq) inside the transaction: two concurrent gate
   * transactions can legitimately compute the same next sequence, and the
   * loser must re-run (re-reading the new head) rather than fail. Genuine
   * duplicates fail identically after the retries are exhausted, so
   * retrying 23505 cannot turn a real conflict into a silent success.
   * The callback receives a client bound to the transaction; it must not
   * retain the client afterwards.
   */
  async transaction<T>(
    fn: (client: { query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }> }) => Promise<T>,
    options: { isolation?: PgIsolation; retries?: number } = {},
  ): Promise<T> {
    try {
      return await this.runTransaction(fn, options);
    } catch (error) {
      throw asUnavailable(error);
    }
  }

  private async runTransaction<T>(
    fn: (client: { query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }> }) => Promise<T>,
    options: { isolation?: PgIsolation; retries?: number } = {},
  ): Promise<T> {
    const isolation = options.isolation ?? "SERIALIZABLE";
    const retries = options.retries ?? 8;
    const pool = this.requirePool();
    let attempt = 0;
    for (;;) {
      attempt += 1;
      const client = await pool.connect();
      try {
        await client.query(`BEGIN TRANSACTION ISOLATION LEVEL ${isolation}`);
        try {
          const result = await fn(client);
          await client.query("COMMIT");
          return result;
        } catch (error) {
          try {
            await client.query("ROLLBACK");
          } catch {
            // The connection may already be unusable; the original error matters.
          }
          throw error;
        }
      } catch (error) {
        const code = (error as { code?: string }).code;
        if ((code === "40001" || code === "40P01" || code === "23505") && attempt <= retries) {
          // Jittered backoff: without the random term, concurrent losers
          // retry in lockstep (25ms, 50ms, 75ms) and collide again on the
          // same contended row — under 10-way concurrent writes the
          // deterministic retries were exhausted and the request 500'd
          // (load test, 2026-11-24: identical content-dedup inserts).
          await new Promise((ok) => setTimeout(ok, 25 * attempt + Math.floor(Math.random() * 50)));
          continue;
        }
        throw error;
      } finally {
        client.release();
      }
    }
  }

  /**
   * The release-gate pattern: SERIALIZABLE, re-read authorization state
   * inside the transaction, decide, write, commit — retrying on 40001.
   * `fn` must do ALL of its reads and writes through the client it is given;
   * anything read before the transaction is stale by construction.
   *
   * Retry budget (15): a 10-way concurrent execute is the required shape
   * (exactly 1 PERMIT / 9 DENY, no racer may error). Each loser's DENY
   * commits a signed evaluation plus chain events, and each such commit
   * can invalidate the snapshots of the losers still running — so the tail
   * losers can need close to one attempt per contender. With the old
   * budget of 5 retries, the 10,000-op Postgres invariant run measured
   * 15 serialization errors in 234 races (9 races, ~4%, returned 1
   * PERMIT / 8 DENY plus an error instead of 1 / 9). The budget is a
   * liveness parameter, not a correctness one: a transaction that finally
   * succeeds re-reads state and decides on fresh data, and one that
   * exhausts the budget still fails loudly with 40001 rather than
   * deciding on stale reads. Re-verified by scripts/pg-gate-invariant.mjs.
   */
  async runGateTransaction<T>(
    fn: (client: { query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }> }) => Promise<T>,
  ): Promise<T> {
    return this.transaction(fn, { isolation: "SERIALIZABLE", retries: 15 });
  }
}

export interface PgMigrationResult {
  applied: string[];
  verified: string[];
}

/**
 * Apply migrations/pg/*.sql in filename order. Mirrors migrate() for SQLite:
 * each applied file's SHA-256 is recorded in schema_migrations and a changed
 * file refuses to start. Roles (roles.sql) are NOT applied here — they
 * must be applied by a superuser first (see migrations/pg/roles.sql).
 */
export async function migratePostgres(db: PostgresDatabase, migrationsDir: string, nowIso: string): Promise<PgMigrationResult> {
  await db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
  );
  const files = readdirSync(migrationsDir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
  const result: PgMigrationResult = { applied: [], verified: [] };
  for (const file of files) {
    const version = Number(file.slice(0, 3));
    const sql = readFileSync(join(migrationsDir, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const existing = await db.get<{ checksum: string }>("SELECT checksum FROM schema_migrations WHERE version = $1", [version]);
    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(`Postgres migration ${file} has changed since it was applied (checksum mismatch). Refusing to start.`);
      }
      result.verified.push(file);
      continue;
    }
    await db.transaction(async (client) => {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES ($1, $2, $3, $4)", [version, file, checksum, nowIso]);
    });
    result.applied.push(file);
  }
  return result;
}

export interface PgSchemaCurrency {
  appliedVersions: number[];
  missing: { version: number; file: string }[];
}

/**
 * Compare the migrations shipped in `migrationsDir` against the versions
 * recorded in the target database's schema_migrations table, WITHOUT
 * applying anything. This is the check the ALETHEIA_PG_AUTO_MIGRATE=0
 * startup path owes: migrations are then applied separately, as the
 * migrator role, and "schema_migrations is non-empty" is not evidence the
 * schema is current. A database one migration behind starts cleanly and
 * then fails per-request on the first query that touches the missing
 * table — the RFC-077 outage this check exists to prevent: with
 * 028_action_proposals unapplied, GET /api/matters/:id 500s inside
 * matterDetail (listActionProposals) while GET /api/matters, which never
 * touches the table, keeps working, so health and list views look fine
 * while every matter detail is broken. Failing closed at startup, naming
 * the missing files, turns that silent breakage into a diagnosable
 * refusal with the remedy in the message.
 */
export async function postgresSchemaCurrency(db: PostgresDatabase, migrationsDir: string): Promise<PgSchemaCurrency> {
  const files = readdirSync(migrationsDir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
  let applied = new Set<number>();
  try {
    const rows = await db.all<{ version: number }>("SELECT version FROM schema_migrations");
    applied = new Set(rows.map((r) => Number(r.version)));
  } catch {
    // No schema_migrations table (or no read access to it): nothing can be
    // proven applied, so every shipped migration reports as missing.
    applied = new Set();
  }
  const missing = files.map((file) => ({ version: Number(file.slice(0, 3)), file })).filter((m) => !applied.has(m.version));
  return { appliedVersions: [...applied].sort((a, b) => a - b), missing };
}

/** Prove the server answers and report its version and current role. */
export async function checkPostgres(db: PostgresDatabase): Promise<{ version: string; user: string; database: string }> {
  const row = await db.get<{ version: string; current_user: string; current_database: string }>(
    "SELECT version() AS version, current_user, current_database() AS current_database",
  );
  if (!row) throw new Error("PostgreSQL did not answer SELECT version().");
  return { version: row.version, user: row.current_user, database: row.current_database };
}
