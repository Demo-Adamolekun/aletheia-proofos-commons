// V21 mutation survivors — PostgreSQL coverage for the live production
// paths behind the 8 defects that survived the 39/47 run in
// evidence/v21/mutation-report.md.
//
// The SQLite mutants (#10-14, #16, #23, #29) are killed by the SQLite-mode
// tests in tests/unit/v21-mutation-survivors.test.ts. These tests kill the
// equivalent mutants planted in the code the PG gate actually executes:
//
//   PG snapshot ignores approval revocations    (snapshot-pg.ts)
//   PG snapshot ignores consent revocations    (snapshot-pg.ts)
//   PG snapshot skips chain attestation        (snapshot-pg.ts)
//   PG snapshot trusts roles at approval time  (snapshot-pg.ts)
//   PG policy integrity check disabled         (snapshot-pg.ts getActivePolicyPg)
//   PG dispatcher skips its pre-send re-check  (dispatcher-pg.ts recheckDispatchPg)
//   PG halted receipt always claims nothing was sent (dispatcher-pg.ts:172)
//   PG database trigger requiring PERMIT removed (migrations/pg/001_initial.sql)
//
// Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a disposable database
// (e.g. postgres://aletheia_migrator:PASSWORD@127.0.0.1:5432/aletheia_test_mut).
// Otherwise each test passes with a recorded skip.
//
// The policy-integrity test runs LAST: it publishes a broken policy v2 and
// restores v1 in a finally block, so no later test in this file (or suite)
// can see the broken version as active.

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decide } from "../../core/gate-decision.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { sealRecord } from "../../src/server/crypto/hash.js";
import { appendEventPg } from "../../src/server/proofspine/events-pg.js";
import { ManualClock, newId } from "../../src/server/util.js";
import { executeProtectedActionPg, type PgGateDeps } from "../../src/server/proofspine/execution-pg.js";
import { buildSnapshotPg } from "../../src/server/proofspine/snapshot-pg.js";
import { runPgOutbox } from "../../src/server/proofspine/dispatcher-pg.js";
import { seedPgGateFixture, type PgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";
import type { ApprovalRecord } from "../../src/server/domain/approvals.js";
import type { ConsentRecord, ConsentRevocationRecord } from "../../src/server/domain/consents.js";
import type { Delivery, Transport, TransportResult } from "../../src/server/transports/types.js";

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

interface Ctx {
  pg: PostgresDatabase;
  keystore: KeyStore;
  eventKeys: KeyStore;
  kek: NonNullable<ReturnType<typeof loadContentKek>>;
  clock: ManualClock;
}

let ctxPromise: Promise<Ctx> | null = null;

async function setup(t: { skip: (msg: string) => void }): Promise<Ctx | null> {
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  if (!ctxPromise) {
    ctxPromise = (async () => {
      const pg = new PostgresDatabase({ connectionString: url, max: 12 });
      await pg.connect();
      await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      const migrations = await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
      assert.ok(migrations.applied.length + migrations.verified.length >= 5);
      const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-mutation-survivors-"));
      const keystore = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString()).store;
      const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, new Date().toISOString()).store;
      const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
      assert.ok(kek);
      return { pg, keystore, eventKeys, kek, clock: new ManualClock("2026-11-20T15:00:00.000Z") };
    })();
  }
  return ctxPromise;
}

function depsFor(ctx: Ctx): PgGateDeps {
  return {
    pg: ctx.pg,
    keys: { releaseSigner: new FileKeyStoreAsyncSigner(ctx.keystore), eventKeys: ctx.eventKeys },
    contentKek: ctx.kek,
    now: () => ctx.clock.now(),
  };
}

function stubTransport(behaviour: (d: Delivery) => Promise<TransportResult> | TransportResult): { transport: Transport; sent: Delivery[] } {
  const sent: Delivery[] = [];
  const transport: Transport = {
    kind: "webhook",
    target: "https://example.invalid/hook",
    send: async (d) => {
      sent.push(d);
      return behaviour(d);
    },
  };
  return { transport, sent };
}

function fakeApp(ctx: Ctx, transport: Transport) {
  return {
    pgGate: depsFor(ctx),
    transport,
    config: { webhookTimeoutMs: 5000, dispatchMaxAttempts: 3, institutionName: "Test Legal Aid (synthetic)" },
  } as unknown as Parameters<typeof runPgOutbox>[0];
}

