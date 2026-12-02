// Aletheia ProofOS v22 — adversarial release-gate tests.
//
// Pure part (runs anywhere): the gate denies a cross-tenant execution,
// legacy snapshots without tenant fields still permit, missing approvals
// and policy-integrity failures deny, a tampered stored record fails its
// hash check, and a revoked signing key rejects fresh envelopes.
//
// Postgres part (runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set, same
// pattern as tests/integration/postgres-gate.test.ts): the authorization
// row is persisted `executed` after a PERMIT and `denied` after a DENY,
// a cross-tenant execute DENYs, a duplicate idempotency key for a
// different action is a 422, a 10-way concurrent execute yields exactly
// one `executed` authorization + one execution, direct UPDATEs of
// gate_evaluations and illegal UPDATEs of release_authorizations are
// refused by their triggers, and a revoked signing key rejects a fresh
// evaluation envelope.

import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign as edSign } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decide, type GateSnapshot } from "../../core/gate-decision.js";
import { defaultPolicyDefinition } from "../../core/policy.js";
import { openRecord, sealRecord } from "../../src/server/crypto/hash.js";
import { signPayload, verifyEnvelope } from "../../src/server/crypto/signing.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { type KeyMetadata } from "../../src/server/crypto/keystore.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { executeProtectedActionPg } from "../../src/server/proofspine/execution-pg.js";
import { seedPgGateFixture } from "../../src/server/proofspine/pg-gate-fixture.js";

const T0 = "2026-11-20T15:00:00.000Z";
const LATER = "2026-11-21T15:00:00.000Z";
const policy = defaultPolicyDefinition();

function baseSnapshot(): GateSnapshot {
  return {
    schema: "aletheia.gate-input/v1",
    phase: "execute",
    evaluatedAt: T0,
    requester: { userId: "usr_cw", active: true, roles: ["caseworker"] },
    matter: { id: "mat_1", status: "open" },
    action: {
      id: "act_1",
      type: "send_client_notice",
      status: "submitted",
      revision: 2,
      payloadHash: "a".repeat(64),
      payloadIntact: true,
      recipient: { kind: "client", name: "Client", address: "client@example.invalid" },
      proposedBy: "usr_cw",
    },
    policy: { policyId: "release-policy", version: 1, definitionHash: "f".repeat(64), active: true, integrityVerified: true, activatedAt: "2026-11-01T00:00:00.000Z" },
    approvals: [
      {
        id: "apr_1",
        recordHash: "1".repeat(64),
        integrity: { recordHashValid: true, chainEventPresent: true },
        actionId: "act_1",
        actionRevision: 2,
        payloadHash: "a".repeat(64),
        policyId: "release-policy",
        policyVersion: 1,
        reviewerId: "usr_rv",
        reviewerActive: true,
        reviewerRoles: ["reviewer"],
        decision: "approve",
        createdAt: "2026-11-20T14:00:00.000Z",
        expiresAt: LATER,
        revoked: false,
      },
    ],
    consents: [],
    redaction: {
      findings: [{ category: "phone", fingerprint: "phone#1" }],
      reviews: [
        {
          id: "rdr_1",
          recordHash: "2".repeat(64),
          integrity: { recordHashValid: true, chainEventPresent: true },
          actionId: "act_1",
          actionRevision: 2,
          payloadHash: "a".repeat(64),
          reviewerId: "usr_rv",
          reviewerActive: true,
          reviewerRoles: ["reviewer"],
          decision: "cleared",
          acknowledgedFingerprints: ["phone#1"],
          createdAt: "2026-11-20T14:00:00.000Z",
        },
      ],
    },
    execution: { executionId: null, status: null },
  };
}

