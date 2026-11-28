// V18-AUTH-001: A database writer cannot append an arbitrary apparently trustworthy event.
// These are real HTTP requests against a real PostgreSQL database and real Ed25519 keys.
// Postgres-only (v21): the sync SQLite release gate is deleted, so protected
// execution requires the production gate on a real PostgreSQL database.
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database;
// otherwise each test passes with a recorded skip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalize } from "../../core/canonical.js";
import { sha256Hex } from "../../src/server/crypto/hash.js";
import { chainHeadAsync, computeEventHash, matterScope, requireAuthenticatedMatterChainAsync } from "../../src/server/events.js";
import { newId } from "../../src/server/util.js";
import { preparedNotice, startTestEnv } from "../helpers/harness.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

/** Executions live in Postgres in PG mode (effectCounts reads the SQLite test surface, so it is 0 there). */
async function pgExecutions(env: Awaited<ReturnType<typeof startTestEnv>>): Promise<number> {
  return Number((await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM executions"))?.n ?? 0);
}

async function insertUnsignedEvent(env: Awaited<ReturnType<typeof startTestEnv>>, matterId: string) {
  const store = env.app.context.store;
  const scope = matterScope(matterId);
  const head = await chainHeadAsync(store, scope);
  const payload = { approvalId: "forged_in_database", claimedApproved: true };
  const base = {
    scope, seq: head.seq + 1, eventId: newId("evt"), type: "approval.recorded",
    occurredAt: env.clock.now().toISOString(), actor: { kind: "user" as const, userId: "reviewer_fake" },
    payloadHash: sha256Hex(canonicalize(payload)), subjectHash: "a".repeat(64), prevHash: head.eventHash,
  };
  const eventHash = computeEventHash(base);
  await store.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO events (scope, seq, event_id, event_type, occurred_at, actor_json, payload_json,
       payload_hash, subject_hash, prev_hash, event_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      scope, base.seq, base.eventId, base.type, base.occurredAt, canonicalize(base.actor),
      canonicalize(payload), base.payloadHash, base.subjectHash, base.prevHash, eventHash,
    );
  });
  return { scope, seq: base.seq, eventId: base.eventId, eventHash, occurredAt: base.occurredAt };
}

test("V18-AUTH-001: DB-only append of a correctly linked but unsigned event fails closed", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    const row = await env.app.context.store.get<{ matter_id: string }>("SELECT matter_id FROM actions WHERE id = ?", actionId);
    assert.ok(row);
    const keys = env.app.context.store.eventKeys;
    assert.ok(keys);
    await requireAuthenticatedMatterChainAsync(env.app.context.store, keys, matterScope(row.matter_id));
    await insertUnsignedEvent(env, row.matter_id);
    const response = await cw.execute(actionId);
    assert.equal(response.status, 503, response.text);
    assert.equal(response.body.error.code, "MATTER_EVENT_UNSIGNED");
    assert.equal(await pgExecutions(env), 0);
  } finally { await env.close(); }
});

test("V18-AUTH-001: DB-only fake attestation cannot authenticate a forged event", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    const store = env.app.context.store;
    const row = await store.get<{ matter_id: string }>("SELECT matter_id FROM actions WHERE id = ?", actionId);
    assert.ok(row);
    const fake = await insertUnsignedEvent(env, row.matter_id);
    const keys = store.eventKeys;
    assert.ok(keys);
    const envelope = {
      payload: { schema: "aletheia.matter-event-attestation/v1", scope: fake.scope,
        seq: fake.seq, eventId: fake.eventId, eventHash: fake.eventHash },
      signature: { alg: "Ed25519", keyId: keys.activeKeyId, signedAt: fake.occurredAt,
        value: Buffer.alloc(64).toString("base64url") },
    };
    await store.run("INSERT INTO event_attestations (scope, seq, event_hash, envelope_json) VALUES (?, ?, ?, ?)",
      fake.scope, fake.seq, fake.eventHash, canonicalize(envelope));
    const response = await cw.execute(actionId);
    assert.equal(response.status, 503, response.text);
    assert.equal(response.body.error.code, "MATTER_EVENT_BAD_SIGNATURE");
    assert.equal(await pgExecutions(env), 0);
  } finally { await env.close(); }
});

test("V18-AUTH-001: a genuinely signed matter permits the unmodified protected workflow", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const { cw, actionId } = await preparedNotice(env);
    const response = await cw.execute(actionId);
    assert.equal(response.status, 200, response.text);
    assert.equal(response.body.decision, "PERMIT");
    await env.app.tick();
    assert.equal(await pgExecutions(env), 1);
  } finally { await env.close(); }
});
