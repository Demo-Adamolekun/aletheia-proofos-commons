// GET /api/auth/demo-hint — the public-demo sign-in hint for the login page.
//
// The shared demo password may be disclosed ONLY when both gates hold:
// demo seeding is enabled for the deployment (ALETHEIA_ALLOW_DEMO_SEED=1)
// AND the password is present in the server environment
// (ALETHEIA_DEMO_PASSWORD). The negative cases are the security-critical
// ones: a deployment that has the password in its environment for seeding
// but has not opted into demo seeding must never leak it to an
// unauthenticated caller, and the password value is never hard-coded.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../src/server/config.js";
import { startTestEnv } from "../helpers/harness.js";

const DEMO_PASSWORD = "test-only-demo-password";

test("config: demo-hint fields come from the environment and default closed", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-demo-hint-config-"));
  try {
    const off = loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" });
    assert.equal(off.allowDemoSeed, false);
    assert.equal(off.demoPassword, null);
    const on = loadConfig({
      ALETHEIA_DATA_DIR: dir,
      NODE_ENV: "test",
      ALETHEIA_ALLOW_DEMO_SEED: "1",
      ALETHEIA_DEMO_PASSWORD: DEMO_PASSWORD,
    });
    assert.equal(on.allowDemoSeed, true);
    assert.equal(on.demoPassword, DEMO_PASSWORD);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("GET /api/auth/demo-hint returns demo:false when the seed flag is off, even if the password env is set", async () => {
  const env = await startTestEnv({ configOverrides: { allowDemoSeed: false, demoPassword: DEMO_PASSWORD } });
  try {
    const res = await env.client().get("/api/auth/demo-hint");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { demo: false });
    assert.ok(!res.text.includes(DEMO_PASSWORD), "response must not contain the demo password");
    assert.ok(!res.text.includes("caseworker@demo.invalid"), "response must not name the demo account");
  } finally {
    await env.close();
  }
});

test("GET /api/auth/demo-hint returns demo:false when the flag is on but no password env is set", async () => {
  const env = await startTestEnv({ configOverrides: { allowDemoSeed: true, demoPassword: null } });
  try {
    const res = await env.client().get("/api/auth/demo-hint");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { demo: false });
  } finally {
    await env.close();
  }
});

test("GET /api/auth/demo-hint returns the demo sign-in when both gates hold", async () => {
  const env = await startTestEnv({ configOverrides: { allowDemoSeed: true, demoPassword: DEMO_PASSWORD } });
  try {
    // Unauthenticated client: the hint is a pre-auth, public-by-design box.
    const res = await env.client().get("/api/auth/demo-hint");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { demo: true, email: "caseworker@demo.invalid", password: DEMO_PASSWORD });
  } finally {
    await env.close();
  }
});
