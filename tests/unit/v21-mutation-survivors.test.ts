// V21 mutation survivors — SQLite-store coverage for the 8 defects that
// survived the 39/47 run in evidence/v21/mutation-report.md.
//
// The live production gate is Postgres (snapshot-pg / dispatcher-pg; see
// tests/integration/v21-mutation-survivors-pg.test.ts for its mutants), but
// the SQLite code these tests execute is still the code the mutants plant
// defects in — buildSnapshotAsync, checkVersionRow, the SQLite Dispatcher
// and the SQLite executions_require_permit trigger — and the SQLite-mode
// tests are the only tests that execute it. Each test below fails if the
// named control is removed; the file runs on fresh SqliteStores (no
// Postgres, no key service), so it is fast enough for the unit tier.
//
//   #10 snapshot ignores approval revocations
//   #11 snapshot ignores consent revocations
//   #12 snapshot skips chain attestation of approvals
//   #13 snapshot trusts roles recorded at approval time
//   #14 policy integrity check disabled (checkVersionRow)
//   #16 dispatcher skips its pre-send re-check
//   #23 database trigger requiring PERMIT removed (SQLite migration)
//   #29 halted receipt always claims nothing was sent
//
// Plus, from the v22 run #53 survivors list:
//   scan pattern with competing quantifiers (the pre-review date-of-birth
//   pattern in core/redaction-scan.js) — killed by the relative-timing test
//   at the end of this file; see its comment for why the kill is a timing
//   comparison and not a correctness assertion.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { decide } from "../../core/gate-decision.js";
import { scanText } from "../../core/redaction-scan.js";
import { loadConfig, type AppConfig } from "../../src/server/config.js";
import type { AppContext } from "../../src/server/context.js";
import { jsonLogger } from "../../src/server/context.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore, type Store } from "../../src/server/db/store.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { sealRecord } from "../../src/server/crypto/hash.js";
import { FileTransport } from "../../src/server/transports/transports.js";
import type { Transport } from "../../src/server/transports/types.js";
import { ManualClock, newId } from "../../src/server/util.js";
import type { SessionUser } from "../../src/server/auth/users.js";
import { installDefaultPolicyAsync, getActivePolicyAsync } from "../../src/server/domain/policies.js";
import { createMatterAsync } from "../../src/server/domain/matters.js";
import { createActionAsync, submitActionAsync } from "../../src/server/domain/actions.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { recordApprovalAsync, revokeApprovalAsync } from "../../src/server/domain/approvals.js";
import { recordConsentAsync, revokeConsentAsync } from "../../src/server/domain/consents.js";
import { buildSnapshotAsync } from "../../src/server/proofspine/snapshot.js";
import { persistEvaluationAsync } from "../../src/server/proofspine/records.js";
import { Dispatcher } from "../../src/server/proofspine/dispatcher.js";

const CONTENT =
  "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.";
const NOW = "2026-11-20T15:00:00.000Z";
const LATER = "2026-11-23T15:00:00.000Z";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();

function testConfig(dir: string): AppConfig {
  return loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    {
      passwordHash: { N: 1024, r: 8, p: 1 },
      cookieSecure: false,
      runWorkerInProcess: false,
      dbBusyTimeoutMs: 2000,
      sessionTtlMinutes: 7 * 24 * 60,
      sessionIdleMinutes: 24 * 60,
      institutionName: "Test Legal Aid (synthetic)",
    },
  );
}

interface StoreApp {
  app: AppContext;
  store: Store;
  keystore: KeyStore;
  eventKeys: KeyStore;
  dir: string;
  cleanup: () => Promise<void>;
}

