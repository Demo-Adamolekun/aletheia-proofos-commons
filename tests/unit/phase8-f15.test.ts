// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Phase 8 (F15, ADR 048) attack/regression tests:
//  1. Postgres-mode app startup creates NO SQLite file and context.db is
//     null (before the fix, buildApp created and migrated a SQLite file at
//     config.dbPath even with a Postgres store).
//  2. The test-only SqliteStore path still exposes its database through
//     context.db (the harness depends on it).
//  3. The authorization-state reachability classification (ADR 048) covers
//     exactly the 11 states and pins the production-persisted set.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../src/server/config.js";
import { buildApp } from "../../src/server/app.js";
import { jsonLogger } from "../../src/server/context.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { PostgresStore, SqliteStore } from "../../src/server/db/store.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { AUTHORIZATION_STATES, AUTHORIZATION_STATE_REACHABILITY } from "../../src/server/proofspine/authorization.js";
import { packageRoot } from "../../src/server/app.js";

function testConfig(dir: string) {
  return loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false, dbBusyTimeoutMs: 2000 },
  );
}

test("F15: Postgres-mode buildApp creates no SQLite file and context.db is null", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-f15-pg-"));
  try {
    const config = testConfig(dir);
    KeyStore.initialize(config.keyDir, config.keyPassphrase, new Date().toISOString());
    // An unconnected PostgresStore: buildApp must not touch the network or
    // the SQLite path — the store is the system of record, full stop.
    const store = new PostgresStore("postgres://127.0.0.1:1/aletheia_f15_unreachable");
    const app = buildApp({ config, logger: jsonLogger(process.stdout, true), worker: false }, store);
    try {
      assert.equal(app.context.db, null, "context.db must be null in Postgres mode");
      assert.equal(app.context.store.kind, "postgres");
      assert.equal(existsSync(config.dbPath), false, `no SQLite file may be created at ${config.dbPath}`);
    } finally {
      await app.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("F15: test-only SqliteStore buildApp still exposes its database via context.db", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-f15-lite-"));
  try {
    const config = testConfig(dir);
    KeyStore.initialize(config.keyDir, config.keyPassphrase, new Date().toISOString());
    const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
    migrate(db, join(packageRoot(), "migrations"), new Date().toISOString());
    const store = new SqliteStore(db);
    const app = buildApp({ config, logger: jsonLogger(process.stdout, true), worker: false }, store);
    try {
      assert.ok(app.context.db, "context.db must be the SqliteStore's database in test-only SQLite mode");
      assert.equal(app.context.db, db);
    } finally {
      await app.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("F15: authorization reachability classification covers exactly the 11 states", () => {
  assert.equal(AUTHORIZATION_STATES.length, 11);
  assert.deepEqual(Object.keys(AUTHORIZATION_STATE_REACHABILITY).sort(), [...AUTHORIZATION_STATES].sort());
  const persisted = AUTHORIZATION_STATES.filter((s) => AUTHORIZATION_STATE_REACHABILITY[s] === "persisted");
  assert.deepEqual([...persisted].sort(), ["authorized", "denied", "executed", "executing"]);
  assert.equal(AUTHORIZATION_STATE_REACHABILITY["draft"], "in-memory");
});
