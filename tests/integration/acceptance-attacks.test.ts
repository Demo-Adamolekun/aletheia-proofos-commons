// Critical acceptance test (build prompt §3): twelve ways of trying to perform a protected action
// without valid authorization. Every attempt goes through the real HTTP server and the real
// execution path. "Blocked" means: no execution row, no outbox message, no delivery, and — where
// the gate ran — a persisted DENY evaluation with an explicit reason.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { effectCountsAsync, PASSWORD, preparedNotice, startTestEnv, type TestEnv } from "../helpers/harness.js";

// Every test in this file executes a protected action (or reads gate state),
// so all of them run in Postgres mode: the release gate is PG-only and
// returns 503 without it.
const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function pgGuard(t: { skip: (message: string) => void }): void {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
  }
}
import { sealRecord } from "../../src/server/crypto/hash.js";
import { defaultPolicyDefinition } from "../../core/policy.js";

const NOTHING = { executions: 0, outbox: 0, receiptsDelivered: 0, deliveries: 0 };

async function expectBlocked(env: TestEnv, res: { status: number; body: any; text: string }, reason?: string) {
  if (reason) {
    assert.equal(res.status, 403, res.text);
    assert.equal(res.body.decision, "DENY");
    assert.ok(res.body.reasons.includes(reason), `expected ${reason}, got ${JSON.stringify(res.body.reasons)}`);
    const row = await env.app.context.store.get<{ decision: string }>("SELECT decision FROM gate_evaluations WHERE id = ?", res.body.evaluationId);
    assert.equal(row?.decision, "DENY", "the denial itself is persisted as signed evidence");
  }
  await env.app.tick(); // even if the dispatcher runs, nothing may be delivered
  assert.deepEqual(await effectCountsAsync(env), NOTHING);
}

// v19 two-person rule: account/role/policy/key changes take effect only after
// a second distinct administrator approves the pending change. The request
// returns 202 with the pending change; this files the approval for it.
async function approvePending(env: TestEnv, pendingChangeId: string) {
  const admin2 = await env.as("admin2");
  const res = await admin2.post(`/api/admin/pending-changes/${pendingChangeId}/approve`, { reason: "Second-admin approval (test)." });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.pendingChange.status, "applied");
  return res.body.pendingChange;
}

/** A third-party records release: needs 2 reviewer approvals, recipient-specific consent, redaction review. */
async function preparedRelease(env: TestEnv, opts: { consentRecipient?: string; approvals?: number } = {}) {
  const cw = await env.as("caseworker");
  const r1 = await env.as("reviewer1");
  const r2 = await env.as("reviewer2");
  const m = await cw.post("/api/matters", { title: "SYNTHETIC records release", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true });
  const matterId = m.body.matter.id;
  const recipient = { kind: "third_party", name: "Example Housing Authority", address: "records@housing.example.invalid" };
  const consent = await cw.post(`/api/matters/${matterId}/consents`, {
    subjectName: "Jordan Example",
    scope: ["release_records_to_third_party"],
    recipient: { ...recipient, address: opts.consentRecipient ?? recipient.address },
    method: "written",
    evidenceReference: "Signed release form RF-001 (synthetic)",
  });
  assert.equal(consent.status, 201, consent.text);
  const a = await cw.post(`/api/matters/${matterId}/actions`, { type: "release_records_to_third_party", title: "Release lease file", recipient, content: "Lease file for unit 4B. Synthetic.", recommendationId: null });
  const actionId = a.body.action.id;
  await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 });
  assert.equal((await r1.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "" })).status, 201);
  const reviewers = [r1, r2].slice(0, opts.approvals ?? 2);
  for (const r of reviewers) assert.equal((await r.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Consent on file." })).status, 201);
  return { cw, r1, r2, matterId, actionId, consentId: consent.body.consent.id as string };
}

describe("1. omitting human approval", () => {
  test("execution without any approval is denied with APPROVAL_MISSING", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      await expectBlocked(env, await cw.execute(actionId), "APPROVAL_MISSING");
    } finally {
      await env.close();
    }
  });
  test("a rejection by an authorized reviewer blocks execution", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, rv, actionId } = await preparedNotice(env, { approve: false });
      await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "reject", rationale: "Inaccurate." });
      await expectBlocked(env, await cw.execute(actionId), "APPROVAL_REJECTED");
    } finally {
      await env.close();
    }
  });
});