async function snapshotFor(ctx: Ctx, fx: PgGateFixture) {
  const evaluatedAt = new Date().toISOString();
  return ctx.pg.transaction((client) =>
    buildSnapshotPg(
      client,
      { eventKeys: ctx.eventKeys, contentKek: ctx.kek, evaluatedAt },
      { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworkerId },
    ),
  );
}

async function executeOnce(ctx: Ctx) {
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  // The fixture stamps rows with the wall clock; pin the test clock to wall
  // time so the gate does not see approvals "from the future".
  ctx.clock.set(new Date());
  const res = await executeProtectedActionPg(depsFor(ctx), {
    actionId: fx.actionId,
    requesterId: fx.caseworkerId,
    origin: "api",
    requestId: `req-pg-mut-${fx.actionId.slice(4, 12)}`,
    idempotencyKey: `pg-mut-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "PERMIT", JSON.stringify(res.reasons));
  assert.ok(res.executionId);
  return { fx, res };
}

/** Revoke one approval the way the API does: revocation row + chain event. */
async function revokeApprovalPg(ctx: Ctx, fx: PgGateFixture, approvalId: string): Promise<void> {
  const now = new Date().toISOString();
  const revocation = {
    schema: "aletheia.approval-revocation/v1",
    id: newId("arv"),
    approvalId,
    matterId: fx.matterId,
    revokedBy: fx.reviewerId,
    reason: "Withdrawn before dispatch.",
    revokedAt: now,
  };
  const sealed = sealRecord(revocation);
  await ctx.pg.transaction(async (client) => {
    await client.query(
      "INSERT INTO approval_revocations (id, approval_id, matter_id, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6)",
      [revocation.id, approvalId, fx.matterId, sealed.json, sealed.hash, now],
    );
    await appendEventPg(client, ctx.eventKeys, {
      scope: `matter:${fx.matterId}`,
      type: "approval.revoked",
      actor: { kind: "user", userId: fx.reviewerId },
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { approvalId, revocationId: revocation.id, recordHash: sealed.hash },
    });
  });
}

async function outboxRow(ctx: Ctx, executionId: string) {
  return ctx.pg.get<{ id: string; status: string; attempts: number; next_attempt_at: string; last_error: string | null }>(
    "SELECT * FROM outbox WHERE execution_id = $1",
    [executionId],
  );
}

// -------------------------------------------------------------------------------------------
// PG snapshot: approval revocations
// -------------------------------------------------------------------------------------------

test("pg mutation survivor: a revoked approval snapshots revoked=true and the gate denies", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const approval = await ctx.pg.get<{ id: string }>("SELECT id FROM approvals WHERE action_id = $1", [fx.actionId]);
  assert.ok(approval);
  await revokeApprovalPg(ctx, fx, approval.id);
  const { snapshot, policy } = await snapshotFor(ctx, fx);
  assert.equal(snapshot.approvals.length, 1);
  assert.equal(snapshot.approvals[0]?.revoked, true, "the PG snapshot must report the revocation");
  const result = decide(snapshot, policy.definition);
  assert.equal(result.decision, "DENY");
  assert.ok(result.reasons.includes("APPROVAL_REVOKED"), `expected APPROVAL_REVOKED, got ${result.reasons.join(", ")}`);
});

// -------------------------------------------------------------------------------------------
// PG snapshot: consent revocations
// -------------------------------------------------------------------------------------------

test("pg mutation survivor: a revoked consent snapshots revoked=true", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const now = new Date().toISOString();
  const consentRecord: ConsentRecord = {
    schema: "aletheia.consent/v1",
    id: newId("cns"),
    matterId: fx.matterId,
    subjectName: "Jordan Example",
    scope: ["send_client_notice"],
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    method: "written",
    evidenceReference: "synthetic-form-1",
    grantedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2027-01-01T00:00:00.000Z",
    recordedBy: fx.caseworkerId,
    recordedAt: now,
  };
  const sealed = sealRecord(consentRecord);
  await ctx.pg.transaction(async (client) => {
    await client.query("INSERT INTO consents (id, matter_id, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5)", [
      consentRecord.id, fx.matterId, sealed.json, sealed.hash, now,
    ]);
    await appendEventPg(client, ctx.eventKeys, {
      scope: `matter:${fx.matterId}`,
      type: "consent.recorded",
      actor: { kind: "user", userId: fx.caseworkerId },
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { consentId: consentRecord.id, recordHash: sealed.hash, scope: consentRecord.scope },
    });
  });
  const revocationRecord: ConsentRevocationRecord = {
    schema: "aletheia.consent-revocation/v1",
    id: newId("crv"),
    consentId: consentRecord.id,
    matterId: fx.matterId,
    revokedBy: fx.caseworkerId,
    reason: "Consent withdrawn.",
    revokedAt: now,
  };
  const revSealed = sealRecord(revocationRecord);
  await ctx.pg.transaction(async (client) => {
    await client.query(
      "INSERT INTO consent_revocations (id, consent_id, matter_id, record_json, record_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6)",
      [revocationRecord.id, consentRecord.id, fx.matterId, revSealed.json, revSealed.hash, now],
    );
    await appendEventPg(client, ctx.eventKeys, {
      scope: `matter:${fx.matterId}`,
      type: "consent.revoked",
      actor: { kind: "user", userId: fx.caseworkerId },
      occurredAt: now,
      subjectHash: revSealed.hash,
      payload: { consentId: consentRecord.id, revocationId: revocationRecord.id, recordHash: revSealed.hash },
    });
  });
  const { snapshot } = await snapshotFor(ctx, fx);
  assert.equal(snapshot.consents.length, 1);
  assert.equal(snapshot.consents[0]?.revoked, true, "the PG snapshot must report the consent revocation");
});

// -------------------------------------------------------------------------------------------
// PG snapshot: chain attestation of approvals
// -------------------------------------------------------------------------------------------

test("pg mutation survivor: an approval with no chain attestation snapshots chainEventPresent=false", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  // A second approval row, sealed correctly but with NO approval.recorded
  // event appended: its record hash verifies, but nothing in the matter
  // chain attests to it. A second reviewer is needed: the table enforces
  // one decision in effect per reviewer per action revision.
  const reviewer2 = newId("usr");
  const now = new Date().toISOString();
  await ctx.pg.run(
    "INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES ($1,$2,$3,'x','active',$4,$4)",
    [reviewer2, `reviewer2-pg-${reviewer2.slice(4, 12)}@test.invalid`, "Riley Reviewer Two", now],
  );
  await ctx.pg.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES ($1,$2,$3,$4)", [reviewer2, "reviewer", null, now]);
  const unattestedId = newId("apr");
  const approvalRecord: ApprovalRecord = {
    schema: "aletheia.approval/v1",
    id: unattestedId,
    matterId: fx.matterId,
    actionId: fx.actionId,
    actionRevision: 1,
    payloadHash: fx.contentHash,
    policyId: "release-policy",
    policyVersion: 1,
    reviewerId: reviewer2,
    reviewerName: "Riley Reviewer Two",
    reviewerRolesAtDecision: ["reviewer"],
    decision: "approve",
    rationale: "Second approval, no chain event.",
    createdAt: now,
    expiresAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
  };
  const sealed = sealRecord(approvalRecord);
  await ctx.pg.run(
    `INSERT INTO approvals (id, matter_id, action_id, action_revision, payload_hash, policy_id, policy_version, reviewer_id, decision, record_json, record_hash, created_at, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [unattestedId, fx.matterId, fx.actionId, 1, fx.contentHash, "release-policy", 1, reviewer2, "approve", sealed.json, sealed.hash, now, approvalRecord.expiresAt],
  );
  const { snapshot, policy } = await snapshotFor(ctx, fx);
  assert.equal(snapshot.approvals.length, 2);
  const unattested = snapshot.approvals.find((a) => a.id === unattestedId);
  assert.ok(unattested, "the unattested approval is in the snapshot");
  assert.equal(unattested.integrity.recordHashValid, true, "the sealed record itself still verifies");
  assert.equal(unattested.integrity.chainEventPresent, false, "no chain event attests to this approval");
  const result = decide(snapshot, policy.definition);
  assert.equal(result.decision, "DENY");
  assert.ok(result.reasons.includes("APPROVAL_INTEGRITY_FAILURE"), `expected APPROVAL_INTEGRITY_FAILURE, got ${result.reasons.join(", ")}`);
});

// -------------------------------------------------------------------------------------------
// PG snapshot: reviewer roles read now, not at approval time
// -------------------------------------------------------------------------------------------

test("pg mutation survivor: reviewer roles are read as they are now, not as at approval time", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  await ctx.pg.run("DELETE FROM user_roles WHERE user_id = $1 AND role = $2", [fx.reviewerId, "reviewer"]);
  const { snapshot, policy } = await snapshotFor(ctx, fx);
  assert.equal(snapshot.approvals.length, 1);
  assert.deepEqual(snapshot.approvals[0]?.reviewerRoles, [], "the reviewer no longer holds the reviewer role");
  const result = decide(snapshot, policy.definition);
  assert.equal(result.decision, "DENY");
  assert.ok(result.reasons.includes("APPROVER_NOT_AUTHORIZED"), `expected APPROVER_NOT_AUTHORIZED, got ${result.reasons.join(", ")}`);
});

