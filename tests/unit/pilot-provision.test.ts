// SPDX-License-Identifier: MPL-2.0
// v23 Phase 7 (F14) — pilot-provision advisor resolution and plan tests.
// The anthropic path is CONFIG-verified here, not live-run: a dummy key
// proves the generated instance configuration loads and names the
// anthropic advisor; no network call is made. (Live evidence is the F15
// Replit run of 2026-12-01, model claude-sonnet-5-5, provider request id
// msg_011ChbWmfqu4eJnPf8qntaBY.)

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../../src/server/config.js";
import {
  buildPilotProvisionPlan,
  pilotProvisionRecord,
  PILOT_ADVISOR_FAILURE_MESSAGE,
  resolvePilotAdvisor,
} from "../../src/server/pilot/provision.js";

const DUMMY_KEY = "sk-ant-dummy-not-a-real-key";

describe("F14 pilot-provision advisor resolution", () => {
  test("template is the default: standard configuration, no key source", () => {
    const r = resolvePilotAdvisor("template", {});
    assert.equal(r.advisor, "template");
    assert.equal(r.advisorLabel, "template");
    assert.equal(r.configurationName, null);
    assert.equal(r.keySourceKind, null);
    assert.deepEqual(r.instanceEnv, { ALETHEIA_ADVISOR: "template" });
  });

  test("anthropic + dummy institution key: generated config loads and names the anthropic advisor", () => {
    const r = resolvePilotAdvisor("anthropic", { ANTHROPIC_API_KEY: DUMMY_KEY });
    assert.equal(r.advisor, "anthropic");
    assert.equal(r.advisorLabel, "Aletheia AI (Anthropic-backed)");
    assert.equal(r.configurationName, "Aletheia AI Pilot");
    assert.equal(r.keySourceKind, "institution-api-key");
    const cfg = loadConfig({ NODE_ENV: "test", ...r.instanceEnv });
    assert.equal(cfg.advisor, "anthropic");
    assert.equal(cfg.anthropicApiKey, DUMMY_KEY);
    assert.equal(cfg.anthropicModel, "claude-sonnet-5-5");
  });

  test("anthropic + Replit AI Integrations variables: mapped to ANTHROPIC_API_KEY / ALETHEIA_ANTHROPIC_BASE_URL", () => {
    const r = resolvePilotAdvisor("anthropic", {
      AI_INTEGRATIONS_ANTHROPIC_API_KEY: DUMMY_KEY,
      AI_INTEGRATIONS_ANTHROPIC_BASE_URL: "https://replit-integrations.invalid/anthropic",
    });
    assert.equal(r.keySourceKind, "replit-ai-integrations");
    assert.equal(r.instanceEnv["ANTHROPIC_API_KEY"], DUMMY_KEY);
    assert.equal(r.instanceEnv["ALETHEIA_ANTHROPIC_BASE_URL"], "https://replit-integrations.invalid/anthropic");
    const cfg = loadConfig({ NODE_ENV: "test", ...r.instanceEnv });
    assert.equal(cfg.advisor, "anthropic");
    assert.equal(cfg.anthropicBaseUrl, "https://replit-integrations.invalid/anthropic");
  });

  test("anthropic + NO key source fails closed with the clear message", () => {
    assert.throws(() => resolvePilotAdvisor("anthropic", {}), (e: unknown) => e instanceof Error && e.message === PILOT_ADVISOR_FAILURE_MESSAGE);
    assert.throws(() => resolvePilotAdvisor("anthropic", { AI_INTEGRATIONS_ANTHROPIC_BASE_URL: "https://x.invalid" }), /no key source is present/);
  });

  test("the provisioning record states advisor + configuration + key-source kind, never the key value", () => {
    const plan = buildPilotProvisionPlan("Example Institute", resolvePilotAdvisor("anthropic", { ANTHROPIC_API_KEY: DUMMY_KEY }));
    const record = pilotProvisionRecord(plan, "2026-12-01T00:00:00.000Z");
    assert.equal(record.advisor, "Aletheia AI (Anthropic-backed)");
    assert.equal(record.configurationName, "Aletheia AI Pilot");
    assert.equal(record.keySourceKind, "institution-api-key");
    assert.ok(!JSON.stringify(record).includes(DUMMY_KEY), "record must never contain the key value");
    const tpl = pilotProvisionRecord(buildPilotProvisionPlan("Example Institute", resolvePilotAdvisor("template", {})), "2026-12-01T00:00:00.000Z");
    assert.equal(tpl.advisor, "template");
    assert.equal("configurationName" in tpl, false);
  });

  test("plan carries the approved defaults: separate db/keys, 4 invite-only accounts, reviewer MFA, 3 seed matters, no shared passwords", () => {
    const plan = buildPilotProvisionPlan("Example Institute", resolvePilotAdvisor("template", {}));
    assert.equal(plan.databaseName, "aletheia_pilot_example_institute");
    assert.equal(plan.tenantId, "pilot-example-institute");
    assert.equal(plan.accounts.length, 4);
    assert.deepEqual(plan.accounts.map((a) => a.roles.join("+")), ["caseworker", "reviewer", "reviewer", "auditor"]);
    assert.ok(plan.accounts.every((a) => a.enrolment === "single-use-invite-link-only"));
    assert.deepEqual(plan.accounts.map((a) => a.mfaRequired), [false, true, true, false]);
    assert.equal(plan.seedMatterTitles.length, 3);
    const record = pilotProvisionRecord(plan, "2026-12-01T00:00:00.000Z");
    assert.equal(record.sharedPasswords, false);
    assert.match(record.endOfLife, /signed purge event/);
  });
});
