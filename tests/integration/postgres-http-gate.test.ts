// HTTP route wiring for the PostgreSQL production gate (v20 cutover,
// V20-OPS-001).
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database
// (e.g. postgres://aletheia_migrator:PASSWORD@127.0.0.1:5432/aletheia_test).
// Otherwise each test passes with a recorded skip.
//
// What this proves, against the REAL HTTP server with the production gate
// attached (attachPostgresGate) and real PostgreSQL 16:
//   * POST /api/actions/:id/execute and GET .../gate-preview dispatch to
//     the Postgres gate (PERMIT), and the execution / evaluation rows land
//     in Postgres while SQLite holds none for the action;
//   * app.tick() dispatches the Postgres outbox message (dispatch recheck
//     on Postgres) and delivers it, with a signed DELIVERED receipt;
//   * a 10-way concurrent HTTP execute race yields exactly 1 PERMIT / 9 DENY;
//   * after an approval is revoked in Postgres, the dispatch recheck HALTs
//     the release (signed HALTED receipt, no delivery);
//   * a scheduled job executes through the Postgres gate.
//
// The mirror: the rest of the application still writes domain state to
// SQLite (see evidence/v20/gate-wiring.log), so each test first drives the
// human workflow over HTTP (SQLite), then mirrors the resulting scenario
// into Postgres with the SAME ids (users, policy, matter, envelope-only
// content, action, redaction review, approval) and re-attests the matter +
// system hash chains under the Postgres event keys. The mirror is test
// scaffolding, not a production sync: it exists to prove the route seam,
// and it is labelled as such wherever it runs. No plaintext `contents` row
// is ever written to Postgres.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { startTestEnv, preparedNotice, type TestEnv, testDb } from "../helpers/harness.js";
import { PostgresDatabase } from "../../src/server/db/postgres.js";
import { attachPostgresGate, detachPostgresGate } from "../../src/server/db/pg-gate.js";
import { loadContentKek, encryptContent, type ContentKek } from "../../src/server/crypto/envelope.js";
import { verifyEnvelope } from "../../src/server/crypto/signing.js";
import { appendEventPg } from "../../src/server/proofspine/events-pg.js";
import { sealRecord } from "../../src/server/crypto/hash.js";
import { newId } from "../../src/server/util.js";
import type { PgGateDeps } from "../../src/server/proofspine/execution-pg.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

interface Shared {
  env: TestEnv;
  pgDeps: PgGateDeps;
  kek: ContentKek;
}

let shared: Shared | null = null;
let sharedPromise: Promise<Shared | null> | null = null;

async function setup(t: { skip: (msg: string) => void }): Promise<Shared | null> {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  if (!sharedPromise) {
    sharedPromise = (async () => {
      const kekB64 = randomBytes(32).toString("base64");
      const env = await startTestEnv({ configOverrides: { postgresUrl: url, contentKekBase64: kekB64 } });
      // The test database is disposable by definition. Reset it so the run
      // is hermetic, then attach the production gate (which migrates it).
      const admin = new PostgresDatabase({ connectionString: url, max: 2 });
      await admin.connect();
      await admin.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      await admin.close();
      const pgDeps = await attachPostgresGate(env.app.context, join(process.cwd(), "migrations", "pg"));
      const kek = loadContentKek({ kekBase64: kekB64 });
      assert.ok(kek);
      return { env, pgDeps, kek: kek as ContentKek };
    })();
  }
  shared = await sharedPromise;
  return shared;
}

after(async () => {
  if (shared) {
    await detachPostgresGate(shared.env.app.context);
    await shared.env.close();
    shared = null;
  }
});

/**
 * Mirror one SQLite scenario into Postgres with identical ids, for the
 * gate to read. Test scaffolding only (see the file header). Chain events
 * are re-created through appendEventPg under the Postgres event keys, so
 * the Postgres chains authenticate; content is envelope-only.
 */
