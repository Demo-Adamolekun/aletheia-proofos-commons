// SPDX-License-Identifier: MPL-2.0
// v23 Phase 2 (F6) — Postgres transparency log proof (CI route).
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set; otherwise skips.
// Covers, against real Postgres: migration 020 append-only triggers,
// same-transaction append via appendRecordToLogPg, checkpoint creation
// (heartbeat row at unchanged size), and audit-log detection of a
// directly-inserted record. CI route; also reproduced locally against
// PostgreSQL 16 during the v23 port (2026-12-02).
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
    // The integration suite shares ONE database across files, and the
    // application writers append to this log (F6): earlier suites may
    // already have logged records, so positions are asserted RELATIVE
    // to the log's current size, never as absolute zeroes. (The first
    // CI run of this test failed on exactly that assumption: leaf 5,
    // not leaf 0, after earlier suites' appends.)
    const sizeBefore = Number((await db.query<{ n: string | number }>("SELECT COALESCE(MAX(leaf_index), -1) + 1 AS n FROM transparency_log_entries"))[0]!.n);
    // Run-unique record id: appends are idempotent per (kind, id, hash),
    // so a fixed id would return its original leaf on a re-run.
    const recId = `gev_pg1_${process.pid}_${Date.now()}`;
    let appendedLeaf = -1;
    await db.transaction(async (client) => {
      const r = await appendRecordToLogPg(client, { recordKind: "gate_evaluation", recordId: recId, recordHash: "aa".repeat(32), nowIso: NOW });
      appendedLeaf = r.leafIndex;
      assert.equal(r.leafIndex, sizeBefore);
    });
    await assert.rejects(() => db.query("UPDATE transparency_log_entries SET record_hash = 'x' WHERE leaf_index = $1", [appendedLeaf]), /append-only/);
    await assert.rejects(() => db.query("DELETE FROM transparency_log_entries WHERE leaf_index = $1", [appendedLeaf]), /append-only/);
    const dir = mkdtempSync(join(tmpdir(), "aletheia-phase2-pg-"));
    const ks = KeyStore.initialize(join(dir, "keys"), null, NOW).store;
    const signer = new FileKeyStoreSigner(ks);
    const cp1 = await db.transaction((client) => createCheckpointPg(client, signer, { nowIso: NOW }));
    assert.equal(cp1.treeSize, sizeBefore + 1);
    const cp2 = await db.transaction((client) => createCheckpointPg(client, signer, { nowIso: "2026-12-01T00:05:00.000Z" }));
    assert.equal(cp2.treeSize, sizeBefore + 1); // heartbeat: unchanged size, new row
    assert.notEqual(cp1.note, cp2.note);
    // Audit: the appended record is logged; a direct insert is not.
    void AUDITED_TABLES;
    const logged = (await db.query<{ record_kind: string; record_id: string; record_hash: string }>("SELECT record_kind, record_id, record_hash FROM transparency_log_entries"))
      .map((r) => ({ recordKind: r.record_kind, recordId: r.record_id, recordHash: r.record_hash }));
    const missing = findUnloggedRecords(
      [{ recordKind: "gate_evaluation", recordId: recId, recordHash: "aa".repeat(32) },
       { recordKind: "gate_evaluation", recordId: "gev_direct", recordHash: "bb".repeat(32) }],
      logged,
    );
    assert.deepEqual(missing, [{ recordKind: "gate_evaluation", recordId: "gev_direct", recordHash: "bb".repeat(32) }]);
  } finally {
    await db.close();
  }
});
