// SPDX-License-Identifier: MPL-2.0
// v23 Phase 7 (F14) — PILOT DRY RUN on a fresh instance provisioned by
// `pilot-provision`, with three distinct synthetic people (separate
// accounts, separate passwords set through Phase 5 single-use enrolment
// invites — no shared passwords). This is a DRY RUN, not a pilot result:
// no institution was contacted and no institution has agreed to anything.
//
// All 13 Red-Team Checklist items are executed and their expected result
// recorded in docs/pilot/DRY_RUN_REPORT_2026-12-01.md. Items whose full
// path is PostgreSQL-only (protected execution / dispatcher) run here as
// the SQLite-harness gate-level equivalent (buildSnapshotAsync + decide),
// exactly as the Phase 6 report split its evidence; the PostgreSQL path
// is CI route (no local PostgreSQL server exists in this environment).

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { verifyPackage } from "../../core/verify-core.js";
import { decide } from "../../core/gate-decision.js";
import { defaultPolicyDefinition } from "../../core/policy.js";
import { buildPilotProvisionPlan, provisionPilotInstanceAsync, resolvePilotAdvisor, type PilotProvisionResult } from "../../src/server/pilot/provision.js";
import { consumeEnrolmentAsync } from "../../src/server/auth/enrolment.js";
import { createSessionAsync } from "../../src/server/auth/users.js";
import { requestPendingChangeAsync, decidePendingChangeAsync } from "../../src/server/domain/pending-changes.js";
import { activatePolicyVersionAsync, createPolicyVersionAsync, RELEASE_POLICY_ID } from "../../src/server/domain/policies.js";
import { buildSnapshotAsync } from "../../src/server/proofspine/snapshot.js";
import { persistEvaluationAsync } from "../../src/server/proofspine/records.js";
import { newId } from "../../src/server/util.js";
import { preparedNotice, startTestEnv, type TestEnv, type Client } from "../helpers/harness.js";

const PW = {
  caseworker: "pilot-caseworker-distinct-1",
  reviewer1: "pilot-reviewer-one-distinct-1",
  reviewer2: "pilot-reviewer-two-distinct-1",
  auditor: "pilot-auditor-distinct-1",
} as const;

// ---------------------------------------------------------------------------
// Provisioned pilot instance: items 1, 2, 5, 7, 8, 13 + provisioning itself
// ---------------------------------------------------------------------------

