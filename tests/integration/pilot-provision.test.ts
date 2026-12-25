// SPDX-License-Identifier: MPL-2.0
// Pilot provisioning port (Aletheia AI Pilot): provision an instance with
// the Aletheia AI (Anthropic-backed) advisor resolution, verify the
// provisioning record states the advisor + key-source KIND and never a
// key value, and verify the enrolment path end to end over HTTP — an
// invite token sets the person's own password exactly once, and the
// person can then sign in. The advisor itself is not called: the key is
// a dummy and no network call is made (live evidence is the F15 Replit
// run of 2026-12-01, model claude-sonnet-5-5, provider request id
// msg_011ChbWmfqu4eJnPf8qntaBY).

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";
import {
  buildPilotProvisionPlan,
  provisionPilotInstanceAsync,
  resolvePilotAdvisor,
  type PilotProvisionResult,
} from "../../src/server/pilot/provision.js";
import { createUserAsync, loadUserByEmailAsync } from "../../src/server/auth/users.js";
import { totpCode } from "../../src/server/auth/totp.js";

const DUMMY_KEY = "dummy-institution-key-for-tests-only";
const ENROL_PASSWORD = "pilot-enrol-password-1";

describe("pilot-provision (Aletheia AI Pilot configuration)", () => {
  let env: TestEnv;
  let result: PilotProvisionResult;

  before(async () => {
    env = await startTestEnv();
    const advisor = resolvePilotAdvisor("anthropic", { ANTHROPIC_API_KEY: DUMMY_KEY });
    const plan = buildPilotProvisionPlan("Santa Barbara Legal Clinic", advisor);
    result = await provisionPilotInstanceAsync(env.app.context, plan, new Date());
  });

  after(async () => {
    await env.close();
  });

  test("record states the Aletheia AI Pilot configuration and never a key value", () => {
    assert.equal(result.record.advisor, "Aletheia AI (Anthropic-backed)");
    assert.equal(result.record.configurationName, "Aletheia AI Pilot");
    assert.equal(result.record.keySourceKind, "institution-api-key");
    assert.equal(result.record.sharedPasswords, false);
    assert.ok(!JSON.stringify(result.record).includes(DUMMY_KEY), "provisioning record must not contain the key value");
    assert.equal(result.record.accounts.length, 4);
    assert.ok(result.record.accounts.filter((a) => a.mfaRequired).every((a) => a.roles.includes("reviewer")));
  });

  test("the same three synthetic matters as the public demo are seeded", () => {
    assert.equal(result.matterReferences.length, 3);
    assert.equal(result.record.seedMatters.length, 3);
    assert.ok(result.record.seedMatters.some((t) => t.includes("Professional licensing")));
  });

  test("an enrolment invite sets the person's own password exactly once, then sign-in works", async () => {
    const invite = result.invites.find((i) => i.roles.includes("caseworker"));
    assert.ok(invite);
    const client = env.client();
    const enrolled = await client.post("/api/auth/enrol", { token: invite.token, newPassword: ENROL_PASSWORD });
    assert.equal(enrolled.status, 200);
    const reused = await client.post("/api/auth/enrol", { token: invite.token, newPassword: ENROL_PASSWORD });
    assert.equal(reused.status, 400);
    const login = await client.login(invite.email, ENROL_PASSWORD);
    assert.equal(login.status, 200);
  });

  test("template remains the standard configuration with no key source recorded", async () => {
    // PRV-2 fixture note: this test provisions a SECOND institution, so it
    // runs against its own fresh environment — under the PRV-2 pre-flight
    // the main environment now correctly refuses a second institution
    // (that refusal is asserted in the PRV-2 block below). Assertions are
    // unchanged from the original same-environment version.
    const own = await startTestEnv();
    try {
      const plan = buildPilotProvisionPlan("Template Institute", resolvePilotAdvisor("template", {}));
      const templateResult = await provisionPilotInstanceAsync(own.app.context, plan, new Date());
      assert.equal(templateResult.record.advisor, "template");
      assert.ok(!("configurationName" in templateResult.record));
      assert.ok(!("keySourceKind" in templateResult.record));
    } finally {
      await own.close();
    }
  });

  // ---------------------------------------------------------------- PRV-2
  // Record truthfulness (closes staging gap G3): the record states the
  // connected database identity as the database itself reports it, and
  // the live signing key's fingerprint captured at provision time.

  test("PRV-2: the record carries the connected database identity and the live signing key fingerprint", async () => {
    const ctx = env.app.context;
    assert.equal(result.record.connectedDatabase.kind, ctx.store.kind);
    if (ctx.store.kind === "sqlite") {
      assert.equal(result.record.connectedDatabase.name, env.config.dbPath);
    } else {
      const row = await ctx.store.get<{ database_name: string }>("SELECT current_database() AS database_name");
      assert.ok(row);
      assert.equal(result.record.connectedDatabase.name, row.database_name);
    }
    const meta = ctx.releaseSigner.activeKeyMetadata();
    assert.equal(result.record.liveSigningKey.keyId, meta.keyId);
    assert.equal(result.record.liveSigningKey.fingerprint, meta.fingerprint);
    assert.match(result.record.liveSigningKey.fingerprint, /^[0-9a-f]{64}$/);
  });

  // ---------------------------------------------------------------- PRV-1
  // Reviewer MFA enrolment enforcement (closes staging gap G2): the plan's
  // mfaRequired flag is recorded on the account at provisioning time, and
  // the sign-in path enforces it — a reviewer who has not enrolled a second
  // factor gets a session that reaches only the enrolment routes.

  test("PRV-1: the MFA requirement is recorded on the provisioned accounts themselves", async () => {
    for (const invite of result.invites) {
      const user = await loadUserByEmailAsync(env.app.context, invite.email);
      assert.ok(user, `account exists for ${invite.email}`);
      assert.equal(user.mfaRequired, invite.roles.includes("reviewer"), `${invite.email} mfaRequired matches its plan flag`);
    }
  });

  test("PRV-1: a pilot reviewer cannot use the app until a second factor is enrolled (TOTP path)", async () => {
    const invite = result.invites.find((i) => i.email.includes("reviewer1"));
    assert.ok(invite);
    const client = env.client();
    const enrolled = await client.post("/api/auth/enrol", { token: invite.token, newPassword: ENROL_PASSWORD });
    assert.equal(enrolled.status, 200);
    const login = await client.login(invite.email, ENROL_PASSWORD);
    assert.equal(login.status, 200);
    assert.equal(login.body.user.mfaRequired, true);
    assert.equal(login.body.user.mfaEnrolmentRequired, true);
    // A normal application route is refused while no factor is enrolled.
    const blocked = await client.get("/api/meta");
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, "MFA_ENROLMENT_REQUIRED");
    // The enrolment routes themselves stay reachable in the restricted session.
    const setup = await client.post("/api/auth/totp/setup", {});
    assert.equal(setup.status, 200);
    const verify = await client.post("/api/auth/totp/verify", { code: totpCode(setup.body.secret, env.clock.now().getTime()) });
    assert.equal(verify.status, 200);
    // Enrolment lifts the restriction on the next request.
    const open = await client.get("/api/meta");
    assert.equal(open.status, 200);
    // The security log carries the trail: restricted sign-in + blocked request.
    const reviewer = await loadUserByEmailAsync(env.app.context, invite.email);
    assert.ok(reviewer);
    const rows = await env.app.context.store.all<{ kind: string }>("SELECT kind FROM security_log WHERE user_id = ?", reviewer.id);
    assert.ok(rows.some((r) => r.kind === "login.mfa_enrolment_required"), "restricted sign-in recorded");
    assert.ok(rows.some((r) => r.kind === "mfa_enrolment.blocked"), "blocked request recorded");
  });

  test("PRV-1: a registered passkey also satisfies the enrolment requirement", async () => {
    const invite = result.invites.find((i) => i.email.includes("reviewer2"));
    assert.ok(invite);
    const client = env.client();
    assert.equal((await client.post("/api/auth/enrol", { token: invite.token, newPassword: ENROL_PASSWORD })).status, 200);
    const user = await loadUserByEmailAsync(env.app.context, invite.email);
    assert.ok(user);
    assert.equal(user.mfaRequired, true);
    // A registered credential row is the enrolment fact the gate reads
    // (the registration ceremony itself is exercised by the WebAuthn suites).
    await env.app.context.store.run(
      "INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key_jwk, sign_count, transports, created_at) VALUES (?, ?, ?, ?, 0, '[]', ?)",
      "wcr_prv1_test",
      user.id,
      "prv1-test-credential",
      "{}",
      new Date().toISOString(),
    );
    const login = await client.login(invite.email, ENROL_PASSWORD);
    assert.equal(login.status, 200);
    assert.equal(login.body.user.mfaRequired, true);
    assert.equal(login.body.user.mfaEnrolmentRequired, false);
    assert.equal((await client.get("/api/meta")).status, 200);
  });

  test("PRV-1: pilot accounts without the MFA flag (auditor, caseworker) sign in unrestricted", async () => {
    const auditor = result.invites.find((i) => i.roles.includes("auditor"));
    assert.ok(auditor);
    const auditorClient = env.client();
    assert.equal((await auditorClient.post("/api/auth/enrol", { token: auditor.token, newPassword: ENROL_PASSWORD })).status, 200);
    const auditorLogin = await auditorClient.login(auditor.email, ENROL_PASSWORD);
    assert.equal(auditorLogin.status, 200);
    assert.equal(auditorLogin.body.user.mfaRequired, false);
    assert.equal(auditorLogin.body.user.mfaEnrolmentRequired, false);
    assert.equal((await auditorClient.get("/api/meta")).status, 200);

    const caseworker = result.invites.find((i) => i.roles.includes("caseworker"));
    assert.ok(caseworker);
    const cwClient = env.client();
    const cwLogin = await cwClient.login(caseworker.email, ENROL_PASSWORD);
    assert.equal(cwLogin.status, 200);
    assert.equal(cwLogin.body.user.mfaRequired, false);
    assert.equal(cwLogin.body.user.mfaEnrolmentRequired, false);
    assert.equal((await cwClient.get("/api/meta")).status, 200);
  });
});

