// Generic OIDC (OpenID Connect) — Keycloak-compatible, no Keycloak required.
//
// Flow supported: authorization-code flow against any issuer that publishes an
// OpenID discovery document and an RS256 JWKS. The server:
//   1. GETs {issuer}/.well-known/openid-configuration (cached 10 min),
//   2. GETs the jwks_uri (cached 10 min), matches the token header's `kid`,
//   3. verifies the ID token signature with Node crypto, then checks
//      iss / aud / exp / iat / nbf / nonce / sub — all server-side.
// Local email/password login remains available and is labelled as such in
// /api/meta (`authMethods: ["local", "oidc", "totp", "webauthn"]` when configured).
//
// What is NOT claimed: no real Keycloak server was used in development or tests.
// Tests use a local mock OIDC issuer (see tests/integration/identity-v19.test.ts)
// that serves discovery + JWKS and signs tokens with a test RSA key. A production
// deployment must point ALETHEIA_OIDC_ISSUER at its real IdP and set
// ALETHEIA_OIDC_CLIENT_ID/SECRET/REDIRECT_URI.
//
// Provisioning: a subject that has never been seen is JIT-provisioned with NO
// roles (least privilege: it can sign in but can do nothing until an administrator
// grants a role through the two-person pending-change flow). An existing local
// user can be linked to an (issuer, subject) pair by an administrator.

import { createPublicKey, randomBytes, verify as cryptoVerify } from "node:crypto";
import type { AppContext } from "../context.js";
import { SYSTEM_SCOPE, type Actor } from "../events.js";
import { appendEventStore } from "../db/store.js";
import { AppError, badRequest, newId } from "../util.js";
import { nowIso } from "../context.js";
import { createUserAsync, loadUserAsync, type PublicUser } from "./users.js";
import { securityLogAsync } from "./security-log.js";

export interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
}

export interface OidcJwk {
  kty: string;
  kid?: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
  x?: string;
  y?: string;
  crv?: string;
}

export interface IdTokenClaims {
  iss: string;
  sub: string;
  aud: string | string[];
  exp: number;
  iat: number;
  nbf?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  [key: string]: unknown;
}

const CACHE_TTL_MS = 10 * 60_000;
const discoveryCache = new Map<string, { at: number; doc: OidcDiscovery }>();
const jwksCache = new Map<string, { at: number; keys: OidcJwk[] }>();

function b64urlDecode(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
  if (!res.ok) throw new AppError(502, "OIDC_DISCOVERY_FAILED", `OIDC endpoint ${url} returned HTTP ${res.status}.`);
  return (await res.json()) as unknown;
}

export async function fetchDiscovery(issuer: string): Promise<OidcDiscovery> {
  const cached = discoveryCache.get(issuer);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.doc;
  const base = issuer.replace(/\/$/, "");
  const doc = (await fetchJson(`${base}/.well-known/openid-configuration`)) as Partial<OidcDiscovery>;
  if (doc.issuer !== issuer) throw new AppError(502, "OIDC_ISSUER_MISMATCH", "The discovery document issuer does not match the configured issuer.");
  if (typeof doc.authorization_endpoint !== "string" || typeof doc.token_endpoint !== "string" || typeof doc.jwks_uri !== "string") {
    throw new AppError(502, "OIDC_DISCOVERY_FAILED", "The discovery document is missing authorization, token or JWKS endpoints.");
  }
  const full: OidcDiscovery = {
    issuer: doc.issuer,
    authorization_endpoint: doc.authorization_endpoint,
    token_endpoint: doc.token_endpoint,
    jwks_uri: doc.jwks_uri,
    userinfo_endpoint: doc.userinfo_endpoint,
  };
  discoveryCache.set(issuer, { at: Date.now(), doc: full });
  return full;
}

export async function fetchJwks(jwksUri: string): Promise<OidcJwk[]> {
  const cached = jwksCache.get(jwksUri);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.keys;
  const doc = (await fetchJson(jwksUri)) as { keys?: OidcJwk[] };
  if (!Array.isArray(doc.keys) || doc.keys.length === 0) throw new AppError(502, "OIDC_JWKS_FAILED", "The JWKS document contains no keys.");
  jwksCache.set(jwksUri, { at: Date.now(), keys: doc.keys });
  return doc.keys;
}

/** Test hook: drop cached discovery/JWKS so a test can rotate the mock issuer's keys. */
export function clearOidcCaches(): void {
  discoveryCache.clear();
  jwksCache.clear();
}

export interface VerifyOptions {
  issuer: string;
  audience: string;
  nonce?: string;
  nowMs?: number;
  /** Inject JWKS (unit tests); otherwise fetched from the discovery document. */
  jwks?: OidcJwk[];
}

/**
 * Verify an RS256 ID token: signature against the JWKS key matching `kid`,
 * then iss/aud/exp/iat/nbf/nonce/sub. Throws AppError(401, OIDC_TOKEN_INVALID)
 * on any failure; the reason is logged server-side, never leaked in detail.
 */
