// Runtime SDK tests — synthetic in-memory transport only.
// No server, no network, no real credential: the credential below is
// a synthetic test string for a tenant that does not exist.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RuntimeClient, AletheiaApiError } from "../../sdk/typescript/src/index.js";

function clientWith(handler: (req: any) => any, extra: object = {}) {
  const seen: any[] = [];
  const client = new RuntimeClient({
    baseUrl: "https://sdk.test.invalid",
    credential: "synthetic-test-credential",
    sleep: async () => {},
    newIdempotencyKey: () => "test-key-1",
    transport: async (req: any) => {
      seen.push(req);
      return handler(req);
    },
    ...extra,
  });
  return { client, seen };
}

test("mutating calls carry the scoped credential and an idempotency key", async () => {
  const { client, seen } = clientWith(() => ({
    status: 200,
    body: { decision: "ALLOW", record: { id: "rec-1" } },
  }));
  const out = await client.evaluateAuthorization("m-1", { action: "synthetic" });
  assert.equal(out.kind, "authorized");
  assert.equal(seen[0].headers.authorization, "Bearer synthetic-test-credential");
  assert.equal(seen[0].headers["idempotency-key"], "test-key-1");
});

test("a DENY evaluation is a blocked VALUE, not a thrown error", async () => {
  const { client } = clientWith(() => ({
    status: 200,
    body: {
      decision: "DENY",
      checks: [{ name: "human-authorization", outcome: "missing" }],
      missing: ["human-authorization"],
    },
  }));
  const out = await client.evaluateAuthorization("m-1", { action: "synthetic" });
  assert.equal(out.kind, "blocked");
  if (out.kind === "blocked") {
    assert.deepEqual(out.missing, ["human-authorization"]);
    assert.equal(out.checks[0]?.name, "human-authorization");
  }
});

test("structured errors decode the FI-4 envelope; absent fields stay undefined", async () => {
  const { client } = clientWith(() => ({
    status: 403,
    body: { code: "SCOPE_MISSING", what: "Scope required", next: "Ask an admin" },
  }));
  await assert.rejects(client.getOrganization(), (e: unknown) => {
    assert.ok(e instanceof AletheiaApiError);
    assert.equal(e.code, "SCOPE_MISSING");
    assert.equal(e.envelope.why, undefined);
    assert.equal(e.envelope.next, "Ask an admin");
    return true;
  });
});

test("unstructured error bodies decode as UNSTRUCTURED_ERROR, never invented text", async () => {
  const { client } = clientWith(() => ({ status: 500, body: "<html>oops</html>" }), {
    maxRetries: 0,
  });
  await assert.rejects(client.getOrganization(), (e: unknown) => {
    assert.ok(e instanceof AletheiaApiError);
    assert.equal(e.code, "UNSTRUCTURED_ERROR");
    return true;
  });
});

test("429 retries honour the same idempotency key and then succeed", async () => {
  let calls = 0;
  const { client, seen } = clientWith(() => {
    calls += 1;
    return calls === 1
      ? { status: 429, headers: { "retry-after": "0" }, body: { code: "RATE_LIMITED" } }
      : { status: 200, body: { decision: "ALLOW", record: {} } };
  });
  const out = await client.evaluateAuthorization("m-1", { action: "synthetic" });
  assert.equal(out.kind, "authorized");
  assert.equal(seen.length, 2);
  assert.equal(seen[0].headers["idempotency-key"], seen[1].headers["idempotency-key"]);
});

test("cursor pagination iterates every page exactly once", async () => {
  const pages: Record<string, object> = {
    "": { items: ["a", "b"], nextCursor: "c2" },
    c2: { items: ["c"], nextCursor: null },
  };
  const { client } = clientWith((req: any) => {
    const cursor = new URL(req.path).searchParams.get("cursor") ?? "";
    return { status: 200, body: pages[cursor] };
  });
  const got: string[] = [];
  for await (const item of client.iterateMatters<string>()) got.push(item);
  assert.deepEqual(got, ["a", "b", "c"]);
});

test("the SDK exposes no credential-administration surface", async () => {
  const { client } = clientWith(() => ({ status: 200, body: {} }));
  const proto = Object.getOwnPropertyNames(Object.getPrototypeOf(client));
  assert.ok(!proto.some((n) => /credential|issue|revoke|admin/i.test(n)), proto.join(","));
});
