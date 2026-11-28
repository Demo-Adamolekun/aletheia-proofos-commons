// Unit tests for the v21 Postgres store layer that need no live Postgres:
// SQL translation, URL resolution, and the fail-closed openStore rules.
// The live-Postgres behaviour is covered by tests/integration/postgres-store.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { translateSqlForPostgres, resolvePostgresUrl, openStore, SqliteStore, appendEventStore } from "../../src/server/db/store.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";

test("translateSqlForPostgres: ? placeholders, literals, INSERT OR IGNORE, rowid", () => {
  assert.equal(translateSqlForPostgres("SELECT * FROM matters WHERE id = ? AND status = ?"), "SELECT * FROM matters WHERE id = $1 AND status = $2");
  // A ? inside a string literal is not a placeholder.
  assert.equal(
    translateSqlForPostgres("SELECT * FROM matters WHERE title = 'what?' AND id = ?"),
    "SELECT * FROM matters WHERE title = 'what?' AND id = $1",
  );
  // A ? inside a double-quoted identifier is not a placeholder.
  assert.equal(translateSqlForPostgres('SELECT "a?" FROM t WHERE id = ?'), 'SELECT "a?" FROM t WHERE id = $1');
  assert.equal(
    translateSqlForPostgres("INSERT OR IGNORE INTO contents (sha256, body, created_at) VALUES (?, ?, ?)"),
    "INSERT INTO contents (sha256, body, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
  );
  assert.equal(
    translateSqlForPostgres("SELECT * FROM matters m ORDER BY m.created_at DESC, m.rowid DESC"),
    "SELECT * FROM matters m ORDER BY m.created_at DESC, m.id DESC",
  );
  assert.equal(
    translateSqlForPostgres("SELECT * FROM approvals WHERE action_id = ? ORDER BY created_at, rowid"),
    "SELECT * FROM approvals WHERE action_id = $1 ORDER BY created_at, id",
  );
  // No placeholders, no dialect markers: unchanged.
  assert.equal(translateSqlForPostgres("SELECT COUNT(*) AS n FROM users"), "SELECT COUNT(*) AS n FROM users");
});

test("resolvePostgresUrl: config first, then DATABASE_URL, then PG* env", () => {
  assert.equal(resolvePostgresUrl({ postgresUrl: "postgres://cfg/db" }, {}), "postgres://cfg/db");
  assert.equal(resolvePostgresUrl({ postgresUrl: null }, { DATABASE_URL: "postgres://env/db" }), "postgres://env/db");
  assert.equal(
    resolvePostgresUrl({ postgresUrl: null }, { PGDATABASE: "aletheia", PGUSER: "app", PGPASSWORD: "pw", PGHOST: "db.internal", PGPORT: "5433" }),
    "postgres://app:pw@db.internal:5433/aletheia",
  );
  assert.equal(resolvePostgresUrl({ postgresUrl: null }, {}), null);
});

test("openStore fails closed with no URL and no explicit fallback", async () => {
  await assert.rejects(
    openStore({ postgresUrl: null, dbPath: join(tmpdir(), "nope.db"), dbBusyTimeoutMs: 1000 }, { env: {} }),
    /No Postgres connection string/,
  );
});

test("openStore fails closed when Postgres is unreachable (no silent SQLite fallback)", async () => {
  await assert.rejects(
    openStore(
      { postgresUrl: "postgres://aletheia_app:x@127.0.0.1:59999/aletheia_test", dbPath: join(tmpdir(), "nope.db"), dbBusyTimeoutMs: 1000 },
      { env: {} },
    ),
    /PostgreSQL is unreachable/,
  );
});

test("openStore rejects even with explicit ALETHEIA_DB_FALLBACK_SQLITE=1 (fallback deleted in the v21 full cutover)", async () => {
  await assert.rejects(
    openStore(
      { postgresUrl: null, dbPath: join(tmpdir(), "nope.db"), dbBusyTimeoutMs: 1000 },
      { env: { ALETHEIA_DB_FALLBACK_SQLITE: "1" } },
    ),
    /No Postgres connection string/,
  );
});

test("SqliteStore: transactions commit, roll back, and nest; appendEventStore chains", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-sqlite-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new Database(join(dir, "aletheia.db"));
  migrate(db, join(process.cwd(), "migrations"), new Date().toISOString());
  const keys = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString()).store;
  const store = new SqliteStore(db);
  store.bindMatterEventSigner(keys);
  try {
    await store.transaction(async (tx) => {
      await tx.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)", "usr_t1", "t1@test.invalid", "T One", "x", "2026-11-23T00:00:00.000Z", "2026-11-23T00:00:00.000Z");
      // Nested transaction joins the outer one.
      await tx.transaction(async (inner) => {
        await inner.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)", "usr_t2", "t2@test.invalid", "T Two", "x", "2026-11-23T00:00:00.000Z", "2026-11-23T00:00:00.000Z");
      });
    });
    assert.equal((await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM users"))?.n, 2);
    await assert.rejects(
      store.transaction(async (tx) => {
        await tx.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)", "usr_t3", "t3@test.invalid", "T Three", "x", "2026-11-23T00:00:00.000Z", "2026-11-23T00:00:00.000Z");
        throw new Error("boom");
      }),
      /boom/,
    );
    assert.equal((await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM users"))?.n, 2, "rolled-back insert must not be visible");

    // Async event append: seq 1, 2 with prev_hash links, attested.
    await store.transaction(async (tx) => {
      await appendEventStore(tx, store.eventKeys, { scope: "matter:mat_t1", type: "matter.created", actor: { kind: "system", userId: null }, occurredAt: "2026-11-23T00:00:00.000Z", payload: { matterId: "mat_t1" } });
      await appendEventStore(tx, store.eventKeys, { scope: "matter:mat_t1", type: "matter.updated", actor: { kind: "system", userId: null }, occurredAt: "2026-11-23T00:01:00.000Z", payload: { matterId: "mat_t1" } });
    });
    const events = await store.all<{ seq: number; prev_hash: string | null; event_hash: string }>("SELECT seq, prev_hash, event_hash FROM events WHERE scope = ? ORDER BY seq ASC", "matter:mat_t1");
    assert.equal(events.length, 2);
    assert.equal(events[0]?.seq, 1);
    assert.equal(events[0]?.prev_hash, null);
    assert.equal(events[1]?.seq, 2);
    assert.equal(events[1]?.prev_hash, events[0]?.event_hash);
    const attestations = await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM event_attestations WHERE scope = ?", "matter:mat_t1");
    assert.equal(attestations?.n, 2);
    // appendEventStore outside a transaction fails closed.
    await assert.rejects(
      appendEventStore(store, store.eventKeys, { scope: "matter:mat_t1", type: "x", actor: { kind: "system", userId: null }, occurredAt: "2026-11-23T00:02:00.000Z", payload: {} }),
      /must run inside a transaction/,
    );
  } finally {
    await store.close();
  }
});