// -------------------------------------------------------------------------------------------
// PG dispatcher: pre-send re-check
// -------------------------------------------------------------------------------------------

test("pg mutation survivor: revoking approval between execute and dispatch halts with DISPATCH_GATE_DENIED and no delivery", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { fx, res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  const approval = await ctx.pg.get<{ id: string }>("SELECT id FROM approvals WHERE action_id = $1", [fx.actionId]);
  assert.ok(approval);
  await revokeApprovalPg(ctx, fx, approval.id);
  const { transport, sent } = stubTransport(() => ({ ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "b".repeat(64), message: "" }));
  const processed = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processed, 1);
  assert.equal(sent.length, 0, "a HALTed release is never sent");
  const row = await outboxRow(ctx, executionId);
  assert.equal(row?.status, "cancelled");
  const exec = await ctx.pg.get<{ status: string }>("SELECT status FROM executions WHERE id = $1", [executionId]);
  assert.equal(exec?.status, "halted");
  const receipts = await ctx.pg.query<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = $1", [executionId]);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]?.outcome, "HALTED");
  const haltPayload = JSON.parse(receipts[0]?.envelope_json ?? "{}").payload as { outcomeDetail?: { code?: string } };
  assert.equal(haltPayload.outcomeDetail?.code, "DISPATCH_GATE_DENIED");
});

