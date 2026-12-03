// SPDX-License-Identifier: MPL-2.0
// v23 Phase 5 attack tests (F10, F11, F12) — written attack-first: each test
// states the pre-fix behaviour it kills.
//
//   F10 — step-up weaker than sign-in: password-only step-up with TOTP
//         enrolled MUST fail; failed step-ups MUST hit the security log and
//         the account lockout; the distributed limiter's scopes MUST be
//         independent; the gate MUST honour an approver-MFA policy floor.
//   F11 — admins knowing others' credentials: a pending change carrying a
//         password/hash MUST be refused; legacy plaintext TOTP rows MUST be
//         migrated to envelope-only; production config MUST refuse a
//         disabled rate limiter and a missing TOTP KEK.
//   F12 — approvals as server signatures: attestation verification MUST go
//         beyond fmt "none" (packed self, packed x5c, fido-u2f per WebAuthn
//         L3 §8) and MUST refuse "tpm"; a reviewer WITH a passkey MUST NOT
//         be able to approve without an assertion over the decision digest;
//         and the DONE CRITERION — an approval with no assertion, in a
//         package whose signed system chain registers the reviewer's
//         credential, MUST fail BOTH offline verifiers, while the same
//         record WITH a valid assertion passes the assertion check in both.
//
// SOFTWARE KEYS ONLY: every key here is a software P-256 key generated in
// the test. No hardware authenticator exists in this environment; a
// real-hardware passkey pass is an OWNER human step and is NOT claimed.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign as cryptoSign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { PASSWORD, preparedNotice, startTestEnv, type TestEnv } from "../helpers/harness.js";
import { ManualClock } from "../../src/server/util.js";
import { totpCode } from "../../src/server/auth/totp.js";
import { encodeCbor } from "../../src/server/auth/webauthn.js";
import { createSessionAsync } from "../../src/server/auth/users.js";
import { requestPendingChangeAsync } from "../../src/server/domain/pending-changes.js";
import { loadTotpSecretAsync, migrateLegacyTotpSecretsAsync } from "../../src/server/auth/totp-store.js";
import { rateLimitBlockedAsync, rateLimitHitAsync, RATE_LIMITS } from "../../src/server/http/pg-rate-limit.js";
import { loadConfig, productionSecurityViolations } from "../../src/server/config.js";
import { decide, type GateSnapshot } from "../../core/gate-decision.js";
import { defaultPolicyDefinition } from "../../core/policy.js";
import { verifyPackage } from "../../core/verify-core.js";
import { decisionDigest } from "../../src/server/auth/approval-assertion.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) { if (existsSync(join(dir, "package.json"))) return dir; dir = dirname(dir); }
  throw new Error("repo root not found");
}
const ROOT = findRoot();
const ORIGIN = "https://test.invalid";
const RP_ID = "localhost";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function webauthnKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  return { publicKey, privateKey, jwk, x: Buffer.from(jwk.x as string, "base64url"), y: Buffer.from(jwk.y as string, "base64url") };
}

type Kp = ReturnType<typeof webauthnKeypair>;

function coseKey(kp: Kp): Buffer {
  return encodeCbor(new Map<unknown, unknown>([[1, 2], [3, -7], [-1, 1], [-2, kp.x], [-3, kp.y]]));
}

function registrationAuthData(kp: Kp, credentialId: Buffer, signCount = 0): Buffer {
  const rpIdHash = createHash("sha256").update(RP_ID).digest();
  return Buffer.concat([rpIdHash, Buffer.from([0x41]), Buffer.from([0, 0, 0, signCount]), Buffer.alloc(16), Buffer.from([0, credentialId.length]), credentialId, coseKey(kp)]);
}

async function enrolTotp(env: TestEnv, who: "reviewer3"): Promise<string> {
  const c = await env.as(who);
  const setup = await c.post("/api/auth/totp/setup", {});
  assert.equal(setup.status, 200, setup.text);
  const secret = String(setup.body.secret);
  assert.equal((await c.post("/api/auth/totp/verify", { code: totpCode(secret, env.clock.now().getTime()) })).status, 200);
  return secret;
}