async function mirrorScenarioToPg(s: Shared, matterId: string, actionId: string): Promise<void> {
  const db = testDb(s.env.app.context);
  const pg = s.pgDeps.pg;
  const eventKeys = s.pgDeps.keys.eventKeys;
  const matter = db.get<Record<string, unknown>>("SELECT * FROM matters WHERE id = ?", matterId);
  assert.ok(matter, "matter missing in SQLite");
  const action = db.get<Record<string, unknown>>("SELECT * FROM actions WHERE id = ?", actionId);
  assert.ok(action, "action missing in SQLite");
  const content = db.get<{ body: string }>("SELECT body FROM contents WHERE sha256 = ?", String(action["payload_hash"]));
  assert.ok(content, "content missing in SQLite");
  const approvals = db.all<Record<string, unknown>>("SELECT * FROM approvals WHERE action_id = ? ORDER BY created_at, id", actionId);
  const reviews = db.all<Record<string, unknown>>("SELECT * FROM redaction_reviews WHERE action_id = ? ORDER BY created_at, id", actionId);
  const userIds = [
    ...new Set([
      String(matter["created_by"]),
      String(action["proposed_by"]),
      ...approvals.map((a) => String(a["reviewer_id"])),
      ...reviews.map((r) => String(r["reviewer_id"])),
    ]),
  ];
  const matterEvents = db.all<{ event_type: string; occurred_at: string; actor_json: string; payload_json: string; subject_hash: string | null }>(
    "SELECT event_type, occurred_at, actor_json, payload_json, subject_hash FROM events WHERE scope = ? ORDER BY seq",
    `matter:${matterId}`,
  );
  const systemEvents = db.all<{ event_type: string; occurred_at: string; actor_json: string; payload_json: string; subject_hash: string | null }>(
    "SELECT event_type, occurred_at, actor_json, payload_json, subject_hash FROM events WHERE scope = 'system' ORDER BY seq",
  );

  await pg.transaction(async (client) => {
    for (const uid of userIds) {
      const u = db.get<Record<string, unknown>>("SELECT * FROM users WHERE id = ?", uid);
      assert.ok(u, `user ${uid} missing in SQLite`);
      await client.query(
        "INSERT INTO users (id, email, display_name, password_hash, status, failed_logins, locked_until, password_change_required, auth_source, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING",
        [u["id"], u["email"], u["display_name"], u["password_hash"], u["status"], u["failed_logins"], u["locked_until"], u["password_change_required"], u["auth_source"], u["created_at"], u["updated_at"]],
      );
      const roles = db.all<{ role: string; granted_by: string | null; granted_at: string }>("SELECT role, granted_by, granted_at FROM user_roles WHERE user_id = ?", uid);
      for (const r of roles) {
        await client.query("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [uid, r.role, r.granted_by, r.granted_at]);
      }
    }

    // Default policy v1, copied verbatim (sealed records included). The
    // policy is a singleton per database; later mirrors reuse it.
    const policyExists = (await client.query("SELECT 1 FROM policies WHERE id = 'release-policy'")).rows.length > 0;
    if (!policyExists) {
      const policies = db.all<Record<string, unknown>>("SELECT * FROM policies ORDER BY id");
      for (const p of policies) {
        await client.query("INSERT INTO policies (id, name, created_at) VALUES ($1,$2,$3)", [p["id"], p["name"], p["created_at"]]);
      }
      const versions = db.all<Record<string, unknown>>("SELECT * FROM policy_versions ORDER BY policy_id, version");
      for (const v of versions) {
        await client.query(
          "INSERT INTO policy_versions (policy_id, version, definition_hash, record_json, record_hash, created_by, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [v["policy_id"], v["version"], v["definition_hash"], v["record_json"], v["record_hash"], v["created_by"], v["created_at"]],
        );
      }
      const activations = db.all<Record<string, unknown>>("SELECT * FROM policy_activations ORDER BY seq");
      for (const a of activations) {
        await client.query("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES ($1,$2,$3,$4)", [
          a["policy_id"],
          a["version"],
          a["activated_by"],
          a["activated_at"],
        ]);
      }
    }

    await client.query(
      "INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at, row_version, ethical_wall) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
      [
        matter["id"], matter["reference"], matter["title"], matter["category"], matter["client_name"], matter["description"], matter["status"],
        matter["is_synthetic"], matter["created_by"], matter["created_at"], matter["updated_at"], matter["row_version"], matter["ethical_wall"],
      ],
    );

    // Content is envelope-only in Postgres: no plaintext `contents` row.
    // ON CONFLICT DO NOTHING: every test's preparedNotice uses the same
    // NOTICE_TEXT, so the content hash (and its envelope, sealed under
    // this run's single KEK) is identical across mirrors; the envelope is
    // content-equivalent, so reusing the first row is correct.
    const envelope = encryptContent(content.body, s.kek);
    await client.query("INSERT INTO content_envelopes (sha256, envelope_json, kek_id, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (sha256) DO NOTHING", [
      String(action["payload_hash"]),
      JSON.stringify(envelope),
      s.kek.id,
      String(matter["created_at"]),
    ]);

    await client.query(
      "INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, recommendation_id, proposed_by, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
      [
        action["id"], action["matter_id"], action["action_type"], action["title"], action["status"], action["revision"], action["payload_hash"],
        action["recipient_json"], action["recommendation_id"], action["proposed_by"], action["created_at"], action["updated_at"],
      ],
    );

    for (const r of reviews) {
      await client.query(
        "INSERT INTO redaction_reviews (id, matter_id, action_id, action_revision, payload_hash, reviewer_id, decision, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [r["id"], r["matter_id"], r["action_id"], r["action_revision"], r["payload_hash"], r["reviewer_id"], r["decision"], r["record_json"], r["record_hash"], r["created_at"]],
      );
    }
    for (const a of approvals) {
      await client.query(
        "INSERT INTO approvals (id, matter_id, action_id, action_revision, payload_hash, policy_id, policy_version, reviewer_id, decision, record_json, record_hash, created_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
        [
          a["id"], a["matter_id"], a["action_id"], a["action_revision"], a["payload_hash"], a["policy_id"], a["policy_version"], a["reviewer_id"],
          a["decision"], a["record_json"], a["record_hash"], a["created_at"], a["expires_at"],
        ],
      );
    }

    // Hash chains, re-attested under the Postgres event keys. The system
    // chain is mirrored once per database; each matter chain once per matter.
    const systemMirrored = (await client.query("SELECT 1 FROM events WHERE scope = 'system' LIMIT 1")).rows.length > 0;
    if (!systemMirrored) {
      for (const e of systemEvents) {
        await appendEventPg(client, eventKeys, {
          scope: "system",
          type: e.event_type,
          actor: JSON.parse(e.actor_json) as { kind: "user" | "system"; userId: string | null },
          occurredAt: e.occurred_at,
          subjectHash: e.subject_hash,
          payload: JSON.parse(e.payload_json) as Record<string, unknown>,
        });
      }
    }
    const matterMirrored = (await client.query("SELECT 1 FROM events WHERE scope = $1 LIMIT 1", [`matter:${matterId}`])).rows.length > 0;
    if (!matterMirrored) {
      for (const e of matterEvents) {
        await appendEventPg(client, eventKeys, {
          scope: `matter:${matterId}`,
          type: e.event_type,
          actor: JSON.parse(e.actor_json) as { kind: "user" | "system"; userId: string | null },
          occurredAt: e.occurred_at,
          subjectHash: e.subject_hash,
          payload: JSON.parse(e.payload_json) as Record<string, unknown>,
        });
      }
    }
  });
}

function sqliteExecutions(s: Shared, actionId: string): number {
  return Number(testDb(s.env.app.context).get<{ n: number }>("SELECT COUNT(*) AS n FROM executions WHERE action_id = ?", actionId)?.n ?? -1);
}

test("http execute + gate-preview run on Postgres when the gate is attached", async (t) => {
  const s = await setup(t);
  if (!s) return;
  const { cw, matterId, actionId } = await preparedNotice(s.env);
  await mirrorScenarioToPg(s, matterId, actionId);

  const preview = await cw.get(`/api/actions/${actionId}/gate-preview`);
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.body.decision, "PERMIT");
  assert.equal(preview.body.notAnAuthorization, true);

  const key = `http-permit-${actionId.slice(4, 12)}`;
  const res = await cw.execute(actionId, {}, key);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.decision, "PERMIT");
  assert.equal(res.body.idempotentReplay, false);
  assert.ok(res.body.executionId);

  const pgExec = await s.pgDeps.pg.query("SELECT * FROM executions WHERE action_id = $1", [actionId]);
  assert.equal(pgExec.length, 1);
  assert.equal(pgExec[0]?.status, "pending_dispatch");
  assert.equal(sqliteExecutions(s, actionId), 0, "SQLite must hold no execution for a Postgres-gated action");
  const pgOutbox = await s.pgDeps.pg.query("SELECT * FROM outbox WHERE execution_id = $1", [res.body.executionId]);
  assert.equal(pgOutbox.length, 1);
  assert.equal(pgOutbox[0]?.status, "pending");

  const ev = await s.pgDeps.pg.get<{ envelope_json: string; decision: string }>("SELECT envelope_json, decision FROM gate_evaluations WHERE id = $1", [res.body.evaluationId]);
  assert.equal(ev?.decision, "PERMIT");
  assert.equal(verifyEnvelope(JSON.parse(ev?.envelope_json ?? "{}"), s.env.app.context.keystore.list()).valid, true);

  // Idempotent replay over HTTP: same key returns the recorded response, no second execution.
  const replay = await cw.execute(actionId, {}, key);
  assert.equal(replay.status, 200, replay.text);
  assert.equal(replay.body.idempotentReplay, true);
  assert.equal(replay.body.evaluationId, res.body.evaluationId);
  assert.equal((await s.pgDeps.pg.query("SELECT * FROM executions WHERE action_id = $1", [actionId])).length, 1);

  // Drain this test's outbox message so later tests start with no pending
  // Postgres deliveries (their before/after counts stay exact).
  await s.env.app.tick();
});