// -------------------------------------------------------------------------------------------
// PG dispatcher: halted-receipt code after unconfirmed attempts
// -------------------------------------------------------------------------------------------

test("pg mutation survivor: a halt after unconfirmed attempts honestly reports afterUnconfirmedAttempts", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const { fx, res } = await executeOnce(ctx);
  const executionId = res.executionId as string;
  // Stage one unconfirmed attempt: the claim below will be attempt 2.
  await ctx.pg.run("UPDATE outbox SET attempts = 1 WHERE execution_id = $1", [executionId]);
  const approval = await ctx.pg.get<{ id: string }>("SELECT id FROM approvals WHERE action_id = $1", [fx.actionId]);
  assert.ok(approval);
  await revokeApprovalPg(ctx, fx, approval.id);
  const { transport, sent } = stubTransport(() => ({ ok: true, code: "DELIVERED", httpStatus: 200, responseSha256: "b".repeat(64), message: "" }));
  const processed = await runPgOutbox(fakeApp(ctx, transport), "worker-test-1");
  assert.equal(processed, 1);
  assert.equal(sent.length, 0, "a HALTed release is never sent");
  const receipts = await ctx.pg.query<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = $1", [executionId]);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]?.outcome, "HALTED");
  const haltPayload = JSON.parse(receipts[0]?.envelope_json ?? "{}").payload as { outcomeDetail?: { code?: string; attempts?: number } };
  assert.equal(haltPayload.outcomeDetail?.code, "DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS", "a halt after unconfirmed tries must not claim nothing was sent");
  assert.equal(haltPayload.outcomeDetail?.attempts, 2);
});

// -------------------------------------------------------------------------------------------
// PG trigger: executions require a PERMIT evaluation
// -------------------------------------------------------------------------------------------