async function makeSqliteApp(transport?: Transport): Promise<StoreApp> {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-mutation-survivors-"));
  const config = testConfig(dir);
  const clock = new ManualClock(NOW);
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(ROOT, "migrations"), NOW);
  const keystore = KeyStore.initialize(join(dir, "keys"), null, NOW).store;
  const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, NOW).store;
  const store = new SqliteStore(db);
  store.bindMatterEventSigner(eventKeys);
  const app = {
    config,
    db,
    store,
    keystore,
    releaseSigner: new FileKeyStoreAsyncSigner(keystore),
    clock,
    log: jsonLogger(process.stdout, true),
    advisors: new Map(),
    transport: transport ?? new FileTransport(join(dir, "deliveries")),
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  return {
    app,
    store,
    keystore,
    eventKeys,
    dir,
    cleanup: async () => {
      await store.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function seedUsers(store: Store, suffix: string): Promise<{ caseworker: string; reviewer: string }> {
  const cw = `usr_cw_${suffix}`;
  const rv = `usr_rv_${suffix}`;
  for (const [id, email, name, role] of [
    [cw, `cw-${suffix}@test.invalid`, "Case Worker", "caseworker"],
    [rv, `rv-${suffix}@test.invalid`, "Rev One", "reviewer"],
  ] as const) {
    await store.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)", id, email, name, NOW, NOW);
    await store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, id, NOW);
  }
  return { caseworker: cw, reviewer: rv };
}

/** Drive a matter/action to submitted + redaction-cleared + approved (PERMIT-shaped). */
async function seedPrepared(app: AppContext, suffix: string, opts: { approve?: boolean } = {}) {
  const users = await seedUsers(app.store, suffix);
  const actor = { kind: "user" as const, userId: users.caseworker };
  await installDefaultPolicyAsync(app, { kind: "system", userId: null });
  const matter = await createMatterAsync(
    app,
    { title: `Mutation survivor matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic survivor matter.", isSynthetic: true },
    actor,
  );
  const action = await createActionAsync(
    app,
    matter.id,
    { type: "send_client_notice", title: "Client notice", recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, content: CONTENT, recommendationId: null },
    actor,
  );
  await submitActionAsync(app, action.id, { expectedRevision: 1 }, actor);
  const reviewer = { id: users.reviewer, displayName: "Rev One", roles: ["reviewer"] } as unknown as SessionUser;
  await recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "No findings." }, reviewer);
  let approvalId: string | null = null;
  if (opts.approve !== false) {
    const approval = await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewer);
    approvalId = approval.id;
  }
  return { ...users, matterId: matter.id, actionId: action.id, reviewer, approvalId };
}

/** Build a snapshot, decide, and persist the evaluation (PERMIT expected). Returns the evaluation id. */
async function persistPermitEvaluation(app: AppContext, actionId: string, requesterId: string): Promise<string> {
  const { snapshot, policy } = await buildSnapshotAsync(app, { actionId, phase: "execute", requesterId });
  const result = decide(snapshot, policy.definition);
  assert.equal(result.decision, "PERMIT", `expected PERMIT, got ${result.decision}: ${result.reasons.join(", ")}`);
  const evaluationId = await app.store.transaction(async (tx) => {
    const persisted = await persistEvaluationAsync(tx, app.releaseSigner, app.store.eventKeys, { snapshot, result, origin: "api", requestId: `test:${actionId}` });
    return persisted.evaluationId;
  });
  return evaluationId;
}

async function seedExecution(app: AppContext, actionId: string, matterId: string, evaluationId: string, requesterId: string) {
  const executionId = newId("exe");
  await app.store.run(
    "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_dispatch', ?, ?)",
    executionId, actionId, matterId, evaluationId, requesterId, "api", `aletheia-${executionId}`, NOW, NOW,
  );
  const outboxId = newId("obx");
  await app.store.run(
    "INSERT INTO outbox (id, execution_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, 'pending', 0, ?, ?, ?)",
    outboxId, executionId, NOW, NOW, NOW,
  );
  await app.store.run("UPDATE actions SET status = 'executed', updated_at = ? WHERE id = ?", NOW, actionId);
  return { executionId, outboxId };
}

// -------------------------------------------------------------------------------------------
// #10 — snapshot ignores approval revocations
// -------------------------------------------------------------------------------------------

test("mutation survivor (sqlite snapshot): a revoked approval snapshots revoked=true and the gate denies", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `snap-rev-apr-${Date.now()}`);
    assert.ok(fx.approvalId);
    await revokeApprovalAsync(app, fx.approvalId, "Approval withdrawn.", fx.reviewer);
    const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
    assert.equal(snapshot.approvals.length, 1);
    assert.equal(snapshot.approvals[0]?.revoked, true, "the snapshot must report the revocation");
    const result = decide(snapshot, policy.definition);
    assert.equal(result.decision, "DENY");
    assert.ok(result.reasons.includes("APPROVAL_REVOKED"), `expected APPROVAL_REVOKED, got ${result.reasons.join(", ")}`);
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// #11 — snapshot ignores consent revocations
// -------------------------------------------------------------------------------------------

test("mutation survivor (sqlite snapshot): a revoked consent snapshots revoked=true", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `snap-rev-cns-${Date.now()}`);
    const actor = { kind: "user" as const, userId: fx.caseworker };
    const consent = await recordConsentAsync(
      app,
      fx.matterId,
      {
        subjectName: "Jordan Example",
        scope: ["send_client_notice"],
        recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
        method: "written",
        evidenceReference: "synthetic-form-1",
        grantedAt: null,
        expiresAt: null,
      },
      actor,
    );
    await revokeConsentAsync(app, consent.id, "Consent withdrawn.", actor);
    const { snapshot } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
    assert.equal(snapshot.consents.length, 1);
    assert.equal(snapshot.consents[0]?.revoked, true, "the snapshot must report the consent revocation");
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// #12 — snapshot skips chain attestation of approvals
// -------------------------------------------------------------------------------------------

test("mutation survivor (sqlite snapshot): an approval with no chain attestation snapshots chainEventPresent=false", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `snap-nochain-${Date.now()}`);
    // A second approval row, sealed correctly but with NO approval.recorded
    // event appended: its record hash verifies, but nothing in the matter
    // chain attests to it. A second reviewer is needed: the table enforces
    // one decision in effect per reviewer per action revision.
    const reviewer2 = `usr_rv2_${Date.now()}`;
    await app.store.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)", reviewer2, `rv2-${Date.now()}@test.invalid`, "Rev Two", NOW, NOW);
    await app.store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", reviewer2, "reviewer", reviewer2, NOW);
    const payloadHash = (await app.store.get<{ payload_hash: string }>("SELECT payload_hash FROM actions WHERE id = ?", fx.actionId))!.payload_hash;
    const unattestedId = newId("apr");
    const record = {
      schema: "aletheia.approval/v1",
      id: unattestedId,
      matterId: fx.matterId,
      actionId: fx.actionId,
      actionRevision: 1,
      payloadHash,
      policyId: "release-policy",
      policyVersion: 1,
      reviewerId: reviewer2,
      reviewerName: "Rev Two",
      reviewerRolesAtDecision: ["reviewer"],
      decision: "approve",
      rationale: "Second approval, no chain event.",
      createdAt: NOW,
      expiresAt: LATER,
    };
    const sealed = sealRecord(record);
    await app.store.run(
      "INSERT INTO approvals (id, matter_id, action_id, action_revision, payload_hash, policy_id, policy_version, reviewer_id, decision, record_json, record_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      unattestedId, fx.matterId, fx.actionId, 1, payloadHash, "release-policy", 1, reviewer2, "approve", sealed.json, sealed.hash, NOW, LATER,
    );
    const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
    assert.equal(snapshot.approvals.length, 2);
    const unattested = snapshot.approvals.find((a) => a.id === unattestedId);
    assert.ok(unattested, "the unattested approval is in the snapshot");
    assert.equal(unattested.integrity.recordHashValid, true, "the sealed record itself still verifies");
    assert.equal(unattested.integrity.chainEventPresent, false, "no chain event attests to this approval");
    const result = decide(snapshot, policy.definition);
    assert.equal(result.decision, "DENY");
    assert.ok(result.reasons.includes("APPROVAL_INTEGRITY_FAILURE"), `expected APPROVAL_INTEGRITY_FAILURE, got ${result.reasons.join(", ")}`);
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// #13 — snapshot trusts roles recorded at approval time
// -------------------------------------------------------------------------------------------

test("mutation survivor (sqlite snapshot): reviewer roles are read as they are now, not as at approval time", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `snap-roles-${Date.now()}`);
    await app.store.run("DELETE FROM user_roles WHERE user_id = ? AND role = ?", fx.reviewer.id, "reviewer");
    const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
    assert.equal(snapshot.approvals.length, 1);
    assert.deepEqual(snapshot.approvals[0]?.reviewerRoles, [], "the reviewer no longer holds the reviewer role");
    const result = decide(snapshot, policy.definition);
    assert.equal(result.decision, "DENY");
    assert.ok(result.reasons.includes("APPROVER_NOT_AUTHORIZED"), `expected APPROVER_NOT_AUTHORIZED, got ${result.reasons.join(", ")}`);
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// #14 — policy integrity check disabled (checkVersionRow)
// -------------------------------------------------------------------------------------------

test("mutation survivor (sqlite policy): a corrupted active policy version loads with integrityVerified=false and the gate denies", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `policy-corrupt-${Date.now()}`);
    const v1 = await app.store.get<{ definition_hash: string; record_json: string; record_hash: string; created_by: string | null; created_at: string }>(
      "SELECT definition_hash, record_json, record_hash, created_by, created_at FROM policy_versions WHERE policy_id = 'release-policy' AND version = 1",
    );
    assert.ok(v1);
    assert.match(v1.record_json, /"requiredApprovals":1/);
    // Publish the tampered definition as a NEW version 2 (policy_versions
    // is append-only) and activate it. The record_json no longer hashes
    // to the stored record_hash, so openRecord reports invalid.
    const tampered = v1.record_json.replace('"requiredApprovals":1', '"requiredApprovals":2');
    assert.notEqual(tampered, v1.record_json, "the tamper must actually change the record");
    await app.store.run(
      "INSERT INTO policy_versions (policy_id, version, definition_hash, record_json, record_hash, created_by, created_at) VALUES ('release-policy', 2, ?, ?, ?, ?, ?)",
      v1.definition_hash, tampered, v1.record_hash, v1.created_by, NOW,
    );
    await app.store.run("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES ('release-policy', 2, NULL, ?)", NOW);
    // Direct load: the active version is corrupt.
    const active = await getActivePolicyAsync(app.store);
    assert.equal(active.version, 2);
    assert.equal(active.integrityVerified, false, "the corrupted version must not verify");
    // And the gate denies on the snapshot built from it.
    const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
    assert.equal(policy.integrityVerified, false);
    assert.equal(snapshot.policy.integrityVerified, false);
    const result = decide(snapshot, policy.definition);
    assert.equal(result.decision, "DENY");
    assert.ok(result.reasons.includes("POLICY_INTEGRITY_FAILURE"), `expected POLICY_INTEGRITY_FAILURE, got ${result.reasons.join(", ")}`);
    // Activating the corrupted version is refused, not silently stored.
    await assert.rejects(
      (async () => {
        const { activatePolicyVersionAsync } = await import("../../src/server/domain/policies.js");
        await activatePolicyVersionAsync(app, "release-policy", 2, { kind: "system", userId: null });
      })(),
      (e: unknown) => (e as { code?: string }).code === "POLICY_INTEGRITY_FAILURE",
    );
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// #16 — dispatcher skips its pre-send re-check
// -------------------------------------------------------------------------------------------

test("mutation survivor (sqlite dispatcher): revoked approval halts with DISPATCH_GATE_DENIED and no delivery", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `disp-halt-${Date.now()}`);
    assert.ok(fx.approvalId);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    await revokeApprovalAsync(app, fx.approvalId, "Approval withdrawn.", fx.reviewer);
    const processed = await new Dispatcher(app, "worker-test").runOnce();
    assert.equal(processed, 1);
    assert.equal(readdirSync(join(made.dir, "deliveries")).length, 0, "a HALTed release is never sent");
    const receipt = await app.store.get<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = ?", executionId);
    assert.equal(receipt?.outcome, "HALTED");
    assert.equal((JSON.parse(receipt!.envelope_json).payload.outcomeDetail as { code: string }).code, "DISPATCH_GATE_DENIED");
    const action = await app.store.get<{ status: string }>("SELECT status FROM actions WHERE id = ?", fx.actionId);
    assert.equal(action?.status, "halted");
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// #29 — halted receipt always claims nothing was sent
// -------------------------------------------------------------------------------------------

test("mutation survivor (sqlite dispatcher): a halt after unconfirmed attempts honestly reports afterUnconfirmedAttempts", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `disp-halt2-${Date.now()}`);
    assert.ok(fx.approvalId);
    const evaluationId = await persistPermitEvaluation(app, fx.actionId, fx.caseworker);
    const { executionId, outboxId } = await seedExecution(app, fx.actionId, fx.matterId, evaluationId, fx.caseworker);
    // Attempt 1: the gate passes, then the send crashes before confirmation.
    let crash = true;
    const crashing = new Dispatcher(app, "worker-test", {
      beforeSend: () => {
        if (crash) {
          crash = false;
          throw new Error("simulated worker crash after the dispatch gate, before the send completed");
        }
      },
    });
    assert.equal(await crashing.runOnce(), 1);
    assert.equal(readdirSync(join(made.dir, "deliveries")).length, 0);
    const afterCrash = await app.store.get<{ status: string; attempts: number }>("SELECT status, attempts FROM outbox WHERE id = ?", outboxId);
    assert.equal(afterCrash?.status, "pending");
    assert.equal(Number(afterCrash?.attempts), 1);
    // Authorization is withdrawn before the retry; the backoff has not
    // elapsed on the frozen clock, so make the message due again.
    await revokeApprovalAsync(app, fx.approvalId, "Approval withdrawn before the retry.", fx.reviewer);
    await app.store.run("UPDATE outbox SET next_attempt_at = ? WHERE id = ?", NOW, outboxId);
    assert.equal(await new Dispatcher(app, "worker-test").runOnce(), 1);
    const receipt = await app.store.get<{ outcome: string; envelope_json: string }>("SELECT outcome, envelope_json FROM export_receipts WHERE execution_id = ?", executionId);
    assert.equal(receipt?.outcome, "HALTED");
    const detail = JSON.parse(receipt!.envelope_json).payload.outcomeDetail as { code: string; attempts: number };
    assert.equal(detail.code, "DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS", "a halt after unconfirmed tries must not claim nothing was sent");
    assert.equal(detail.attempts, 2);
    assert.equal(readdirSync(join(made.dir, "deliveries")).length, 0);
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// #23 — database trigger requiring PERMIT removed (SQLite migration)
// -------------------------------------------------------------------------------------------

test("mutation survivor (sqlite trigger): an execution without a PERMIT evaluation is refused by the database", async () => {
  const made = await makeSqliteApp();
  try {
    const { app } = made;
    const fx = await seedPrepared(app, `trig-${Date.now()}`);
    // A DENY evaluation exists for this action, but no PERMIT one: the
    // executions_require_permit trigger must refuse the insert.
    const denyEvalId = newId("gev");
    await app.store.run(
      "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES (?, ?, ?, 'execute', 'api', 'DENY', '{}', ?, ?)",
      denyEvalId, fx.matterId, fx.actionId, "0".repeat(64), NOW,
    );
    await assert.rejects(
      app.store.run(
        "INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'api', ?, 'pending_dispatch', ?, ?)",
        newId("exe"), fx.actionId, fx.matterId, denyEvalId, fx.caseworker, `trig-${denyEvalId}`, NOW, NOW,
      ),
      /execution requires a PERMIT/,
    );
  } finally {
    await made.cleanup();
  }
});

// -------------------------------------------------------------------------------------------
// Scan pattern with competing quantifiers (the pre-review date-of-birth pattern)
// -------------------------------------------------------------------------------------------

test("mutation survivor (scan): the date-of-birth separator pattern has no competing quantifiers", () => {
  // WHY THIS KILL IS A TIMING COMPARISON, NOT A CORRECTNESS ASSERTION: the
  // mutant pattern "[ \t]*[:\-]?[ \t]*\d{1,2}[/.\-]" accepts exactly the same
  // strings, with exactly the same match spans, as the shipped pattern
  // "(?:[ \t]*[:\-])?[ \t]*\d{1,2}[/.\-]" — both are "spaces, optionally one
  // ':'/'-' separator, spaces, digits". That equivalence was checked by
  // brute force (532 structured separator/date combinations plus 200,000
  // fuzzed inputs: zero differing results), so NO input can distinguish the
  // two patterns by scan result. The mutant's only defect is algorithmic:
  // its two adjacent [ \t]* quantifiers compete for the same space run, so
  // a long run with no separator and no following date backtracks
  // quadratically (~2,200 ms at 50,000 spaces locally) where the shipped
  // pattern is linear (~1 ms).
  //
  // WHY RELATIVE, NOT THE OLD ABSOLUTE BUDGET: the pre-existing kill in
  // redaction-performance.test.ts asserts an absolute worst-case of
  // 1,000 ms. That is hardware-calibrated: on this (throttled) machine the
  // mutant's worst crafted input takes ~4,200 ms and is caught, but a CI
  // runner only a few times faster puts the same mutant under 1,000 ms —
  // which is how it survived CI run #53 while baseline stayed green.
  // Comparing the adversarial scan against a same-length benign control
  // measured in the same process and run removes the hardware/load factor:
  // both timings scale together, while the mutant's quadratic cost stays
  // orders of magnitude above its control. Minimum-of-3 discards transient
  // load spikes. Margins measured locally: shipped pattern ~0.7 ms vs
  // ~0.3 ms control (bound ~62 ms); mutant ~2,217 ms vs ~0.4 ms control
  // (bound ~66 ms) — the mutant would need a >30x faster machine than this
  // one to slip under the bound.
  const adversarial = `DOB${" ".repeat(49_996)}x`;
  const control = "a".repeat(adversarial.length);
  assert.equal(adversarial.length, 50_000);
  // Correctness anchors: neither text contains a date (the mutant agrees —
  // it must, per the equivalence above), and the detector still fires on a
  // real date of birth, so a "kill" cannot be faked by a broken detector.
  assert.deepEqual(scanText(adversarial), []);
  assert.deepEqual(scanText(control), []);
  assert.ok(scanText("DOB: 1/2/1990").some((f) => f.category === "date_of_birth"), "the DOB detector must still flag a real date");
  const minMs = (text: string): number => {
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3; i += 1) {
      const t0 = performance.now();
      scanText(text);
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  };
  const adversarialMs = minMs(adversarial);
  const controlMs = minMs(control);
  assert.ok(
    adversarialMs <= 40 * controlMs + 50,
    `scanning a DOB label followed by a 50,000-character space run took ${adversarialMs.toFixed(1)} ms vs ${controlMs.toFixed(1)} ms for a same-length benign control; the date-of-birth separator pattern must not backtrack quadratically (competing quantifiers)`,
  );
});
