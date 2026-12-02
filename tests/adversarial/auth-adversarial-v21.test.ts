// Adversarial authorization review — Aletheia ProofOS v21.
//
// Attacker models: (a) an authenticated low-privilege user (caseworker /
// auditor / reviewer) and (b) an unauthenticated network attacker. Every test
// here drives the real HTTP server from tests/helpers/harness.ts; no mocks of
// the authorization code itself (the only mock is a local OIDC issuer that
// signs its own tokens, as in tests/integration/identity-v19.test.ts).
//
// Tests named "OPEN GAP" pin behaviour that is currently permitted and is
// reported as an open finding in the review — they pass on purpose and must
// be updated, not silently deleted, if the behaviour is ever tightened.
// All other tests assert the fixed/secure behaviour; the ones marked
// FIXED-IN-v21 fail on the pre-fix code and pass after the fix.
//
// Findings exercised here (see the review report for severities):
//   F1 HIGH   GET /api/audit/events?scope=matter:<id> ignores the ethical wall.
//   F2 MED    GET /api/matters/:id/retention ignores the ethical wall.
//   F3 MED    A TOTP code can be replayed within its time-step (login, step-up).
//   F4 MED    OIDC links a local account on an UNVERIFIED email claim.
//   F5 LOW    TOTP failures do not count towards account lockout.
//   FIXED-IN-v22 (D5, audit B6): step-up IS now required for finalize / ACL /
//             retention / legal-hold changes and for TOTP verify/disable.
//             The OPEN GAP tests below were flipped to expect 403
//             STEP_UP_REQUIRED on a stale session, then success after step-up.
//   FIXED-IN-v22 (D6, audit B6): login now revokes prior sessions.
//   FIXED-IN-v22 (D7, audit B6): an OIDC token omitting email_verified is
//             rejected like an explicit false (see the OIDC section).
//   FIXED-IN-v22 (D8, audit B6): consent revoke now checks authorship,
//             mirroring approval revoke.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { PASSWORD, preparedNotice, startTestEnv, type Client, type TestEnv, testDb } from "../helpers/harness.js";

// The three tests converted below execute protected actions, so they run in
// Postgres mode: the release gate is PG-only and returns 503 without it.
// The rest of this file does not execute and stays in SQLite mode. SQLite-mode
// results in this file are non-production evidence (audit D28): they pin the
// auth behaviour, but production evidence for the release gate comes from the
// PG-guarded tests and tests/adversarial/release-gate-v22.test.ts.
const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function pgGuard(t: { skip: (message: string) => void }): void {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
  }
}
import { totpCode } from "../../src/server/auth/totp.js";
import { createUserAsync } from "../../src/server/auth/users.js";

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** Enrol TOTP for a signed-in client; returns the base32 secret. */
async function enrollTotp(c: Client, env: TestEnv): Promise<string> {
  const setup = await c.post("/api/auth/totp/setup", {});
  assert.equal(setup.status, 200, setup.text);
  const secret = String(setup.body.secret);
  const code = totpCode(secret, env.clock.now().getTime());
  assert.equal((await c.post("/api/auth/totp/verify", { code })).status, 200, "verify enrolment code");
  return secret;
}

/** A matter walled to reviewer1 only (plus its creator and admins). */
async function walledMatter(env: TestEnv) {
  const cw = await env.as("caseworker");
  const matter = await cw.post("/api/matters", {
    title: "SYNTHETIC walled matter",
    category: "housing",
    clientName: "Jordan Example",
    description: "Synthetic.",
    isSynthetic: true,
  });
  assert.equal(matter.status, 201, matter.text);
  const matterId = String(matter.body.matter.id);
  const action = await cw.post(`/api/matters/${matterId}/actions`, {
    type: "send_client_notice",
    title: "t",
    recipient: { kind: "client", name: "Jordan Example", address: "j@example.invalid" },
    content: "Hello.",
    recommendationId: null,
  });
  assert.equal(action.status, 201, action.text);
  const admin = await env.as("admin");
  const wall = await admin.post(`/api/matters/${matterId}/acl`, { enabled: true, grantUserIds: [env.users.reviewer1.id] });
  assert.equal(wall.status, 200, wall.text);
  return { cw, admin, matterId, actionId: String(action.body.action.id) };
}

/** A user holding both caseworker and reviewer roles (allowed: only admin is exclusive). */
async function dualRoleClient(env: TestEnv) {
  const u = await createUserAsync(
    env.app.context,
    { email: "dual@test.invalid", displayName: "Dual Role", roles: ["caseworker", "reviewer"], password: PASSWORD },
    { kind: "system", userId: null },
  );
  const c = env.client();
  const res = await c.login(u.email);
  assert.equal(res.status, 200, res.text);
  return { c, userId: u.id };
}

async function dualRoleDraft(env: TestEnv) {
  const { c, userId } = await dualRoleClient(env);
  const matter = await c.post("/api/matters", { title: "SYNTHETIC dual matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true });
  assert.equal(matter.status, 201, matter.text);
  const matterId = String(matter.body.matter.id);
  const action = await c.post(`/api/matters/${matterId}/actions`, {
    type: "send_client_notice",
    title: "Advice letter",
    recipient: { kind: "client", name: "Jordan Example", address: "j@example.invalid" },
    content: "Hello.",
    recommendationId: null,
  });
  assert.equal(action.status, 201, action.text);
  const actionId = String(action.body.action.id);
  const submitted = await c.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 });
  assert.equal(submitted.status, 200, submitted.text);
  return { c, userId, matterId, actionId };
}

