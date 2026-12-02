// Unit tests for the v22 production security gate (invariant I):
// assertProductionSecurityConfig / loadConfig in production refuse to
// start when security configuration is missing. Non-production behaviour
// is unchanged. No I/O: loadConfig is called with explicit env objects.

import { test } from "node:test";
import assert from "node:assert/strict";
import { assertProductionSecurityConfig, loadConfig, productionSecurityViolations } from "../../src/server/config.js";

function prodEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "production",
    ALETHEIA_POSTGRES_URL: "postgres://aletheia_app:x@127.0.0.1:5432/aletheia",
    KEY_SERVICE_URL: "http://127.0.0.1:9100",
    KEY_SERVICE_TOKEN: "test-token",
    KEY_SERVICE_KEY_ID: "ed25519:test",
    // F6 (Phase 2, ADR 039): production requires two RFC 3161 TSAs with
    // pinned roots; a complete production config supplies both.
    ALETHEIA_TSA_URLS: "https://timestamp.digicert.com,https://timestamp.sectigo.com",
    ALETHEIA_TSA_PINNED_ROOTS: "AA:BB,CC:DD",
    // F11 (Phase 5): production requires a TOTP KEK (envelope-only secrets).
    ALETHEIA_TOTP_KEK_BASE64: Buffer.alloc(32, 7).toString("base64"),
    // F13 (Phase 6): envelope content encryption is mandatory in
    // production; a complete production config supplies it with a KEK.
    ALETHEIA_CONTENT_ENCRYPTION: "envelope",
    ALETHEIA_CONTENT_KEK_BASE64: Buffer.alloc(32, 9).toString("base64"),
    ...overrides,
  };
}

test("config-v22: a complete production config has no violations", () => {
  const config = loadConfig(prodEnv(), { dataDir: "/tmp/aletheia-test" });
  assert.deepEqual(productionSecurityViolations(config, prodEnv()), []);
  assert.doesNotThrow(() => assertProductionSecurityConfig(config, prodEnv()));
});

test("config-v22: production without Postgres refuses to start", () => {
  const env = prodEnv();
  delete env["ALETHEIA_POSTGRES_URL"];
  const config = loadConfig({ ...env, NODE_ENV: "test" });
  const problems = productionSecurityViolations(config, env);
  assert.ok(problems.some((p) => /Postgres/.test(p)), JSON.stringify(problems));
  assert.throws(() => assertProductionSecurityConfig(config, env), /Postgres/);
  // DATABASE_URL is an accepted alternative.
  assert.deepEqual(productionSecurityViolations(config, { ...env, DATABASE_URL: "postgres://x" }), []);
});

test("config-v22: production with a file signing backend refuses to start", () => {
  const env = prodEnv();
  delete env["KEY_SERVICE_URL"];
  delete env["KEY_SERVICE_TOKEN"];
  delete env["KEY_SERVICE_KEY_ID"];
  const config = loadConfig({ ...env, NODE_ENV: "test" });
  assert.ok(productionSecurityViolations(config, env).some((p) => /file signing backend/.test(p)));
  // Explicitly naming the file backend is the same refusal.
  assert.ok(productionSecurityViolations(config, { ...env, ALETHEIA_SIGNING_BACKEND: "file" }).some((p) => /file signing backend/.test(p)));
  // A non-file backend is accepted.
  assert.deepEqual(productionSecurityViolations(config, { ...env, ALETHEIA_SIGNING_BACKEND: "pkcs11" }), []);
});

test("config-v22: production with explicitly insecure cookies refuses to start", () => {
  const env = prodEnv({ ALETHEIA_COOKIE_SECURE: "false" });
  const config = loadConfig({ ...env, NODE_ENV: "test" });
  assert.ok(productionSecurityViolations(config, env).some((p) => /Secure/.test(p)));
});