/** A self-signed P-256 attestation certificate (openssl; test-only CA-less leaf). */
function makeAttestationCert(dir: string): { certDer: Buffer; privateKeyPem: string } {
  const keyPath = join(dir, "att-key.pem");
  const certPath = join(dir, "att-cert.pem");
  const cnfPath = join(dir, "openssl.cnf");
  writeFileSync(cnfPath, [
    "[ req ]", "distinguished_name = dn", "x509_extensions = v3", "prompt = no",
    "[ dn ]", "C = US", "O = Test Attestation Inc", "OU = Authenticator Attestation", "CN = Test Authenticator",
    "[ v3 ]", "basicConstraints = critical,CA:FALSE", "subjectKeyIdentifier = hash", "",
  ].join("\n"));
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes",
    "-keyout", keyPath, "-out", certPath, "-days", "365", "-config", cnfPath,
  ], { stdio: "pipe" });
  const der = execFileSync("openssl", ["x509", "-in", certPath, "-outform", "DER"]);
  return { certDer: der, privateKeyPem: readFileSync(keyPath, "utf8") };
}

// ---------------------------------------------------------------------------
// F10 — step-up is never weaker than sign-in; failures are logged and counted
// ---------------------------------------------------------------------------

describe("F10 step-up strength, logging, lockout, limiter scopes", () => {
  test("password alone is rejected when TOTP is enrolled; failures are security-logged and lock the account", async () => {
    const env = await startTestEnv();
    try {
      const secret = await enrolTotp(env, "reviewer3");
      const session = env.client();
      const login = await session.request("POST", "/api/auth/login", { email: "reviewer3@test.invalid", password: PASSWORD, totpCode: totpCode(secret, env.clock.now().getTime()) });
      assert.equal(login.status, 200, login.text);
      session.cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? null;
      session.csrf = login.body.csrfToken;

      // The F10 attack: password-only step-up (pre-fix this succeeded).
      const weak = await session.post("/api/auth/step-up", { password: PASSWORD });
      assert.equal(weak.status, 400, weak.text);
      assert.equal(weak.body.error.code, "STEP_UP_MFA_REQUIRED");
      // Code alone is also not enough (never less than sign-in).
      const codeOnly = await session.post("/api/auth/step-up", { totpCode: totpCode(secret, env.clock.now().getTime()) });
      assert.equal(codeOnly.status, 400, codeOnly.text);

      // Failed step-ups (a wrong factor) are written to the security log
      // (pre-fix: skipped entirely).
      for (let i = 0; i < 2; i += 1) {
        const bad = await session.post("/api/auth/step-up", { password: PASSWORD, totpCode: "000000" });
        assert.equal(bad.status, 401, bad.text);
        assert.equal(bad.body.error.code, "TOTP_INVALID");
      }
      const logged = await env.app.context.store.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM security_log WHERE kind = 'stepup.failed' AND user_id = ?",
        env.users.reviewer3.id,
      );
      assert.ok(Number(logged?.n ?? 0) >= 2, `expected >=2 stepup.failed rows, got ${logged?.n}`);

      // Failed step-ups count toward the account lockout (pre-fix: skipped).
      // loginMaxFailures is 5; 2 failures are recorded, 3 more must lock.
      for (let i = 0; i < 3; i += 1) {
        await session.post("/api/auth/step-up", { password: PASSWORD, totpCode: "000000" });
      }
      const locked = await session.post("/api/auth/step-up", { password: PASSWORD, totpCode: totpCode(secret, env.clock.now().getTime()) });
      assert.equal(locked.status, 429, locked.text);
      assert.equal(locked.body.error.code, "ACCOUNT_LOCKED");
      const lockLogged = await env.app.context.store.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM security_log WHERE kind IN ('stepup.lockout','stepup.locked') AND user_id = ?",
        env.users.reviewer3.id,
      );
      assert.ok(Number(lockLogged?.n ?? 0) >= 1, "lockout/locked step-up attempts are security-logged");
    } finally {
      await env.close();
    }
  });

  test("limiter scopes are independent: exhausting stepup:user does not block login scopes", async () => {
    const env = await startTestEnv();
    try {
      const app = env.app.context;
      const userId = env.users.reviewer1.id;
      for (let i = 0; i < RATE_LIMITS["stepup:user"]; i += 1) {
        const r = await rateLimitHitAsync(app, "stepup:user", userId);
        assert.equal(r.allowed, true, `hit ${i + 1} within limit`);
      }
      const over = await rateLimitHitAsync(app, "stepup:user", userId);
      assert.equal(over.allowed, false, "the next step-up hit is over the per-user limit");
      assert.equal(await rateLimitBlockedAsync(app, "stepup:user", userId), true);
      // Per-user throttling: the same user's step-up budget being gone must
      // not starve sign-ins (different scopes, different keys).
      assert.equal(await rateLimitBlockedAsync(app, "login:account", "reviewer1@test.invalid"), false);
      assert.equal(await rateLimitBlockedAsync(app, "login:ip", "203.0.113.9"), false);
      assert.equal(await rateLimitBlockedAsync(app, "stepup:user", env.users.reviewer2.id), false, "another user keeps their own budget");
    } finally {
      await env.close();
    }
  });

  test("gate floor: an approval without a second factor does not count when the policy requires MFA", () => {
    const T0 = "2026-11-20T15:00:00.000Z";
    const snapshot: GateSnapshot = {
      schema: "aletheia.gate-input/v1",
      phase: "execute",
      evaluatedAt: T0,
      requester: { userId: "usr_cw", active: true, roles: ["caseworker"] },
      matter: { id: "mat_1", status: "open" },
      action: { id: "act_1", type: "send_client_notice", status: "submitted", revision: 2, payloadHash: "a".repeat(64), payloadIntact: true, recipient: { kind: "client", name: "Client", address: "client@example.invalid" }, proposedBy: "usr_cw" },
      policy: { policyId: "release-policy", version: 1, definitionHash: "f".repeat(64), active: true, integrityVerified: true, activatedAt: "2026-11-01T00:00:00.000Z" },
      approvals: [{
        id: "apr_1", recordHash: "1".repeat(64), integrity: { recordHashValid: true, chainEventPresent: true },
        actionId: "act_1", actionRevision: 2, payloadHash: "a".repeat(64), policyId: "release-policy", policyVersion: 1,
        reviewerId: "usr_rv", reviewerActive: true, reviewerRoles: ["reviewer"], decision: "approve",
        createdAt: "2026-11-20T14:00:00.000Z", expiresAt: "2026-11-21T15:00:00.000Z", revoked: false,
      }],
      consents: [],
      redaction: {
        findings: [{ category: "phone", fingerprint: "phone#1" }],
        reviews: [{
          id: "rdr_1", recordHash: "2".repeat(64), integrity: { recordHashValid: true, chainEventPresent: true },
          actionId: "act_1", actionRevision: 2, payloadHash: "a".repeat(64), reviewerId: "usr_rv", reviewerActive: true,
          reviewerRoles: ["reviewer"], decision: "cleared", acknowledgedFingerprints: ["phone#1"], createdAt: "2026-11-20T14:00:00.000Z",
        }],
      },
      execution: { executionId: null, status: null },
    } as GateSnapshot;
    const def = structuredClone(defaultPolicyDefinition()) as ReturnType<typeof defaultPolicyDefinition>;
    (def.actionRules["send_client_notice"] as { approverMfaRequired?: boolean }).approverMfaRequired = true;

    const denied = decide(structuredClone(snapshot), def);
    assert.equal(denied.decision, "DENY");
    assert.ok(denied.reasons.includes("APPROVAL_MFA_REQUIRED"), JSON.stringify(denied.reasons));

    const withMfa = structuredClone(snapshot);
    (withMfa.approvals[0] as { authMethods?: string[] }).authMethods = ["password", "totp"];
    const permitted = decide(withMfa, def);
    assert.equal(permitted.decision, "PERMIT", JSON.stringify(permitted.reasons));
  });
});