test("release-gate-v22 (pure): cross-tenant execution DENYs; legacy snapshots without tenants still PERMIT", () => {
  const permitted = decide(baseSnapshot(), policy);
  assert.equal(permitted.decision, "PERMIT", JSON.stringify(permitted.reasons));
  // Legacy snapshot: neither side carries a tenant — the check is skipped
  // and the old evaluation replays exactly.
  const legacy = baseSnapshot();
  assert.equal(decide(legacy, policy).decision, "PERMIT");
  // Tenant mismatch on either side DENYs, and only for that reason.
  const cross = baseSnapshot();
  cross.requester.tenantId = "tenant-a";
  cross.matter.tenantId = "tenant-b";
  const denied = decide(cross, policy);
  assert.equal(denied.decision, "DENY");
  assert.ok(denied.reasons.includes("REQUESTER_TENANT_MISMATCH"), JSON.stringify(denied.reasons));
  // Same tenant on both sides PERMITs.
  const same = baseSnapshot();
  same.requester.tenantId = "tenant-a";
  same.matter.tenantId = "tenant-a";
  assert.equal(decide(same, policy).decision, "PERMIT");
  // Only one side carrying a tenant is a legacy snapshot: no DENY.
  const half = baseSnapshot();
  half.matter.tenantId = "tenant-a";
  assert.equal(decide(half, policy).decision, "PERMIT");
});

test("release-gate-v22 (pure): missing approvals and policy-integrity failure DENY; tampered record fails openRecord", () => {
  const noApprovals = baseSnapshot();
  noApprovals.approvals = [];
  const denied = decide(noApprovals, policy);
  assert.equal(denied.decision, "DENY");
  assert.ok(denied.reasons.includes("APPROVAL_MISSING"), JSON.stringify(denied.reasons));
  const badPolicy = baseSnapshot();
  badPolicy.policy.integrityVerified = false;
  const deniedPolicy = decide(badPolicy, policy);
  assert.equal(deniedPolicy.decision, "DENY");
  assert.ok(deniedPolicy.reasons.includes("POLICY_INTEGRITY_FAILURE"), JSON.stringify(deniedPolicy.reasons));
  // A stored record whose JSON no longer hashes to its stored hash is not valid.
  const sealed = sealRecord({ schema: "aletheia.test/v1", id: "rec_1", value: "original" });
  assert.equal(openRecord(sealed.json, sealed.hash).valid, true);
  const tampered = JSON.parse(sealed.json) as Record<string, unknown>;
  tampered["value"] = "altered";
  assert.equal(openRecord(JSON.stringify(tampered), sealed.hash).valid, false, "a modified evidence record must fail its hash check");
  assert.equal(openRecord(sealed.json, "0".repeat(64)).valid, false, "a wrong stored hash must fail");
});

test("release-gate-v22 (pure): invalid signature, tampered payload and revoked key fail envelope verification", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x as string, "base64url");
  const keyId = `ed25519:${raw.toString("hex").slice(0, 32)}`;
  const meta: KeyMetadata = {
    keyId,
    alg: "Ed25519",
    publicKey: raw.toString("base64url"),
    fingerprint: raw.toString("hex"),
    status: "active" as const,
    validFrom: "2026-01-01T00:00:00.000Z",
    validUntil: null,
    revokedAt: null,
    revocationReason: null,
  };
  const store = {
    activeKeyId: keyId,
    sign: (message: Uint8Array) => ({ keyId, signature: edSign(null, message, privateKey) }),
  };
  const env = signPayload(store as never, { schema: "aletheia.release-gate-evaluation/v1", evaluationId: "gev_1" }, "2026-06-01T12:00:00.000Z");
  assert.deepEqual(verifyEnvelope(env, [meta], { nowIso: "2026-06-01T12:00:00.000Z" }), { valid: true, reason: "OK" });
  const tampered = structuredClone(env);
  (tampered.payload as { evaluationId: string }).evaluationId = "gev_2";
  assert.deepEqual(verifyEnvelope(tampered, [meta], { nowIso: "2026-06-01T12:00:00.000Z" }), { valid: false, reason: "BAD_SIGNATURE" });
  assert.deepEqual(verifyEnvelope(env, [{ ...meta, status: "revoked" as const }]), { valid: false, reason: "KEY_REVOKED" });
});

// -------------------------------------------------------------------------------- Postgres part

const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

interface GateTestCtx {
  pg: PostgresDatabase;
  keystore: KeyStore;
  eventKeys: KeyStore;
  kek: NonNullable<ReturnType<typeof loadContentKek>>;
}

let ctxPromise: Promise<GateTestCtx> | null = null;

async function pgSetup(t: { skip: (msg: string) => void }): Promise<GateTestCtx | null> {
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
      assert.ok(migrations.applied.length + migrations.verified.length >= 5, `expected 5 pg migrations, got ${JSON.stringify(migrations)}`);
      const dir = mkdtempSync(join(tmpdir(), "aletheia-pg-gate-v22-"));
      const keystore = KeyStore.initialize(join(dir, "keys"), null, new Date().toISOString()).store;
      const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, new Date().toISOString()).store;
      const kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
      assert.ok(kek);
      return { pg, keystore, eventKeys, kek };
    })();
  }
  return ctxPromise;
}