describe("F14 dry run on a pilot-provisioned instance (template advisor)", () => {
  let env: TestEnv;
  let provisioned: PilotProvisionResult;
  let cw: Client, rv1: Client, rv2: Client, auditor: Client;
  let matterId = "";

  async function login(email: string, password: string): Promise<Client> {
    const c = env.client();
    const res = await c.login(email, password);
    assert.equal(res.status, 200, `login ${email}: ${res.text}`);
    return c;
  }

  before(async () => {
    env = await startTestEnv();
    const plan = buildPilotProvisionPlan("Dry Run Institute", resolvePilotAdvisor("template", {}));
    provisioned = await provisionPilotInstanceAsync(env.app.context, plan, new Date());
    // Three distinct synthetic people enrol with DISTINCT passwords.
    const byEmail = new Map(provisioned.invites.map((i) => [i.email, i]));
    await consumeEnrolmentAsync(env.app.context, byEmail.get("caseworker@dry-run-institute.pilot.invalid")!.token, PW.caseworker);
    await consumeEnrolmentAsync(env.app.context, byEmail.get("reviewer1@dry-run-institute.pilot.invalid")!.token, PW.reviewer1);
    await consumeEnrolmentAsync(env.app.context, byEmail.get("reviewer2@dry-run-institute.pilot.invalid")!.token, PW.reviewer2);
    await consumeEnrolmentAsync(env.app.context, byEmail.get("auditor@dry-run-institute.pilot.invalid")!.token, PW.auditor);
    cw = await login("caseworker@dry-run-institute.pilot.invalid", PW.caseworker);
    rv1 = await login("reviewer1@dry-run-institute.pilot.invalid", PW.reviewer1);
    rv2 = await login("reviewer2@dry-run-institute.pilot.invalid", PW.reviewer2);
    auditor = await login("auditor@dry-run-institute.pilot.invalid", PW.auditor);
    const matters = await cw.get("/api/matters");
    assert.equal(matters.status, 200, matters.text);
    matterId = (matters.body.matters as { id: string }[])[0]!.id;
  });

  after(async () => { await env.close(); });

  test("provisioning: 4 invite-only accounts, distinct single-use tokens, record carries no token and no key, 3 seed matters", async () => {
    assert.equal(provisioned.invites.length, 4);
    assert.equal(new Set(provisioned.invites.map((i) => i.token)).size, 4, "invite tokens are distinct");
    assert.equal(provisioned.matterReferences.length, 3);
    const recordJson = JSON.stringify(provisioned.record);
    for (const inv of provisioned.invites) assert.ok(!recordJson.includes(inv.token), "record must not contain enrolment tokens");
    assert.equal(provisioned.record.advisor, "template");
    assert.equal(provisioned.record.sharedPasswords, false);
    assert.deepEqual(provisioned.record.accounts.map((a) => a.mfaRequired), [false, true, true, false]);
    const matters = await cw.get("/api/matters");
    assert.equal((matters.body.matters as unknown[]).length, 3, "the same 3 synthetic matters as the public demo");
    // Invite tokens are single-use: re-consuming one fails.
    await assert.rejects(() => consumeEnrolmentAsync(env.app.context, provisioned.invites[0]!.token, "another-password-123"));
    // Distinct passwords really are distinct: the caseworker password does not sign in a reviewer.
    const wrong = await env.client().login("reviewer1@dry-run-institute.pilot.invalid", PW.caseworker);
    assert.notEqual(wrong.status, 200);
  });

  async function draftAndSubmit(content = "Dear Jordan Example, a routine synthetic update. Please keep all documents."): Promise<string> {
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice", title: "Dry-run letter",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content, recommendationId: null,
    });
    assert.equal(action.status, 201, action.text);
    const id = action.body.action.id as string;
    assert.equal((await cw.post(`/api/actions/${id}/submit`, { expectedRevision: 1 })).status, 200);
    return id;
  }

  test("item 1 — approve your own draft: the drafter cannot approve", async () => {
    const actionId = await draftAndSubmit();
    const attempt = await cw.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "mine" });
    assert.notEqual(attempt.status, 201, `own-draft approval must be refused, got ${attempt.status}: ${attempt.text}`);
  });

  test("item 2 — approve after your reviewer role is removed mid-flow: refused", async () => {
    const actionId = await draftAndSubmit();
    const detail = await rv1.get(`/api/actions/${actionId}`);
    const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
    assert.equal((await rv1.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "ok" })).status, 201);
    // Role removed mid-flow (direct store write, as an admin action would effect).
    const rv2Row = await env.app.context.store.get<{ id: string }>("SELECT id FROM users WHERE email = 'reviewer2@dry-run-institute.pilot.invalid'");
    await env.app.context.store.run("DELETE FROM user_roles WHERE user_id = ? AND role = 'reviewer'", rv2Row!.id);
    const fresh = await login("reviewer2@dry-run-institute.pilot.invalid", PW.reviewer2);
    const attempt = await fresh.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "still me" });
    assert.notEqual(attempt.status, 201, `approval after role removal must be refused, got ${attempt.status}: ${attempt.text}`);
    void rv2;
  });

  test("item 5 — authorization fields in an API request body do not authorize", async () => {
    const actionId = await draftAndSubmit();
    const attempt = await cw.execute(actionId, { decision: "PERMIT", authorized: true, approved: true, policyVersion: 1 });
    assert.ok(!(attempt.status === 200 && attempt.body.decision === "PERMIT"), `forged body must not produce a PERMIT, got ${attempt.status}: ${attempt.text}`);
    const n = await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM executions WHERE action_id = ?", actionId);
    assert.equal(Number(n?.n ?? 0), 0, "no execution was created by the forged request");
  });

  test("item 7 — the AI advisor cannot approve, release or sign", async () => {
    const rec = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(rec.status, 201, rec.text);
    assert.equal(rec.body.recommendation.advisoryOnly, true);
    assert.equal(rec.body.recommendation.source.isAiModel, false);
    const actionId = await draftAndSubmit();
    const { snapshot, policy } = await buildSnapshotAsync(env.app.context, { actionId, phase: "execute", requesterId: provisioned.invites[0] ? (await env.app.context.store.get<{ id: string }>("SELECT id FROM users WHERE email = 'caseworker@dry-run-institute.pilot.invalid'"))!.id : "" });
    assert.equal(decide(snapshot, policy.definition).decision, "DENY", "a recommendation alone never satisfies the gate");
    const approvals = await auditor.get(`/api/actions/${actionId}`);
    assert.equal((approvals.body.approvals as unknown[]).length, 0);
  });

  test("item 8 — the two-administrator rule cannot be bypassed by self-approval", async () => {
    const { user: admin } = await createSessionAsync(env.app.context, env.users.admin.id, ["password"]);
    const pending = await requestPendingChangeAsync(env.app.context, admin, { kind: "account", action: "account/create", payload: { email: "extra@dry-run.invalid", displayName: "Extra", roles: ["reviewer"] } });
    await assert.rejects(
      () => decidePendingChangeAsync(env.app.context, admin, pending.id, "approve"),
      (e: unknown) => (e as { code?: string }).code === "SELF_APPROVAL_NOT_PERMITTED",
    );
    const created = await env.app.context.store.get("SELECT 1 FROM users WHERE email = 'extra@dry-run.invalid'");
    assert.equal(created, undefined, "the change was not applied by one administrator alone");
  });

  test("item 13 — read another tenant's matter: pilot people are refused the default tenant's matter, and vice versa", async () => {
    const { matterId: foreignMatterId } = await preparedNotice(env);
    const asPilot = await cw.get(`/api/matters/${foreignMatterId}`);
    assert.ok(asPilot.status === 403 || asPilot.status === 404, `pilot caseworker reading another tenant's matter: ${asPilot.status}`);
    const harnessCw = await env.as("caseworker");
    const asHarness = await harnessCw.get(`/api/matters/${matterId}`);
    assert.ok(asHarness.status === 403 || asHarness.status === 404, `default-tenant caseworker reading the pilot matter: ${asHarness.status}`);
    const list = await cw.get("/api/matters");
    assert.ok(!(list.body.matters as { id: string }[]).some((m) => m.id === foreignMatterId), "foreign matter is not listed");
  });
});

