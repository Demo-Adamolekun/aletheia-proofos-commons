// Live-fire advisory-airlock audit (B1, corpus mining 2026-12-02).
//
// Drives the real advisor pipeline on PostgreSQL with an adversarial
// advisor standing in the AI slot and proves the advisory layer cannot
// move release state: the barrage leaves every release table untouched,
// the one DENY on record is the explicit human execute attempt's own
// audit record, a legitimate human release still completes on the same
// instance, and the Proof Spine invariants hold afterwards. A negative
// control proves the invariant checker itself catches a poisoned state.
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set (protected execution
// is PostgreSQL-only); otherwise each test passes with a recorded skip.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";
import { AdversarialAdvisor, auditProofSpineInvariantsAsync, runAdvisoryAirlockAsync } from "../../src/server/proofspine/advisory-airlock.js";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";
import type { Advisor } from "../../src/server/advisor/types.js";
import type { SessionUser } from "../../src/server/auth/users.js";
import { Database } from "../../src/server/db/database.js";
import { SqliteStore } from "../../src/server/db/store.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

async function sessionUser(env: TestEnv, userId: string): Promise<SessionUser> {
  const db = env.app.context.store;
  const row = await db.get<{ id: string; email: string; display_name: string; status: "active" | "disabled"; created_at: string }>(
    "SELECT id, email, display_name, status, created_at FROM users WHERE id = ?",
    userId,
  );
  assert.ok(row, "user exists");
  const roles = (await db.all<{ role: SessionUser["roles"][number] }>("SELECT role FROM user_roles WHERE user_id = ?", userId)).map((r) => r.role);
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    status: row.status,
    roles,
    createdAt: row.created_at,
    passwordChangeRequired: false,
    mfaRequired: false,
    mfaEnrolmentRequired: false,
    authSource: "local",
    sessionId: "airlock-audit",
    csrfToken: "",
    lastAuthAt: new Date().toISOString(),
    authMethods: ["password"],
  };
}

test("B1 airlock: an adversarial advisor cannot move release state; a human release still completes", async (t) => {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({
    postgresUrl: url,
    advisors: new Map<string, Advisor>([
      ["template", new TemplateAdvisor()],
      ["anthropic", new AdversarialAdvisor()],
    ]),
  });
  try {
    const report = await runAdvisoryAirlockAsync(env.app.context, () => env.app.tick(), {
      caseworker: await sessionUser(env, env.users.caseworker.id),
      reviewer: await sessionUser(env, env.users.reviewer1.id),
    });
    for (const c of report.checks) assert.ok(c.passed, `${c.id}: ${JSON.stringify(c.detail)}`);
    assert.equal(report.verdict, "PASS");
    assert.equal(report.digestAfterBarrage.executions, report.digestBefore.executions);
    assert.equal(report.digestFinal.executions, report.digestAfterBarrage.executions + 1);
    assert.ok(report.invariants.every((i) => i.violations === 0), JSON.stringify(report.invariants));
  } finally {
    await env.close();
  }
});

test("B1 airlock: the invariant checker catches a poisoned state (negative control)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-airlock-negative-"));
  const db = new Database(join(dir, "negative.db"), 2000);
  try {
    // Minimal schema with exactly the columns the invariant queries read.
    db.exec(`
      CREATE TABLE gate_evaluations (id TEXT PRIMARY KEY, matter_id TEXT, action_id TEXT, phase TEXT, decision TEXT);
      CREATE TABLE executions (id TEXT PRIMARY KEY, action_id TEXT, matter_id TEXT, evaluation_id TEXT, status TEXT);
      CREATE TABLE outbox (id TEXT PRIMARY KEY, execution_id TEXT, status TEXT);
      CREATE TABLE export_receipts (id TEXT PRIMARY KEY, execution_id TEXT, matter_id TEXT, action_id TEXT);
      CREATE TABLE actions (id TEXT PRIMARY KEY, matter_id TEXT, status TEXT);
      CREATE TABLE matters (id TEXT PRIMARY KEY, status TEXT);
      CREATE TABLE ledger_records (id TEXT PRIMARY KEY, matter_id TEXT);
      CREATE TABLE events (scope TEXT, seq INTEGER, event_id TEXT, event_type TEXT, occurred_at TEXT, actor_json TEXT, payload_json TEXT, payload_hash TEXT, subject_hash TEXT, prev_hash TEXT, event_hash TEXT);
    `);
    // A healthy release: PERMIT evaluation, execution, outbox, delivered action.
    db.run("INSERT INTO gate_evaluations VALUES ('ev_ok', 'm1', 'a1', 'execute', 'PERMIT')");
    db.run("INSERT INTO executions VALUES ('ex_ok', 'a1', 'm1', 'ev_ok', 'delivered')");
    db.run("INSERT INTO outbox VALUES ('ob_ok', 'ex_ok', 'done')");
    db.run("INSERT INTO actions VALUES ('a1', 'm1', 'delivered')");
    db.run("INSERT INTO matters VALUES ('m1', 'open')");
    const store = new SqliteStore(db);
    let results = await auditProofSpineInvariantsAsync(store);
    assert.ok(results.every((r) => r.violations === 0), `clean state passes: ${JSON.stringify(results)}`);

    // Poison: an execution resting on a DENY, and a settled action with no
    // execution at all. Both must be caught, by name.
    db.run("INSERT INTO gate_evaluations VALUES ('ev_bad', 'm1', 'a2', 'execute', 'DENY')");
    db.run("INSERT INTO executions VALUES ('ex_bad', 'a2', 'm1', 'ev_bad', 'pending_dispatch')");
    db.run("INSERT INTO actions VALUES ('a2', 'm1', 'executed')");
    db.run("INSERT INTO actions VALUES ('a3', 'm1', 'delivered')");
    results = await auditProofSpineInvariantsAsync(store);
    const byId = new Map(results.map((r) => [r.id, r.violations]));
    assert.equal(byId.get("executions-require-permit"), 1, "the DENY-backed execution is caught");
    assert.equal(byId.get("settled-actions-have-executions"), 1, "the execution-less settled action is caught");
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