function gateDeps(ctx: GateTestCtx) {
  return { pg: ctx.pg, keys: { releaseSigner: new FileKeyStoreAsyncSigner(ctx.keystore), eventKeys: ctx.eventKeys }, contentKek: ctx.kek };
}

test("pg gate v22: PERMIT persists an executed authorization row; DENY persists a denied row", async (t) => {
  const ctx = await pgSetup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const res = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
    requestId: "req-v22-permit-1", idempotencyKey: `v22-permit-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "PERMIT");
  const auth = await ctx.pg.get<{ state: string; executions_used: number; execution_id: string; tenant_id: string; evaluation_id: string; action_digest: string }>(
    "SELECT * FROM release_authorizations WHERE evaluation_id = $1",
    [res.evaluationId],
  );
  assert.ok(auth, "no authorization row was minted for the PERMIT evaluation");
  assert.equal(auth?.state, "executed");
  assert.equal(Number(auth?.executions_used), 1);
  assert.equal(auth?.execution_id, res.executionId);
  assert.equal(auth?.tenant_id, "default");
  assert.equal(auth?.evaluation_id, res.evaluationId);

  const fxDeny = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek }, { approve: false });
  const denied = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fxDeny.actionId, requesterId: fxDeny.caseworkerId, origin: "api",
    requestId: "req-v22-deny-1", idempotencyKey: `v22-deny-${fxDeny.actionId.slice(4, 12)}`,
  });
  assert.equal(denied.decision, "DENY");
  const authDeny = await ctx.pg.get<{ state: string; executions_used: number; execution_id: string | null }>(
    "SELECT * FROM release_authorizations WHERE evaluation_id = $1",
    [denied.evaluationId],
  );
  assert.ok(authDeny, "no authorization row was minted for the DENY evaluation");
  assert.equal(authDeny?.state, "denied");
  assert.equal(Number(authDeny?.executions_used), 0);
  assert.equal(authDeny?.execution_id, null);
  assert.equal((await ctx.pg.query("SELECT * FROM executions WHERE action_id = $1", [fxDeny.actionId])).length, 0);
});

test("pg gate v22: cross-tenant execute DENYs with REQUESTER_TENANT_MISMATCH", async (t) => {
  const ctx = await pgSetup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  await ctx.pg.exec("INSERT INTO tenants (id, display_name, created_at) VALUES ('tenant-b', 'Tenant B', '2026-01-01T00:00:00.000Z') ON CONFLICT (id) DO NOTHING");
  await ctx.pg.query("UPDATE matters SET tenant_id = 'tenant-b' WHERE id = $1", [fx.matterId]);
  const res = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
    requestId: "req-v22-tenant-1", idempotencyKey: `v22-tenant-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "DENY");
  assert.ok(res.reasons.includes("REQUESTER_TENANT_MISMATCH"), JSON.stringify(res.reasons));
  const auth = await ctx.pg.get<{ state: string; tenant_id: string }>("SELECT * FROM release_authorizations WHERE evaluation_id = $1", [res.evaluationId]);
  assert.equal(auth?.state, "denied");
  assert.equal(auth?.tenant_id, "tenant-b", "the denied row is bound to the matter's tenant");
  assert.equal((await ctx.pg.query("SELECT * FROM executions WHERE action_id = $1", [fx.actionId])).length, 0);
});

