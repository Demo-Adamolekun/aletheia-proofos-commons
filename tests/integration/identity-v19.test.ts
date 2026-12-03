// Identity / release-gate integration tests (v19: V18-ID-001..004, V18-ID-006 model
// coverage lives in scripts/model-check-identity.mjs and the 10k invariant run).
//
// OIDC is tested against a LOCAL mock issuer in this file (discovery + JWKS +
// token endpoint, tokens signed with a test RSA key). No real Keycloak server,
// no real hardware authenticator, and no independent penetration test are used
// anywhere in this suite.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign as cryptoSign } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { PASSWORD, preparedNotice, startTestEnv, type Client, type TestEnv, testDb } from "../helpers/harness.js";

// The step-up test below executes a protected action, so it runs in Postgres
// mode: the release gate is PG-only and returns 503 without it. The rest of
// this file does not execute and stays in SQLite mode.
const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function pgGuard(t: { skip: (message: string) => void }): void {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
  }
}
import { totpCode } from "../../src/server/auth/totp.js";
import { encodeCbor } from "../../src/server/auth/webauthn.js";
import { defaultPolicyDefinition } from "../../core/policy.js";

// ---------------------------------------------------------------------------------------------
// Mock OIDC issuer
// ---------------------------------------------------------------------------------------------

function b64url(data: string | Buffer): string {
  return Buffer.from(data).toString("base64url");
}

class MockOidc {
  readonly issuer: string;
  readonly url: string;
  private readonly server: ReturnType<typeof createHttpServer>;
  private readonly privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"];
  private readonly publicJwk: Record<string, unknown>;
  /** What the token endpoint puts in the next ID token. Set by the test. */
  private readonly behavior: { nonce: string; tamper: boolean; subject: string; email: string; issuer: string; url: string };
  get nonce(): string {
    return this.behavior.nonce;
  }
  set nonce(v: string) {
    this.behavior.nonce = v;
  }
  get tamper(): boolean {
    return this.behavior.tamper;
  }
  set tamper(v: boolean) {
    this.behavior.tamper = v;
  }
  get subject(): string {
    return this.behavior.subject;
  }
  set subject(v: string) {
    this.behavior.subject = v;
  }
  get email(): string {
    return this.behavior.email;
  }
  set email(v: string) {
    this.behavior.email = v;
  }

  private constructor(
    server: ReturnType<typeof createHttpServer>,
    url: string,
    privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
    publicJwk: Record<string, unknown>,
    behavior: { nonce: string; tamper: boolean; subject: string; email: string; issuer: string; url: string },
  ) {
    this.server = server;
    this.url = url;
    this.issuer = url;
    this.privateKey = privateKey;
    this.publicJwk = publicJwk;
    this.behavior = behavior;
  }

