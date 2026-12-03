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
    const plan = buildPilotProvisionPlan("Template Institute", resolvePilotAdvisor("template", {}));
    const templateResult = await provisionPilotInstanceAsync(env.app.context, plan, new Date());
    assert.equal(templateResult.record.advisor, "template");
    assert.ok(!("configurationName" in templateResult.record));
    assert.ok(!("keySourceKind" in templateResult.record));
  });
});