// ---------------------------------------------------------------------------------------------
// Mock OIDC issuer (local; signs its own tokens — no real Keycloak)
// ---------------------------------------------------------------------------------------------

function b64url(data: string | Buffer): string {
  return Buffer.from(data).toString("base64url");
}

interface MockBehavior {
  nonce: string;
  email: string;
  subject: string;
  emailVerified?: boolean;
  extraClaims?: Record<string, unknown>;
  tokenIss?: string;
  tokenAud?: string;
}

class MockOidc {
  readonly issuer: string;
  private readonly server: ReturnType<typeof createHttpServer>;
  private readonly privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"];
  private readonly publicJwk: Record<string, unknown>;
  readonly behavior: MockBehavior;
  get nonce(): string {
    return this.behavior.nonce;
  }
  set nonce(v: string) {
    this.behavior.nonce = v;
  }

  private constructor(
    server: ReturnType<typeof createHttpServer>,
    url: string,
    privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
    publicJwk: Record<string, unknown>,
    behavior: MockBehavior,
  ) {
    this.server = server;
    this.issuer = url;
    this.privateKey = privateKey;
    this.publicJwk = publicJwk;
    this.behavior = behavior;
  }

  static async start(behavior: Partial<MockBehavior> = {}): Promise<MockOidc> {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const publicJwk = publicKey.export({ format: "jwk" }) as unknown as Record<string, unknown>;
    const full: MockBehavior = { nonce: "unset-nonce", email: "oidc-user@test.invalid", subject: "oidc-sub-1", ...behavior };
    const state = { issuer: "", url: "" };
    const server = createHttpServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === "/.well-known/openid-configuration") {
        send(200, {
          issuer: state.issuer,
          authorization_endpoint: `${state.url}/authorize`,
          token_endpoint: `${state.url}/token`,
          jwks_uri: `${state.url}/jwks`,
          userinfo_endpoint: `${state.url}/userinfo`,
        });
      } else if (url.pathname === "/jwks") {
        send(200, { keys: [{ ...publicJwk, kid: "mock-key-1", use: "sig", alg: "RS256" }] });
      } else if (url.pathname === "/token" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          const params = new URLSearchParams(body);
          if (params.get("code") !== "mock-code") return send(400, { error: "invalid_grant" });
          const now = Math.floor(Date.now() / 1000);
          const header = b64url(JSON.stringify({ alg: "RS256", kid: "mock-key-1", typ: "JWT" }));
          const payload = b64url(
            JSON.stringify({
              iss: full.tokenIss ?? state.issuer,
              sub: full.subject,
              aud: full.tokenAud ?? "aletheia-test-client",
              exp: now + 300,
              iat: now,
              nonce: full.nonce,
              email: full.email,
              name: "Olivia OIDC",
              ...(full.emailVerified !== undefined ? { email_verified: full.emailVerified } : {}),
              ...(full.extraClaims ?? {}),
            }),
          );
          const token = `${header}.${payload}.${b64url(cryptoSign("sha256", Buffer.from(`${header}.${payload}`, "utf8"), privateKey))}`;
          send(200, { id_token: token, access_token: "mock-access", token_type: "Bearer", expires_in: 300 });
        });
      } else {
        send(404, { error: "not_found" });
      }
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
    const port = (server.address() as AddressInfo).port;
    state.issuer = `http://127.0.0.1:${port}`;
    state.url = state.issuer;
    return new MockOidc(server, state.issuer, privateKey, publicJwk, full);
  }

  async stop(): Promise<void> {
    await new Promise<void>((ok) => this.server.close(() => ok()));
  }
}

async function oidcEnv(mock: MockOidc): Promise<TestEnv> {
  return startTestEnv({
    configOverrides: { oidcIssuer: mock.issuer, oidcClientId: "aletheia-test-client", oidcClientSecret: null, oidcRedirectUri: "http://127.0.0.1/callback" },
  });
}

/** Run the OIDC callback for the mock's current behaviour; returns the raw response. */
async function oidcCallback(env: TestEnv, mock: MockOidc) {
  const start = await env.client().get("/api/auth/oidc/start");
  assert.equal(start.status, 200, start.text);
  const state = String(start.body.state);
  const nonce = testDb(env.app.context).get<{ nonce: string }>("SELECT nonce FROM oidc_states WHERE state = ?", state)?.nonce;
  assert.ok(nonce, "server stored the login nonce");
  mock.nonce = nonce;
  return env.client().get(`/api/auth/oidc/callback?code=mock-code&state=${encodeURIComponent(state)}`);
}

// ---------------------------------------------------------------------------------------------
// A. Role checks
// ---------------------------------------------------------------------------------------------