test("pg mutation survivor: an execution without a PERMIT evaluation is refused by the database", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const now = new Date().toISOString();
  // A DENY evaluation exists for this action, but no PERMIT one: the
  // executions_require_permit trigger must refuse the insert.
  const denyEvalId = newId("gev");
  await ctx.pg.run(
    "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES ($1,$2,$3,'execute','api','DENY','{}',$4,$5)",
    [denyEvalId, fx.matterId, fx.actionId, "0".repeat(64), now],
  );
  await assert.rejects(
    ctx.pg.run(
      "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,'api',$6,'pending_dispatch',$7,$7)",
      [newId("exe"), fx.actionId, fx.matterId, denyEvalId, fx.caseworkerId, `pg-mut-trig-${denyEvalId}`, now],
    ),
    /execution requires a PERMIT/,
  );
});

// -------------------------------------------------------------------------------------------
// PG policy integrity (getActivePolicyPg) — LAST: publishes a broken v2 and
// restores v1 in a finally block.
// -------------------------------------------------------------------------------------------

test("pg mutation survivor: a corrupted active policy version snapshots integrityVerified=false and the gate denies", async (t) => {
  const ctx = await setup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const row = await ctx.pg.get<{ definition_hash: string; record_json: string; record_hash: string; created_by: string | null; created_at: string }>(
    "SELECT definition_hash, record_json, record_hash, created_by, created_at FROM policy_versions WHERE policy_id = 'release-policy' AND version = 1",
  );
  assert.ok(row);
  assert.match(row.record_json, /"requiredApprovals":1/);
  // Publish the tampered definition as a NEW version 2 (policy_versions is
  // append-only) and activate it. The record_json no longer hashes to the
  // stored record_hash, so the snapshot must not trust it.
  const tampered = row.record_json.replace('"requiredApprovals":1', '"requiredApprovals":2');
  assert.notEqual(tampered, row.record_json, "the tamper must actually change the record");
  const now = new Date().toISOString();
  try {
    await ctx.pg.run(
      "INSERT INTO policy_versions (policy_id, version, definition_hash, record_json, record_hash, created_by, created_at) VALUES ('release-policy', 2, $1, $2, $3, $4, $5)",
      [row.definition_hash, tampered, row.record_hash, row.created_by, now],
    );
    await ctx.pg.run("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES ('release-policy', 2, NULL, $1)", [now]);
    const { snapshot, policy } = await snapshotFor(ctx, fx);
    assert.equal(policy.version, 2);
    assert.equal(policy.integrityVerified, false, "the corrupted version must not verify");
    assert.equal(snapshot.policy.integrityVerified, false);
    const result = decide(snapshot, policy.definition);
    assert.equal(result.decision, "DENY");
    assert.ok(result.reasons.includes("POLICY_INTEGRITY_FAILURE"), `expected POLICY_INTEGRITY_FAILURE, got ${result.reasons.join(", ")}`);
  } finally {
    // Restore v1 as the active version: drop the append-only guards, delete
    // the v2 activation and version, then re-create the guards.
    await ctx.pg.exec("DROP TRIGGER IF EXISTS policy_activations_no_change ON policy_activations");
    await ctx.pg.exec("DROP TRIGGER IF EXISTS policy_versions_no_change ON policy_versions");
    await ctx.pg.run("DELETE FROM policy_activations WHERE policy_id = 'release-policy' AND version = 2");
    await ctx.pg.run("DELETE FROM policy_versions WHERE policy_id = 'release-policy' AND version = 2");
    await ctx.pg.exec("CREATE TRIGGER policy_activations_no_change BEFORE UPDATE OR DELETE ON policy_activations FOR EACH ROW EXECUTE FUNCTION forbid_change()");
    await ctx.pg.exec("CREATE TRIGGER policy_versions_no_change BEFORE UPDATE OR DELETE ON policy_versions FOR EACH ROW EXECUTE FUNCTION forbid_change()");
    const active = await ctx.pg.get<{ version: number }>("SELECT version FROM policy_activations WHERE policy_id = 'release-policy' ORDER BY seq DESC LIMIT 1");
    assert.equal(Number(active?.version), 1, "v1 is active again after restore");
  }
});