test("http execute on Postgres dispatches and delivers via tick", async (t) => {
  const s = await setup(t);
  if (!s) return;
  const { cw, matterId, actionId } = await preparedNotice(s.env);
  await mirrorScenarioToPg(s, matterId, actionId);
  const before = s.env.deliveries().length;
  const res = await cw.execute(actionId);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.decision, "PERMIT");
  await s.env.app.tick();
  assert.equal(s.env.deliveries().length, before + 1, "the Postgres outbox message must be delivered");
  const exe = await s.pgDeps.pg.get<{ status: string }>("SELECT status FROM executions WHERE action_id = $1", [actionId]);
  assert.equal(exe?.status, "delivered");
  const rcp = await s.pgDeps.pg.get<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE action_id = $1", [actionId]);
  assert.equal(rcp?.outcome, "DELIVERED");
  assert.equal(verifyEnvelope(JSON.parse(rcp?.envelope_json ?? "{}"), s.env.app.context.keystore.list()).valid, true);
  assert.equal(sqliteExecutions(s, actionId), 0);
});

test("http execute race on Postgres: exactly 1 PERMIT / 9 DENY", async (t) => {
  const s = await setup(t);
  if (!s) return;
  const { cw, matterId, actionId } = await preparedNotice(s.env);
  await mirrorScenarioToPg(s, matterId, actionId);
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) => cw.execute(actionId, {}, `http-race-${actionId.slice(4, 12)}-${i}`)),
  );
  const rejected = results.filter((r) => r.status === "rejected");
  assert.deepEqual(
    rejected.map((r) => String((r as PromiseRejectedResult).reason?.message ?? r)),
    [],
    "no racer may error: losers must DENY, not fail",
  );
  const fulfilled = results.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<{ status: number; body: { decision: string } }>).value);
  assert.equal(fulfilled.length, 10);
  assert.equal(fulfilled.filter((r) => r.body.decision === "PERMIT").length, 1);
  assert.equal(fulfilled.filter((r) => r.body.decision === "DENY").length, 9);
  assert.equal(fulfilled.filter((r) => r.status === 200).length, 1);
  assert.equal(fulfilled.filter((r) => r.status === 403).length, 9);
  assert.equal((await s.pgDeps.pg.query("SELECT * FROM executions WHERE action_id = $1", [actionId])).length, 1);
  assert.equal(sqliteExecutions(s, actionId), 0);

  // Drain the race winner's outbox message so later tests start clean.
  await s.env.app.tick();
});