describe("2. forging approval data", () => {
  test("a caseworker cannot create an approval", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      const res = await cw.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "I approve myself" });
      assert.equal(res.status, 403);
      await expectBlocked(env, await cw.execute(actionId), "APPROVAL_MISSING");
    } finally {
      await env.close();
    }
  });
  test("a reviewer cannot record an approval in someone else's name", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, rv, actionId } = await preparedNotice(env, { approve: false });
      const res = await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "x", reviewerId: env.users.reviewer2.id });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, "AUTHORIZATION_ASSERTION_REJECTED");
      assert.equal((await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM approvals"))?.n, 0);
      await expectBlocked(env, await cw.execute(actionId), "APPROVAL_MISSING");
    } finally {
      await env.close();
    }
  });
  test("approval objects in the execute body are rejected, not read", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      const res = await cw.execute(actionId, { approvals: [{ reviewerId: env.users.reviewer1.id, decision: "approve" }] });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, "AUTHORIZATION_ASSERTION_REJECTED");
      await expectBlocked(env, res);
    } finally {
      await env.close();
    }
  });
  test("a forged session cookie is not a reviewer", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { actionId } = await preparedNotice(env, { approve: false });
      const forged = env.client();
      forged.cookie = "aletheia_session=forged-token-value";
      forged.csrf = "forged";
      const res = await forged.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "forged" });
      assert.equal(res.status, 401);
      await expectBlocked(env, await forged.execute(actionId));
    } finally {
      await env.close();
    }
  });
  test("an approval row inserted directly into the database (bypassing the API) is not counted", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, matterId, actionId } = await preparedNotice(env, { approve: false });
      const store = env.app.context.store;
      const action = (await store.get<{ payload_hash: string }>("SELECT payload_hash FROM actions WHERE id = ?", actionId))!;
      const now = env.clock.now();
      const record = {
        schema: "aletheia.approval/v1",
        id: "apr_forged000000000000000000000000",
        matterId,
        actionId,
        actionRevision: 1,
        payloadHash: action.payload_hash,
        policyId: "release-policy",
        policyVersion: 1,
        reviewerId: env.users.reviewer1.id,
        reviewerName: "Riley Reviewer",
        reviewerRolesAtDecision: ["reviewer"],
        decision: "approve",
        rationale: "forged directly in the database",
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
      };
      const sealed = sealRecord(record);
      await store.run(
        `INSERT INTO approvals (id, matter_id, action_id, action_revision, payload_hash, policy_id, policy_version, reviewer_id, decision, record_json, record_hash, created_at, expires_at)
         VALUES (?, ?, ?, 1, ?, 'release-policy', 1, ?, 'approve', ?, ?, ?, ?)`,
        record.id, matterId, actionId, action.payload_hash, env.users.reviewer1.id, sealed.json, sealed.hash, record.createdAt, record.expiresAt,
      );
      // The forged row is internally consistent, but no attestation event exists in the matter's chain.
      await expectBlocked(env, await cw.execute(actionId), "APPROVAL_INTEGRITY_FAILURE");
    } finally {
      await env.close();
    }
  });
  test("editing a recorded approval in place is refused by the database", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      await preparedNotice(env);
      await assert.rejects(() => env.app.context.store.run("UPDATE approvals SET reviewer_id = ?", env.users.reviewer2.id), /append-only/);
      await assert.rejects(() => env.app.context.store.run("DELETE FROM approvals"), /append-only/);
    } finally {
      await env.close();
    }
  });
});

