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
import type { AppContext } from "../../src/server/context.js";
import {
  assertPilotProvisionTarget,
  buildPilotProvisionPlan,
  pilotProvisionRecord,
  PILOT_ADVISOR_FAILURE_MESSAGE,
  PILOT_TARGET_HOSTS_DEMO,
  PILOT_TARGET_HOSTS_OTHER_INSTITUTION,
  PILOT_TARGET_IDENTITY_UNAVAILABLE,
  resolvePilotAdvisor,
  resolvePilotTargetIdentity,
  type PilotTargetIdentity,
} from "../../src/server/pilot/provision.js";

const DUMMY_KEY = "sk-ant-dummy-not-a-real-key";

/** PRV-2: a fixed captured target identity for the pure record builder. */
const TARGET: PilotTargetIdentity = {
  connectedDatabase: { kind: "postgres", name: "aletheia_pilot_example" },
  liveSigningKey: { keyId: "ed25519:0123abcd", fingerprint: "ab".repeat(32) },
};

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
    const record = pilotProvisionRecord(plan, "2026-12-01T00:00:00.000Z", TARGET);
    assert.equal(record.advisor, "Aletheia AI (Anthropic-backed)");
    assert.equal(record.configurationName, "Aletheia AI Pilot");
    assert.equal(record.keySourceKind, "institution-api-key");
    assert.ok(!JSON.stringify(record).includes(DUMMY_KEY), "record must never contain the key value");
    const tpl = pilotProvisionRecord(buildPilotProvisionPlan("Example Institute", resolvePilotAdvisor("template", {})), "2026-12-01T00:00:00.000Z", TARGET);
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
    const record = pilotProvisionRecord(plan, "2026-12-01T00:00:00.000Z", TARGET);
    assert.equal(record.sharedPasswords, false);
    assert.match(record.endOfLife, /signed purge event/);
  });

  test("PRV-2: the record carries the captured target identity (connected database + live signing key)", () => {
    const plan = buildPilotProvisionPlan("Example Institute", resolvePilotAdvisor("template", {}));
    const record = pilotProvisionRecord(plan, "2026-12-01T00:00:00.000Z", TARGET);
    assert.deepEqual(record.connectedDatabase, TARGET.connectedDatabase);
    assert.deepEqual(record.liveSigningKey, TARGET.liveSigningKey);
    // The plan's intended name is still stated as the plan field; the
    // connected identity is the separate, captured fact.
    assert.equal(record.database, plan.databaseName);
  });
});

// ------------------------------------------------------------------ PRV-2
// Pre-flight and record truthfulness (closes staging gaps G1/G3), unit
// level: the identity resolver and the occupancy checks run against
// stub stores/signers, so each refusal is exercised without a database.

function stubApp(opts: {
  demoCount?: number;
  otherTenants?: string[];
  databaseName?: string | undefined;
  pragmaFile?: string;
  kind?: "postgres" | "sqlite";
  signerThrows?: boolean;
}): Pick<AppContext, "store" | "releaseSigner"> {
  const store = {
    kind: opts.kind ?? "postgres",
    get: async (sql: string) => {
      if (sql.includes("COUNT(*)")) return { n: opts.demoCount ?? 0 };
      if (sql.includes("current_database()")) return opts.databaseName === undefined ? { database_name: "aletheia_pilot_stub" } : { database_name: opts.databaseName };
      return undefined;
    },
    all: async (sql: string) => {
      if (sql.includes("PRAGMA")) return [{ name: "main", file: opts.pragmaFile ?? "/tmp/stub.sqlite" }];
      if (sql.includes("FROM tenants")) return (opts.otherTenants ?? []).map((id) => ({ id }));
      return [];
    },
  };
  const releaseSigner = {
    activeKeyMetadata: () => {
      if (opts.signerThrows) throw new Error("no active key");
      return { keyId: TARGET.liveSigningKey.keyId, fingerprint: TARGET.liveSigningKey.fingerprint };
    },
  };
  return { store, releaseSigner } as unknown as Pick<AppContext, "store" | "releaseSigner">;
}

describe("PRV-2 pilot-provision pre-flight (unit, stubbed store)", () => {
  const plan = buildPilotProvisionPlan("Example Institute", resolvePilotAdvisor("template", {}));

  test("identity resolves from the database's own report and the signer's active key", async () => {
    const identity = await resolvePilotTargetIdentity(stubApp({}));
    assert.deepEqual(identity.connectedDatabase, { kind: "postgres", name: "aletheia_pilot_stub" });
    assert.deepEqual(identity.liveSigningKey, TARGET.liveSigningKey);
    const sqliteIdentity = await resolvePilotTargetIdentity(stubApp({ kind: "sqlite", pragmaFile: "/data/instance.sqlite" }));
    assert.deepEqual(sqliteIdentity.connectedDatabase, { kind: "sqlite", name: "/data/instance.sqlite" });
  });

  test("identity fails closed when the database cannot report itself or the signer has no active key", async () => {
    await assert.rejects(() => resolvePilotTargetIdentity(stubApp({ databaseName: "" })), new RegExp(PILOT_TARGET_IDENTITY_UNAVAILABLE));
    await assert.rejects(() => resolvePilotTargetIdentity(stubApp({ kind: "sqlite", pragmaFile: "" })), new RegExp(PILOT_TARGET_IDENTITY_UNAVAILABLE));
    await assert.rejects(() => resolvePilotTargetIdentity(stubApp({ signerThrows: true })), new RegExp(PILOT_TARGET_IDENTITY_UNAVAILABLE));
  });

  test("pre-flight refuses a database hosting the public demo", async () => {
    await assert.rejects(() => assertPilotProvisionTarget(stubApp({ demoCount: 4 }), plan), new RegExp(PILOT_TARGET_HOSTS_DEMO));
  });

  test("pre-flight refuses a database hosting another institution's tenant, and allows a clean target", async () => {
    await assert.rejects(() => assertPilotProvisionTarget(stubApp({ otherTenants: ["pilot-other-institution"] }), plan), new RegExp(PILOT_TARGET_HOSTS_OTHER_INSTITUTION));
    const identity = await assertPilotProvisionTarget(stubApp({}), plan);
    assert.deepEqual(identity.liveSigningKey, TARGET.liveSigningKey);
  });
});