  static async start(): Promise<MockOidc> {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const publicJwk = publicKey.export({ format: "jwk" }) as unknown as Record<string, unknown>;
    // Shared mutable behaviour, read by the handler and written by the test.
    const behavior = { nonce: "unset-nonce", tamper: false, subject: "oidc-sub-1", email: "oidc-user@test.invalid", issuer: "", url: "" };
    const server = createHttpServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === "/.well-known/openid-configuration") {
        send(200, {
          issuer: behavior.issuer,
          authorization_endpoint: `${behavior.url}/authorize`,
          token_endpoint: `${behavior.url}/token`,
          jwks_uri: `${behavior.url}/jwks`,
          userinfo_endpoint: `${behavior.url}/userinfo`,
        });
      } else if (url.pathname === "/jwks") {
        send(200, { keys: [{ ...publicJwk, kid: "mock-key-1", use: "sig", alg: "RS256" }] });
      } else if (url.pathname === "/token" && req.method === "POST") {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          const params = new URLSearchParams(body);
          if (params.get("code") !== "mock-code") return send(400, { error: "invalid_grant" });
          const now = Math.floor(Date.now() / 1000);
          const header = b64url(JSON.stringify({ alg: "RS256", kid: "mock-key-1", typ: "JWT" }));
          const payload = b64url(
            JSON.stringify({
              iss: behavior.issuer,
              sub: behavior.subject,
              aud: "aletheia-test-client",
              exp: now + 300,
              iat: now,
              nonce: behavior.nonce,
              email: behavior.email,
              // v22 (D7): the mock issues a VERIFIED email. A token omitting
              // email_verified must be rejected by findOrCreateOidcUserAsync;
              // see the adversarial suite for the omission case.
              email_verified: true,
              name: "Olivia OIDC",
            }),
          );
          let token = `${header}.${payload}.${b64url(cryptoSign("sha256", Buffer.from(`${header}.${payload}`, "utf8"), privateKey))}`;
          if (behavior.tamper) {
            token = `${header}.${b64url(JSON.stringify({ iss: behavior.issuer, sub: "attacker", aud: "aletheia-test-client", exp: now + 300, iat: now, nonce: behavior.nonce }))}.${token.split(".")[2] as string}`;
          }
          send(200, { id_token: token, access_token: "mock-access", token_type: "Bearer", expires_in: 300 });
        });
      } else {
        send(404, { error: "not_found" });
      }
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
    const port = (server.address() as AddressInfo).port;
    behavior.issuer = `http://127.0.0.1:${port}`;
    behavior.url = behavior.issuer;
    const mock = new MockOidc(server, behavior.issuer, privateKey, publicJwk, behavior);
    return mock;
  }

  async stop(): Promise<void> {
    await new Promise<void>((ok) => this.server.close(() => ok()));
  }
}

/** Log in with a raw response (OIDC / TOTP logins), capturing cookie + CSRF. */
async function captureSession(env: TestEnv, res: { status: number; body: any; headers: Headers }): Promise<Client> {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const c = env.client();
  (c as unknown as { cookie: string | null }).cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? null;
  (c as unknown as { csrf: string | null }).csrf = res.body.csrfToken;
  return c;
}

async function oidcLogin(env: TestEnv, mock: MockOidc): Promise<{ client: Client; user: any }> {
  const start = await env.client().get("/api/auth/oidc/start");
  assert.equal(start.status, 200, start.text);
  const state = String(start.body.state);
  const nonce = (await env.app.context.store.get<{ nonce: string }>("SELECT nonce FROM oidc_states WHERE state = ?", state))?.nonce;
  assert.ok(nonce, "server stored the login nonce");
  mock.nonce = nonce;
  const cb = await env.client().get(`/api/auth/oidc/callback?code=mock-code&state=${encodeURIComponent(state)}`);
  const client = await captureSession(env, cb);
  return { client, user: cb.body.user };
}

/** Drive a pending change to approval by the second admin. Returns the decision. */
async function approvePending(env: TestEnv, pendingChangeId: string) {
  const admin2 = await env.as("admin2");
  const res = await admin2.post(`/api/admin/pending-changes/${pendingChangeId}/approve`, { reason: "Second-admin approval (test)." });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.pendingChange.status, "applied");
  return res.body.pendingChange;
}

// ---------------------------------------------------------------------------------------------
// OIDC
// ---------------------------------------------------------------------------------------------