// ---------------------------------------------------------------------------
// F11 — no admin-chosen credentials; TOTP envelope-only; production gates
// ---------------------------------------------------------------------------

describe("F11 enrolment-only credentials and envelope-only TOTP", () => {
  test("a pending change carrying a password or password hash is refused outright", async () => {
    const env = await startTestEnv();
    try {
      const { user: admin } = await createSessionAsync(env.app.context, env.users.admin.id, ["password"]);
      await assert.rejects(
        () => requestPendingChangeAsync(env.app.context, admin, { kind: "account", action: "account/create", payload: { email: "x@test.invalid", displayName: "X", roles: ["reviewer"], passwordHash: "scrypt$deadbeef" } }),
        (e: unknown) => (e as { code?: string }).code === "CREDENTIAL_IN_PENDING_CHANGE",
      );
      await assert.rejects(
        () => requestPendingChangeAsync(env.app.context, admin, { kind: "account", action: "account/password", targetUserId: env.users.reviewer1.id, payload: { userId: env.users.reviewer1.id, password: "admin-chosen" } }),
        (e: unknown) => (e as { code?: string }).code === "CREDENTIAL_IN_PENDING_CHANGE",
      );
    } finally {
      await env.close();
    }
  });

  test("legacy plaintext TOTP rows are migrated to envelope-only and still verify", async () => {
    const env = await startTestEnv();
    try {
      const app = env.app.context;
      const secret = "JBSWY3DPEHPK3PXP";
      await app.store.run(
        "INSERT INTO user_totp (user_id, secret, secret_envelope, enabled, created_at, verified_at) VALUES (?, ?, NULL, 1, ?, ?)",
        env.users.reviewer1.id, secret, env.clock.now().toISOString(), env.clock.now().toISOString(),
      );
      const migrated = await migrateLegacyTotpSecretsAsync(app);
      assert.equal(migrated, 1);
      const row = await app.store.get<{ secret: string; secret_envelope: string | null }>("SELECT secret, secret_envelope FROM user_totp WHERE user_id = ?", env.users.reviewer1.id);
      assert.equal(row?.secret, "", "plaintext column is cleared");
      assert.ok(row?.secret_envelope, "envelope column now carries the secret");
      const loaded = await loadTotpSecretAsync(app, env.users.reviewer1.id);
      assert.equal(loaded?.secret, secret, "the migrated secret still loads for verification");
      assert.equal(await migrateLegacyTotpSecretsAsync(app), 0, "migration is idempotent — no plaintext path remains");
    } finally {
      await env.close();
    }
  });

  test("production config refuses a disabled rate limiter and a missing TOTP KEK", () => {
    const base: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      ALETHEIA_POSTGRES_URL: "postgres://u:p@127.0.0.1:5432/db",
      KEY_SERVICE_URL: "http://127.0.0.1:9100",
      KEY_SERVICE_TOKEN: "t",
      KEY_SERVICE_KEY_ID: "ed25519:test",
      ALETHEIA_TSA_URLS: "https://timestamp.digicert.com,https://timestamp.sectigo.com",
      ALETHEIA_TSA_PINNED_ROOTS: "AA:BB,CC:DD",
      ALETHEIA_TOTP_KEK_BASE64: Buffer.alloc(32, 7).toString("base64"),
      // F13 (Phase 6): envelope content encryption is mandatory in production.
      ALETHEIA_CONTENT_ENCRYPTION: "envelope",
      ALETHEIA_CONTENT_KEK_BASE64: Buffer.alloc(32, 9).toString("base64"),
    };
    assert.deepEqual(productionSecurityViolations(loadConfig(base, { dataDir: "/tmp/aletheia-p5" }), base), []);
    // loadConfig itself refuses to start in production on either violation.
    const noKek: NodeJS.ProcessEnv = { ...base };
    delete noKek["ALETHEIA_TOTP_KEK_BASE64"];
    assert.throws(() => loadConfig(noKek, { dataDir: "/tmp/aletheia-p5" }), /TOTP key-encryption key/);
    const offEnv: NodeJS.ProcessEnv = { ...base, ALETHEIA_RATE_LIMIT: "off" };
    assert.throws(() => loadConfig(offEnv, { dataDir: "/tmp/aletheia-p5" }), /rate limiting is disabled/);
  });
});