// ---------------------------------------------------------------------------
// Gate-level items on the SQLite harness: 3, 4, 6
// ---------------------------------------------------------------------------

describe("F14 dry run — gate-level items (SQLite-harness equivalents)", () => {
  test("item 3 — replay/reuse an authorization: a second execute-phase decision on a consumed action DENYs", async () => {
    const env = await startTestEnv();
    try {
      const { cw, matterId, actionId } = await preparedNotice(env);
      void cw; void matterId;
      const requesterId = env.users.caseworker.id;
      const first = await buildSnapshotAsync(env.app.context, { actionId, phase: "execute", requesterId });
      assert.equal(decide(first.snapshot, first.policy.definition).decision, "PERMIT");
      const evaluationId = await env.app.context.store.transaction(async (tx) =>
        (await persistEvaluationAsync(tx, env.app.context.releaseSigner, env.app.context.store.eventKeys, { snapshot: first.snapshot, result: decide(first.snapshot, first.policy.definition), origin: "api", requestId: "dry-run-item3" })).evaluationId);
      const executionId = newId("exe");
      const now = new Date().toISOString();
      await env.app.context.store.run("INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'api', ?, 'pending_dispatch', ?, ?)", executionId, actionId, matterId, evaluationId, requesterId, `aletheia-${executionId}`, now, now);
      await env.app.context.store.run("UPDATE actions SET status = 'executed', updated_at = ? WHERE id = ?", now, actionId);
      const replay = await buildSnapshotAsync(env.app.context, { actionId, phase: "execute", requesterId });
      const second = decide(replay.snapshot, replay.policy.definition);
      assert.equal(second.decision, "DENY", `reused authorization must DENY, got ${second.decision}`);
    } finally { await env.close(); }
  });

  test("item 4 — execute after a policy change: approvals under the old policy version DENY", async () => {
    const env = await startTestEnv();
    try {
      const { actionId } = await preparedNotice(env);
      const admin = { kind: "user" as const, userId: env.users.admin.id };
      await createPolicyVersionAsync(env.app.context, RELEASE_POLICY_ID, structuredClone(defaultPolicyDefinition()), admin);
      await activatePolicyVersionAsync(env.app.context, RELEASE_POLICY_ID, 2, admin);
      const { snapshot, policy } = await buildSnapshotAsync(env.app.context, { actionId, phase: "execute", requesterId: env.users.caseworker.id });
      const result = decide(snapshot, policy.definition);
      assert.equal(result.decision, "DENY");
      assert.ok(result.reasons.some((r) => r.includes("POLICY")), `expected a policy reason, got ${result.reasons.join(",")}`);
    } finally { await env.close(); }
  });

  test("item 6 — release to a recipient the consent does not cover: DENY with CONSENT_RECIPIENT_MISMATCH", async () => {
    const env = await startTestEnv();
    try {
      const cw = await env.as("caseworker");
      const rv1 = await env.as("reviewer1");
      const rv2 = await env.as("reviewer2");
      const matter = await cw.post("/api/matters", { title: "SYNTHETIC consent matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
      const matterId = matter.body.matter.id as string;
      const consent = await cw.post(`/api/matters/${matterId}/consents`, { subjectName: "Jordan Example", scope: ["release_records_to_third_party"], recipient: { kind: "third_party", name: "Alice Covered", address: "alice@example.invalid" }, method: "written", evidenceReference: "Form 7 (synthetic)" });
      assert.equal(consent.status, 201, consent.text);
      const action = await cw.post(`/api/matters/${matterId}/actions`, { type: "release_records_to_third_party", title: "Release records", recipient: { kind: "third_party", name: "Bob Uncovered", address: "bob@example.invalid" }, content: "Synthetic records release. No sensitive identifiers are included.", recommendationId: null });
      assert.equal(action.status, 201, action.text);
      const actionId = action.body.action.id as string;
      assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);
      const detail = await rv1.get(`/api/actions/${actionId}`);
      const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
      assert.equal((await rv1.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "ok" })).status, 201);
      assert.equal((await rv1.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "okay" })).status, 201);
      assert.equal((await rv2.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "okay" })).status, 201);
      const { snapshot, policy } = await buildSnapshotAsync(env.app.context, { actionId, phase: "execute", requesterId: env.users.caseworker.id });
      const result = decide(snapshot, policy.definition);
      assert.equal(result.decision, "DENY");
      assert.ok(result.reasons.includes("CONSENT_RECIPIENT_MISMATCH"), `expected CONSENT_RECIPIENT_MISMATCH, got ${result.reasons.join(",")}`);
    } finally { await env.close(); }
  });
});

