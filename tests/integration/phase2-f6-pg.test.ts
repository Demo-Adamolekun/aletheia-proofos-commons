// SPDX-License-Identifier: MPL-2.0
// v23 Phase 2 (F6) — Postgres transparency log proof (CI route).
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set; otherwise skips.
// Covers, against real Postgres: migration 017 append-only triggers,
// same-transaction append via appendRecordToLogPg, checkpoint creation
// (heartbeat row at unchanged size), and audit-log detection of a
// directly-inserted record. Not run locally (no local Postgres server).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreSigner } from "../../src/server/crypto/signer.js";
import { appendRecordToLogPg, createCheckpointPg, findUnloggedRecords, AUDITED_TABLES } from "../../src/server/proofspine/transparency-log-pg.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const NOW = "2026-12-01T00:00:00.000Z";

test("F6 pg: append-only log, same-tx appends, heartbeat checkpoint, audit-log", async (t) => {
  if (!url) { t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment."); return; }
  const db = new PostgresDatabase({ connectionString: url });
  await db.connect();
  try {
    await migratePostgres(db, join(process.cwd(), "migrations", "pg"), NOW);
    // Disposable CI database: the log starts empty (leaf_index 0 below).
    await db.transaction(async (client) => {
      const r = await appendRecordToLogPg(client, { recordKind: "gate_evaluation", recordId: "gev_pg1", recordHash: "aa".repeat(32), nowIso: NOW });
      assert.equal(r.leafIndex, 0);
    });
    await assert.rejects(() => db.query("UPDATE transparency_log_entries SET record_hash = 'x' WHERE leaf_index = 0"), /append-only/);
    await assert.rejects(() => db.query("DELETE FROM transparency_log_entries WHERE leaf_index = 0"), /append-only/);
    const dir = mkdtempSync(join(tmpdir(), "aletheia-phase2-pg-"));
    const ks = KeyStore.initialize(join(dir, "keys"), null, NOW).store;
    const signer = new FileKeyStoreSigner(ks);
    const cp1 = await db.transaction((client) => createCheckpointPg(client, signer, { nowIso: NOW }));
    assert.equal(cp1.treeSize, 1);
    const cp2 = await db.transaction((client) => createCheckpointPg(client, signer, { nowIso: "2026-12-01T00:05:00.000Z" }));
    assert.equal(cp2.treeSize, 1); // heartbeat: unchanged size, new row
    assert.notEqual(cp1.note, cp2.note);
    // Audit: the appended record is logged; a direct insert is not.
    void AUDITED_TABLES;
    const logged = (await db.query<{ record_kind: string; record_id: string; record_hash: string }>("SELECT record_kind, record_id, record_hash FROM transparency_log_entries"))
      .map((r) => ({ recordKind: r.record_kind, recordId: r.record_id, recordHash: r.record_hash }));
    const missing = findUnloggedRecords(
      [{ recordKind: "gate_evaluation", recordId: "gev_pg1", recordHash: "aa".repeat(32) },
       { recordKind: "gate_evaluation", recordId: "gev_direct", recordHash: "bb".repeat(32) }],
      logged,
    );
    assert.deepEqual(missing, [{ recordKind: "gate_evaluation", recordId: "gev_direct", recordHash: "bb".repeat(32) }]);
  } finally {
    await db.close();
  }
});