test("pg gate v22: duplicate idempotency key for a different action is a 422; 10-way race yields one executed authorization", async (t) => {
  const ctx = await pgSetup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const key = `v22-idem-${fx.actionId.slice(4, 12)}`;
  const res = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api", requestId: "req-v22-idem-1", idempotencyKey: key,
  });
  assert.equal(res.decision, "PERMIT");
  const fx2 = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  await assert.rejects(
    executeProtectedActionPg(gateDeps(ctx), {
      actionId: fx2.actionId, requesterId: fx.caseworkerId, origin: "api", requestId: "req-v22-idem-2", idempotencyKey: key,
    }),
    /already used for a different action/,
  );

  const fxRace = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) =>
      executeProtectedActionPg(gateDeps(ctx), {
        actionId: fxRace.actionId, requesterId: fxRace.caseworkerId, origin: "api",
        requestId: `req-v22-race-${i}`, idempotencyKey: `v22-race-${fxRace.actionId.slice(4, 12)}-${i}`,
      }),
    ),
  );
  const fulfilled = results.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<{ decision: string }>).value);
  assert.equal(fulfilled.filter((r) => r.decision === "PERMIT").length, 1);
  assert.equal(fulfilled.filter((r) => r.decision === "DENY").length, 9);
  assert.equal((await ctx.pg.query("SELECT * FROM executions WHERE action_id = $1", [fxRace.actionId])).length, 1);
  const executedAuths = await ctx.pg.query("SELECT * FROM release_authorizations WHERE action_id = $1 AND state = 'executed'", [fxRace.actionId]);
  assert.equal(executedAuths.length, 1, "exactly one authorization may reach executed");
  const deniedAuths = await ctx.pg.query("SELECT * FROM release_authorizations WHERE action_id = $1 AND state = 'denied'", [fxRace.actionId]);
  assert.equal(deniedAuths.length, 9, "each losing racer mints a terminal denied row");
});

test("pg gate v22: direct UPDATE of gate_evaluations and illegal UPDATEs of release_authorizations are refused", async (t) => {
  const ctx = await pgSetup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek }, { approve: false });
  const denied = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
    requestId: "req-v22-guard-1", idempotencyKey: `v22-guard-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(denied.decision, "DENY");
  // Governance history is append-only: the evaluation row cannot be rewritten.
  await assert.rejects(ctx.pg.query("UPDATE gate_evaluations SET decision = 'PERMIT' WHERE id = $1", [denied.evaluationId]), /append-only/);
  await assert.rejects(ctx.pg.query("DELETE FROM gate_evaluations WHERE id = $1", [denied.evaluationId]), /append-only/);
  // A terminal denied authorization cannot move to authorized (no edge from denied).
  await assert.rejects(
    ctx.pg.query("UPDATE release_authorizations SET state = 'authorized' WHERE evaluation_id = $1", [denied.evaluationId]),
    /illegal authorization state transition/,
  );
  // Binding columns are immutable: the tenant cannot be re-pointed.
  await assert.rejects(
    ctx.pg.query("UPDATE release_authorizations SET tenant_id = 'tenant-b' WHERE evaluation_id = $1", [denied.evaluationId]),
    /binding columns are immutable/,
  );
  // DELETE is forbidden even for the migrator role: the trigger fires for every role.
  await assert.rejects(ctx.pg.query("DELETE FROM release_authorizations WHERE evaluation_id = $1", [denied.evaluationId]), /DELETE is forbidden/);
  // The row is untouched.
  const auth = await ctx.pg.get<{ state: string; tenant_id: string }>("SELECT * FROM release_authorizations WHERE evaluation_id = $1", [denied.evaluationId]);
  assert.equal(auth?.state, "denied");
  assert.equal(auth?.tenant_id, "default");
});

test("pg gate v22: a revoked signing key rejects a fresh evaluation envelope", async (t) => {
  const ctx = await pgSetup(t);
  if (!ctx) return;
  const fx = await seedPgGateFixture({ pg: ctx.pg, eventKeys: ctx.eventKeys, contentKek: ctx.kek });
  const res = await executeProtectedActionPg(gateDeps(ctx), {
    actionId: fx.actionId, requesterId: fx.caseworkerId, origin: "api",
    requestId: "req-v22-revkey-1", idempotencyKey: `v22-revkey-${fx.actionId.slice(4, 12)}`,
  });
  assert.equal(res.decision, "PERMIT");
  const ev = await ctx.pg.get<{ envelope_json: string }>("SELECT envelope_json FROM gate_evaluations WHERE id = $1", [res.evaluationId]);
  assert.equal(verifyEnvelope(JSON.parse(ev?.envelope_json ?? "{}"), ctx.keystore.list()).valid, true);
  ctx.keystore.revoke(ctx.keystore.activeKeyId, "adversarial test revocation", new Date().toISOString());
  assert.deepEqual(verifyEnvelope(JSON.parse(ev?.envelope_json ?? "{}"), ctx.keystore.list()), { valid: false, reason: "KEY_REVOKED" });
});
