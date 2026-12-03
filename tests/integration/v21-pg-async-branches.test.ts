// v21 testing slice — Async (*Async) domain variants (V18-TEST-001).
//
// The sibling Postgres-cutover slice doubled the domain files with *Async
// variants on app.store; the sync halves were covered but the Async halves
// were not (per-file line coverage 50-68% on the fresh tree). These tests
// target the Async validation/error branches, mostly on the harness
// SqliteStore (fast, no PG), plus one full flow on a real PostgresStore.
//
// Runs ONLY the PG flow when ALETHEIA_TEST_POSTGRES_URL is set to a
// disposable database; the SQLite tests always run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { startTestEnv, NOTICE_TEXT, testDb } from "../helpers/harness.js";
import { AppError, newId } from "../../src/server/util.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { PostgresStore } from "../../src/server/db/store.js";
import { loadContentKek } from "../../src/server/crypto/envelope.js";
import { putContentAsync, getContentAsync, putEncryptedContentAsync, getEncryptedContentAsync } from "../../src/server/domain/contents.js";
import { createMatterAsync, getMatterRowAsync, listMattersAsync, canAccessMatterAsync, assertMatterAccessAsync, updateMatterAsync, grantMatterAccessAsync, revokeMatterAccessAsync, listMattersForAsync, setMatterWallAsync, listMatterAclAsync } from "../../src/server/domain/matters.js";
import { installDefaultPolicyAsync, getActivePolicyAsync, createPolicyVersionAsync, activatePolicyVersionAsync, listPolicyVersionsAsync, getPolicyVersionAsync } from "../../src/server/domain/policies.js";
import { createActionAsync, getActionRowAsync, submitActionAsync, reviseActionAsync, withdrawActionAsync, cancelActionAsync, applyRedactionsToActionAsync, listActionsAsync } from "../../src/server/domain/actions.js";
import { recordApprovalAsync, revokeApprovalAsync, listApprovalsAsync } from "../../src/server/domain/approvals.js";
import { recordConsentAsync, revokeConsentAsync, listConsentsAsync } from "../../src/server/domain/consents.js";
import { recordHumanRecommendationAsync, listRecommendationsAsync, getRecommendationAsync, generateRecommendationAsync } from "../../src/server/domain/recommendations.js";
import { findingsForActionAsync, recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { scanText } from "../../core/redaction-scan.js";
import { defaultPolicyDefinition } from "../../core/policy.js";
import type { AppContext } from "../../src/server/context.js";
import type { SessionUser } from "../../src/server/auth/users.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function asUser(id: string, roles: string[], displayName = "Test User"): SessionUser {
  return { id, displayName, roles } as unknown as SessionUser;
}
function throwsCode(p: Promise<unknown>, code: string) {
  return assert.rejects(p, (e: unknown) => e instanceof AppError && e.code === code);
}
function kek() {
  const k = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  assert.ok(k);
  return k;
}

async function sqliteApp() {
  const env = await startTestEnv();
  const app = env.app.context;
  const cw = { kind: "user" as const, userId: env.users.caseworker.id };
  const reviewer = asUser(env.users.reviewer1.id, ["reviewer"]);
  await installDefaultPolicyAsync(app, { kind: "system", userId: null });
  return { env, app, cw, reviewer };
}