describe("adversarial: role checks", () => {
  test("caseworker / reviewer / auditor cannot reach admin-only routes", async () => {
    const env = await startTestEnv();
    try {
      const matter = await (await env.as("caseworker")).post("/api/matters", { title: "t", category: "other", clientName: "c", description: "d" });
      const matterId = String(matter.body.matter.id);
      const cases: [keyof TestEnv["users"], string, string, unknown][] = [
        ["caseworker", "GET", "/api/admin/users", undefined],
        ["caseworker", "POST", "/api/admin/users", { email: "x@test.invalid", displayName: "x", roles: ["reviewer"] }],
        ["caseworker", "GET", "/api/admin/pending-changes", undefined],
        ["caseworker", "POST", "/api/admin/keys/rotate", {}],
        ["caseworker", "POST", "/api/admin/policies/release-policy/versions", { definition: {} }],
        ["caseworker", "GET", "/api/admin/keys", undefined],
        ["caseworker", "POST", `/api/matters/${matterId}/acl`, { enabled: true }],
        ["caseworker", "POST", `/api/matters/${matterId}/acl/grant`, { userId: env.users.reviewer1.id }],
        ["caseworker", "GET", "/api/audit/security-log", undefined],
        ["caseworker", "GET", "/api/metrics", undefined],
        ["reviewer1", "POST", "/api/admin/users", { email: "x@test.invalid", displayName: "x", roles: ["reviewer"] }],
        ["reviewer1", "GET", "/api/admin/keys", undefined],
        ["auditor", "POST", "/api/admin/users", { email: "x@test.invalid", displayName: "x", roles: ["reviewer"] }],
        ["auditor", "POST", "/api/matters", { title: "t", category: "other", clientName: "c", description: "d" }],
        ["auditor", "POST", `/api/matters/${matterId}/finalize`, { closingNote: "done" }],
      ];
      for (const [who, method, path, body] of cases) {
        const c = await env.as(who);
        const res = await c.request(method, path, body);
        assert.equal(res.status, 403, `${who} ${method} ${path} → ${res.status} ${res.text}`);
        assert.equal(res.body.error.code, "FORBIDDEN");
      }
      // Controls: the same reads succeed for the roles that hold them.
      assert.equal((await (await env.as("auditor")).get("/api/metrics")).status, 200, "auditor may read metrics");
      assert.equal((await (await env.as("auditor")).get("/api/admin/keys")).status, 200, "auditor may read keys");
      assert.equal((await (await env.as("admin")).get("/api/audit/security-log")).status, 200, "admin may read the security log");
    } finally {
      await env.close();
    }
  });

  test("auditor cannot execute or approve; admin cannot do casework or execute as a caseworker", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { actionId } = await preparedNotice(env);
      const auditor = await env.as("auditor");
      const exec = await auditor.execute(actionId);
      assert.equal(exec.status, 403, exec.text);
      assert.equal(exec.body.error.code, "FORBIDDEN");
      assert.equal((await auditor.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "ok" })).status, 403);
      const admin = await env.as("admin");
      assert.equal((await admin.post("/api/matters", { title: "t", category: "other", clientName: "c", description: "d" })).status, 403, "admin holds no casework permission");
      assert.equal((await admin.post(`/api/actions/${actionId}/execute`, {}, { "idempotency-key": "adv-admin-exec" })).status, 403, "admin lacks actions.execute");
      // The administrative execute route is reachable by an admin, but the
      // release gate denies: the default policy names no admin executor.
      const adminExec = await admin.post(`/api/admin/actions/${actionId}/execute`, {}, { "idempotency-key": "adv-admin-exec-2" });
      assert.equal(adminExec.status, 403, adminExec.text);
      assert.equal(adminExec.body.decision, "DENY");
      assert.ok((adminExec.body.reasons as string[]).includes("REQUESTER_NOT_AUTHORIZED"), JSON.stringify(adminExec.body.reasons));
      assert.equal((await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM executions"))?.n, 0, "no execution was created");
      // And a caseworker cannot use the admin execute route at all.
      const cw = await env.as("caseworker");
      assert.equal((await cw.post(`/api/admin/actions/${actionId}/execute`, {}, { "idempotency-key": "adv-cw-adminexec" })).status, 403);
    } finally {
      await env.close();
    }
  });

  test("auditor cannot cancel an action (route allows matters.read; the role check inside refuses)", async () => {
    const env = await startTestEnv();
    try {
      const { actionId } = await preparedNotice(env);
      const auditor = await env.as("auditor");
      const res = await auditor.post(`/api/actions/${actionId}/cancel`, { reason: "auditor tries to cancel" });
      assert.equal(res.status, 403, res.text);
      const cw = await env.as("caseworker");
      assert.equal((await cw.post(`/api/actions/${actionId}/cancel`, { reason: "caseworker cancels" })).status, 200);
    } finally {
      await env.close();
    }
  });

  test("unauthenticated callers get 401, never a protected effect", async () => {
    const env = await startTestEnv();
    try {
      const anon = env.client();
      assert.equal((await anon.get("/api/matters")).status, 401);
      assert.equal((await anon.get("/api/meta")).status, 401);
      assert.equal((await anon.get("/api/admin/users")).status, 401);
      assert.equal((await anon.post("/api/matters", { title: "t", category: "other", clientName: "c", description: "d" })).status, 401);
      assert.equal((await anon.post("/api/auth/step-up", { password: PASSWORD })).status, 401);
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// B. Two-person rule / separation of duties
// ---------------------------------------------------------------------------------------------

describe("adversarial: two-person rule and self-approval", () => {
  test("a dual-role user cannot approve, or redaction-review, their own draft", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { c, actionId } = await dualRoleDraft(env);
      const approval = await c.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "I approve my own work." });
      assert.equal(approval.status, 409, approval.text);
      assert.equal(approval.body.error.code, "SELF_APPROVAL_NOT_PERMITTED");
      const review = await c.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "self review" });
      assert.equal(review.status, 409, review.text);
      assert.equal(review.body.error.code, "SELF_REVIEW_NOT_PERMITTED");
      // And the gate still denies execution: no valid approval exists.
      const exec = await c.execute(actionId);
      assert.equal(exec.status, 403, exec.text);
      assert.equal(exec.body.decision, "DENY");
      assert.ok((exec.body.reasons as string[]).includes("APPROVAL_MISSING"), JSON.stringify(exec.body.reasons));
    } finally {
      await env.close();
    }
  });

  test("a stale second admin cannot approve a pending change; stepping up restores it", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const req = await admin.post("/api/admin/users", { email: "late2@test.invalid", displayName: "Late Two", roles: ["reviewer"] });
      assert.equal(req.status, 202, req.text);
      const pendingId = String(req.body.pendingChange.id);
      const admin2 = await env.as("admin2");
      env.clock.advanceSeconds(6 * 60);
      const stale = await admin2.post(`/api/admin/pending-changes/${pendingId}/approve`, { reason: "stale approval" });
      assert.equal(stale.status, 403, stale.text);
      assert.equal(stale.body.error.code, "STEP_UP_REQUIRED");
      assert.equal((await admin2.post("/api/auth/step-up", { password: PASSWORD })).status, 200);
      const ok = await admin2.post(`/api/admin/pending-changes/${pendingId}/approve`, { reason: "fresh approval" });
      assert.equal(ok.status, 200, ok.text);
      assert.equal(ok.body.pendingChange.status, "applied");
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// C. Step-up scope gaps (OPEN — documented, not fixed)
// ---------------------------------------------------------------------------------------------

describe("adversarial: step-up scope gaps (FIXED-IN-v22, D5)", () => {
  test("FIXED-IN-v22 (D5): a stale reviewer cannot finalize a matter; step-up re-enables it", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, rv, matterId, actionId } = await preparedNotice(env);
      assert.equal((await cw.execute(actionId)).status, 200);
      await env.app.tick();
      env.clock.advanceSeconds(6 * 60);
      const stale = await rv.post(`/api/matters/${matterId}/finalize`, { closingNote: "stale finalize" });
      assert.equal(stale.status, 403, stale.text);
      assert.equal(stale.body.error.code, "STEP_UP_REQUIRED");
      assert.equal((await cw.get(`/api/matters/${matterId}`)).body.matter.status, "open", "stale finalize took no effect");
      assert.equal((await rv.post("/api/auth/step-up", { password: PASSWORD })).status, 200);
      const fin = await rv.post(`/api/matters/${matterId}/finalize`, { closingNote: "fresh finalize" });
      assert.equal(fin.status, 201, fin.text);
      assert.equal((await cw.get(`/api/matters/${matterId}`)).body.matter.status, "closed");
    } finally {
      await env.close();
    }
  });

  test("FIXED-IN-v22 (D5): a stale admin cannot grant matter access or change retention / legal holds", async () => {
    const env = await startTestEnv();
    try {
      const { admin, matterId } = await walledMatter(env);
      env.clock.advanceSeconds(6 * 60);
      const grant = await admin.post(`/api/matters/${matterId}/acl/grant`, { userId: env.users.reviewer2.id });
      assert.equal(grant.status, 403, grant.text);
      assert.equal(grant.body.error.code, "STEP_UP_REQUIRED");
      assert.equal((await (await env.as("reviewer2")).get(`/api/matters/${matterId}`)).status, 404, "stale grant took no effect");
      const policy = await admin.post("/api/admin/retention/policy", { retainYears: 10, note: "stale change" });
      assert.equal(policy.status, 403, policy.text);
      const hold = await admin.post(`/api/admin/matters/${matterId}/legal-hold`, { reason: "stale hold" });
      assert.equal(hold.status, 403, hold.text);
      assert.equal((await admin.get(`/api/matters/${matterId}/retention`)).body.underHold, false);
      assert.equal((await admin.post("/api/auth/step-up", { password: PASSWORD })).status, 200);
      assert.equal((await admin.post(`/api/matters/${matterId}/acl/grant`, { userId: env.users.reviewer2.id })).status, 200);
      assert.equal((await admin.post("/api/admin/retention/policy", { retainYears: 10, note: "fresh change" })).status, 200);
      assert.equal((await admin.post(`/api/admin/matters/${matterId}/legal-hold`, { reason: "fresh hold" })).status, 201);
      assert.equal((await admin.get(`/api/matters/${matterId}/retention`)).body.underHold, true);
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// D. Session / CSRF
// ---------------------------------------------------------------------------------------------

describe("adversarial: session and CSRF", () => {
  test("a CSRF token from another session is rejected; a missing token is rejected", async () => {
    const env = await startTestEnv();
    try {
      const a = await env.as("caseworker");
      const b = await env.as("caseworker2");
      const ownCsrf = String(b.csrf);
      const body = { title: "t", category: "other", clientName: "c", description: "d" };
      const cross = await b.post("/api/matters", body, { "x-csrf-token": String(a.csrf) });
      assert.equal(cross.status, 403, cross.text);
      assert.equal(cross.body.error.code, "CSRF_TOKEN_INVALID");
      b.csrf = null;
      const missing = await b.post("/api/matters", body);
      assert.equal(missing.status, 403, missing.text);
      assert.equal(missing.body.error.code, "CSRF_TOKEN_INVALID");
      b.csrf = ownCsrf;
      const own = await b.post("/api/matters", body);
      assert.equal(own.status, 201, "own-session token still works");
    } finally {
      await env.close();
    }
  });

  test("a GET cannot mutate: execute/cancel by GET are 405 and create no execution", async () => {
    const env = await startTestEnv();
    try {
      const { actionId } = await preparedNotice(env);
      const cw = await env.as("caseworker");
      assert.equal((await cw.get(`/api/actions/${actionId}/execute`)).status, 405);
      assert.equal((await cw.get(`/api/actions/${actionId}/cancel`)).status, 405);
      assert.equal(testDb(env.app.context).get<{ n: number }>("SELECT COUNT(*) AS n FROM executions")?.n, 0);
      assert.equal((await cw.get(`/api/actions/${actionId}`)).body.action.status, "submitted");
    } finally {
      await env.close();
    }
  });

  test("FIXED-IN-v22 (D6): login revokes the previous session; logout revokes only its own", async () => {
    const env = await startTestEnv();
    try {
      const first = await env.as("caseworker");
      assert.equal((await first.get("/api/matters")).status, 200);
      const second = env.client();
      assert.equal((await second.login(env.users.caseworker.email)).status, 200);
      assert.equal((await first.get("/api/matters")).status, 401, "first session must be revoked by the re-login");
      assert.equal((await second.get("/api/matters")).status, 200);
      assert.equal((await second.post("/api/auth/logout", {})).status, 200);
      assert.equal((await second.get("/api/matters")).status, 401, "logout revokes its own session");
    } finally {
      await env.close();
    }
  });

  test("login CSRF surface: cross-site form posts are refused (415); JSON login needs no CSRF token", async () => {
    const env = await startTestEnv();
    try {
      const c = env.client();
      const form = await c.request("POST", "/api/auth/login", "email=x&password=y", { "content-type": "application/x-www-form-urlencoded" });
      assert.equal(form.status, 415, form.text);
      const ok = await c.login(env.users.caseworker.email);
      assert.equal(ok.status, 200, "public login has no CSRF check by design (mitigated by 415 + SameSite=Strict + no CORS)");
    } finally {
      await env.close();
    }
  });

  test("cookies: Secure flag appears when configured; logout clears with Max-Age=0", async () => {
    const env = await startTestEnv({ configOverrides: { cookieSecure: true } });
    try {
      const c = env.client();
      const res = await c.login(env.users.caseworker.email);
      assert.equal(res.status, 200);
      const cookie = res.headers.get("set-cookie") ?? "";
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /SameSite=Strict/);
      assert.match(cookie, /Secure/);
      const out = await c.post("/api/auth/logout", {});
      assert.equal(out.status, 200);
      assert.match(out.headers.get("set-cookie") ?? "", /Max-Age=0/);
      assert.match(out.headers.get("set-cookie") ?? "", /HttpOnly/);
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// E. TOTP
// ---------------------------------------------------------------------------------------------

describe("adversarial: TOTP", () => {
  test("FIXED-IN-v21 (F3): the same TOTP code cannot log in twice within one time-step", async () => {
    const env = await startTestEnv();
    try {
      const c = await env.as("reviewer3");
      const secret = await enrollTotp(c, env);
      const code = totpCode(secret, env.clock.now().getTime());
      const first = await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: code });
      assert.equal(first.status, 200, first.text);
      const replay = await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: code });
      assert.equal(replay.status, 401, replay.text);
      assert.equal(replay.body.error.code, "TOTP_REUSED");
      // A fresh code from the next step still works.
      env.clock.advanceSeconds(31);
      const fresh = totpCode(secret, env.clock.now().getTime());
      assert.equal((await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: fresh })).status, 200);
    } finally {
      await env.close();
    }
  });

  test("FIXED-IN-v21 (F3): the same TOTP code cannot step up twice", async () => {
    const env = await startTestEnv();
    try {
      const c = await env.as("reviewer3");
      const secret = await enrollTotp(c, env);
      const loginCode = totpCode(secret, env.clock.now().getTime());
      const session = env.client();
      const loginRes = await session.request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: loginCode });
      assert.equal(loginRes.status, 200, loginRes.text);
      // request() does not store the session — capture it like identity-v19 does.
      session.cookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0] ?? null;
      session.csrf = loginRes.body.csrfToken;
      env.clock.advanceSeconds(6 * 60);
      const stepCode = totpCode(secret, env.clock.now().getTime());
      // F10: step-up requires password AND code; the replayed code is refused.
      assert.equal((await session.post("/api/auth/step-up", { password: PASSWORD, totpCode: stepCode })).status, 200);
      const replay = await session.post("/api/auth/step-up", { password: PASSWORD, totpCode: stepCode });
      assert.equal(replay.status, 401, replay.text);
      assert.equal(replay.body.error.code, "TOTP_REUSED");
    } finally {
      await env.close();
    }
  });

  test("TOTP codes outside the +/-1 step window are rejected", async () => {
    const env = await startTestEnv();
    try {
      const c = await env.as("reviewer3");
      const secret = await enrollTotp(c, env);
      const now = env.clock.now().getTime();
      for (const at of [now - 61_000, now + 61_000, now - 120_000]) {
        const res = await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: totpCode(secret, at) });
        assert.equal(res.status, 401, `code from ${at - now}ms → ${res.status}`);
        assert.equal(res.body.error.code, "TOTP_INVALID");
      }
    } finally {
      await env.close();
    }
  });

  test("TOTP cannot be enrolled for another user; disable needs a valid code and a fresh session (FIXED-IN-v22, D5)", async () => {
    const env = await startTestEnv();
    try {
      const c = await env.as("reviewer3");
      // There is no userId parameter: setup always targets the caller.
      const setup = await c.post("/api/auth/totp/setup", { userId: env.users.reviewer2.id });
      assert.equal(setup.status, 200, setup.text);
      assert.equal(testDb(env.app.context).get<{ n: number }>("SELECT COUNT(*) AS n FROM user_totp WHERE user_id = ?", env.users.reviewer2.id)?.n, 0, "no TOTP row for the other user");
      assert.equal(testDb(env.app.context).get<{ n: number }>("SELECT COUNT(*) AS n FROM user_totp WHERE user_id = ?", env.users.reviewer3.id)?.n, 1);
      const secret = String(setup.body.secret);
      assert.equal((await c.post("/api/auth/totp/verify", { code: totpCode(secret, env.clock.now().getTime()) })).status, 200);
      assert.equal((await c.post("/api/auth/totp/disable", { code: "000000" })).status, 401);
      // Stale session + valid code must NOT disable (FIXED-IN-v22, D5: step-up required).
      env.clock.advanceSeconds(6 * 60);
      const stale = await c.post("/api/auth/totp/disable", { code: totpCode(secret, env.clock.now().getTime()) });
      assert.equal(stale.status, 403, stale.text);
      assert.equal(stale.body.error.code, "STEP_UP_REQUIRED");
      assert.deepEqual((await c.get("/api/auth/totp/status")).body, { enrolled: true, enabled: true }, "stale disable took no effect");
      // F10: step-up requires password AND code (never less than sign-in);
      // the step-up consumes this step's code, so disable uses the next.
      assert.equal((await c.post("/api/auth/step-up", { password: PASSWORD })).status, 400, "password alone is not enough with TOTP enrolled");
      assert.equal((await c.post("/api/auth/step-up", { password: PASSWORD, totpCode: totpCode(secret, env.clock.now().getTime()) })).status, 200);
      env.clock.advanceSeconds(31);
      assert.equal((await c.post("/api/auth/totp/disable", { code: totpCode(secret, env.clock.now().getTime()) })).status, 200);
      assert.deepEqual((await c.get("/api/auth/totp/status")).body, { enrolled: false, enabled: false });
    } finally {
      await env.close();
    }
  });

  test("FIXED-IN-v21 (F5): repeated TOTP failures lock the account like password failures", async () => {
    const env = await startTestEnv({ configOverrides: { loginMaxFailures: 3, loginLockMinutes: 15 } });
    try {
      const c = await env.as("reviewer3");
      const secret = await enrollTotp(c, env);
      for (let i = 0; i < 3; i += 1) {
        const bad = await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: "000000" });
        assert.equal(bad.status, 401, `attempt ${i + 1}`);
        assert.equal(bad.body.error.code, "TOTP_INVALID");
      }
      const goodCode = totpCode(secret, env.clock.now().getTime());
      const locked = await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: goodCode });
      assert.equal(locked.status, 401, "correct code refused while locked: " + locked.text);
      env.clock.advanceSeconds(16 * 60);
      const fresh = totpCode(secret, env.clock.now().getTime());
      assert.equal((await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: fresh })).status, 200);
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// F. Password-change-required gate
// ---------------------------------------------------------------------------------------------

