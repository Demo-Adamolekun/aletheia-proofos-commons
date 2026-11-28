// SQLite access through Node's built-in node:sqlite module (synchronous API).
//
// Why synchronous matters for authorization: a protected execution reads the authorization state,
// evaluates the gate and writes its effects inside one `BEGIN IMMEDIATE` transaction with no
// `await` in between. Within a process nothing else can interleave; across processes SQLite's
// write lock serializes writers. `transaction()` refuses callbacks that return a Promise.

import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ServiceUnavailableError } from "../util.js";
import type { KeyStore } from "../crypto/keystore.js";

export type Row = Record<string, unknown>;
export type Param = SQLInputValue | boolean;

function normalize(params: readonly Param[]): SQLInputValue[] {
  return params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p));
}

export class Database {
  readonly raw: DatabaseSync;
  readonly path: string;
  private readonly cache = new Map<string, StatementSync>();
  private depth = 0;
  private closed = false;
  private matterEventSigner: KeyStore | null = null;

  /** Only the process holding the signing key can attest newly committed matter events.
   * Re-binding the same key (same activeKeyId — e.g. initializeDeploymentAsync
   * and openAppAsync sharing one test-only SqliteStore database) is a no-op;
   * binding a different key still throws, so a signer can never be silently swapped. */
  bindMatterEventSigner(store: KeyStore): void {
    if (this.matterEventSigner !== null) {
      let same = false;
      try {
        same = this.matterEventSigner.activeKeyId === store.activeKeyId;
      } catch {
        same = false;
      }
      if (same) return;
      throw new Error("matter event signer already bound");
    }
    this.matterEventSigner = store;
  }

  get signedEventKeyStore(): KeyStore | null {
    return this.matterEventSigner;
  }

  constructor(path: string, busyTimeoutMs = 5000) {
    this.path = path;
    this.raw = new DatabaseSync(path);
    this.raw.exec(`PRAGMA busy_timeout = ${Math.trunc(busyTimeoutMs)}`);
    this.raw.exec("PRAGMA journal_mode = WAL");
    this.raw.exec("PRAGMA foreign_keys = ON");
    this.raw.exec("PRAGMA synchronous = FULL");
  }

  private statement(sql: string): StatementSync {
    if (this.closed) throw new ServiceUnavailableError("DATABASE_UNAVAILABLE", "The database is not available.");
    let stmt = this.cache.get(sql);
    if (!stmt) {
      stmt = this.raw.prepare(sql);
      this.cache.set(sql, stmt);
    }
    return stmt;
  }

  get<T = Row>(sql: string, ...params: Param[]): T | undefined {
    return this.wrap(() => this.statement(sql).get(...normalize(params)) as T | undefined);
  }

  all<T = Row>(sql: string, ...params: Param[]): T[] {
    return this.wrap(() => this.statement(sql).all(...normalize(params)) as T[]);
  }

  run(sql: string, ...params: Param[]): { changes: number } {
    return this.wrap(() => {
      const result = this.statement(sql).run(...normalize(params));
      return { changes: Number(result.changes) };
    });
  }

  exec(sql: string): void {
    this.wrap(() => this.raw.exec(sql));
  }

  get inTransaction(): boolean {
    return this.depth > 0;
  }

  /**
   * Run `fn` inside a transaction. Nested calls join the outer transaction.
   * IMMEDIATE acquires SQLite's write lock at BEGIN, so the reads that feed an authorization
   * decision and the writes that act on it are serialized against every other writer.
   */
  transaction<T>(fn: () => T, mode: "IMMEDIATE" | "DEFERRED" = "IMMEDIATE"): T {
    if (this.depth > 0) {
      this.depth += 1;
      try {
        return this.ensureSync(fn());
      } finally {
        this.depth -= 1;
      }
    }
    this.exec(`BEGIN ${mode}`);
    this.depth = 1;
    try {
      const result = this.ensureSync(fn());
      this.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        this.raw.exec("ROLLBACK");
      } catch {
        // The connection may already be unusable; the original error is what matters.
      }
      throw error;
    } finally {
      this.depth = 0;
    }
  }

  private ensureSync<T>(value: T): T {
    if (value instanceof Promise) {
      throw new Error("transaction callbacks must be synchronous; an await inside a transaction would break isolation");
    }
    return value;
  }

  private wrap<T>(fn: () => T): T {
    if (this.closed) throw new ServiceUnavailableError("DATABASE_UNAVAILABLE", "The database is not available.");
    try {
      return fn();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/database is locked|SQLITE_BUSY|database is not open|disk I\/O error|unable to open/i.test(message)) {
        throw new ServiceUnavailableError("DATABASE_UNAVAILABLE", "The database is temporarily unavailable. No action was taken.");
      }
      throw error;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.cache.clear();
    this.raw.close();
  }

  get isClosed(): boolean {
    return this.closed;
  }
}

export interface MigrationResult {
  applied: string[];
  verified: string[];
}

/**
 * Apply SQL migrations in filename order. Each applied file's SHA-256 is recorded; if a file that
 * was already applied has changed on disk, startup fails rather than running against a schema
 * that no longer matches its source.
 */
export function migrate(db: Database, migrationsDir: string, nowIso: string): MigrationResult {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
  );
  const files = readdirSync(migrationsDir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
  const result: MigrationResult = { applied: [], verified: [] };
  for (const file of files) {
    const version = Number(file.slice(0, 3));
    const sql = readFileSync(join(migrationsDir, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const existing = db.get<{ checksum: string }>("SELECT checksum FROM schema_migrations WHERE version = ?", version);
    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(`Migration ${file} has changed since it was applied (checksum mismatch). Refusing to start.`);
      }
      result.verified.push(file);
      continue;
    }
    db.transaction(() => {
      db.exec(sql);
      db.run("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)", version, file, checksum, nowIso);
    });
    result.applied.push(file);
  }
  return result;
}