test("config-v22: webhook transport without a secret refuses to start in production", () => {
  const env = prodEnv({ ALETHEIA_DISPATCH_TRANSPORT: "webhook", ALETHEIA_WEBHOOK_URL: "https://example.invalid/hook" });
  const config = loadConfig({ ...env, NODE_ENV: "test" });
  assert.ok(productionSecurityViolations(config, env).some((p) => /WEBHOOK_SECRET/.test(p)));
  const fixedEnv = { ...env, ALETHEIA_WEBHOOK_SECRET: "s3cret" };
  assert.deepEqual(productionSecurityViolations(loadConfig({ ...fixedEnv, NODE_ENV: "test" }), fixedEnv), []);
});

test("config-v22: envelope content encryption without a KEK refuses to start in production", () => {
  const env = prodEnv({ ALETHEIA_CONTENT_ENCRYPTION: "envelope" });
  delete env["ALETHEIA_CONTENT_KEK_BASE64"];
  const config = loadConfig({ ...env, NODE_ENV: "test" });
  assert.ok(productionSecurityViolations(config, env).some((p) => /KEK/.test(p)));
  const fixedEnv = { ...env, ALETHEIA_CONTENT_KEK_BASE64: "AAAA" };
  assert.deepEqual(productionSecurityViolations(loadConfig({ ...fixedEnv, NODE_ENV: "test" }), fixedEnv), []);
});

test("config-v22: OIDC issuer without a client secret refuses to start in production", () => {
  const env = prodEnv({ ALETHEIA_OIDC_ISSUER: "https://idp.example.invalid", ALETHEIA_OIDC_CLIENT_ID: "aletheia" });
  const config = loadConfig({ ...env, NODE_ENV: "test" });
  assert.ok(productionSecurityViolations(config, env).some((p) => /OIDC_CLIENT_SECRET/.test(p)));
  const fixedEnv = { ...env, ALETHEIA_OIDC_CLIENT_SECRET: "secret" };
  assert.deepEqual(productionSecurityViolations(loadConfig({ ...fixedEnv, NODE_ENV: "test" }), fixedEnv), []);
});

test("config-v22: production without two pinned TSAs refuses to start (F6, ADR 039)", () => {
  const env = prodEnv();
  delete env["ALETHEIA_TSA_URLS"];
  delete env["ALETHEIA_TSA_PINNED_ROOTS"];
  const config = loadConfig({ ...env, NODE_ENV: "test" });
  const problems = productionSecurityViolations(config, env);
  assert.ok(problems.some((p) => /two independent RFC 3161 TSAs/.test(p)), JSON.stringify(problems));
  assert.ok(problems.some((p) => /not eIDAS-qualified/i.test(p) || /NOT eIDAS-qualified/.test(p)), JSON.stringify(problems));
  // One TSA is not enough, and two unpinned TSAs are not enough.
  const oneEnv = prodEnv({ ALETHEIA_TSA_URLS: "https://timestamp.digicert.com" });
  assert.ok(productionSecurityViolations(loadConfig({ ...oneEnv, NODE_ENV: "test" }), oneEnv).some((p) => /TSA/.test(p)));
  const unpinnedEnv = prodEnv();
  delete unpinnedEnv["ALETHEIA_TSA_PINNED_ROOTS"];
  assert.ok(productionSecurityViolations(loadConfig({ ...unpinnedEnv, NODE_ENV: "test" }), unpinnedEnv).some((p) => /pinned/.test(p)));
});

test("config-v22: loadConfig in production throws listing every violation at once; non-production does not", () => {
  const env = prodEnv({ ALETHEIA_COOKIE_SECURE: "false" });
  delete env["ALETHEIA_POSTGRES_URL"];
  delete env["KEY_SERVICE_URL"];
  assert.throws(() => loadConfig(env), (e: unknown) => {
    const message = (e as Error).message;
    return /Postgres/.test(message) && /file signing backend/.test(message) && /Secure/.test(message);
  });
  // Same env, non-production: no gate.
  assert.doesNotThrow(() => loadConfig({ ...env, NODE_ENV: "test" }));
  assert.doesNotThrow(() => loadConfig({ ...env, NODE_ENV: undefined }));
});
