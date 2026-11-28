// PostgreSQL adapter proof test (V18-OPS-001).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database
// (e.g. postgres://aletheia_migrator:PASSWORD@127.0.0.1:5432/aletheia_test).
// Otherwise the test passes with a recorded skip — the suite must stay green
// on machines without PostgreSQL, and a skip is honest about what was not run.
// The real proof is scripts/postgres-check.mjs + evidence/v19/postgres-check.json.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { PostgresDatabase, migratePostgres, checkPostgres } from "../../src/server/db/postgres.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

test("postgres adapter: migrations, roles and SERIALIZABLE gate (real Postgres only)", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const db = new PostgresDatabase({ connectionString: url });
  try {
    await db.connect();
    const server = await checkPostgres(db);
    assert.match(server.version, /PostgreSQL 1[6-9]/, `expected PostgreSQL 16+, got ${server.version}`);
    const migrations = await migratePostgres(db, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
    assert.ok(migrations.applied.length + migrations.verified.length >= 4, JSON.stringify(migrations));
    const roles = await db.query<{ rolname: string }>(
      "SELECT rolname FROM pg_roles WHERE rolname IN ('aletheia_app', 'aletheia_migrator', 'aletheia_auditor') ORDER BY rolname",
    );
    assert.deepEqual(roles.map((r) => r.rolname), ["aletheia_app", "aletheia_auditor", "aletheia_migrator"]);

    // SERIALIZABLE gate pattern: re-read inside the transaction, then write.
    const now = new Date().toISOString();
    const userId = `usr_${randomUUID().replaceAll("-", "")}`;
    const matterId = `mat_${randomUUID().replaceAll("-", "")}`;
    const actionId = `act_${randomUUID().replaceAll("-", "")}`;
    const contentHash = createHash("sha256").update(`pg adapter test ${randomUUID()}`).digest("hex");
    await db.transaction(async (client) => {
      await client.query("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES ($1,$2,$3,$4,'active',$5,$5)", [
        userId, `pg-${userId}@test.invalid`, "PG Test", "x", now,
      ]);
      await client.query("INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at) VALUES ($1,$2,$3,'other','Synthetic','synthetic','open',1,$4,$5,$5)", [
        matterId, `REF-${matterId.slice(4, 12)}`, "PG test matter", userId, now,
      ]);
      await client.query("INSERT INTO contents (sha256, body, created_at) VALUES ($1,$2,$3)", [contentHash, `pg adapter test ${contentHash.slice(0, 8)}`, now]);
      await client.query(
        "INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES ($1,$2,'send_client_notice','PG test','submitted',1,$3,'{}',$4,$5,$5)",
        [actionId, matterId, contentHash, userId, now],
      );
    });
    const evaluationId = `gev_${randomUUID().replaceAll("-", "")}`;
    const committed = await db.runGateTransaction(async (client) => {
      const action = await client.query<{ status: string }>("SELECT status FROM actions WHERE id = $1", [actionId]);
      assert.equal(action.rows[0]?.status, "submitted");
      await client.query(
        "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1,$2,$3,'execute','api','PERMIT','{}',$4,$5)",
        [evaluationId, matterId, actionId, createHash("sha256").update(evaluationId).digest("hex"), now],
      );
      return evaluationId;
    });
    assert.equal(committed, evaluationId);

    // The append-only trigger fires in Postgres too: updating contents aborts.
    await assert.rejects(db.exec(`UPDATE contents SET body = 'tampered' WHERE sha256 = '${contentHash}'`), /append-only/);

    // The executions trigger fires: no execution without a PERMIT evaluation.
    await assert.rejects(
      db.run(
        "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,'api',$6,'pending_dispatch',$7,$7)",
        [`exe_${randomUUID().replaceAll("-", "")}`, actionId, matterId, `gev_${randomUUID().replaceAll("-", "")}`, userId, "k", now],
      ),
      /PERMIT/,
    );

    // No cleanup of the synthetic rows: gate_evaluations is append-only by
    // design and references the action, so the rows it points at cannot be
    // deleted either. The test database is disposable.
  } finally {
    await db.close();
  }
});