// ---------------------------------------------------------------------------
// F12 — attestation beyond the skeleton (WebAuthn L3 §8), software keys only
// ---------------------------------------------------------------------------

describe("F12 attestation formats (software keys; no hardware)", () => {
  async function registerAttempt(env: TestEnv, fmt: string, attStmt: Map<unknown, unknown>, kp: Kp, credentialId: Buffer): Promise<{ status: number; text: string; body: any }> {
    const c = await env.as("caseworker");
    const begin = await c.post("/api/auth/webauthn/register/begin", {});
    assert.equal(begin.status, 200, begin.text);
    const authData = registrationAuthData(kp, credentialId);
    const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: String(begin.body.challenge), origin: ORIGIN }), "utf8");
    const attestationObject = encodeCbor(new Map<unknown, unknown>([["fmt", fmt], ["attStmt", attStmt], ["authData", authData]]));
    const res = await c.post("/api/auth/webauthn/register/finish", { attestationObject: attestationObject.toString("base64url"), clientDataJSON: clientDataJSON.toString("base64url") });
    return { status: res.status, text: res.text, body: res.body };
  }

  test("packed self-attestation (§8.2) registers and records its provenance", async () => {
    const env = await startTestEnv({ configOverrides: { webauthnOrigin: ORIGIN } });
    try {
      const kp = webauthnKeypair();
      const credentialId = randomBytes(16);
      // Rebuild exactly what the server will check: sig over authData||clientDataHash.
      const c = await env.as("caseworker");
      const begin = await c.post("/api/auth/webauthn/register/begin", {});
      const authData = registrationAuthData(kp, credentialId);
      const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: String(begin.body.challenge), origin: ORIGIN }), "utf8");
      const sig = cryptoSign("sha256", Buffer.concat([authData, createHash("sha256").update(clientDataJSON).digest()]), { key: kp.privateKey, dsaEncoding: "ieee-p1363" });
      const attestationObject = encodeCbor(new Map<unknown, unknown>([["fmt", "packed"], ["attStmt", new Map<unknown, unknown>([["alg", -7], ["sig", sig]])], ["authData", authData]]));
      const res = await c.post("/api/auth/webauthn/register/finish", { attestationObject: attestationObject.toString("base64url"), clientDataJSON: clientDataJSON.toString("base64url") });
      assert.equal(res.status, 201, res.text);
      const row = await env.app.context.store.get<{ attestation_fmt: string; attestation_type: string }>("SELECT attestation_fmt, attestation_type FROM webauthn_credentials WHERE credential_id = ?", credentialId.toString("base64url"));
      assert.deepEqual({ fmt: row?.attestation_fmt, type: row?.attestation_type }, { fmt: "packed", type: "self" });
      // Registration is a logged system-chain event (F12 anchoring).
      const ev = await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE scope = 'system' AND event_type = 'webauthn.credential_registered'");
      assert.ok(Number(ev?.n ?? 0) >= 1, "credential registration is on the signed system chain");
    } finally {
      await env.close();
    }
  });

  test("packed x5c (§8.2 + §8.2.1) and fido-u2f (§8.6) register; tpm is refused as unsupported", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aletheia-p5-att-"));
    // Real-time clock: the openssl attestation certificate's validity
    // window is anchored to the real date, unlike the harness's fixed one.
    const env = await startTestEnv({ configOverrides: { webauthnOrigin: ORIGIN }, clock: new ManualClock(new Date().toISOString()) });
    try {
      const { certDer, privateKeyPem } = makeAttestationCert(dir);
      // The certificate was minted just now — after the env's clock was
      // frozen at env start — so its notBefore is strictly later than the
      // frozen instant, and the server is right to refuse it as "not yet
      // valid". Move the env clock to the real present (the intent of the
      // real-time clock above) now that the certificate exists.
      env.clock.set(new Date());
      // packed x5c: sig by the certificate key over authData||clientDataHash.
      {
        const kp = webauthnKeypair();
        const credentialId = randomBytes(16);
        const c = await env.as("caseworker");
        const begin = await c.post("/api/auth/webauthn/register/begin", {});
        const authData = registrationAuthData(kp, credentialId);
        const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: String(begin.body.challenge), origin: ORIGIN }), "utf8");
        const sig = cryptoSign("sha256", Buffer.concat([authData, createHash("sha256").update(clientDataJSON).digest()]), { key: privateKeyPem, dsaEncoding: "ieee-p1363" });
        const attStmt = new Map<unknown, unknown>([["alg", -7], ["sig", sig], ["x5c", [certDer]]]);
        const attestationObject = encodeCbor(new Map<unknown, unknown>([["fmt", "packed"], ["attStmt", attStmt], ["authData", authData]]));
        const res = await c.post("/api/auth/webauthn/register/finish", { attestationObject: attestationObject.toString("base64url"), clientDataJSON: clientDataJSON.toString("base64url") });
        assert.equal(res.status, 201, res.text);
        const row = await env.app.context.store.get<{ attestation_type: string }>("SELECT attestation_type FROM webauthn_credentials WHERE credential_id = ?", credentialId.toString("base64url"));
        assert.equal(row?.attestation_type, "basic-or-attca");
      }
      // fido-u2f: DER sig over 0x00||rpIdHash||clientDataHash||credentialId||0x04||x||y.
      {
        const kp = webauthnKeypair();
        const credentialId = randomBytes(16);
        const c = await env.as("caseworker");
        const begin = await c.post("/api/auth/webauthn/register/begin", {});
        const authData = registrationAuthData(kp, credentialId);
        const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: String(begin.body.challenge), origin: ORIGIN }), "utf8");
        const clientDataHash = createHash("sha256").update(clientDataJSON).digest();
        const rpIdHash = createHash("sha256").update(RP_ID).digest();
        const verificationData = Buffer.concat([Buffer.from([0x00]), rpIdHash, clientDataHash, credentialId, Buffer.from([0x04]), kp.x, kp.y]);
        const sig = cryptoSign("sha256", verificationData, { key: privateKeyPem, dsaEncoding: "der" });
        const attStmt = new Map<unknown, unknown>([["sig", sig], ["x5c", [certDer]]]);
        const attestationObject = encodeCbor(new Map<unknown, unknown>([["fmt", "fido-u2f"], ["attStmt", attStmt], ["authData", authData]]));
        const res = await c.post("/api/auth/webauthn/register/finish", { attestationObject: attestationObject.toString("base64url"), clientDataJSON: clientDataJSON.toString("base64url") });
        assert.equal(res.status, 201, res.text);
      }
      // tpm: honestly refused, never silently accepted.
      const kp = webauthnKeypair();
      const refused = await registerAttempt(env, "tpm", new Map<unknown, unknown>([["ver", "2.0"], ["alg", -7], ["sig", Buffer.alloc(64)], ["x5c", [certDer]]]), kp, randomBytes(16));
      assert.equal(refused.status, 400, refused.text);
      assert.equal(refused.body.error.code, "WEBAUTHN_UNSUPPORTED_ATTESTATION");
    } finally {
      await env.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// F12 — approvals carry the approver's assertion; both verifiers check it
// ---------------------------------------------------------------------------

describe("F12 decision assertions end-to-end and in both verifiers", () => {
  test("a reviewer with a passkey cannot approve without an assertion; with one, the record carries it", async () => {
    const env = await startTestEnv({ configOverrides: { webauthnOrigin: ORIGIN } });
    try {
      const { actionId } = await preparedNotice(env, { approve: false });
      const rv = await env.as("reviewer1");
      // Register a software passkey for the reviewer (fmt "none").
      const kp = webauthnKeypair();
      const credentialId = randomBytes(16);
      const begin = await rv.post("/api/auth/webauthn/register/begin", {});
      assert.equal(begin.status, 200, begin.text);
      const regAuthData = registrationAuthData(kp, credentialId);
      const regClient = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: String(begin.body.challenge), origin: ORIGIN }), "utf8");
      const attObj = encodeCbor(new Map<unknown, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", regAuthData]]));
      const reg = await rv.post("/api/auth/webauthn/register/finish", { attestationObject: attObj.toString("base64url"), clientDataJSON: regClient.toString("base64url") });
      assert.equal(reg.status, 201, reg.text);

      // The attack: approve with no assertion (pre-fix this was the only way).
      const bare = await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate and appropriate." });
      assert.equal(bare.status, 400, bare.text);
      assert.equal(bare.body.error.code, "APPROVER_ASSERTION_REQUIRED");

      // With the reviewer's assertion over the decision digest: accepted.
      const ch = await rv.post(`/api/actions/${actionId}/decision-challenge`, { kind: "approval", decision: "approve", expectedRevision: 1 });
      assert.equal(ch.status, 200, ch.text);
      const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: String(ch.body.challenge), origin: ORIGIN }), "utf8");
      const authData = Buffer.concat([createHash("sha256").update(RP_ID).digest(), Buffer.from([0x01]), Buffer.from([0, 0, 0, 1])]);
      const signature = cryptoSign("sha256", Buffer.concat([authData, createHash("sha256").update(clientDataJSON).digest()]), { key: kp.privateKey, dsaEncoding: "ieee-p1363" });
      const assertion = {
        credentialId: credentialId.toString("base64url"),
        authenticatorData: authData.toString("base64url"),
        clientDataJson: clientDataJSON.toString("base64url"),
        signature: signature.toString("base64url"),
      };
      const ok = await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate and appropriate.", assertion });
      assert.equal(ok.status, 201, ok.text);
      const row = await env.app.context.store.get<{ record_json: string }>("SELECT record_json FROM approvals WHERE id = ?", String(ok.body.approval.id));
      const record = JSON.parse(row?.record_json ?? "{}") as { assertion?: { credentialId?: string }; authMethods?: string[] };
      assert.equal(record.assertion?.credentialId, credentialId.toString("base64url"), "the stored approval carries the reviewer's assertion");
      assert.ok((record.authMethods ?? []).includes("webauthn"), "the stored approval records the authentication methods used (F10)");
    } finally {
      await env.close();
    }
  });

  test("DONE CRITERION: an assertion-less approval fails BOTH verifiers; the asserted record passes the assertion check in both", async () => {
    const fixture = JSON.parse(readFileSync(join(ROOT, "evidence", "v19", "conformance", "v2-001.json"), "utf8"));
    const trusted = JSON.parse(readFileSync(join(ROOT, "evidence", "v19", "conformance", "trusted-keys.json"), "utf8"));
    const approval = fixture.records.approvals[0];
    const review = fixture.records.redactionReviews[0];
    assert.equal(review.reviewerId, approval.reviewerId, "fixture approval and review share a reviewer");

    const kp = webauthnKeypair();
    const credentialId = randomBytes(16).toString("base64url");
    const publicKeyJwk = { kty: "EC", crv: "P-256", x: kp.jwk.x, y: kp.jwk.y };

    const withRegistration = (pkg: any) => {
      pkg.systemChain.events.push({
        scope: "system", seq: 99, eventId: "evt_sys_test_cred", type: "webauthn.credential_registered",
        occurredAt: "2026-11-21T12:00:00.000Z", actor: { kind: "user", userId: approval.reviewerId },
        payload: { userId: approval.reviewerId, credentialId, publicKeyJwk },
      });
      return pkg;
    };
    const signAssertion = (kind: "approval" | "redaction-review", rec: any) => {
      const digest = decisionDigest({ kind, actionId: rec.actionId, actionRevision: rec.actionRevision, payloadHash: rec.payloadHash, decision: rec.decision, reviewerId: rec.reviewerId });
      const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: digest, origin: ORIGIN }), "utf8");
      const authData = Buffer.concat([createHash("sha256").update(RP_ID).digest(), Buffer.from([0x01]), Buffer.from([0, 0, 0, 1])]);
      const signature = cryptoSign("sha256", Buffer.concat([authData, createHash("sha256").update(clientDataJSON).digest()]), { key: kp.privateKey, dsaEncoding: "ieee-p1363" });
      return {
        credentialId,
        authenticatorData: authData.toString("base64url"),
        clientDataJson: clientDataJSON.toString("base64url"),
        signature: signature.toString("base64url"),
        rpId: RP_ID,
      };
    };

    // --- JS verifier ---
    const barePkg = withRegistration(structuredClone(fixture));
    const bareJs = await verifyPackage(barePkg, { trustedKeys: trusted });
    assert.equal(bareJs.valid, false, "JS: assertion-less approval must fail");
    assert.ok(
      bareJs.checks.some((c: any) => c.id === "approval.assertions" && c.severity === "error" && String(c.message).includes("APPROVAL_ASSERTION_MISSING")),
      `JS: expected APPROVAL_ASSERTION_MISSING, got ${JSON.stringify(bareJs.checks.filter((c: any) => c.severity === "error").slice(0, 4))}`,
    );
    const assertedPkg = withRegistration(structuredClone(fixture));
    assertedPkg.records.approvals[0].assertion = signAssertion("approval", approval);
    assertedPkg.records.redactionReviews[0].assertion = signAssertion("redaction-review", review);
    const assertedJs = await verifyPackage(assertedPkg, { trustedKeys: trusted });
    assert.ok(
      !assertedJs.checks.some((c: any) => c.id === "approval.assertions" && c.severity === "error"),
      `JS: asserted records must pass the assertion check, got ${JSON.stringify(assertedJs.checks.filter((c: any) => c.id === "approval.assertions"))}`,
    );
    assert.ok(assertedJs.checks.some((c: any) => c.id === "approval.assertions" && c.severity !== "error"), "JS: assertion check reports a pass");

    // --- Python verifier (stdlib only), via its CLI ---
    const pyVerify = (pkg: unknown): { valid: boolean; errors: string[] } => {
      const dir = mkdtempSync(join(tmpdir(), "aletheia-p5-py-"));
      try {
        const pkgPath = join(dir, "pkg.json");
        const keysPath = join(dir, "keys.json");
        writeFileSync(pkgPath, JSON.stringify(pkg));
        writeFileSync(keysPath, JSON.stringify(trusted));
        const res = spawnSync("python3", ["-I", join(ROOT, "verifier", "python", "aletheia_verify.py"), pkgPath, "--json", "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
        assert.ok(res.status === 0 || res.status === 1, `python verifier failed to run: ${res.stderr}`);
        const report = JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string; message: string }[] };
        return { valid: report.valid, errors: report.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`) };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    const barePy = pyVerify(barePkg);
    assert.equal(barePy.valid, false, "Python: assertion-less approval must fail");
    assert.ok(barePy.errors.some((e) => e.includes("approval.assertions") && e.includes("APPROVAL_ASSERTION_MISSING")), `Python: expected APPROVAL_ASSERTION_MISSING, got ${JSON.stringify(barePy.errors.slice(0, 4))}`);
    const assertedPy = pyVerify(assertedPkg);
    assert.ok(!assertedPy.errors.some((e) => e.includes("approval.assertions")), `Python: asserted records must pass the assertion check, got ${JSON.stringify(assertedPy.errors.filter((e) => e.includes("assertions")))}`);
  });
});