test("dispatch recheck on Postgres halts after approval revoked", async (t) => {
  const s = await setup(t);
  if (!s) return;
  const { cw, matterId, actionId } = await preparedNotice(s.env);
  await mirrorScenarioToPg(s, matterId, actionId);
  const before = s.env.deliveries().length;
  const res = await cw.execute(actionId);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.decision, "PERMIT");

  // Revoke the approval in Postgres, as the fixture test does.
  const approval = await s.pgDeps.pg.get<{ id: string }>("SELECT id FROM approvals WHERE action_id = $1", [actionId]);
  assert.ok(approval);
  const now = s.env.app.context.clock.now().toISOString();
  const revocation = {
    schema: "aletheia.approval-revocation/v1",
    id: newId("arv"),
    approvalId: approval?.id,
    matterId,
    revokedBy: s.env.users.reviewer1.id,
    reason: "Withdrawn before release.",
    revokedAt: now,
  };
  const sealed = sealRecord(revocation);
  await s.pgDeps.pg.transaction(async (client) => {
    await client.query("INSERT INTO approval_revocations (id, approval_id, matter_id, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6)", [
      revocation.id,
      approval?.id,
      matterId,
      sealed.json,
      sealed.hash,
      now,
    ]);
    await appendEventPg(client, s.pgDeps.keys.eventKeys, {
      scope: `matter:${matterId}`,
      type: "approval.revoked",
      actor: { kind: "user", userId: s.env.users.reviewer1.id },
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { approvalId: approval?.id, revocationId: revocation.id, recordHash: sealed.hash },
    });
  });

  await s.env.app.tick();
  assert.equal(s.env.deliveries().length, before, "a halted release must not be delivered");
  const exe = await s.pgDeps.pg.get<{ status: string }>("SELECT status FROM executions WHERE action_id = $1", [actionId]);
  assert.equal(exe?.status, "halted");
  const rcp = await s.pgDeps.pg.get<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE action_id = $1", [actionId]);
  assert.equal(rcp?.outcome, "HALTED");
  assert.equal(verifyEnvelope(JSON.parse(rcp?.envelope_json ?? "{}"), s.env.app.context.keystore.list()).valid, true);

  // A fresh execute attempt now DENYs too (action is halted).
  const again = await cw.execute(actionId);
  assert.equal(again.body.decision, "DENY");
});

test("scheduled job executes through the Postgres gate", async (t) => {
  const s = await setup(t);
  if (!s) return;
  const { cw, matterId, actionId } = await preparedNotice(s.env);
  await mirrorScenarioToPg(s, matterId, actionId);
  const runAt = new Date(s.env.app.context.clock.now().getTime() + 1000).toISOString();
  const job = await cw.post(`/api/actions/${actionId}/schedule`, { runAt });
  assert.equal(job.status, 201, job.text);
  const jobId = String(job.body.job.id);
  s.env.clock.advanceSeconds(2);
  await s.env.app.tick();
  const pgExec = await s.pgDeps.pg.query("SELECT * FROM executions WHERE action_id = $1", [actionId]);
  assert.equal(pgExec.length, 1);
  // tick() runs the due job AND the dispatcher, so the job's execution is
  // already delivered by the time we look — the full job -> gate ->
  // dispatch chain ran on Postgres.
  assert.equal(pgExec[0]?.status, "delivered");
  const jobRow = testDb(s.env.app.context).get<{ status: string }>("SELECT status FROM scheduled_jobs WHERE id = ?", jobId);
  assert.equal(jobRow?.status, "completed");
  assert.equal(sqliteExecutions(s, actionId), 0);
});