describe("OIDC (local mock issuer; no real Keycloak)", () => {
  test("OIDC login provisions a role-less account; a second admin grants a role; the user can then work", async () => {
    const mock = await MockOidc.start();
    const env = await startTestEnv({
      configOverrides: { oidcIssuer: mock.issuer, oidcClientId: "aletheia-test-client", oidcClientSecret: null, oidcRedirectUri: "http://127.0.0.1/callback" },
    });
    try {
      const { client, user } = await oidcLogin(env, mock);
      assert.ok((await client.get("/api/meta")).body.authMethods.includes("oidc"), "meta advertises OIDC when configured");
      assert.equal(user.email, "oidc-user@test.invalid");
      assert.equal(user.authSource, "oidc");
      assert.deepEqual(user.roles, [], "JIT provisioning grants no roles");
      // No roles means no permissions: matters are refused.
      assert.equal((await client.get("/api/matters")).status, 403);
      // A second admin grants the caseworker role through the two-person flow.
      const admin = await env.as("admin");
      const req = await admin.patch(`/api/admin/users/${user.id}`, { roles: ["caseworker"] });
      assert.equal(req.status, 202, req.text);
      await approvePending(env, req.body.pendingChange.id);
      // Same subject signs in again: same local account, now with a role.
      const again = await oidcLogin(env, mock);
      assert.equal(again.user.id, user.id, "same subject links to the same account");
      assert.deepEqual(again.user.roles, ["caseworker"]);
      assert.equal((await again.client.get("/api/matters")).status, 200);
    } finally {
      await env.close();
      await mock.stop();
    }
  });

  test("OIDC login rejects a wrong nonce and a tampered token; OIDC-only users cannot use password login", async () => {
    const mock = await MockOidc.start();
    const env = await startTestEnv({
      configOverrides: { oidcIssuer: mock.issuer, oidcClientId: "aletheia-test-client", oidcClientSecret: null, oidcRedirectUri: "http://127.0.0.1/callback" },
    });
    try {
      // Wrong nonce: the mock signs a token whose nonce differs from the stored one.
      const start = await env.client().get("/api/auth/oidc/start");
      const state = String(start.body.state);
      mock.nonce = "not-the-stored-nonce";
      const badNonce = await env.client().get(`/api/auth/oidc/callback?code=mock-code&state=${encodeURIComponent(state)}`);
      assert.equal(badNonce.status, 401);
      assert.equal(badNonce.body.error.code, "OIDC_TOKEN_INVALID");
      // Tampered payload: the mock swaps the payload after signing.
      mock.tamper = true;
      const start2 = await env.client().get("/api/auth/oidc/start");
      const state2 = String(start2.body.state);
      mock.nonce = testDb(env.app.context).get<{ nonce: string }>("SELECT nonce FROM oidc_states WHERE state = ?", state2)?.nonce as string;
      const tampered = await env.client().get(`/api/auth/oidc/callback?code=mock-code&state=${encodeURIComponent(state2)}`);
      assert.equal(tampered.status, 401);
      assert.equal(tampered.body.error.code, "OIDC_TOKEN_INVALID");
      // A good login, then password login must fail for the OIDC-only account.
      mock.tamper = false;
      const good = await oidcLogin(env, mock);
      assert.equal(good.user.authSource, "oidc");
      assert.equal((await env.client().login("oidc-user@test.invalid", PASSWORD)).status, 401);
      // Reused state is refused.
      const start3 = await env.client().get("/api/auth/oidc/start");
      const state3 = String(start3.body.state);
      mock.nonce = testDb(env.app.context).get<{ nonce: string }>("SELECT nonce FROM oidc_states WHERE state = ?", state3)?.nonce as string;
      assert.equal((await env.client().get(`/api/auth/oidc/callback?code=mock-code&state=${encodeURIComponent(state3)}`)).status, 200);
      assert.equal((await env.client().get(`/api/auth/oidc/callback?code=mock-code&state=${encodeURIComponent(state3)}`)).status, 400);
    } finally {
      await env.close();
      await mock.stop();
    }
  });

  test("OIDC is unavailable when unconfigured", async () => {
    const env = await startTestEnv();
    try {
      assert.equal((await env.client().get("/api/auth/oidc/start")).status, 503);
      const meta = await (await env.as("admin")).get("/api/meta");
      assert.equal(meta.body.oidcConfigured, false);
      assert.ok(!meta.body.authMethods.includes("oidc"));
      assert.ok(meta.body.authMethods.includes("local"));
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// TOTP
// ---------------------------------------------------------------------------------------------

describe("TOTP MFA", () => {
  test("enrolment, login gating, wrong codes, step-up by code, and disable", async () => {
    const env = await startTestEnv();
    try {
      const c = await env.as("reviewer3");
      assert.deepEqual((await c.get("/api/auth/totp/status")).body, { enrolled: false, enabled: false });
      const setup = await c.post("/api/auth/totp/setup", {});
      assert.equal(setup.status, 200, setup.text);
      const secret = String(setup.body.secret);
      assert.ok(setup.body.otpauthUrl.startsWith("otpauth://totp/"));
      // Login with password alone now fails: TOTP is enrolled but not yet enabled,
      // so password-only login still works until verification. Verify first.
      const code = totpCode(secret, env.clock.now().getTime());
      assert.equal((await c.post("/api/auth/totp/verify", { code: "000000" })).status, 401);
      assert.equal((await c.post("/api/auth/totp/verify", { code })).status, 200);
      assert.deepEqual((await c.get("/api/auth/totp/status")).body, { enrolled: true, enabled: true });
      // Password alone is refused once TOTP is enabled.
      const noCode = await env.client().login("reviewer3@test.invalid", PASSWORD);
      assert.equal(noCode.status, 401);
      assert.equal(noCode.body.error.code, "MFA_REQUIRED");
      const wrongCode = await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: "000000" });
      assert.equal(wrongCode.status, 401);
      // Password + current code signs in.
      const loginRes = await env.client().request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: totpCode(secret, env.clock.now().getTime()) });
      const session = await captureSession(env, loginRes);
      assert.equal((await session.get("/api/matters")).status, 200);
      // Step-up by TOTP code alone after the session goes stale (v22, D5:
      // disable now requires step-up; the code itself is the step-up).
      env.clock.advanceSeconds(6 * 60);
      assert.equal((await session.post("/api/auth/totp/disable", { code: totpCode(secret, env.clock.now().getTime()) })).status, 403, "stale session cannot disable without step-up");
      // F10: step-up requires password AND code (never less than sign-in).
      assert.equal((await session.post("/api/auth/step-up", { totpCode: totpCode(secret, env.clock.now().getTime()) })).status, 400, "code alone is not enough");
      assert.equal((await session.post("/api/auth/step-up", { password: PASSWORD })).status, 400, "password alone is not enough with TOTP enrolled");
      assert.equal((await session.post("/api/auth/step-up", { password: PASSWORD, totpCode: totpCode(secret, env.clock.now().getTime()) })).status, 200);
      // The step-up consumed this TOTP step; disable with the next step's code.
      env.clock.advanceSeconds(31);
      assert.equal((await session.post("/api/auth/totp/disable", { code: totpCode(secret, env.clock.now().getTime()) })).status, 200, "disable works after step-up");
      assert.deepEqual((await session.get("/api/auth/totp/status")).body, { enrolled: false, enabled: false });
      assert.equal((await env.client().login("reviewer3@test.invalid", PASSWORD)).status, 200, "password-only login works again after disable");
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// WebAuthn (software P-256 key; fmt 'none')
// ---------------------------------------------------------------------------------------------

const ORIGIN = "https://test.invalid";

function webauthnKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  return { publicKey, privateKey, x: Buffer.from(jwk.x as string, "base64url"), y: Buffer.from(jwk.y as string, "base64url") };
}

function buildAttestation(keypair: ReturnType<typeof webauthnKeypair>, challenge: string, credentialId: Buffer, signCount = 0) {
  const rpIdHash = createHash("sha256").update("localhost").digest();
  const cose = encodeCbor(new Map<unknown, unknown>([[1, 2], [3, -7], [-1, 1], [-2, keypair.x], [-3, keypair.y]]));
  const authData = Buffer.concat([rpIdHash, Buffer.from([0x41]), Buffer.from([0, 0, 0, signCount]), Buffer.alloc(16), Buffer.from([0, credentialId.length]), credentialId, cose]);
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge, origin: ORIGIN }), "utf8");
  const attestationObject = encodeCbor(new Map<unknown, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
  return { attestationObject: attestationObject.toString("base64url"), clientDataJSON: clientDataJSON.toString("base64url"), authData };
}

describe("WebAuthn (software key, fmt 'none'; no hardware used)", () => {
  test("register then sign in; replayed and forged assertions are rejected", async () => {
    const env = await startTestEnv({ configOverrides: { webauthnOrigin: ORIGIN } });
    try {
      const c = await env.as("caseworker");
      const begin = await c.post("/api/auth/webauthn/register/begin", {});
      assert.equal(begin.status, 200, begin.text);
      const keypair = webauthnKeypair();
      const credentialId = randomBytes(16);
      const att = buildAttestation(keypair, String(begin.body.challenge), credentialId);
      const finish = await c.post("/api/auth/webauthn/register/finish", { attestationObject: att.attestationObject, clientDataJSON: att.clientDataJSON });
      assert.equal(finish.status, 201, finish.text);
      assert.equal(finish.body.credentialId, credentialId.toString("base64url"));
      assert.equal((await c.get("/api/auth/webauthn/credentials")).body.credentials.length, 1);
      // Unsupported attestation format is refused.
      const begin2 = await c.post("/api/auth/webauthn/register/begin", {});
      const badFmt = encodeCbor(new Map<unknown, unknown>([["fmt", "fido-u2f"], ["attStmt", new Map()], ["authData", att.authData]]));
      const badClient = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: String(begin2.body.challenge), origin: ORIGIN }), "utf8");
      assert.equal((await c.post("/api/auth/webauthn/register/finish", { attestationObject: badFmt.toString("base64url"), clientDataJSON: badClient.toString("base64url") })).status, 400);

      // Authenticate.
      const authBegin = await env.client().post("/api/auth/webauthn/auth/begin", { email: "caseworker@test.invalid" });
      assert.equal(authBegin.status, 200, authBegin.text);
      const challenge = String(authBegin.body.challenge);
      const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: ORIGIN }), "utf8");
      const rpIdHash = createHash("sha256").update("localhost").digest();
      const authData = Buffer.concat([rpIdHash, Buffer.from([0x01]), Buffer.from([0, 0, 0, 1])]);
      const signature = cryptoSign("sha256", Buffer.concat([authData, createHash("sha256").update(clientDataJSON).digest()]), { key: keypair.privateKey, dsaEncoding: "ieee-p1363" });
      const assertion = {
        credentialId: credentialId.toString("base64url"),
        authenticatorData: authData.toString("base64url"),
        clientDataJSON: clientDataJSON.toString("base64url"),
        signature: signature.toString("base64url"),
      };
      const logged = await env.client().post("/api/auth/webauthn/auth/finish", assertion);
      const session = await captureSession(env, logged);
      assert.equal((await session.get("/api/auth/session")).body.user.email, "caseworker@test.invalid");
      // Replay: the challenge was consumed.
      assert.equal((await env.client().post("/api/auth/webauthn/auth/finish", assertion)).status, 400);
      // Forged signature (different key) with a fresh challenge.
      const authBegin2 = await env.client().post("/api/auth/webauthn/auth/begin", { email: "caseworker@test.invalid" });
      const challenge2 = String(authBegin2.body.challenge);
      const clientData2 = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: challenge2, origin: ORIGIN }), "utf8");
      const other = webauthnKeypair();
      const forged = cryptoSign("sha256", Buffer.concat([authData, createHash("sha256").update(clientData2).digest()]), { key: other.privateKey, dsaEncoding: "ieee-p1363" });
      assert.equal(
        (await env.client().post("/api/auth/webauthn/auth/finish", { ...assertion, clientDataJSON: clientData2.toString("base64url"), signature: forged.toString("base64url") })).status,
        401,
      );
      // Unknown email at begin.
      assert.equal((await env.client().post("/api/auth/webauthn/auth/begin", { email: "nobody@test.invalid" })).status, 401);
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Step-up
// ---------------------------------------------------------------------------------------------