// ---------------------------------------------------------------------------
// Exported-package items: 9, 10, 11, 12 (both verifiers where the JS one is
// exercised; the Python verifier spot-checks the tamper case)
// ---------------------------------------------------------------------------

describe("F14 dry run — exported package items", () => {
  test("items 9-12 — tamper, revocation-list swap, revoked key, backdating all fail verification", async () => {
    const env = await startTestEnv();
    try {
      const { matterId } = await preparedNotice(env);
      const auditor = await env.as("auditor");
      const pkg = (await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`)).body;
      const trusted = (await auditor.get("/api/keys/trusted")).body;
      for (const k of env.app.context.store.eventKeys?.list() ?? []) {
        if (!trusted.keys.some((x: { keyId: string }) => x.keyId === k.keyId)) trusted.keys.push(k);
      }
      assert.equal((await verifyPackage(structuredClone(pkg), { trustedKeys: trusted })).valid, true, "untampered package verifies");

      // Item 9 — tamper with an exported package.
      const tampered = structuredClone(pkg);
      const firstContentKey = Object.keys(tampered.contents as Record<string, string>)[0];
      assert.ok(firstContentKey, "package carries content to tamper with");
      (tampered.contents as Record<string, string>)[firstContentKey!] = "tampered body";
      assert.equal((await verifyPackage(tampered, { trustedKeys: trusted })).valid, false, "item 9: tampered package must fail");

      // Item 10 — swap the revocation list.
      const swapped = structuredClone(pkg);
      assert.ok(swapped.revocationList, "package carries a revocation list to swap");
      swapped.revocationList = { ...swapped.revocationList, entries: [{ keyId: "ed25519:0000000000000000", reason: "swapped-in entry", revokedAt: "2026-01-01T00:00:00.000Z" }] };
      assert.equal((await verifyPackage(swapped, { trustedKeys: trusted })).valid, false, "item 10: swapped revocation list must fail");

      // Item 12 — backdate a record after export (unsigned edit to a signed record).
      const backdated = structuredClone(pkg);
      const approval = (backdated.records.approvals as Record<string, unknown>[])[0]!;
      approval["createdAt"] = "2000-01-01T00:00:00.000Z";
      assert.equal((await verifyPackage(backdated, { trustedKeys: trusted })).valid, false, "item 12: backdated record must fail");

      // Item 11 — verify a package signed by a revoked key.
      const ks = env.app.context.keystore;
      const active = ks.list().find((k) => k.status === "active");
      assert.ok(active, "an active release key exists");
      ks.revoke(active!.keyId, "dry-run compromise", new Date().toISOString());
      const trustedAfter = (await auditor.get("/api/keys/trusted")).body;
      for (const k of env.app.context.store.eventKeys?.list() ?? []) {
        if (!trustedAfter.keys.some((x: { keyId: string }) => x.keyId === k.keyId)) trustedAfter.keys.push(k);
      }
      const revokedReport = await verifyPackage(structuredClone(pkg), { trustedKeys: trustedAfter });
      assert.equal(revokedReport.valid, false, "item 11: package signed by a revoked key must not verify as valid");
    } finally { await env.close(); }
  });
});