export async function verifyIdToken(jwt: string, opts: VerifyOptions): Promise<IdTokenClaims> {
  const nowMs = opts.nowMs ?? Date.now();
  const fail = (detail: string): never => {
    throw new AppError(401, "OIDC_TOKEN_INVALID", `The identity token could not be verified. (${detail})`);
  };
  const parts = jwt.split(".");
  if (parts.length !== 3) fail("malformed");
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  let header: { alg?: string; kid?: string; typ?: string };
  let claims: IdTokenClaims;
  try {
    header = JSON.parse(b64urlDecode(headerB64).toString("utf8")) as typeof header;
    claims = JSON.parse(b64urlDecode(payloadB64).toString("utf8")) as IdTokenClaims;
  } catch {
    throw new AppError(401, "OIDC_TOKEN_INVALID", "The identity token could not be verified. (unparsable)");
  }
  if (header.alg !== "RS256") fail("alg");
  if (typeof header.kid !== "string" || header.kid.length === 0) fail("kid");
  const keys = opts.jwks ?? (await fetchJwks((await fetchDiscovery(opts.issuer)).jwks_uri));
  const jwk = keys.find((k) => k.kid === header.kid && k.kty === "RSA");
  if (!jwk) fail("unknown kid");
  let key: ReturnType<typeof createPublicKey>;
  try {
    key = createPublicKey({ key: jwk as unknown as Record<string, unknown>, format: "jwk" });
  } catch {
    throw new AppError(401, "OIDC_TOKEN_INVALID", "The identity token could not be verified. (bad jwk)");
  }
  const signature = b64urlDecode(sigB64);
  const ok = cryptoVerify("sha256", Buffer.from(`${headerB64}.${payloadB64}`, "utf8"), key, signature);
  if (!ok) fail("signature");
  if (claims.iss !== opts.issuer) fail("iss");
  const aud = claims.aud;
  const audOk = typeof aud === "string" ? aud === opts.audience : Array.isArray(aud) && aud.includes(opts.audience);
  if (!audOk) fail("aud");
  if (typeof claims.sub !== "string" || claims.sub.length === 0) fail("sub");
  if (typeof claims.exp !== "number" || nowMs >= claims.exp * 1000) fail("exp");
  if (typeof claims.iat !== "number" || claims.iat * 1000 > nowMs + 300_000) fail("iat");
  if (typeof claims.nbf === "number" && claims.nbf * 1000 > nowMs + 300_000) fail("nbf");
  if (opts.nonce !== undefined && claims.nonce !== opts.nonce) fail("nonce");
  return claims;
}

export function buildAuthorizationUrl(discovery: OidcDiscovery, input: { clientId: string; redirectUri: string; state: string; nonce: string; scope?: string }): string {
  const url = new URL(discovery.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", input.scope ?? "openid email profile");
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  return url.toString();
}

/** Exchange an authorization code for tokens (client_secret_post). Returns the raw ID token. */
export async function exchangeCode(discovery: OidcDiscovery, input: { code: string; redirectUri: string; clientId: string; clientSecret: string | null }): Promise<{ idToken: string; accessToken?: string }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
  });
  if (input.clientSecret) body.set("client_secret", input.clientSecret);
  const res = await fetch(discovery.token_endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(5000),
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
  });
  if (!res.ok) throw new AppError(502, "OIDC_TOKEN_EXCHANGE_FAILED", `The identity provider refused the code exchange (HTTP ${res.status}).`);
  const data = (await res.json()) as { id_token?: unknown; access_token?: unknown };
  if (typeof data.id_token !== "string" || data.id_token.length === 0) {
    throw new AppError(502, "OIDC_TOKEN_EXCHANGE_FAILED", "The identity provider returned no ID token.");
  }
  return { idToken: data.id_token, accessToken: typeof data.access_token === "string" ? data.access_token : undefined };
}

export function oidcConfig(app: Pick<AppContext, "config">): { issuer: string; clientId: string; clientSecret: string | null; redirectUri: string } {
  const { oidcIssuer, oidcClientId, oidcRedirectUri, oidcClientSecret } = app.config;
  if (!oidcIssuer || !oidcClientId || !oidcRedirectUri) {
    throw new AppError(503, "OIDC_NOT_CONFIGURED", "Single sign-on is not configured on this deployment. Use local email/password sign-in.");
  }
  return { issuer: oidcIssuer, clientId: oidcClientId, clientSecret: oidcClientSecret, redirectUri: oidcRedirectUri };
}


export function newSessionId(): string {
  return newId("ses");
}

// ---------------------------------------------------------------------------------------------
// Async variants (v21 full cutover), on app.store (Postgres by default). The sync
// state/link/provision functions were deleted. verifyIdToken,
// fetchDiscovery, fetchJwks, exchangeCode and buildAuthorizationUrl are
// already async and database-free; they are unchanged.
// ---------------------------------------------------------------------------------------------

