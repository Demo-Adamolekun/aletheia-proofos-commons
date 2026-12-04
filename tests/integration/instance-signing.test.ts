// Instance signing surface: GET /api/meta reports the release-signing
// backend the running instance actually uses and its active key, so the
// console's Admin → Keys view states the fact instead of leaving it to
// deployment documentation. The test environment signs with the file
// keystore development fallback; the assertion pins that the reported
// backend is the app's real release signer, not a hardcoded label.

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";

let env: TestEnv;

before(async () => {
  env = await startTestEnv();
});

after(async () => {
  if (env) await env.close();
});

describe("instance signing (GET /api/meta)", () => {
  test("reports the app's actual release signer backend and active key", async () => {
    const admin = await env.as("admin");
    const res = await admin.get("/api/meta");
    assert.equal(res.status, 200);
    const signing = res.body.signing as { backend: string; activeKeyId: string };
    assert.ok(signing, "meta carries the signing block");
    assert.equal(signing.backend, env.app.context.releaseSigner.backend, "the reported backend is the running signer's own backend");
    assert.equal(signing.activeKeyId, env.app.context.releaseSigner.activeKeyId, "the reported key is the signer's active key");
    assert.ok(signing.activeKeyId.length > 0, "active key id is present");
  });
});