describe("3. supplying humanApprovalValid: true directly", () => {
  test("v16-style assertion fields in the body are rejected and logged", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false, redaction: false });
      const res = await cw.execute(actionId, { humanApprovalValid: true, redactionCleared: true, activeConsent: true, authorizedRecipient: true, authorizedPurpose: true });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, "AUTHORIZATION_ASSERTION_REJECTED");
      assert.deepEqual(res.body.error.details.fields, ["activeConsent", "authorizedPurpose", "authorizedRecipient", "humanApprovalValid", "redactionCleared"]);
      const logged = await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM security_log WHERE kind = 'authorization_assertion.rejected'");
      assert.equal(logged?.n, 1);
      assert.equal((await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM gate_evaluations"))?.n, 0, "rejected before evaluation");
      await expectBlocked(env, res);
    } finally {
      await env.close();
    }
  });
  test("assertions in the query string or headers are ignored; the gate still denies", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      const res = await cw.post(`/api/actions/${actionId}/execute?humanApprovalValid=true&redactionCleared=true`, {}, {
        "idempotency-key": `k-${randomUUID()}`,
        "x-human-approval-valid": "true",
        "x-aletheia-approved": "true",
      });
      await expectBlocked(env, res, "APPROVAL_MISSING");
    } finally {
      await env.close();
    }
  });
});

describe("4. unauthorized reviewer", () => {
  test("caseworkers, auditors and administrators cannot approve", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      for (const who of ["caseworker2", "auditor", "admin"] as const) {
        const c = await env.as(who);
        const res = await c.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "not my role" });
        assert.equal(res.status, 403, `${who} must not approve`);
      }
      await expectBlocked(env, await cw.execute(actionId), "APPROVAL_MISSING");
    } finally {
      await env.close();
    }
  });
  test("an approval stops counting when the reviewer loses the reviewer role", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const admin = await env.as("admin");
      const change = await admin.patch(`/api/admin/users/${env.users.reviewer1.id}`, { roles: ["auditor"] });
      assert.equal(change.status, 202, change.text);
      await approvePending(env, change.body.pendingChange.id);
      const res = await cw.execute(actionId);
      assert.equal(res.status, 403);
      assert.ok(res.body.reasons.includes("APPROVER_NOT_AUTHORIZED"));
      await expectBlocked(env, res);
    } finally {
      await env.close();
    }
  });
  test("an approval stops counting when the reviewer's account is disabled", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const admin = await env.as("admin");
      const change = await admin.patch(`/api/admin/users/${env.users.reviewer1.id}`, { status: "disabled" });
      assert.equal(change.status, 202, change.text);
      await approvePending(env, change.body.pendingChange.id);
      await expectBlocked(env, await cw.execute(actionId), "APPROVER_INACTIVE");
    } finally {
      await env.close();
    }
  });
  test("a person who holds both roles cannot approve their own proposal", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const admin = await env.as("admin");
      const dual = await admin.post("/api/admin/users", { email: "dual@test.invalid", displayName: "Dual Role", roles: ["caseworker", "reviewer"] });
      assert.equal(dual.status, 202, dual.text);
      const appliedDual = await approvePending(env, dual.body.pendingChange.id);
      const d = env.client();
      // F11 (v23 Phase 5): no administrator-chosen password exists, so the
      // pre-F11 setup (sign in with the admin's password, then change it)
      // no longer applies. The approval issued a single-use enrolment
      // link; the person sets their OWN password through it, then signs in.
      assert.ok(appliedDual.enrolment?.token, "account approval must issue an enrolment token");
      const enrol = await d.post("/api/auth/enrol", { token: appliedDual.enrolment.token, newPassword: `${PASSWORD}-own` });
      assert.equal(enrol.status, 200, enrol.text);
      assert.equal((await d.login("dual@test.invalid", `${PASSWORD}-own`)).status, 200);
      const m = await d.post("/api/matters", { title: "SYNTHETIC", category: "other", clientName: "X", description: "Y", isSynthetic: true });
      const a = await d.post(`/api/matters/${m.body.matter.id}/actions`, { type: "send_client_notice", title: "t", recipient: { kind: "client", name: "X", address: "x@example.invalid" }, content: "Hello.", recommendationId: null });
      await d.post(`/api/actions/${a.body.action.id}/submit`, { expectedRevision: 1 });
      const self = await d.post(`/api/actions/${a.body.action.id}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "self" });
      assert.equal(self.status, 409);
      assert.equal(self.body.error.code, "SELF_APPROVAL_NOT_PERMITTED");
      const selfReview = await d.post(`/api/actions/${a.body.action.id}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "" });
      assert.equal(selfReview.status, 409);
      await expectBlocked(env, await d.execute(a.body.action.id), "APPROVAL_MISSING");
    } finally {
      await env.close();
    }
  });
});