async function matterWithAction(app: AppContext, actor: { kind: "user"; userId: string }, content: string = NOTICE_TEXT) {
  const matter = await createMatterAsync(app, { title: "SYNTHETIC async matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true }, actor);
  const action = await createActionAsync(app, matter.id, {
    type: "send_client_notice",
    title: "Advice letter",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content,
    recommendationId: null,
  }, actor);
  return { matter, action };
}

async function submittedAction(app: AppContext, actor: { kind: "user"; userId: string }) {
  const { matter, action } = await matterWithAction(app, actor);
  const submitted = await submitActionAsync(app, action.id, { expectedRevision: 1 }, actor);
  return { matter, action, submitted };
}

// ---------------------------------------------------------------------------
// contents Async
// ---------------------------------------------------------------------------

test("contents Async: validation, round-trip, tampered and missing rows", async () => {
  const { env, app } = await sqliteApp();
  try {
    const db = app.store;
    const now = env.clock.now().toISOString();
    await throwsCode(putContentAsync(db, "", now), "CONTENT_REQUIRED");
    await throwsCode(putContentAsync(db, "x".repeat(50_001), now), "CONTENT_TOO_LONG");
    const body = "Synthetic async content body. No client data.";
    const hash = await putContentAsync(db, body, now);
    assert.deepEqual(await getContentAsync(db, hash), { body, intact: true });
    assert.equal(await getContentAsync(db, "f".repeat(64)), null);
    // A row whose body does not match its hash reports intact false
    // (inserted directly: contents is append-only, so the mismatched row
    // is a fresh hash, never an update).
    await db.run("INSERT INTO contents (sha256, body, created_at) VALUES (?, ?, ?)", "e".repeat(64), body, now);
    assert.deepEqual(await getContentAsync(db, "e".repeat(64)), { body, intact: false });
    // Envelope copies.
    const k = kek();
    await throwsCode(putEncryptedContentAsync(db, "never stored", k, now), "CONTENT_NOT_FOUND");
    assert.equal(await getEncryptedContentAsync(db, "0".repeat(64), k), null);
    const envelope = await putEncryptedContentAsync(db, body, k, now);
    assert.equal(envelope.kekId, k.id);
    const back = await getEncryptedContentAsync(db, hash, k);
    assert.deepEqual(back, { body, intact: true });
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// matters Async
// ---------------------------------------------------------------------------

test("matters Async: create/read/list/access/update", async () => {
  const { env, app, cw } = await sqliteApp();
  try {
    const db = app.store;
    const matter = await createMatterAsync(app, { title: "Async matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true }, cw);
    assert.equal(matter.status, "open");
    assert.equal((await getMatterRowAsync(db, matter.id)).id, matter.id);
    await assert.rejects(getMatterRowAsync(db, "mat_nope"), (e: unknown) => e instanceof AppError && e.status === 404);
    assert.equal((await listMattersAsync(db)).some((m) => m.id === matter.id), true);
    assert.equal(await canAccessMatterAsync(db, cw.userId, ["caseworker"], matter.id), true);
    // With no ethical wall, anyone can access; with the wall on, only the
    // ACL (and admins) can. The creator is on the ACL from the start.
    assert.equal(await canAccessMatterAsync(db, "usr_nope", ["caseworker"], matter.id), true);
    await setMatterWallAsync(app, matter.id, { enabled: true }, cw);
    assert.equal(await canAccessMatterAsync(db, "usr_nope", ["caseworker"], matter.id), false);
    assert.equal(await canAccessMatterAsync(db, cw.userId, ["caseworker"], matter.id), true);
    assert.equal(await canAccessMatterAsync(db, env.users.admin.id, ["admin"], matter.id), true);
    await assert.rejects(assertMatterAccessAsync(db, { id: "usr_nope", roles: ["caseworker"] }, matter.id), (e: unknown) => e instanceof AppError && e.status === 404);
    assert.equal((await listMatterAclAsync(db, matter.id)).some((a) => a.userId === cw.userId), true);
    // Access list: grant, list, revoke — with the wall still ON, the ACL
    // actually gates access (with the wall off everyone can access).
    // Access list: grant, list, revoke.
    await grantMatterAccessAsync(app, matter.id, env.users.reviewer1.id, cw);
    assert.equal((await listMattersForAsync(db, { id: env.users.reviewer1.id, roles: ["reviewer"] })).some((m) => m.id === matter.id), true);
    await revokeMatterAccessAsync(app, matter.id, env.users.reviewer1.id, cw);
    assert.equal((await listMattersForAsync(db, { id: env.users.reviewer1.id, roles: ["reviewer"] })).some((m) => m.id === matter.id), false);
    // Update with the wrong row version conflicts; the right one applies.
    const updated = await updateMatterAsync(app, matter.id, { title: "Async matter (renamed)", expectedRowVersion: 1 }, cw);
    assert.equal(updated.title, "Async matter (renamed)");
    assert.equal(updated.rowVersion, 2);
    await assert.rejects(updateMatterAsync(app, matter.id, { title: "stale", expectedRowVersion: 1 }, cw), (e: unknown) => e instanceof AppError && e.code === "STALE_VERSION");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// policies Async
// ---------------------------------------------------------------------------

test("policies Async: install is idempotent; version create/activate/list/get", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const db = app.store;
    const first = await installDefaultPolicyAsync(app, { kind: "system", userId: null });
    assert.equal(first.policyId, "release-policy");
    assert.equal(first.version, 1);
    const second = await installDefaultPolicyAsync(app, { kind: "system", userId: null });
    assert.equal(second.version, 1);
    const active = await getActivePolicyAsync(db);
    assert.equal(active.integrityVerified, true);
    // No activation: the active-policy read fails closed. The harness
    // installs the default policy at init, so remove the activation for
    // this check (append-only guard dropped and restored in this
    // disposable database).
    const activationRow = testDb(app).get<{ policy_id: string; version: number; activated_by: string | null; activated_at: string }>(
      "SELECT policy_id, version, activated_by, activated_at FROM policy_activations WHERE policy_id = 'release-policy' ORDER BY seq DESC LIMIT 1",
    );
    assert.ok(activationRow);
    try {
      testDb(app).run("DROP TRIGGER policy_activations_no_delete");
      testDb(app).run("DELETE FROM policy_activations WHERE policy_id = 'release-policy'");
      await throwsCode(getActivePolicyAsync(db), "POLICY_UNAVAILABLE");
    } finally {
      testDb(app).run("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES (?, ?, ?, ?)", activationRow.policy_id, activationRow.version, activationRow.activated_by, activationRow.activated_at);
      testDb(app).run("CREATE TRIGGER policy_activations_no_delete BEFORE DELETE ON policy_activations BEGIN SELECT RAISE(ABORT, 'policy activations are append-only'); END;");
    }
    // Publish a v2 with a stricter floor and activate it. Note: the Async
    // installer always creates a NEW version and then re-activates version
    // 1, so the next version number is MAX+1, not 2 — assert relative to
    // the versions already present rather than assuming a fixed number.
    const def = defaultPolicyDefinition();
    const v2def = { ...def, actionRules: { ...def.actionRules, send_client_notice: { ...def.actionRules.send_client_notice, requiredApprovals: 2 } } };
    const before = await listPolicyVersionsAsync(db);
    const maxBefore = Math.max(...before.map((v) => v.version));
    const created = await createPolicyVersionAsync(app, "release-policy", v2def, { kind: "system", userId: null });
    assert.equal(created.version, maxBefore + 1);
    const activated = await activatePolicyVersionAsync(app, "release-policy", created.version, { kind: "system", userId: null });
    assert.equal(activated.version, created.version);
    assert.equal(activated.definition.actionRules.send_client_notice?.requiredApprovals, 2);
    // List/get: every created version is listed, the newest is active,
    // and version 99 does not exist.
    const versions = await listPolicyVersionsAsync(db);
    assert.ok(versions.some((v) => v.version === created.version && v.active));
    assert.ok(versions.some((v) => v.version === 1 && !v.active));
    const fetched = await getPolicyVersionAsync(db, "release-policy", created.version);
    assert.ok(fetched);
    assert.equal(fetched.integrityVerified, true);
    assert.equal(await getPolicyVersionAsync(db, "release-policy", 99), null);
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// actions Async
// ---------------------------------------------------------------------------

test("actions Async: create/submit/revise/withdraw/cancel/redact + not-found reads", async () => {
  const { env, app, cw, reviewer } = await sqliteApp();
  try {
    const db = app.store;
    const { matter, action } = await matterWithAction(app, cw);
    assert.equal((await getActionRowAsync(db, action.id)).status, "draft");
    await assert.rejects(getActionRowAsync(db, "act_nope"), (e: unknown) => e instanceof AppError && e.status === 404);
    assert.equal((await listActionsAsync(db, matter.id)).length, 1);
    // Revise with a stale revision conflicts; a real edit applies.
    await throwsCode(reviseActionAsync(app, action.id, { title: "Changed", expectedRevision: 99 }, cw), "STALE_REVISION");
    const revised = await reviseActionAsync(app, action.id, { title: "Advice letter (revised)", expectedRevision: 1 }, cw);
    assert.equal(revised.revision, 2);
    // Redactions: unknown findings, none selected, then a real redaction.
    const findings = scanText(NOTICE_TEXT);
    assert.ok(findings.length >= 1);
    const fp = findings[0]?.fingerprint;
    assert.ok(fp);
    await throwsCode(applyRedactionsToActionAsync(app, action.id, { fingerprints: ["nope"], expectedRevision: 2 }, cw), "UNKNOWN_FINDINGS");
    await throwsCode(applyRedactionsToActionAsync(app, action.id, { fingerprints: [], expectedRevision: 2 }, cw), "NO_FINDINGS_SELECTED");
    const redacted = await applyRedactionsToActionAsync(app, action.id, { fingerprints: [fp], expectedRevision: 2 }, cw);
    assert.equal(redacted.revision, 3);
    // Submit with a stale revision conflicts; the right one submits.
    await throwsCode(submitActionAsync(app, action.id, { expectedRevision: 1 }, cw), "STALE_REVISION");
    const submitted = await submitActionAsync(app, action.id, { expectedRevision: 3 }, cw);
    assert.equal(submitted.status, "submitted");
    await throwsCode(submitActionAsync(app, action.id, { expectedRevision: 3 }, cw), "ACTION_NOT_DRAFT");
    // Withdraw returns the action to draft; cancel then removes it.
    const withdrawn = await withdrawActionAsync(app, action.id, cw);
    assert.equal(withdrawn.status, "draft");
    const cancelled = await cancelActionAsync(app, action.id, "no longer needed", cw, ["caseworker"]);
    assert.equal(cancelled.status, "cancelled");
    await throwsCode(cancelActionAsync(app, action.id, "again", cw, ["caseworker"]), "ACTION_NOT_CANCELLABLE");
    // A second action: cancel forbidden for a non-proposer non-reviewer.
    const { action: action2 } = await matterWithAction(app, cw);
    const other = { kind: "user" as const, userId: env.users.caseworker2.id };
    await assert.rejects(cancelActionAsync(app, action2.id, "not mine", other, ["caseworker"]), (e: unknown) => e instanceof AppError && e.status === 403);
    void reviewer;
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// approvals Async
// ---------------------------------------------------------------------------

test("approvals Async: rationale, submitted-only, stale revision, self-approval, already-decided, revoke", async () => {
  const { env, app, cw, reviewer } = await sqliteApp();
  try {
    const { action } = await submittedAction(app, cw);
    // Rationale too short.
    await throwsCode(recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "ok" }, reviewer), "RATIONALE_REQUIRED");
    // Stale revision.
    await throwsCode(recordApprovalAsync(app, action.id, { expectedRevision: 99, decision: "approve", rationale: "Looks correct." }, reviewer), "STALE_REVISION");
    // Self-approval is refused (the proposer is the caseworker).
    const proposer = asUser(env.users.caseworker.id, ["caseworker", "reviewer"]);
    await throwsCode(recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, proposer), "SELF_APPROVAL_NOT_PERMITTED");
    // A real approval, then the same reviewer cannot decide twice.
    const approval = await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewer);
    assert.equal(approval.decision, "approve");
    await throwsCode(recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "reject", rationale: "Changed my mind." }, reviewer), "ALREADY_DECIDED");
    const listed = await listApprovalsAsync(app.store, action.id);
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.revocation, null);
    // Revoke, then the listing shows the revocation; a second revoke conflicts.
    const rev = await revokeApprovalAsync(app, approval.id, "approval withdrawn", reviewer);
    assert.equal(rev.approvalId, approval.id);
    assert.equal((await listApprovalsAsync(app.store, action.id))[0]?.revocation?.id, rev.id);
    await throwsCode(revokeApprovalAsync(app, approval.id, "again", reviewer), "ALREADY_REVOKED");
    await assert.rejects(revokeApprovalAsync(app, "apr_nope", "x", reviewer), (e: unknown) => e instanceof AppError && e.status === 404);
    // Approving a draft (not submitted) action conflicts.
    const { action: draft } = await matterWithAction(app, cw);
    await throwsCode(recordApprovalAsync(app, draft.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewer), "ACTION_NOT_SUBMITTED");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// consents Async
// ---------------------------------------------------------------------------

test("consents Async: validation, revoke, list statuses", async () => {
  const { env, app, cw } = await sqliteApp();
  try {
    const matter = await createMatterAsync(app, { title: "Async consent matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true }, cw);
    const base = {
      subjectName: "Jordan Example",
      scope: ["send_client_notice"],
      recipient: null,
      method: "written" as const,
      evidenceReference: "FORM-1",
      grantedAt: null,
      expiresAt: null,
    };
    await throwsCode(recordConsentAsync(app, matter.id, { ...base, scope: [] }, cw), "INVALID_SCOPE");
    await throwsCode(recordConsentAsync(app, matter.id, { ...base, scope: ["bogus"] }, cw), "INVALID_SCOPE");
    await throwsCode(recordConsentAsync(app, matter.id, { ...base, grantedAt: "junk" }, cw), "INVALID_DATE");
    await throwsCode(recordConsentAsync(app, matter.id, { ...base, subjectName: "" }, cw), "INVALID_SUBJECT");
    await throwsCode(recordConsentAsync(app, matter.id, { ...base, evidenceReference: "" }, cw), "EVIDENCE_REFERENCE_REQUIRED");
    const rec = await recordConsentAsync(app, matter.id, base, cw);
    const expired = await recordConsentAsync(app, matter.id, {
      ...base,
      grantedAt: new Date(env.clock.now().getTime() - 2 * 3600_000).toISOString(),
      expiresAt: new Date(env.clock.now().getTime() - 3600_000).toISOString(),
    }, cw);
    const statuses = new Map((await listConsentsAsync(app, matter.id)).map((c) => [c.id, c.status]));
    assert.equal(statuses.get(rec.id), "active");
    assert.equal(statuses.get(expired.id), "expired");
    const rev = await revokeConsentAsync(app, rec.id, "withdrawn", cw);
    assert.equal(rev.consentId, rec.id);
    await throwsCode(revokeConsentAsync(app, rec.id, "again", cw), "ALREADY_REVOKED");
    await assert.rejects(revokeConsentAsync(app, "cns_nope", "x", cw), (e: unknown) => e instanceof AppError && e.status === 404);
    assert.equal((await listConsentsAsync(app, matter.id)).find((c) => c.id === rec.id)?.status, "revoked");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// recommendations + redaction reviews Async
// ---------------------------------------------------------------------------

test("recommendations Async: record/list/get/generate; redaction reviews Async", async () => {
  const { env, app, cw, reviewer } = await sqliteApp();
  try {
    const { matter, action } = await matterWithAction(app, cw);
    const output = {
      summary: "Send the notice.",
      rationale: "Routine update.",
      proposedActionType: "send_client_notice" as const,
      proposedRecipientKind: "client" as const,
      draftContent: NOTICE_TEXT,
      risks: [],
    };
    const rec = await recordHumanRecommendationAsync(app, matter.id, output, cw);
    assert.equal(rec.integrityVerified, true);
    assert.equal((await listRecommendationsAsync(app, matter.id)).length, 1);
    assert.equal((await getRecommendationAsync(app, rec.id)).id, rec.id);
    await assert.rejects(getRecommendationAsync(app, "rec_nope"), (e: unknown) => e instanceof AppError && e.status === 404);
    // Template advisor generation (no AI call).
    const generated = await generateRecommendationAsync(app, matter.id, "template", cw);
    assert.equal(generated.source.isAiModel, false);
    // Redaction review: findings, then a cleared review. Clearing requires
    // acknowledging every finding in the current text.
    const findings = await findingsForActionAsync(app, action.id);
    assert.ok(findings.length >= 1);
    const fps = findings.map((f) => f.fingerprint);
    await throwsCode(recordRedactionReviewAsync(app, action.id, { expectedRevision: 99, decision: "cleared", acknowledgedFingerprints: [], notes: "" }, reviewer), "STALE_REVISION");
    const review = await recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Findings acknowledged." }, reviewer);
    assert.equal(review.decision, "cleared");
    // Self-review is refused.
    const proposer = asUser(env.users.caseworker.id, ["caseworker", "reviewer"]);
    await throwsCode(recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "" }, proposer), "SELF_REVIEW_NOT_PERMITTED");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// Full domain flow on a real PostgresStore (+ PG error branches)
// ---------------------------------------------------------------------------

test("async domain flow on PostgresStore, with error branches", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv();
  const pg = new PostgresDatabase({ connectionString: PG_URL, max: 4 });
  await pg.connect();
  try {
    await migratePostgres(pg, join(process.cwd(), "migrations", "pg"), new Date().toISOString());
  } finally {
    await pg.close();
  }
  const pgStore = new PostgresStore(PG_URL);
  await pgStore.connect();
  try {
    const eventKeys = env.app.context.store.eventKeys;
    assert.ok(eventKeys);
    pgStore.bindMatterEventSigner(eventKeys);
    const pgApp: AppContext = { ...env.app.context, store: pgStore };
    const suffix = `v21${Date.now().toString(36)}`;
    const cwId = `usr_cw_${suffix}`;
    const rvId = `usr_rv_${suffix}`;
    for (const [id, email, name, role] of [
      [cwId, `cw-${suffix}@test.invalid`, "Case Worker", "caseworker"],
      [rvId, `rv-${suffix}@test.invalid`, "Rev One", "reviewer"],
    ] as const) {
      await pgStore.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)", id, email, name, "2026-11-23T12:00:00.000Z", "2026-11-23T12:00:00.000Z");
      await pgStore.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, id, "2026-11-23T12:00:00.000Z");
    }
    const cw = { kind: "user" as const, userId: cwId };
    const reviewer = asUser(rvId, ["reviewer"]);
    await installDefaultPolicyAsync(pgApp, { kind: "system", userId: null });
    const matter = await createMatterAsync(pgApp, { title: `PG async matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true }, cw);
    const action = await createActionAsync(pgApp, matter.id, {
      type: "send_client_notice", title: "Client notice",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: NOTICE_TEXT, recommendationId: null,
    }, cw);
    const submitted = await submitActionAsync(pgApp, action.id, { expectedRevision: 1 }, cw);
    assert.equal(submitted.status, "submitted");
    await throwsCode(submitActionAsync(pgApp, action.id, { expectedRevision: 1 }, cw), "ACTION_NOT_DRAFT");
    const pgFindings = await findingsForActionAsync(pgApp, action.id);
    const review = await recordRedactionReviewAsync(pgApp, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: pgFindings.map((f) => f.fingerprint), notes: "Findings acknowledged." }, reviewer);
    assert.equal(review.decision, "cleared");
    await throwsCode(recordApprovalAsync(pgApp, action.id, { expectedRevision: 99, decision: "approve", rationale: "Looks correct." }, reviewer), "STALE_REVISION");
    const approval = await recordApprovalAsync(pgApp, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewer);
    assert.equal(approval.decision, "approve");
    const consent = await recordConsentAsync(pgApp, matter.id, {
      subjectName: "Jordan Example", scope: ["send_client_notice"], recipient: null,
      method: "written", evidenceReference: "FORM-1", grantedAt: null, expiresAt: null,
    }, cw);
    assert.equal(consent.matterId, matter.id);
    await throwsCode(revokeConsentAsync(pgApp, consent.id, "x", cw).then(() => revokeConsentAsync(pgApp, consent.id, "again", cw)), "ALREADY_REVOKED");
    // Reads back through Postgres.
    assert.equal((await getMatterRowAsync(pgStore, matter.id)).status, "open");
    assert.equal((await listApprovalsAsync(pgStore, action.id)).length, 1);
    assert.equal((await listConsentsAsync(pgApp, matter.id)).length, 1);
    // Hash chain for the matter scope is contiguous.
    const events = await pgStore.all<{ seq: number; prev_hash: string | null; event_hash: string }>(
      "SELECT seq, prev_hash, event_hash FROM events WHERE scope = ? ORDER BY seq ASC", `matter:${matter.id}`,
    );
    assert.ok(events.length >= 6, `expected >=6 matter events, got ${events.length}`);
    let prev: string | null = null;
    events.forEach((e, i) => {
      assert.equal(Number(e.seq), i + 1);
      assert.equal(e.prev_hash, prev);
      prev = e.event_hash;
    });
  } finally {
    await pgStore.close();
    await env.close();
  }
});