/** Async mirror of createOidcState. */
export async function createOidcStateAsync(app: AppContext): Promise<{ state: string; nonce: string }> {
  const state = `oidc_${randomBytes(24).toString("base64url")}`;
  const nonce = randomBytes(24).toString("base64url");
  const now = app.clock.now();
  const expires = new Date(now.getTime() + 10 * 60_000).toISOString();
  await app.store.run("INSERT INTO oidc_states (state, nonce, created_at, expires_at) VALUES (?, ?, ?, ?)", state, nonce, now.toISOString(), expires);
  return { state, nonce };
}

/** Async mirror of consumeOidcState: consume exactly once, then check expiry. */
export async function consumeOidcStateAsync(app: AppContext, state: string): Promise<string> {
  const row = await app.store.transaction(async (tx) => {
    const found = await tx.get<{ nonce: string; expires_at: string }>("SELECT nonce, expires_at FROM oidc_states WHERE state = ?", state);
    if (found) await tx.run("DELETE FROM oidc_states WHERE state = ?", state);
    return found;
  });
  if (!row) throw new AppError(400, "OIDC_STATE_INVALID", "The sign-in request expired or was already used. Start again.");
  if (row.expires_at <= app.clock.now().toISOString()) throw new AppError(400, "OIDC_STATE_INVALID", "The sign-in request expired. Start again.");
  return row.nonce;
}

/** Async mirror of linkOidcAccount. */
export async function linkOidcAccountAsync(app: AppContext, userId: string, issuer: string, subject: string, email: string | null, actor: Actor): Promise<void> {
  const now = nowIso(app);
  await app.store.transaction(async (tx) => {
    if (!(await tx.get("SELECT 1 FROM users WHERE id = ?", userId))) throw new AppError(404, "NOT_FOUND", "User was not found.");
    if (await tx.get("SELECT 1 FROM oidc_accounts WHERE issuer = ? AND subject = ?", issuer, subject)) {
      throw new AppError(409, "OIDC_ACCOUNT_LINKED", "This identity-provider account is already linked to a user.");
    }
    await tx.run("INSERT INTO oidc_accounts (user_id, issuer, subject, email, created_at) VALUES (?, ?, ?, ?, ?)", userId, issuer, subject, email, now);
    await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "oidc.account_linked", actor, occurredAt: now, payload: { userId, issuer, subject } });
  });
}

/**
 * Async mirror of findOrCreateOidcUser. Unknown subjects are JIT-provisioned
 * with NO roles; an email matching an existing local user links to that user.
 * An explicitly unverified email never links or provisions (F4). v22 (D7):
 * an OMITTED email_verified claim is treated the same as false — only an
 * explicit `true` verifies the email. A token that omits the claim entirely
 * can no longer link or JIT-provision an account.
 */
export async function findOrCreateOidcUserAsync(app: AppContext, claims: IdTokenClaims): Promise<PublicUser> {
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : null;
  const linked = await app.store.get<{ user_id: string }>("SELECT user_id FROM oidc_accounts WHERE issuer = ? AND subject = ?", claims.iss, claims.sub);
  if (linked) {
    const user = await loadUserAsync(app, linked.user_id);
    if (!user) throw new AppError(401, "OIDC_TOKEN_INVALID", "The linked local account no longer exists.");
    return user;
  }
  if (email && claims.email_verified !== true) {
    await securityLogAsync(app, "oidc.email_unverified", null, null, { issuer: claims.iss });
    throw badRequest("OIDC_EMAIL_UNVERIFIED", "The identity provider did not verify this email address, so it cannot be used to sign in. Ask an administrator to link your account first.");
  }
  if (email) {
    const existing = await app.store.get<{ id: string }>("SELECT id FROM users WHERE email = ?", email);
    if (existing) {
      await linkOidcAccountAsync(app, existing.id, claims.iss, claims.sub, email, { kind: "system", userId: null });
      const user = await loadUserAsync(app, existing.id);
      if (!user) throw new AppError(401, "OIDC_TOKEN_INVALID", "The linked local account no longer exists.");
      return user;
    }
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    await securityLogAsync(app, "oidc.no_email", null, null, { issuer: claims.iss });
    throw badRequest("OIDC_NO_EMAIL", "The identity provider did not supply an email address, so no account can be created. Ask an administrator to link your account first.");
  }
  const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : email;
  // Random password nobody knows; auth_source 'oidc' also blocks password login.
  const user = await createUserAsync(
    app,
    { email, displayName: name, roles: [], password: randomBytes(48).toString("base64url"), passwordChangeRequired: false, authSource: "oidc" },
    { kind: "system", userId: null },
  );
  await securityLogAsync(app, "oidc.provisioned", user.id, null, { issuer: claims.iss });
  return user;
}
