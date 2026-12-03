// Two-person approval, Async-only (v21 full cutover).
//
// Direct tests of requestPendingChangeAsync / decidePendingChangeAsync on
// the store: every apply kind (account create/update/password/oidc_link,
// policy create/activate, key rotate/revoke), self-approval, expiry,
// tampering, step-up staleness, and the atomicity of approve+apply (a
// failed apply leaves the row pending with no side effect). The last test
// drives the same flow over HTTP to prove the routes wiring. Runs on the
// harness SqliteStore; the Postgres behaviour is the same store
// interface (the PG jobs/retention files cover the Postgres store).

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv, PASSWORD, type TestEnv } from "../helpers/harness.js";
import { decidePendingChangeAsync, getPendingChangeAsync, listPendingChangesAsync, requestPendingChangeAsync } from "../../src/server/domain/pending-changes.js";
import { createSessionAsync, loadUserAsync } from "../../src/server/auth/users.js";
import { performStepUpAsync } from "../../src/server/auth/stepup.js";
import { getActivePolicyAsync, listPolicyVersionsAsync } from "../../src/server/domain/policies.js";
import { defaultPolicyDefinition } from "../../core/policy.js";
import { AppError } from "../../src/server/util.js";
import type { SessionUser } from "../../src/server/auth/users.js";

/** A fresh session for a user (last_auth_at = clock now, so step-up is fresh). */
async function sessionFor(env: TestEnv, userId: string): Promise<SessionUser> {
  const { user } = await createSessionAsync(env.app.context, userId, ["password"]);
  return user;
}

test("request files a pending change; reads return it", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const def = { ...defaultPolicyDefinition(), name: "Standard release policy v2" };
    const pending = await requestPendingChangeAsync(app, admin, { kind: "policy", action: "policy/create", payload: { policyId: "release-policy", definition: def } });
    assert.equal(pending.status, "pending");
    assert.equal(pending.kind, "policy");
    assert.equal(pending.action, "policy/create");
    assert.equal(pending.requestedBy, env.users.admin.id);
    assert.equal((await getPendingChangeAsync(app.store, pending.id)).id, pending.id);
    const listed = await listPendingChangesAsync(app.store, "pending");
    assert.ok(listed.some((p) => p.id === pending.id));
    assert.ok(listed.every((p) => p.status === "pending"));
  } finally {
    await env.close();
  }
});

test("a stale session cannot file a change; step-up restores it", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    env.clock.advanceSeconds(6 * 60);
    await assert.rejects(
      () => requestPendingChangeAsync(app, admin, { kind: "key", action: "key/rotate", payload: {} }),
      (e: unknown) => e instanceof AppError && e.status === 403 && e.code === "STEP_UP_REQUIRED",
    );
    await performStepUpAsync(app, admin, { password: PASSWORD });
    const pending = await requestPendingChangeAsync(app, admin, { kind: "key", action: "key/rotate", payload: {} });
    assert.equal(pending.status, "pending");
  } finally {
    await env.close();
  }
});

test("an administrator cannot file a roles/status change for themself", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    await assert.rejects(
      () => requestPendingChangeAsync(app, admin, { kind: "account", action: "account/update", targetUserId: env.users.admin.id, payload: { userId: env.users.admin.id, roles: ["reviewer"] } }),
      (e: unknown) => e instanceof AppError && e.status === 403,
    );
  } finally {
    await env.close();
  }
});

test("rejection leaves the account unchanged", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    const pending = await requestPendingChangeAsync(app, admin, {
      kind: "account", action: "account/update", targetUserId: env.users.reviewer2.id,
      payload: { userId: env.users.reviewer2.id, status: "disabled" },
    });
    const rejected = await decidePendingChangeAsync(app, admin2, pending.id, "reject", "Not justified.");
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.decidedBy, env.users.admin2.id);
    assert.equal((await loadUserAsync(app, env.users.reviewer2.id))?.status, "active");
    assert.equal((await env.client().login(env.users.reviewer2.email, PASSWORD)).status, 200, "rejected disable never took effect");
  } finally {
    await env.close();
  }
});

test("approve applies a policy version and then activates it", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    const def = { ...defaultPolicyDefinition(), name: "Standard release policy v2" };
    const created = await requestPendingChangeAsync(app, admin, { kind: "policy", action: "policy/create", payload: { policyId: "release-policy", definition: def } });
    const applied = await decidePendingChangeAsync(app, admin2, created.id, "approve", "Second-admin approval.");
    assert.equal(applied.status, "applied");
    const versions = await listPolicyVersionsAsync(app.store, "release-policy");
    assert.ok(versions.some((v) => v.version === 2), "version 2 must exist after approval");
    assert.equal((await getActivePolicyAsync(app.store, "release-policy")).version, 1, "still version 1 before activation");
    const activate = await requestPendingChangeAsync(app, admin, { kind: "policy", action: "policy/activate", payload: { policyId: "release-policy", version: 2 } });
    await decidePendingChangeAsync(app, admin2, activate.id, "approve");
    assert.equal((await getActivePolicyAsync(app.store, "release-policy")).version, 2);
  } finally {
    await env.close();
  }
});

