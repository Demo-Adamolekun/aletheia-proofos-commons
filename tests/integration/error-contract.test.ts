// CN-UX (19A) — one error contract, confirmed on the wire.
//
// UX_NAVIGATION.md §3: FI-4's error contract is the single
// error-handling standard, and consolidation's job is to confirm no
// surface keeps a private error vocabulary. The wire contract every
// API error follows (src/server/http/server.ts) is one shape —
// { error: { code, message, details, requestId } } with the HTTP
// status — and the console's ApiError carries the same fields. This
// test drives the representative error classes over HTTP and
// asserts the shape holds for each: unauthenticated, unknown route,
// permission refusal, and request validation. A new private error
// shape fails here by name.

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";

interface ErrorBody {
  error?: { code?: unknown; message?: unknown; details?: unknown; requestId?: unknown };
}

function assertErrorShape(status: number, body: ErrorBody, expectedStatus: number, label: string): string {
  assert.equal(status, expectedStatus, `${label}: HTTP status`);
  assert.ok(body && typeof body === "object" && body.error && typeof body.error === "object", `${label}: body carries an error object`);
  const e = body.error!;
  assert.equal(typeof e.code, "string", `${label}: error.code is a string`);
  assert.ok((e.code as string).length > 0, `${label}: error.code is non-empty`);
  assert.equal(typeof e.message, "string", `${label}: error.message is a string`);
  assert.ok((e.message as string).length > 0, `${label}: error.message is non-empty`);
  assert.ok("details" in e, `${label}: error.details is present (null when there is nothing to add)`);
  assert.equal(typeof e.requestId, "string", `${label}: error.requestId is a string`);
  assert.ok((e.requestId as string).length > 0, `${label}: error.requestId is non-empty`);
  return e.code as string;
}

describe("CN-UX one error contract", () => {
  let env: TestEnv;
  before(async () => {
    env = await startTestEnv();
  });
  after(async () => {
    await env.close();
  });

  test("unauthenticated, unknown-route, permission, and validation errors share one shape", async () => {
    const anon = env.client();

    const unauthenticated = await anon.get("/api/matters");
    const unauthCode = assertErrorShape(unauthenticated.status, unauthenticated.body as ErrorBody, 401, "unauthenticated");

    const unknown = await anon.get("/api/no-such-endpoint");
    const unknownCode = assertErrorShape(unknown.status, unknown.body as ErrorBody, 404, "unknown route");

    const cw = await env.as("caseworker");
    const forbidden = await cw.get("/api/admin/users");
    const forbiddenCode = assertErrorShape(forbidden.status, forbidden.body as ErrorBody, 403, "permission refusal");

    const invalid = await cw.post("/api/matters", { title: 42 });
    const invalidCode = assertErrorShape(invalid.status, invalid.body as ErrorBody, 400, "validation refusal");

    // One contract, four distinct stable codes — the vocabulary is
    // the contract's, not a private per-surface one.
    const codes = [unauthCode, unknownCode, forbiddenCode, invalidCode];
    assert.equal(new Set(codes).size, codes.length, `error codes are distinct per class: ${codes.join(", ")}`);
    for (const code of codes) assert.match(code, /^[A-Z][A-Z0-9_]*$/, `code ${code} follows the contract's SCREAMING_SNAKE form`);
  });

  test("a mutating call without a CSRF token is refused under the same contract", async () => {
    const cw = await env.as("caseworker");
    const res = await cw.request("POST", "/api/matters", { title: "x" }, { "x-csrf-token": "bogus" });
    assertErrorShape(res.status, res.body as ErrorBody, 403, "csrf refusal");
  });
});