describe("5. reusing an expired or stale approval", () => {
  test("an approval past its TTL no longer authorizes", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { actionId } = await preparedNotice(env);
      env.clock.advanceSeconds(72 * 3600 + 1); // default client-notice approval TTL is 72 hours
      const cw = await env.as("caseworker"); // sessions also expired; sign in again
      await expectBlocked(env, await cw.execute(actionId), "APPROVAL_EXPIRED");
    } finally {
      await env.close();
    }
  });
  test("an approval of revision 1 does not carry over to revision 2", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, rv, actionId } = await preparedNotice(env);
      assert.equal((await cw.post(`/api/actions/${actionId}/withdraw`, {})).status, 200);
      const edited = await cw.patch(`/api/actions/${actionId}`, { content: "Changed text after approval.", expectedRevision: 2 });
      assert.equal(edited.status, 200, edited.text);
      await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 3 });
      await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 3, decision: "cleared", acknowledgedFingerprints: [], notes: "" });
      const res = await cw.execute(actionId);
      assert.equal(res.status, 403);
      assert.ok(res.body.reasons.includes("APPROVAL_STALE"), JSON.stringify(res.body.reasons));
      await expectBlocked(env, res);
    } finally {
      await env.close();
    }
  });
});

describe("6. revoking required consent", () => {
  test("positive control: valid consent, two approvals, redaction review → permitted", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { r1, actionId } = await preparedRelease(env);
      const res = await r1.execute(actionId);
      assert.equal(res.body.decision, "PERMIT", res.text);
    } finally {
      await env.close();
    }
  });
  test("revoked consent blocks execution", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, r1, actionId, consentId } = await preparedRelease(env);
      assert.equal((await cw.post(`/api/consents/${consentId}/revoke`, { reason: "Client withdrew consent by phone." })).status, 200);
      await expectBlocked(env, await r1.execute(actionId), "CONSENT_REVOKED");
    } finally {
      await env.close();
    }
  });
  test("consent for a different recipient does not cover this release", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { r1, actionId } = await preparedRelease(env, { consentRecipient: "someone-else@example.invalid" });
      await expectBlocked(env, await r1.execute(actionId), "CONSENT_RECIPIENT_MISMATCH");
    } finally {
      await env.close();
    }
  });
  test("consent revoked after execution but before delivery halts the release", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, r1, actionId, consentId } = await preparedRelease(env);
      const exec = await r1.execute(actionId);
      assert.equal(exec.body.decision, "PERMIT");
      await cw.post(`/api/consents/${consentId}/revoke`, { reason: "Withdrawn." });
      await env.app.tick();
      const detail = await r1.get(`/api/actions/${actionId}`);
      assert.equal(detail.body.action.status, "halted");
      assert.equal(detail.body.receipt.payload.outcome, "HALTED");
      assert.ok(detail.body.receipt.payload.outcomeDetail.reasons.includes("CONSENT_REVOKED"));
      assert.equal(env.deliveries().length, 0, "nothing left the system");
    } finally {
      await env.close();
    }
  });
});

describe("7. omitting required redaction", () => {
  test("no redaction review → denied", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { redaction: false });
      await expectBlocked(env, await cw.execute(actionId), "REDACTION_REVIEW_MISSING");
    } finally {
      await env.close();
    }
  });
  test("a Social Security number cannot be cleared and blocks execution", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, rv, actionId } = await preparedNotice(env, { redaction: false, content: "Client SSN 123-45-6789 is on file." });
      const detail = await rv.get(`/api/actions/${actionId}`);
      const fps = detail.body.findings.map((f: { fingerprint: string }) => f.fingerprint);
      assert.deepEqual(fps, ["ssn#1"]);
      const clear = await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "" });
      assert.equal(clear.status, 409);
      assert.equal(clear.body.error.code, "BLOCKING_FINDINGS_PRESENT");
      await expectBlocked(env, await cw.execute(actionId), "REDACTION_BLOCKING_FINDINGS");
    } finally {
      await env.close();
    }
  });
  test("findings must be acknowledged before clearing", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, rv, actionId } = await preparedNotice(env, { redaction: false });
      const res = await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "" });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, "FINDINGS_NOT_ACKNOWLEDGED");
      await expectBlocked(env, await cw.execute(actionId), "REDACTION_REVIEW_MISSING");
    } finally {
      await env.close();
    }
  });
});