test("approve creates the account; the new user enrols and can sign in (F11)", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    const pending = await requestPendingChangeAsync(app, admin, {
      kind: "account", action: "account/create",
      payload: { email: "newbie@test.invalid", displayName: "New Person", roles: ["reviewer"], authSource: "local" },
    });
    assert.equal((await env.client().login("newbie@test.invalid", PASSWORD)).status, 401, "user does not exist before approval");
    const applied = await decidePendingChangeAsync(app, admin2, pending.id, "approve");
    assert.equal(applied.status, "applied");
    // F11: approval issues a single-use enrolment link; no admin-chosen
    // credential exists. The person sets their own password via the link.
    assert.ok(applied.enrolment?.token, "an enrolment token must be returned once to the decider");
    const byEmail = await app.store.get<{ id: string }>("SELECT id FROM users WHERE email = ?", "newbie@test.invalid");
    assert.ok(byEmail, "user row must exist after approval");
    const created = await loadUserAsync(app, byEmail.id);
    assert.deepEqual(created?.roles, ["reviewer"]);
    assert.equal(created?.passwordChangeRequired, true);
    const enrol = await env.client().request("POST", "/api/auth/enrol", { token: applied.enrolment.token, newPassword: PASSWORD });
    assert.equal(enrol.status, 200, enrol.text);
    const login = await env.client().login("newbie@test.invalid", PASSWORD);
    assert.equal(login.status, 200, login.text);
  } finally {
    await env.close();
  }
});

test("approve updates the account; a reset issues an enrolment link (F11)", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    const disable = await requestPendingChangeAsync(app, admin, {
      kind: "account", action: "account/update", targetUserId: env.users.reviewer2.id,
      payload: { userId: env.users.reviewer2.id, status: "disabled" },
    });
    await decidePendingChangeAsync(app, admin2, disable.id, "approve");
    assert.equal((await loadUserAsync(app, env.users.reviewer2.id))?.status, "disabled");
    assert.equal((await env.client().login(env.users.reviewer2.email, PASSWORD)).status, 401, "disabled account cannot sign in");
    // Re-enable, then set the password through the two-person flow.
    const enable = await requestPendingChangeAsync(app, admin, {
      kind: "account", action: "account/update", targetUserId: env.users.reviewer2.id,
      payload: { userId: env.users.reviewer2.id, status: "active" },
    });
    await decidePendingChangeAsync(app, admin2, enable.id, "approve");
    const pw = await requestPendingChangeAsync(app, admin, {
      kind: "account", action: "account/password", targetUserId: env.users.reviewer2.id,
      payload: { userId: env.users.reviewer2.id },
    });
    const pwApplied = await decidePendingChangeAsync(app, admin2, pw.id, "approve");
    assert.ok(pwApplied.enrolment?.token, "a reset must issue a single-use enrolment token");
    // The old password keeps working until the person enrols (no admin
    // credential is ever installed); after enrolment only theirs works.
    const enrol = await env.client().request("POST", "/api/auth/enrol", { token: pwApplied.enrolment.token, newPassword: "self-chosen-password-1" });
    assert.equal(enrol.status, 200, enrol.text);
    assert.equal((await env.client().login(env.users.reviewer2.email, PASSWORD)).status, 401, "old password stops working after enrolment");
    assert.equal((await env.client().login(env.users.reviewer2.email, "self-chosen-password-1")).status, 200);
  } finally {
    await env.close();
  }
});

test("approve links an OIDC account", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    const pending = await requestPendingChangeAsync(app, admin, {
      kind: "account", action: "account/oidc_link", targetUserId: env.users.reviewer2.id,
      payload: { userId: env.users.reviewer2.id, issuer: "https://idp.example.invalid", subject: "oidc-subject-1", email: "reviewer2@test.invalid" },
    });
    const applied = await decidePendingChangeAsync(app, admin2, pending.id, "approve");
    assert.equal(applied.status, "applied");
    const row = await app.store.get("SELECT user_id, issuer, subject FROM oidc_accounts WHERE issuer = ? AND subject = ?", "https://idp.example.invalid", "oidc-subject-1");
    assert.ok(row, "OIDC link row must exist after approval");
  } finally {
    await env.close();
  }
});

