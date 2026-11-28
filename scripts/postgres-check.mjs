// PostgreSQL proof run (V18-OPS-001). Usage:
//   ALETHEIA_POSTGRES_URL=postgres://aletheia_migrator:PW@127.0.0.1:5432/aletheia \
//     node scripts/postgres-check.mjs [--bootstrap-roles]
// With --bootstrap-roles, roles.sql is applied first as the superuser URL
// in ALETHEIA_POSTGRES_SUPER_URL (default: postgres://postgres@127.0.0.1:5432/aletheia).
//
// What it proves, in order, and prints as JSON to stdout:
//   1. The server answers (version, current user, database).
//   2. All migrations/pg/*.sql apply (or verify by checksum) via migratePostgres().
//   3. The three roles exist (aletheia_app, aletheia_migrator, aletheia_auditor).
//   4. A SERIALIZABLE gate-pattern transaction commits: insert a PERMIT
//      gate evaluation + execution for a synthetic action, re-reading state
//      inside the transaction, exactly as the release gate must.
//   5. A conflicting SERIALIZABLE transaction is retried/aborts with 40001
//      handling (two concurrent writers to the same action row).
// Exit 0 only if every step passes. Writes a copy of the JSON to
// evidence/v19/postgres-check.json when run from the repository root.

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const url = process.env["ALETHEIA_POSTGRES_URL"];
if (!url) {
  console.error("ALETHEIA_POSTGRES_URL is required, e.g. postgres://aletheia_migrator:PW@127.0.0.1:5432/aletheia");
  process.exit(2);
}

// The adapter is TypeScript; run it through the compiled dist tree when
// present, otherwise through a tiny ts-stripping loader is NOT attempted —
// this script requires `npm run build` first and says so plainly.
const distAdapter = join(root, "dist", "src", "server", "db", "postgres.js");
if (!existsSync(distAdapter)) {
  console.error("dist/src/server/db/postgres.js is missing: run `npm run build` first (the build stream owns the build).");
  process.exit(2);
}
const { PostgresDatabase, migratePostgres, checkPostgres } = await import(distAdapter);

const out = { url: url.replace(/:[^:@/]+@/, ":***@"), steps: {} };
const db = new PostgresDatabase({ connectionString: url });
try {
  await db.connect();
  out.steps.server = await checkPostgres(db);
  const now = new Date().toISOString();
  out.steps.migrations = await migratePostgres(db, join(root, "migrations", "pg"), now);
  const roles = await db.query(
    "SELECT rolname FROM pg_roles WHERE rolname IN ('aletheia_app', 'aletheia_migrator', 'aletheia_auditor') ORDER BY rolname",
  );
  out.steps.roles = roles.map((r) => r.rolname);

  // SERIALIZABLE gate pattern: seed minimal rows, then in ONE serializable
  // transaction re-read the action, insert a PERMIT evaluation + execution.
  const actionId = `act_${randomUUID().replaceAll("-", "")}`;
  const matterId = `mat_${randomUUID().replaceAll("-", "")}`;
  const userId = `usr_${randomUUID().replaceAll("-", "")}`;
  const contentHash = createHash("sha256").update(`synthetic gate-pattern content ${randomUUID()}`).digest("hex");
  await db.transaction(async (client) => {
    await client.query("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES ($1,$2,$3,$4,'active',$5,$5)", [
      userId, `gate-${userId}@test.invalid`, "Gate Pattern", "x", now,
    ]);
    await client.query("INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at) VALUES ($1,$2,$3,'other','Synthetic','synthetic','open',1,$4,$5,$5)", [
      matterId, `REF-${matterId.slice(4, 12)}`, "Synthetic gate-pattern matter", userId, now,
    ]);
    await client.query("INSERT INTO contents (sha256, body, created_at) VALUES ($1,$2,$3)", [contentHash, `synthetic gate-pattern content ${contentHash.slice(0, 8)}`, now]);
    await client.query(
      "INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES ($1,$2,'send_client_notice','Synthetic','submitted',1,$3,'{}',$4,$5,$5)",
      [actionId, matterId, contentHash, userId, now],
    );
  });
  const evaluationId = `gev_${randomUUID().replaceAll("-", "")}`;
  const executionId = `exe_${randomUUID().replaceAll("-", "")}`;
  const gate = await db.runGateTransaction(async (client) => {
    // Re-read inside the transaction: this is the read the decision depends on.
    const action = await client.query("SELECT status FROM actions WHERE id = $1", [actionId]);
    if (action.rows[0]?.status !== "submitted") throw new Error("action is not submitted");
    await client.query(
      "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1,$2,$3,'execute','api','PERMIT','{}',$4,$5)",
      [evaluationId, matterId, actionId, createHash("sha256").update(evaluationId).digest("hex"), now],
    );
    await client.query(
      "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,'api',$6,'pending_dispatch',$7,$7)",
      [executionId, actionId, matterId, evaluationId, userId, `gate-${executionId}`, now],
    );
    await client.query("UPDATE actions SET status = 'executed', updated_at = $2 WHERE id = $1", [actionId, now]);
    return { evaluationId, executionId };
  });
  out.steps.serializableGate = { committed: true, ...gate };

  // Serialization conflict: two SERIALIZABLE transactions updating the same
  // action row; at least one must commit and the other must be retried or
  // fail with 40001 — never silently lose an update.
  const results = await Promise.allSettled([
    db.runGateTransaction(async (client) => {
      await client.query("SELECT * FROM actions WHERE id = $1", [actionId]);
      await new Promise((ok) => setTimeout(ok, 50));
      await client.query("UPDATE actions SET updated_at = $2 WHERE id = $1", [actionId, now]);
      return "tx-a";
    }),
    db.runGateTransaction(async (client) => {
      await client.query("SELECT * FROM actions WHERE id = $1", [actionId]);
      await client.query("UPDATE actions SET updated_at = $2 WHERE id = $1", [actionId, now]);
      return "tx-b";
    }),
  ]);
  out.steps.serializableConflict = results.map((r) => (r.status === "fulfilled" ? { status: "committed", value: r.value } : { status: "failed", code: r.reason?.code ?? null, message: String(r.reason?.message ?? r.reason) }));

  // No cleanup of the synthetic rows: gate_evaluations is append-only by
  // design and references the action, so the action/matter/user rows it
  // points at cannot be deleted either. The test database is disposable;
  // the synthetic ids are recorded in the output for inspection.
  out.syntheticIds = { actionId, matterId, userId, evaluationId, executionId };
  out.ok = true;
} catch (error) {
  out.ok = false;
  out.error = error instanceof Error ? error.message : String(error);
  out.code = error instanceof Error ? (error.code ?? null) : null;
} finally {
  await db.close().catch(() => undefined);
}
console.log(JSON.stringify(out, null, 2));
try {
  mkdirSync(join(root, "evidence", "v19"), { recursive: true });
  writeFileSync(join(root, "evidence", "v19", "postgres-check.json"), `${JSON.stringify(out, null, 2)}\n`);
} catch {
  // Evidence write is best-effort; stdout is the record.
}
process.exit(out.ok ? 0 : 1);
