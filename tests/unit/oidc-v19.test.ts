// Unit tests for generic OIDC ID-token verification (RS256, JWKS, kid matching,
// iss/aud/exp/nonce). No server and no real IdP: tokens are signed here with a
// test RSA key and the JWKS is injected directly.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { verifyIdToken, type OidcJwk } from "../../src/server/auth/oidc.js";
import type { AppError } from "../../src/server/util.js";

/** The rejection must carry code OIDC_TOKEN_INVALID (the message stays generic). */
async function expectInvalid(promise: Promise<unknown>, label: string): Promise<void> {
  await assert.rejects(promise, (err: unknown) => {
    assert.equal((err as AppError).code, "OIDC_TOKEN_INVALID", label);
    return true;
  });
}

const ISSUER = "https://idp.test.invalid/realms/aletheia";
const AUD = "aletheia-test-client";
const NOW_MS = Date.parse("2026-11-21T16:00:00.000Z");

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as unknown as OidcJwk;
const JWKS: OidcJwk[] = [{ ...jwk, kid: "mock-key-1", use: "sig", alg: "RS256" }];

function b64url(data: string | Buffer): string {
  return Buffer.from(data).toString("base64url");
}

function signToken(claims: Record<string, unknown>, header: Record<string, unknown> = { alg: "RS256", kid: "mock-key-1", typ: "JWT" }, key = privateKey): string {
  const h = b64url(JSON.stringify(header));
  const p = b64url(JSON.stringify(claims));
  const sig = cryptoSign("sha256", Buffer.from(`${h}.${p}`, "utf8"), key);
  return `${h}.${p}.${b64url(sig)}`;
}

function goodClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: ISSUER,
    sub: "user-123",
    aud: AUD,
    exp: Math.floor(NOW_MS / 1000) + 300,
    iat: Math.floor(NOW_MS / 1000),
    nonce: "test-nonce",
    email: "oidc-user@test.invalid",
    name: "Olivia OIDC",
    ...overrides,
  };
}

test("a well-formed token verifies and returns its claims", async () => {
  const claims = await verifyIdToken(signToken(goodClaims()), { issuer: ISSUER, audience: AUD, nonce: "test-nonce", nowMs: NOW_MS, jwks: JWKS });
  assert.equal(claims.sub, "user-123");
  assert.equal(claims.email, "oidc-user@test.invalid");
});

test("audience as an array containing the client is accepted", async () => {
  const claims = await verifyIdToken(signToken(goodClaims({ aud: [AUD, "other"] })), { issuer: ISSUER, audience: AUD, nowMs: NOW_MS, jwks: JWKS });
  assert.equal(claims.sub, "user-123");
});

test("wrong audience, issuer, expiry, nonce, kid and signature are all rejected", async () => {
  const cases: [string, string, Record<string, unknown>?][] = [
    ["aud", signToken(goodClaims({ aud: "someone-else" })), undefined],
    ["iss", signToken(goodClaims({ iss: "https://evil.test.invalid" })), undefined],
    ["exp", signToken(goodClaims({ exp: Math.floor(NOW_MS / 1000) - 1 })), undefined],
    ["nonce", signToken(goodClaims()), undefined],
    ["kid", signToken(goodClaims(), { alg: "RS256", kid: "unknown-key", typ: "JWT" }), undefined],
    ["alg", signToken(goodClaims(), { alg: "none", kid: "mock-key-1", typ: "JWT" }), undefined],
  ];
  for (const [label, token] of cases) {
    const opts = label === "nonce" ? { issuer: ISSUER, audience: AUD, nonce: "different-nonce", nowMs: NOW_MS, jwks: JWKS } : { issuer: ISSUER, audience: AUD, nonce: "test-nonce", nowMs: NOW_MS, jwks: JWKS };
    await expectInvalid(verifyIdToken(token, opts), label);
  }
  // Tampered payload (one byte of the signature's input changed).
  const good = signToken(goodClaims());
  const [h, p, s] = good.split(".");
  const tamperedPayload = b64url(JSON.stringify(goodClaims({ sub: "attacker" })));
  await expectInvalid(verifyIdToken(`${h}.${tamperedPayload}.${s}`, { issuer: ISSUER, audience: AUD, nonce: "test-nonce", nowMs: NOW_MS, jwks: JWKS }), "tampered payload");
  // Signed by a different key.
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  await expectInvalid(verifyIdToken(signToken(goodClaims(), undefined, other.privateKey), { issuer: ISSUER, audience: AUD, nonce: "test-nonce", nowMs: NOW_MS, jwks: JWKS }), "wrong key");
  // Malformed tokens.
  await expectInvalid(verifyIdToken("not-a-jwt", { issuer: ISSUER, audience: AUD, nowMs: NOW_MS, jwks: JWKS }), "malformed");
  await expectInvalid(verifyIdToken(signToken(goodClaims({ sub: "" })), { issuer: ISSUER, audience: AUD, nowMs: NOW_MS, jwks: JWKS }), "empty sub");
});

test("nonce is optional when the caller does not expect one", async () => {
  const claims = await verifyIdToken(signToken(goodClaims()), { issuer: ISSUER, audience: AUD, nowMs: NOW_MS, jwks: JWKS });
  assert.equal(claims.nonce, "test-nonce");
});

test("sha256 of the test key is stable (sanity, not a security claim)", () => {
  assert.equal(createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex").length, 64);
});