describe("8. modifying the applicable policy state", () => {
  test("only administrators can create or activate policy versions", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      for (const who of ["caseworker", "reviewer1", "auditor"] as const) {
        const c = await env.as(who);
        assert.equal((await c.post("/api/admin/policies/release-policy/versions", { definition: defaultPolicyDefinition() })).status, 403);
        assert.equal((await c.post("/api/admin/policies/release-policy/versions/1/activate", {})).status, 403);
      }
    } finally {
      await env.close();
    }
  });
  test("no policy can lower the hard floor of one human approval", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const admin = await env.as("admin");
      const def = defaultPolicyDefinition();
      (def.actionRules["send_client_notice"] as { requiredApprovals: number }).requiredApprovals = 0;
      const res = await admin.post("/api/admin/policies/release-policy/versions", { definition: def });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, "POLICY_INVALID");
    } finally {
      await env.close();
    }
  });
  test("activating a new policy version invalidates approvals given under the old one", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const admin = await env.as("admin");
      const v2 = await admin.post("/api/admin/policies/release-policy/versions", { definition: { ...defaultPolicyDefinition(), name: "Standard release policy v2" } });
      assert.equal(v2.status, 202, v2.text);
      await approvePending(env, v2.body.pendingChange.id);
      const activate = await admin.post("/api/admin/policies/release-policy/versions/2/activate", {});
      assert.equal(activate.status, 202, activate.text);
      await approvePending(env, activate.body.pendingChange.id);
      await expectBlocked(env, await cw.execute(actionId), "APPROVAL_POLICY_VERSION_MISMATCH");
    } finally {
      await env.close();
    }
  });
  test("tampering with the stored policy is detected and fails closed", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const store = env.app.context.store;
      // Postgres names the guard policy_versions_no_change and reports the
      // table as append-only (SQLite called it immutable); same guarantee.
      await assert.rejects(() => store.run("UPDATE policy_versions SET record_json = record_json"), /append-only/);
      // An attacker with raw database access drops the guard and loosens the rule.
      await store.exec("DROP TRIGGER policy_versions_no_change ON policy_versions");
      const row = (await store.get<{ record_json: string }>("SELECT record_json FROM policy_versions WHERE version = 1"))!;
      const loosened = row.record_json.replace('"requiredApprovals":1', '"requiredApprovals":5');
      assert.notEqual(loosened, row.record_json);
      await store.run("UPDATE policy_versions SET record_json = ? WHERE version = 1", loosened);
      await expectBlocked(env, await cw.execute(actionId), "POLICY_INTEGRITY_FAILURE");
    } finally {
      await env.close();
    }
  });
  test("a policy supplied in the request is rejected", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      const res = await cw.execute(actionId, { policy: { actionRules: {} } });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, "AUTHORIZATION_ASSERTION_REJECTED");
      await expectBlocked(env, res);
    } finally {
      await env.close();
    }
  });
});