describe("adversarial: password-change-required gate", () => {
  test("a CLI-issued password reaches no API until it is changed", async () => {
    const env = await startTestEnv();
    try {
      const u = await createUserAsync(
        env.app.context,
        { email: "issued@test.invalid", displayName: "Issued User", roles: ["caseworker"], password: PASSWORD, passwordChangeRequired: true },
        { kind: "system", userId: null },
      );
      const c = env.client();
      const loggedIn = await c.login(u.email);
      assert.equal(loggedIn.status, 200);
      assert.equal(loggedIn.body.user.passwordChangeRequired, true);
      for (const [method, path, body] of [
        ["GET", "/api/matters", undefined],
        ["GET", "/api/meta", undefined],
        ["POST", "/api/matters", { title: "t", category: "other", clientName: "c", description: "d" }],
        ["POST", "/api/auth/step-up", { password: PASSWORD }],
        ["POST", "/api/auth/totp/setup", {}],
      ] as const) {
        const res = await c.request(method, path, body);
        assert.equal(res.status, 403, `${method} ${path} → ${res.status}`);
        assert.equal(res.body.error.code, "PASSWORD_CHANGE_REQUIRED");
      }
      // The session endpoint is public by design and still answers.
      assert.equal((await c.get("/api/auth/session")).status, 200);
      // Change the password: the old session dies and the new one is ungated.
      const changed = await c.post("/api/auth/password", { currentPassword: PASSWORD, newPassword: "new-password-12345" });
      assert.equal(changed.status, 200, changed.text);
      assert.equal(changed.body.signedOut, true);
      assert.equal((await c.get("/api/matters")).status, 401);
      const c2 = env.client();
      assert.equal((await c2.login(u.email, "new-password-12345")).status, 200);
      assert.equal((await c2.get("/api/matters")).status, 200);
      // Logout stays reachable while gated (second client, still gated).
      const c3 = env.client();
      assert.equal((await c3.login(u.email, "new-password-12345")).status, 200);
      assert.equal((await c3.post("/api/auth/logout", {})).status, 200);
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// G. IDOR / ethical walls
// ---------------------------------------------------------------------------------------------

describe("adversarial: IDOR and ethical walls", () => {
  test("FIXED-IN-v21 (F1): an auditor cannot read a walled matter through /api/audit/events or /api/audit/chains", async () => {
    const env = await startTestEnv();
    try {
      const { matterId } = await walledMatter(env);
      const auditor = await env.as("auditor");
      assert.equal((await auditor.get(`/api/matters/${matterId}`)).status, 404, "control: matter itself is hidden");
      const events = await auditor.get(`/api/audit/events?scope=matter:${matterId}`);
      assert.equal(events.status, 404, events.text);
      const chains = await auditor.get("/api/audit/chains");
      assert.equal(chains.status, 200, chains.text);
      assert.ok(!(chains.body.chains as { scope: string }[]).some((ch) => ch.scope === `matter:${matterId}`), "walled scope absent from chains");
      // Controls: system scope and unwalled matters are still auditable.
      assert.equal((await auditor.get("/api/audit/events?scope=system")).status, 200);
      const { matterId: openId } = await preparedNotice(env);
      const open = await auditor.get(`/api/audit/events?scope=matter:${openId}`);
      assert.equal(open.status, 200, open.text);
      assert.ok((open.body.events as unknown[]).length > 0, "open matter events are visible to the auditor");
    } finally {
      await env.close();
    }
  });

  test("FIXED-IN-v21 (F2): an unlisted user cannot read a walled matter through /api/matters/:id/retention", async () => {
    const env = await startTestEnv();
    try {
      const { matterId } = await walledMatter(env);
      const r2 = await env.as("reviewer2");
      assert.equal((await r2.get(`/api/matters/${matterId}`)).status, 404, "control: matter itself is hidden");
      assert.equal((await r2.get(`/api/matters/${matterId}/retention`)).status, 404);
      const r1 = await env.as("reviewer1");
      assert.equal((await r1.get(`/api/matters/${matterId}/retention`)).status, 200, "listed user still sees retention");
    } finally {
      await env.close();
    }
  });

  test("unlisted users get 404 (not data) for actions by id; unknown ids are 404", async () => {
    const env = await startTestEnv();
    try {
      const { matterId, actionId } = await walledMatter(env);
      const r2 = await env.as("reviewer2");
      assert.equal((await r2.get(`/api/actions/${actionId}`)).status, 404);
      assert.equal((await r2.get(`/api/matters/${matterId}/events`)).status, 404);
      assert.equal((await r2.get(`/api/matters/${matterId}/evaluations`)).status, 404);
      assert.equal((await r2.get(`/api/matters/${matterId}/evidence-package?mode=full`)).status, 404);
      const cw = await env.as("caseworker");
      assert.equal((await cw.get(`/api/matters/mat_${"a".repeat(32)}`)).status, 404);
      assert.equal((await cw.get(`/api/actions/act_${"b".repeat(32)}`)).status, 404);
      assert.equal((await cw.get(`/api/evaluations/evl_${"c".repeat(32)}`)).status, 404);
    } finally {
      await env.close();
    }
  });

  test("only the reviewer who recorded a decision can revoke it; only the recorder can revoke a consent (FIXED-IN-v22, D8)", async () => {
    const env = await startTestEnv();
    try {
      const { cw, rv, matterId, actionId } = await preparedNotice(env);
      const approvalId = String((await rv.get(`/api/actions/${actionId}`)).body.approvals[0].id);
      const r2 = await env.as("reviewer2");
      const foreign = await r2.post(`/api/approvals/${approvalId}/revoke`, { reason: "not mine" });
      assert.equal(foreign.status, 403, foreign.text);
      assert.equal((await rv.post(`/api/approvals/${approvalId}/revoke`, { reason: "changed my mind" })).status, 200);
      const consent = await cw.post(`/api/matters/${matterId}/consents`, { subjectName: "C", scope: ["send_client_notice"], recipient: null, method: "written", evidenceReference: "F1" });
      assert.equal(consent.status, 201, consent.text);
      const consentId = String(consent.body.consent.id);
      const revoked = await r2.post(`/api/consents/${consentId}/revoke`, { reason: "another reviewer revokes" });
      assert.equal(revoked.status, 403, revoked.text);
      assert.equal(revoked.body.error.code, "FORBIDDEN");
      const own = await cw.post(`/api/consents/${consentId}/revoke`, { reason: "recorded by me, revoking" });
      assert.equal(own.status, 200, own.text);
    } finally {
      await env.close();
    }
  });

  test("only the scheduler or an admin can cancel a job", async () => {
    const env = await startTestEnv();
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      const job = await cw.post(`/api/actions/${actionId}/schedule`, { runAt: new Date(env.clock.now().getTime() + 60_000).toISOString() });
      assert.equal(job.status, 201, job.text);
      const jobId = String(job.body.job.id);
      const cw2 = await env.as("caseworker2");
      assert.equal((await cw2.post(`/api/jobs/${jobId}/cancel`, {})).status, 403);
      assert.equal((await (await env.as("auditor")).post(`/api/jobs/${jobId}/cancel`, {})).status, 403);
      assert.equal((await cw.post(`/api/jobs/${jobId}/cancel`, {})).status, 200, "owner can cancel");
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// H. OIDC
// ---------------------------------------------------------------------------------------------

describe("adversarial: OIDC", () => {
  test("FIXED-IN-v21 (F4): an UNVERIFIED email claim cannot take over an existing local account", async () => {
    const mock = await MockOidc.start({ email: "caseworker@test.invalid", emailVerified: false, subject: "attacker-sub-1" });
    const env = await oidcEnv(mock);
    try {
      const cb = await oidcCallback(env, mock);
      assert.equal(cb.status, 400, cb.text);
      assert.equal(cb.body.error.code, "OIDC_EMAIL_UNVERIFIED");
      assert.ok(!cb.headers.get("set-cookie"), "no session was issued");
      assert.equal(testDb(env.app.context).get<{ n: number }>("SELECT COUNT(*) AS n FROM oidc_accounts WHERE subject = 'attacker-sub-1'")?.n, 0, "no link was created");
      // The victim can still sign in locally; the attacker gained nothing.
      assert.equal((await env.client().login("caseworker@test.invalid")).status, 200);
    } finally {
      await env.close();
      await mock.stop();
    }
  });

  test("FIXED-IN-v22 (D7): an OIDC token OMITTING email_verified cannot link or provision", async () => {
    // The mock omits email_verified unless emailVerified is set explicitly:
    // no behaviour flag means the claim is absent from the token.
    const mock = await MockOidc.start({ email: "caseworker@test.invalid", subject: "attacker-sub-omitted" });
    const env = await oidcEnv(mock);
    try {
      const cb = await oidcCallback(env, mock);
      assert.equal(cb.status, 400, cb.text);
      assert.equal(cb.body.error.code, "OIDC_EMAIL_UNVERIFIED");
      assert.ok(!cb.headers.get("set-cookie"), "no session was issued");
      assert.equal(testDb(env.app.context).get<{ n: number }>("SELECT COUNT(*) AS n FROM oidc_accounts WHERE subject = 'attacker-sub-omitted'")?.n, 0, "no link was created");
    } finally {
      await env.close();
      await mock.stop();
    }
  });

  test("OIDC: a verified email still links/JIT-provisions; roles/MFA claims in the token grant nothing", async () => {
    const mock = await MockOidc.start({ email: "oidc-roles@test.invalid", emailVerified: true, subject: "oidc-sub-roles", extraClaims: { roles: ["admin"], amr: ["mfa"], groups: ["admins"] } });
    const env = await oidcEnv(mock);
    try {
      const cb = await oidcCallback(env, mock);
      assert.equal(cb.status, 200, cb.text);
      assert.deepEqual(cb.body.user.roles, [], "IdP role claims are ignored; JIT grants no roles");
      assert.equal(cb.body.user.authSource, "oidc");
    } finally {
      await env.close();
      await mock.stop();
    }
  });

  test("OIDC: tokens from the wrong issuer or for the wrong audience are rejected", async () => {
    const wrongIss = await MockOidc.start({ tokenIss: "https://evil-issuer.example.invalid" });
    const env1 = await oidcEnv(wrongIss);
    try {
      const cb = await oidcCallback(env1, wrongIss);
      assert.equal(cb.status, 401, cb.text);
      assert.equal(cb.body.error.code, "OIDC_TOKEN_INVALID");
    } finally {
      await env1.close();
      await wrongIss.stop();
    }
    const wrongAud = await MockOidc.start({ tokenAud: "some-other-client" });
    const env2 = await oidcEnv(wrongAud);
    try {
      const cb = await oidcCallback(env2, wrongAud);
      assert.equal(cb.status, 401, cb.text);
      assert.equal(cb.body.error.code, "OIDC_TOKEN_INVALID");
    } finally {
      await env2.close();
      await wrongAud.stop();
    }
  });

  test("OIDC: callback without code/state is refused", async () => {
    const mock = await MockOidc.start();
    const env = await oidcEnv(mock);
    try {
      assert.equal((await env.client().get("/api/auth/oidc/callback")).status, 400);
      assert.equal((await env.client().get("/api/auth/oidc/callback?code=mock-code")).status, 400);
    } finally {
      await env.close();
      await mock.stop();
    }
  });
});