test("approve rotates a key, then revokes the retired one", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    const before = app.keystore.activeKeyId;
    const rotate = await requestPendingChangeAsync(app, admin, { kind: "key", action: "key/rotate", payload: {} });
    assert.equal(app.keystore.activeKeyId, before, "key unchanged before approval");
    await decidePendingChangeAsync(app, admin2, rotate.id, "approve");
    const after = app.keystore.activeKeyId;
    assert.notEqual(after, before, "rotation applied after second-admin approval");
    const retired = app.keystore.list().find((k) => k.keyId === before);
    assert.equal(retired?.status, "retired");
    const revoke = await requestPendingChangeAsync(app, admin, { kind: "key", action: "key/revoke", payload: { keyId: before, reason: "retired key cleanup" } });
    await decidePendingChangeAsync(app, admin2, revoke.id, "approve");
    assert.equal(app.keystore.list().find((k) => k.keyId === before)?.status, "revoked");
    assert.equal(app.keystore.activeKeyId, after, "revoking the retired key must not disturb the active key");
  } finally {
    await env.close();
  }
});

test("self-approval is refused; a decided change cannot be decided again", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    const pending = await requestPendingChangeAsync(app, admin, { kind: "key", action: "key/rotate", payload: {} });
    await assert.rejects(
      () => decidePendingChangeAsync(app, admin, pending.id, "approve"),
      (e: unknown) => e instanceof AppError && e.status === 403 && e.code === "SELF_APPROVAL_NOT_PERMITTED",
    );
    const applied = await decidePendingChangeAsync(app, admin2, pending.id, "approve");
    assert.equal(applied.status, "applied");
    await assert.rejects(
      () => decidePendingChangeAsync(app, admin2, pending.id, "approve"),
      (e: unknown) => e instanceof AppError && e.status === 409 && e.code === "PENDING_CHANGE_DECIDED",
    );
  } finally {
    await env.close();
  }
});

test("expiry blocks late approval and marks the row expired", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const pending = await requestPendingChangeAsync(app, admin, { kind: "key", action: "key/rotate", payload: {} });
    env.clock.advanceSeconds(7 * 24 * 3600 + 1);
    // A fresh session after the clock jump (the pre-jump session is stale).
    const admin2 = await sessionFor(env, env.users.admin2.id);
    await assert.rejects(
      () => decidePendingChangeAsync(app, admin2, pending.id, "approve"),
      (e: unknown) => e instanceof AppError && e.status === 409 && e.code === "PENDING_CHANGE_EXPIRED",
    );
    assert.equal((await getPendingChangeAsync(app.store, pending.id)).status, "expired");
  } finally {
    await env.close();
  }
});

test("a tampered payload fails closed and leaves the row pending", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    const pending = await requestPendingChangeAsync(app, admin, {
      kind: "account", action: "account/create",
      payload: { email: "tampered@test.invalid", displayName: "Tampered", roles: ["reviewer"], authSource: "local" },
    });
    await app.store.run("UPDATE pending_changes SET payload_json = ? WHERE id = ?", '{"email":"attacker@test.invalid"}', pending.id);
    await assert.rejects(
      () => decidePendingChangeAsync(app, admin2, pending.id, "approve"),
      (e: unknown) => e instanceof AppError && e.status === 500 && e.code === "PENDING_CHANGE_TAMPERED",
    );
    assert.equal((await getPendingChangeAsync(app.store, pending.id)).status, "pending", "a tampered row must stay pending");
    assert.equal((await app.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE email = ?", "attacker@test.invalid"))?.n, 0, "no attacker user may be created");
  } finally {
    await env.close();
  }
});

test("a failed apply rolls the decision back: row stays pending, no side effect", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const admin = await sessionFor(env, env.users.admin.id);
    const admin2 = await sessionFor(env, env.users.admin2.id);
    // The request does not check email uniqueness; the apply does. Filing
    // a create for an address that already exists makes the apply fail
    // inside the decide transaction, which must roll everything back.
    const pending = await requestPendingChangeAsync(app, admin, {
      kind: "account", action: "account/create",
      payload: { email: env.users.reviewer2.email, displayName: "Duplicate", roles: ["reviewer"], authSource: "local" },
    });
    const versionsBefore = (await listPolicyVersionsAsync(app.store, "release-policy")).length;
    await assert.rejects(
      () => decidePendingChangeAsync(app, admin2, pending.id, "approve"),
      (e: unknown) => e instanceof AppError && e.status === 409 && e.code === "EMAIL_IN_USE",
    );
    assert.equal((await getPendingChangeAsync(app.store, pending.id)).status, "pending", "a failed apply must leave the row pending");
    assert.equal((await app.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE email = ?", env.users.reviewer2.email))?.n, 1, "no duplicate user may be created");
    assert.equal((await listPolicyVersionsAsync(app.store, "release-policy")).length, versionsBefore, "no policy version may leak from a rolled-back decide");
  } finally {
    await env.close();
  }
});