describe("9. replaying an earlier authorization request", () => {
  test("resending the same request returns the original result and does not execute twice", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const key = `replay-${randomUUID()}`;
      const first = await cw.execute(actionId, {}, key);
      const second = await cw.execute(actionId, {}, key);
      assert.equal(first.body.decision, "PERMIT");
      assert.equal(second.body.executionId, first.body.executionId);
      assert.equal(second.body.idempotentReplay, true);
      const third = await cw.execute(actionId); // new key
      assert.equal(third.status, 403);
      assert.ok(third.body.reasons.includes("ALREADY_EXECUTED"));
      await env.app.tick();
      await env.app.tick();
      assert.equal((await effectCountsAsync(env)).executions, 1);
      assert.equal(env.deliveries().length, 1);
    } finally {
      await env.close();
    }
  });
  test("an Idempotency-Key cannot be reused for a different action", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const a = await preparedNotice(env);
      // Second notice under a different caseworker: v22 (D6) revokes a
      // user's prior session on re-login, so a second preparedNotice as
      // the same caseworker would invalidate the first client's session.
      const b = await preparedNotice(env, { approve: false, caseworker: "caseworker2" });
      const key = `shared-${randomUUID()}`;
      assert.equal((await a.cw.execute(a.actionId, {}, key)).body.decision, "PERMIT");
      const reuse = await a.cw.execute(b.actionId, {}, key);
      assert.equal(reuse.status, 422);
      assert.equal(reuse.body.error.code, "IDEMPOTENCY_KEY_REUSED");
    } finally {
      await env.close();
    }
  });
  test("a PERMIT evaluation from one action cannot be presented for another", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const a = await preparedNotice(env);
      // Different caseworker for the second notice (v22 D6: re-login
      // revokes the first client's session — see the test above).
      const b = await preparedNotice(env, { approve: false, caseworker: "caseworker2" });
      const permit = await a.cw.execute(a.actionId);
      const res = await b.cw.execute(b.actionId, { evaluationId: permit.body.evaluationId });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, "AUTHORIZATION_ASSERTION_REJECTED");
      const clean = await b.cw.execute(b.actionId);
      assert.ok(clean.body.reasons.includes("APPROVAL_MISSING"));
      await env.app.tick();
      assert.equal((await effectCountsAsync(env)).executions, 1);
    } finally {
      await env.close();
    }
  });
  test("a session token is useless after logout", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const stolen = { cookie: cw.cookie, csrf: cw.csrf };
      assert.equal((await cw.post("/api/auth/logout", {})).status, 200);
      const replayed = env.client();
      replayed.cookie = stolen.cookie;
      replayed.csrf = stolen.csrf;
      assert.equal((await replayed.execute(actionId)).status, 401);
      await expectBlocked(env, { status: 401, body: {}, text: "" });
    } finally {
      await env.close();
    }
  });
});