// ------------------------------------------------------------------ PRV-2
// Pre-flight refusals (closes staging gap G1): separation is checked,
// not assumed. Each refusal must leave the database exactly as it was —
// no tenant, no accounts, no matters created by the refused run.

describe("pilot-provision PRV-2 pre-flight refusals", () => {
  test("refuses a database that hosts the public demo, creating nothing", async () => {
    const own = await startTestEnv();
    try {
      const ctx = own.app.context;
      await createUserAsync(ctx, { email: "caseworker@demo.invalid", displayName: "Demo Caseworker", roles: ["caseworker"], password: "demo-target-password-1" }, { kind: "system", userId: null });
      const plan = buildPilotProvisionPlan("Refused Institute", resolvePilotAdvisor("template", {}));
      await assert.rejects(() => provisionPilotInstanceAsync(ctx, plan, new Date()), /PILOT_TARGET_HOSTS_DEMO/);
      const tenant = await ctx.store.get("SELECT id FROM tenants WHERE id = ?", plan.tenantId);
      assert.equal(tenant, undefined);
      const user = await loadUserByEmailAsync(ctx, plan.accounts[0]!.email);
      assert.equal(user, null);
    } finally {
      await own.close();
    }
  });

  test("refuses a database that already hosts another institution's tenant, creating nothing", async () => {
    const own = await startTestEnv();
    try {
      const ctx = own.app.context;
      const first = buildPilotProvisionPlan("First Institution", resolvePilotAdvisor("template", {}));
      const firstResult = await provisionPilotInstanceAsync(ctx, first, new Date());
      assert.ok(firstResult.record.connectedDatabase.name.length > 0);
      const second = buildPilotProvisionPlan("Second Institution", resolvePilotAdvisor("template", {}));
      await assert.rejects(() => provisionPilotInstanceAsync(ctx, second, new Date()), /PILOT_TARGET_HOSTS_OTHER_INSTITUTION/);
      const tenant = await ctx.store.get("SELECT id FROM tenants WHERE id = ?", second.tenantId);
      assert.equal(tenant, undefined);
      const user = await loadUserByEmailAsync(ctx, second.accounts[0]!.email);
      assert.equal(user, null);
    } finally {
      await own.close();
    }
  });
});