test("HTTP: request and approve a policy version and an account through the routes", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    const def = { ...defaultPolicyDefinition(), name: "Standard release policy v2" };
    const create = await admin.post("/api/admin/policies/release-policy/versions", { definition: def });
    assert.equal(create.status, 202, create.text);
    const pendingId = String(create.body.pendingChange.id);
    const approved = await admin2.post(`/api/admin/pending-changes/${pendingId}/approve`, { reason: "Second-admin approval (test)." });
    assert.equal(approved.status, 200, approved.text);
    assert.equal(approved.body.pendingChange.status, "applied");
    assert.ok(((await admin.get("/api/policies")).body.versions as { version: number }[]).some((v) => v.version === 2));
    // Account creation over HTTP, approved by the second admin.
    const req = await admin.post("/api/admin/users", { email: "http-newbie@test.invalid", displayName: "HTTP Newbie", roles: ["reviewer"] });
    assert.equal(req.status, 202, req.text);
    assert.equal((await env.client().login("http-newbie@test.invalid", PASSWORD)).status, 401, "user does not exist before approval");
    const applied = await admin2.post(`/api/admin/pending-changes/${req.body.pendingChange.id}/approve`, { reason: "Second-admin approval (test)." });
    assert.equal(applied.status, 200, applied.text);
    assert.equal(applied.body.pendingChange.status, "applied");
    // F11: the new person enrols with the single-use link, then signs in.
    const enrol = await env.client().request("POST", "/api/auth/enrol", { token: applied.body.pendingChange.enrolment.token, newPassword: PASSWORD });
    assert.equal(enrol.status, 200, enrol.text);
    assert.equal((await env.client().login("http-newbie@test.invalid", PASSWORD)).status, 200);
  } finally {
    await env.close();
  }
});

// Empty-reason decide, pinned strictly (added 2026-11-29, run-#47 gap4
// investigation). There are exactly three empty-reason behaviours, and no
// other message exists anywhere in the repo for this path:
//   * UI (web/src/pages/Admin.tsx decide guard): an empty/blank
//     window.prompt result returns early — no request is sent, no error
//     is shown, the change simply stays pending. That is the behaviour
//     the client e2e scripts assert (gap G5 / gap4 G5 / admin key
//     rotation dismiss).
//   * HTTP with reason present but empty/blank: the route schema
//     (v.string({ min: 1 }) in src/server/http/validate.ts, applied by
//     src/server/routes.ts) trims and rejects it — 400 VALIDATION_FAILED
//     with the exact message asserted below.
//   * HTTP with reason omitted: the schema marks reason optional, so
//     the decide proceeds (decisionReason is stored as null). Existing
//     suites already rely on this (e.g. identity-v19 approves with {}).
// Neither 'Please enter a prompt before approving.' nor 'Missing prompt
// for this step' is produced by any code path in this repo.
test("HTTP: an empty-string reason on decide is a strict 400; an omitted reason is allowed", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const admin2 = await env.as("admin2");
    const def = { ...defaultPolicyDefinition(), name: "Standard release policy v2" };
    const create = await admin.post("/api/admin/policies/release-policy/versions", { definition: def });
    assert.equal(create.status, 202, create.text);
    const pendingId = String(create.body.pendingChange.id);
    const empty = await admin2.post(`/api/admin/pending-changes/${pendingId}/approve`, { reason: "" });
    assert.equal(empty.status, 400, empty.text);
    assert.equal(empty.body.error.code, "VALIDATION_FAILED");
    assert.equal(empty.body.error.message, "body.reason: must be at least 1 characters");
    const blankReject = await admin2.post(`/api/admin/pending-changes/${pendingId}/reject`, { reason: "   " });
    assert.equal(blankReject.status, 400, blankReject.text);
    assert.equal(blankReject.body.error.code, "VALIDATION_FAILED");
    assert.equal(blankReject.body.error.message, "body.reason: must be at least 1 characters");
    const still = await admin.get(`/api/admin/pending-changes/${pendingId}`);
    assert.equal(still.body.pendingChange.status, "pending", "a 400 decide must leave the change pending");
    const omitted = await admin2.post(`/api/admin/pending-changes/${pendingId}/approve`, {});
    assert.equal(omitted.status, 200, omitted.text);
    assert.equal(omitted.body.pendingChange.status, "applied");
  } finally {
    await env.close();
  }
});