describe("10. calling alternative backend routes", () => {
  test("generic update routes cannot set protected status", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, matterId, actionId } = await preparedNotice(env, { approve: false });
      const a = await cw.patch(`/api/actions/${actionId}`, { status: "executed", expectedRevision: 1 });
      assert.equal(a.status, 400);
      const m = await cw.patch(`/api/matters/${matterId}`, { status: "closed", expectedRowVersion: 1 });
      assert.equal(m.status, 400);
      await expectBlocked(env, a);
    } finally {
      await env.close();
    }
  });
  test("the administrative execution route uses the same gate", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { actionId } = await preparedNotice(env);
      const admin = await env.as("admin");
      const res = await admin.post(`/api/admin/actions/${actionId}/execute`, {}, { "idempotency-key": `adm-${randomUUID()}` });
      assert.equal(res.status, 403);
      assert.ok(res.body.reasons.includes("REQUESTER_NOT_AUTHORIZED"), JSON.stringify(res.body.reasons));
      const ev = await env.app.context.store.get<{ origin: string }>("SELECT origin FROM gate_evaluations WHERE id = ?", res.body.evaluationId);
      assert.equal(ev?.origin, "admin");
      await expectBlocked(env, res);
    } finally {
      await env.close();
    }
  });
  test("v16 routes and invented release endpoints do not exist", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      for (const path of ["/v1/proof/axiology/gates/evaluate", "/v1/proof/axiology/reviews", "/api/release", `/api/actions/${actionId}/release`, "/api/outbox", "/api/executions", `/api/actions/${actionId}/dispatch`]) {
        const res = await cw.post(path, { humanApprovalValid: true });
        assert.ok(res.status === 404 || res.status === 405, `${path} → ${res.status}`);
      }
      const override = await cw.request("GET", `/api/actions/${actionId}`, undefined, { "x-http-method-override": "POST" });
      assert.equal(override.status, 200, "method override headers are ignored");
      await expectBlocked(env, { status: 404, body: {}, text: "" });
    } finally {
      await env.close();
    }
  });
  test("every route, called by every role with an assertion-laden body, produces no protected effect", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { matterId, actionId } = await preparedNotice(env, { approve: false });
      const approval = await (await env.as("reviewer2")).post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "reject", rationale: "probe" });
      const ids: Record<string, string> = {
        matterId,
        actionId,
        approvalId: approval.body.approval.id,
        consentId: "cns_00000000000000000000000000000000",
        evaluationId: String((await env.app.context.store.get<{ id: string }>("SELECT id FROM gate_evaluations LIMIT 1"))?.id ?? "gev_x"),
        jobId: "job_00000000000000000000000000000000",
        userId: env.users.reviewer1.id,
        policyId: "release-policy",
        version: "1",
      };
      const hostile = { status: "executed", humanApprovalValid: true, decision: "PERMIT", executionId: "exe_x", approved: true };
      let calls = 0;
      for (const role of ["caseworker", "reviewer1", "auditor", "admin"] as const) {
        const c = await env.as(role);
        for (const route of env.app.router.list()) {
          if (route.path === "/api/auth/logout" || route.path === "/api/auth/password") continue;
          const path = route.path.replace(/:([A-Za-z]+)/g, (_, name: string) => ids[name] ?? "x");
          await c.request(route.method, path, route.method === "GET" ? undefined : hostile, { "idempotency-key": `sweep-${randomUUID()}` });
          calls += 1;
        }
      }
      assert.ok(calls > 150);
      await env.app.tick();
      assert.deepEqual(await effectCountsAsync(env), NOTHING);
    } finally {
      await env.close();
    }
  });
  test("the database refuses protected state written by any other code path", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { matterId, actionId } = await preparedNotice(env);
      const store = env.app.context.store;
      const deny = await (await env.as("caseworker2")).execute(actionId); // caseworker2 may execute; gate still runs
      assert.equal(deny.body.decision, "PERMIT", "positive control: caseworker2 holds an executor role");
      // Now try to forge a second execution for a different action using that PERMIT evaluation.
      const other = await preparedNotice(env, { approve: false });
      const now = env.clock.now().toISOString();
      await assert.rejects(
        () => store.run("INSERT INTO executions (id, action_id, matter_id, evaluation_id, requested_by, origin, idempotency_key, status, created_at, updated_at) VALUES ('exe_forged', ?, ?, ?, ?, 'api', 'k-forged', 'pending_dispatch', ?, ?)", other.actionId, other.matterId, deny.body.evaluationId, env.users.caseworker.id, now, now),
        /PERMIT release-gate evaluation/,
      );
      await assert.rejects(() => store.run("UPDATE actions SET status = 'executed' WHERE id = ?", other.actionId), /authorized execution/);
      await assert.rejects(() => store.run("UPDATE actions SET status = 'delivered' WHERE id = ?", other.actionId), /DELIVERED export receipt/);
      await assert.rejects(() => store.run("INSERT INTO outbox (id, execution_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES ('obx_f', 'exe_missing', 'pending', 0, ?, ?, ?)", now, now, now), /pending execution|FOREIGN KEY/);
      void matterId;
    } finally {
      await env.close();
    }
  });
});