describe("step-up authentication (<5 min)", () => {
  test("a stale session cannot release; stepping up with the password restores it", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env);
      env.clock.advanceSeconds(6 * 60);
      const stale = await cw.execute(actionId);
      assert.equal(stale.status, 403, stale.text);
      assert.equal(stale.body.error.code, "STEP_UP_REQUIRED");
      assert.equal((await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM gate_evaluations"))?.n, 0, "no gate evaluation ran for a stale request");
      assert.equal((await cw.post("/api/auth/step-up", { password: "wrong-password-123" })).status, 403);
      const up = await cw.post("/api/auth/step-up", { password: PASSWORD });
      assert.equal(up.status, 200, up.text);
      assert.ok(up.body.freshUntil);
      const res = await cw.execute(actionId);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.decision, "PERMIT");
    } finally {
      await env.close();
    }
  });

  test("a stale session cannot file an admin change; step-up is required first", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      env.clock.advanceSeconds(6 * 60);
      const req = await admin.post("/api/admin/users", { email: "late@test.invalid", displayName: "Late", roles: ["reviewer"] });
      assert.equal(req.status, 403);
      assert.equal(req.body.error.code, "STEP_UP_REQUIRED");
      assert.equal((await admin.post("/api/auth/step-up", { password: PASSWORD })).status, 200);
      const req2 = await admin.post("/api/admin/users", { email: "late@test.invalid", displayName: "Late", roles: ["reviewer"] });
      assert.equal(req2.status, 202, req2.text);
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Two-person approval
// ---------------------------------------------------------------------------------------------

describe("two-person administrative approval", () => {
  test("account creation needs a second admin: requester cannot self-approve; approval applies it", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const req = await admin.post("/api/admin/users", { email: "newbie@test.invalid", displayName: "New Person", roles: ["reviewer"] });
      assert.equal(req.status, 202, req.text);
      const pendingId = String(req.body.pendingChange.id);
      assert.equal(req.body.pendingChange.status, "pending");
      // Not yet in effect: the user does not exist and cannot sign in.
      assert.ok(!(await admin.get("/api/admin/users")).body.users.some((u: any) => u.email === "newbie@test.invalid"));
      assert.equal((await env.client().login("newbie@test.invalid", PASSWORD)).status, 401);
      // The requester cannot approve their own change.
      const self = await admin.post(`/api/admin/pending-changes/${pendingId}/approve`, {});
      assert.equal(self.status, 403, self.text);
      assert.equal(self.body.error.code, "SELF_APPROVAL_NOT_PERMITTED");
      // A second, distinct administrator approves: the user is created now.
      const applied = await approvePending(env, pendingId);
      assert.equal(applied.status, "applied");
      const users = (await admin.get("/api/admin/users")).body.users as any[];
      const created = users.find((u) => u.email === "newbie@test.invalid");
      assert.ok(created, "user exists after second-admin approval");
      assert.deepEqual(created.roles, ["reviewer"]);
      // F11: no admin-chosen password exists. The decider's response carries
      // a single-use enrolment token; the person sets their OWN password.
      assert.ok(applied.enrolment?.token, "apply returns a single-use enrolment token to the decider");
      assert.equal((await env.client().login("newbie@test.invalid", PASSWORD)).status, 401, "no admin-chosen password can sign in");
      const enrol = await env.client().post("/api/auth/enrol", { token: applied.enrolment.token, newPassword: "Newbie-chosen-passphrase-9" });
      assert.equal(enrol.status, 200, enrol.text);
      const login = await env.client().login("newbie@test.invalid", "Newbie-chosen-passphrase-9");
      assert.equal(login.status, 200);
      assert.equal(login.body.user.passwordChangeRequired, false);
      // An approved change cannot be decided again.
      const admin2 = await env.as("admin2");
      assert.equal((await admin2.post(`/api/admin/pending-changes/${pendingId}/approve`, {})).status, 409);
    } finally {
      await env.close();
    }
  });

  test("rejection leaves the account unchanged; expiry blocks late approval; tampering blocks apply", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      // Reject path: disable reviewer2, rejected by admin2.
      const req = await admin.patch(`/api/admin/users/${env.users.reviewer2.id}`, { status: "disabled" });
      assert.equal(req.status, 202, req.text);
      const admin2 = await env.as("admin2");
      const rejected = await admin2.post(`/api/admin/pending-changes/${req.body.pendingChange.id}/reject`, { reason: "Not justified." });
      assert.equal(rejected.status, 200);
      assert.equal(rejected.body.pendingChange.status, "rejected");
      assert.equal((await env.client().login("reviewer2@test.invalid", PASSWORD)).status, 200, "rejected disable never took effect");
      // Expiry path.
      const req2 = await admin.post("/api/admin/users", { email: "expired@test.invalid", displayName: "Expired", roles: ["reviewer"] });
      assert.equal(req2.status, 202);
      env.clock.advanceSeconds(7 * 24 * 3600 + 1);
      const late = await (await env.as("admin2")).post(`/api/admin/pending-changes/${req2.body.pendingChange.id}/approve`, {});
      assert.equal(late.status, 409);
      assert.equal(late.body.error.code, "PENDING_CHANGE_EXPIRED");
      // Tamper path: rewrite the payload in the database, then approve.
      const req3 = await (await env.as("admin")).post("/api/admin/users", { email: "tampered@test.invalid", displayName: "Tampered", roles: ["reviewer"] });
      assert.equal(req3.status, 202);
      testDb(env.app.context).run("UPDATE pending_changes SET payload_json = '{\"email\":\"attacker@test.invalid\"}' WHERE id = ?", req3.body.pendingChange.id);
      const tampered = await (await env.as("admin2")).post(`/api/admin/pending-changes/${req3.body.pendingChange.id}/approve`, {});
      assert.equal(tampered.status, 500);
      assert.equal(tampered.body.error.code, "PENDING_CHANGE_TAMPERED");
      assert.ok(!(await (await env.as("admin")).get("/api/admin/users")).body.users.some((u: any) => u.email === "attacker@test.invalid"));
    } finally {
      await env.close();
    }
  });

  test("policy creation/activation and key rotation need a second admin", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const def = { ...defaultPolicyDefinition(), name: "Standard release policy v2" };
      const create = await admin.post("/api/admin/policies/release-policy/versions", { definition: def });
      assert.equal(create.status, 202, create.text);
      const versions = (await admin.get("/api/policies")).body.versions as any[];
      assert.ok(!versions.some((v) => v.version === 2), "version 2 does not exist before approval");
      await approvePending(env, create.body.pendingChange.id);
      assert.ok((await admin.get("/api/policies")).body.versions.some((v: any) => v.version === 2));
      const activate = await admin.post("/api/admin/policies/release-policy/versions/2/activate", {});
      assert.equal(activate.status, 202, activate.text);
      assert.equal((await admin.get("/api/policies")).body.active.version, 1, "still version 1 before approval");
      await approvePending(env, activate.body.pendingChange.id);
      assert.equal((await admin.get("/api/policies")).body.active.version, 2);
      // Key rotation.
      const before = (await admin.get("/api/admin/keys")).body.activeKeyId as string;
      const rotate = await admin.post("/api/admin/keys/rotate", {});
      assert.equal(rotate.status, 202, rotate.text);
      assert.equal((await admin.get("/api/admin/keys")).body.activeKeyId, before, "key unchanged before approval");
      await approvePending(env, rotate.body.pendingChange.id);
      const after = (await admin.get("/api/admin/keys")).body.activeKeyId as string;
      assert.notEqual(after, before, "rotation applied after second-admin approval");
      // Key revocation request for an unknown key is refused at request time.
      assert.equal((await admin.post("/api/admin/keys/ed25519%3A00000000000000000000000000000000/revoke", { reason: "test" })).status, 404);
    } finally {
      await env.close();
    }
  });

  test("password reset needs a second admin and issues an enrolment link (F11)", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const req = await admin.post(`/api/admin/users/${env.users.reviewer2.id}/password`, {});
      assert.equal(req.status, 202, req.text);
      assert.equal((await env.client().login(env.users.reviewer2.email, PASSWORD)).status, 200, "old password still works before approval");
      const applied = await approvePending(env, req.body.pendingChange.id);
      assert.ok(applied.enrolment?.token, "approval must issue a single-use enrolment token");
      // No administrator-chosen credential exists: the person enrols with
      // their own choice, and only then does the old password stop working.
      const enrol = await env.client().request("POST", "/api/auth/enrol", { token: applied.enrolment.token, newPassword: "self-chosen-password-1" });
      assert.equal(enrol.status, 200, enrol.text);
      assert.equal((await env.client().login(env.users.reviewer2.email, PASSWORD)).status, 401, "old password stops working after enrolment");
      const holder = env.client();
      const login = await holder.login(env.users.reviewer2.email, "self-chosen-password-1");
      assert.equal(login.status, 200);
      assert.equal(login.body.user.passwordChangeRequired, false, "a self-chosen password needs no forced change");
      assert.equal((await holder.get("/api/matters")).status, 200);
      // The link is single-use.
      assert.equal((await env.client().request("POST", "/api/auth/enrol", { token: applied.enrolment.token, newPassword: "another-password-123" })).status, 400);
    } finally {
      await env.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Per-matter ethical walls / ACLs
// ---------------------------------------------------------------------------------------------

describe("per-matter ethical walls", () => {
  test("a walled matter is invisible to unlisted users (404), visible to listed users, creator and admins", async () => {
    const env = await startTestEnv();
    try {
      const cw = await env.as("caseworker");
      const matter = await cw.post("/api/matters", { title: "SYNTHETIC walled matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true });
      assert.equal(matter.status, 201, matter.text);
      const matterId = String(matter.body.matter.id);
      const admin = await env.as("admin");
      const wall = await admin.post(`/api/matters/${matterId}/acl`, { enabled: true, grantUserIds: [env.users.reviewer1.id] });
      assert.equal(wall.status, 200, wall.text);
      assert.equal(wall.body.matter.ethicalWall, true);
      const r2 = await env.as("reviewer2");
      assert.equal((await r2.get(`/api/matters/${matterId}`)).status, 404, "unlisted user gets 404, not 403");
      const cw2 = await env.as("caseworker2");
      assert.equal((await cw2.post(`/api/matters/${matterId}/actions`, { type: "send_client_notice", title: "t", recipient: { kind: "client", name: "X", address: "x@example.invalid" }, content: "Hi.", recommendationId: null })).status, 404, "unlisted caseworker cannot create actions on a walled matter");
      assert.ok(!(await r2.get("/api/matters")).body.matters.some((m: any) => m.id === matterId), "walled matter hidden from list");
      const r1 = await env.as("reviewer1");
      assert.equal((await r1.get(`/api/matters/${matterId}`)).status, 200);
      assert.equal((await cw.get(`/api/matters/${matterId}`)).status, 200, "creator keeps access");
      assert.equal((await admin.get(`/api/matters/${matterId}`)).status, 200, "admin keeps access");
      // Grant then revoke reviewer2.
      assert.equal((await admin.post(`/api/matters/${matterId}/acl/grant`, { userId: env.users.reviewer2.id })).status, 200);
      assert.equal((await r2.get(`/api/matters/${matterId}`)).status, 200);
      assert.equal((await admin.post(`/api/matters/${matterId}/acl/revoke`, { userId: env.users.reviewer2.id })).status, 200);
      assert.equal((await (await env.as("reviewer2")).get(`/api/matters/${matterId}`)).status, 404);
      // Wall off again: everyone with matters.read can see it.
      assert.equal((await admin.post(`/api/matters/${matterId}/acl`, { enabled: false })).status, 200);
      assert.equal((await (await env.as("reviewer2")).get(`/api/matters/${matterId}`)).status, 200);
    } finally {
      await env.close();
    }
  });

  test("without a wall, the v18 behaviour is unchanged", async () => {
    const env = await startTestEnv();
    try {
      const { matterId } = await preparedNotice(env);
      assert.equal((await (await env.as("reviewer2")).get(`/api/matters/${matterId}`)).status, 200);
      assert.equal((await (await env.as("auditor")).get(`/api/matters/${matterId}`)).status, 200);
    } finally {
      await env.close();
    }
  });
});