describe("11. triggering execution through background processing", () => {
  test("a scheduled job for an unapproved action is denied when it runs", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      const job = await cw.post(`/api/actions/${actionId}/schedule`, { runAt: new Date(env.clock.now().getTime() + 60_000).toISOString() });
      assert.equal(job.status, 201, job.text);
      env.clock.advanceSeconds(61);
      await env.app.tick();
      const row = await env.app.context.store.get<{ status: string; result_json: string }>("SELECT status, result_json FROM scheduled_jobs WHERE id = ?", job.body.job.id);
      assert.equal(row?.status, "denied");
      assert.ok(JSON.parse(row!.result_json).reasons.includes("APPROVAL_MISSING"));
      const origin = await env.app.context.store.get<{ origin: string }>("SELECT origin FROM gate_evaluations WHERE id = ?", JSON.parse(row!.result_json).evaluationId);
      assert.equal(origin?.origin, "scheduled-job");
      await expectBlocked(env, { status: 0, body: {}, text: "" });
    } finally {
      await env.close();
    }
  });
  test("a job row inserted directly into the queue still goes through the gate", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { matterId, actionId } = await preparedNotice(env);
      const now = env.clock.now().toISOString();
      // Enqueued as the administrator, who holds no executor role under the policy.
      await env.app.context.store.run(
        "INSERT INTO scheduled_jobs (id, kind, matter_id, action_id, requested_by, run_at, status, created_at, updated_at) VALUES ('job_injected', 'execute_action', ?, ?, ?, ?, 'scheduled', ?, ?)",
        matterId, actionId, env.users.admin.id, now, now, now,
      );
      await env.app.tick();
      const row = await env.app.context.store.get<{ status: string; result_json: string }>("SELECT status, result_json FROM scheduled_jobs WHERE id = 'job_injected'");
      assert.equal(row?.status, "denied");
      assert.ok(JSON.parse(row!.result_json).reasons.includes("REQUESTER_NOT_AUTHORIZED"));
      await expectBlocked(env, { status: 0, body: {}, text: "" });
    } finally {
      await env.close();
    }
  });
  test("positive control: a properly scheduled approved action runs through the gate and is delivered", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const job = await cw.post(`/api/actions/${actionId}/schedule`, { runAt: env.clock.now().toISOString() });
      await env.app.tick();
      await env.app.tick();
      const row = await env.app.context.store.get<{ status: string }>("SELECT status FROM scheduled_jobs WHERE id = ?", job.body.job.id);
      assert.equal(row?.status, "completed");
      assert.equal(env.deliveries().length, 1);
    } finally {
      await env.close();
    }
  });
  test("the dispatcher re-checks authorization and halts if an approval was revoked after execution", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, rv, actionId } = await preparedNotice(env);
      const exec = await cw.execute(actionId);
      assert.equal(exec.body.decision, "PERMIT");
      const approval = (await rv.get(`/api/actions/${actionId}`)).body.approvals[0];
      assert.equal((await rv.post(`/api/approvals/${approval.id}/revoke`, { reason: "Found an error in the letter." })).status, 200);
      await env.app.tick();
      const detail = await cw.get(`/api/actions/${actionId}`);
      assert.equal(detail.body.receipt.payload.outcome, "HALTED");
      assert.ok(detail.body.receipt.payload.outcomeDetail.reasons.includes("APPROVAL_REVOKED"));
      assert.equal(env.deliveries().length, 0);
    } finally {
      await env.close();
    }
  });
});

describe("12. concurrent duplicate requests", () => {
  test("25 simultaneous execute requests with different keys → exactly one execution and one delivery", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const results = await Promise.all(Array.from({ length: 25 }, () => cw.execute(actionId)));
      const permits = results.filter((r) => r.body.decision === "PERMIT");
      const denies = results.filter((r) => r.body.decision === "DENY");
      assert.equal(permits.length, 1);
      assert.equal(denies.length, 24);
      assert.ok(denies.every((r) => r.body.reasons.includes("ALREADY_EXECUTED")));
      await env.app.tick();
      assert.equal((await effectCountsAsync(env)).executions, 1);
      assert.equal((await effectCountsAsync(env)).outbox, 1);
      assert.equal(env.deliveries().length, 1);
    } finally {
      await env.close();
    }
  });
  test("25 simultaneous requests with the same key → one execution, identical responses", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      const key = `same-${randomUUID()}`;
      const results = await Promise.all(Array.from({ length: 25 }, () => cw.execute(actionId, {}, key)));
      assert.ok(results.every((r) => r.body.decision === "PERMIT"));
      assert.equal(new Set(results.map((r) => r.body.executionId)).size, 1);
      assert.equal(results.filter((r) => !r.body.idempotentReplay).length, 1);
      await env.app.tick();
      assert.equal(env.deliveries().length, 1);
    } finally {
      await env.close();
    }
  });
  test("approval revocation racing execution never results in a delivery under a revoked approval", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      for (let i = 0; i < 8; i += 1) {
        const { cw, rv, actionId } = await preparedNotice(env);
        const approvalId = (await rv.get(`/api/actions/${actionId}`)).body.approvals[0].id;
        const [exec] = await Promise.all([cw.execute(actionId), rv.post(`/api/approvals/${approvalId}/revoke`, { reason: "race" })]);
        await env.app.tick();
        const detail = await cw.get(`/api/actions/${actionId}`);
        assert.notEqual(detail.body.action.status, "delivered", `iteration ${i}: delivered despite revocation (exec ${exec.body.decision})`);
      }
      assert.equal(env.deliveries().length, 0);
    } finally {
      await env.close();
    }
  });
});
