// Real Keycloak login-flow re-verification (v20, V18-ID-001).
//
// Re-runs the flow recorded in evidence/v20/identity-keycloak-login.log
// against a REAL Keycloak 26.4.7 (realm `aletheia`, users alice/bob), NOT
// the mock issuer. The app server is booted in-process (temp data dir)
// with OIDC configured from ~/workspace/.v20-tools/keycloak-test-config.json.
//
// Prerequisites (done by the operator before running):
//   * Keycloak 26.4.7 running on http://localhost:8180 (realm `aletheia`,
//     client `aletheia`, users alice@example.test / bob@example.test).
//   * KC_ALICE_PASSWORD / KC_BOB_PASSWORD set to the users' current
//     passwords (reset via the Keycloak admin API if unknown — the
//     original setup did not record them).
//
// Checks:
//   1. discovery: issuer + authorization/token/jwks endpoints, RS256 key.
//   2. GET /api/auth/oidc/start -> authorization URL, state, nonce.
//   3. Keycloak login page -> POST alice's credentials -> 302 to the app
//      callback with code + matching state.
//   4. GET the app callback -> 200, session cookie, user alice, oidc source.
//   5. GET /api/auth/session + /api/meta with that cookie.
//   6. Second code round, exchanged manually: the id_token carries the
//      nonce claim, verified with the correct nonce.
//   7. NEGATIVES via the repo's own verifyIdToken on that token:
//      tampered signature, wrong audience, wrong nonce all rejected with
//      OIDC_TOKEN_INVALID.
//   8. Direct grant for bob -> real RS256 id_token verifies (no nonce
//      claim on direct-grant tokens, so none is passed).
//   9. Wrong password at the Keycloak login page does NOT redirect to the
//      app (no code issued).
//
// Usage:
//   KC_TEST_CONFIG=~/.v20-tools/keycloak-test-config.json \
//   KC_ALICE_PASSWORD=... KC_BOB_PASSWORD=... \
//   node scripts/keycloak-reverify.mjs [--out evidence/v20/identity-keycloak-reverify.log]
// Exit 0 when every check passes. Requires a built dist/.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const OUT = opt("--out", "evidence/v20/identity-keycloak-reverify.log");
const CONFIG_PATH = process.env["KC_TEST_CONFIG"] ?? join(process.env["HOME"] ?? "", "workspace", ".v20-tools", "keycloak-test-config.json");
const ALICE_PASSWORD = process.env["KC_ALICE_PASSWORD"] ?? "";
const BOB_PASSWORD = process.env["KC_BOB_PASSWORD"] ?? "";
if (!ALICE_PASSWORD || !BOB_PASSWORD) {
  console.error("KC_ALICE_PASSWORD and KC_BOB_PASSWORD must be set (reset them via the Keycloak admin API first).");
  process.exit(2);
}

const cfg = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
const { issuer, clientId, clientSecret, redirectUri } = cfg;
const APP_ORIGIN = new URL(redirectUri).origin;
const lines = [];
const log = (s) => {
  lines.push(s);
  console.log(s);
};
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return ok;
};

const { loadConfig } = await import(join(root, "dist/src/server/config.js"));
const { initializeDeploymentAsync, openAppAsync, packageRoot } = await import(join(root, "dist/src/server/app.js"));
const { Database, migrate } = await import(join(root, "dist/src/server/db/database.js"));
const { SqliteStore } = await import(join(root, "dist/src/server/db/store.js"));
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { fetchDiscovery, exchangeCode, verifyIdToken } = await import(join(root, "dist/src/server/auth/oidc.js"));

// --- boot the app (temp dir, OIDC pointed at real Keycloak) ---
const dir = mkdtempSync(join(tmpdir(), "aletheia-kc-reverify-"));
const config = loadConfig(
  {
    ALETHEIA_DATA_DIR: dir,
    ALETHEIA_PORT: String(new URL(redirectUri).port || "8080"),
    ALETHEIA_OIDC_ISSUER: issuer,
    ALETHEIA_OIDC_CLIENT_ID: clientId,
    ALETHEIA_OIDC_CLIENT_SECRET: clientSecret,
    ALETHEIA_OIDC_REDIRECT_URI: redirectUri,
  },
  { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, workerIntervalMs: 60000 },
);
const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
migrate(db, join(packageRoot(), "migrations"), new Date().toISOString());
const store = new SqliteStore(db);
await initializeDeploymentAsync(config, { email: "admin@demo.invalid", displayName: "Admin", password: "reverify-admin-password-123" }, undefined, undefined, { storeOverride: store });
const app = await openAppAsync({ config, worker: false, logger: jsonLogger(process.stdout, true) , storeOverride: store });
const { url: appUrl } = await app.listen(0, "127.0.0.1");
log(`app ${appUrl} (redirectUri origin ${APP_ORIGIN})`);

let failures = 0;
const fail = (name, detail) => {
  failures += 1;
  check(name, false, detail);
};

try {
  // 1. discovery
  const discovery = await fetchDiscovery(issuer);
  check("discovery issuer", discovery.issuer === issuer, discovery.issuer);
  check("discovery endpoints", Boolean(discovery.authorization_endpoint && discovery.token_endpoint && discovery.jwks_uri));
  const jwksRes = await fetch(discovery.jwks_uri);
  const jwks = await jwksRes.json();
  const rs256 = (jwks.keys ?? []).filter((k) => k.alg === "RS256");
  check("jwks RS256 key present", rs256.length >= 1, `keys=${(jwks.keys ?? []).length} rs256=${rs256.length} kids=${rs256.map((k) => k.kid).join(",")}`);

  // Helper: one authorization-code round against Keycloak (no browser).
  // Returns the callback { code, state } plus the form URL/inputs, so the
  // caller can exchange the code itself or hand it to the app.
  async function loginViaKeycloak(email, password) {
    const sRes = await fetch(`${appUrl}/api/auth/oidc/start`);
    const s = await sRes.json();
    if (sRes.status !== 200) throw new Error(`oidc/start: HTTP ${sRes.status}`);
    // oidc/start does NOT return the nonce in its JSON body (only
    // authorizationUrl/state/issuer); the nonce actually sent to Keycloak
    // is the one in the authorization URL. Parse it from there.
    const nonce = new URL(s.authorizationUrl).searchParams.get("nonce") ?? "";
    const pageRes = await fetch(s.authorizationUrl, { redirect: "manual" });
    const page = await pageRes.text();
    if (pageRes.status !== 200) throw new Error(`keycloak auth page: HTTP ${pageRes.status}`);
    // Keycloak binds the login action to the auth-session cookie set on
    // this GET (AUTH_SESSION_ID). Node fetch has no cookie jar, so carry
    // the cookies explicitly or the POST is rejected with HTTP 400.
    const cookies = (pageRes.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
    const actionMatch = page.match(/<form[^>]*action="([^"]+)"/);
    if (!actionMatch) throw new Error("no <form action> in Keycloak login page");
    const formUrl = new URL(actionMatch[1].replaceAll("&amp;", "&"), s.authorizationUrl).toString();
    const hidden = Object.fromEntries([...page.matchAll(/<input[^>]*type="hidden"[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const loginRes = await fetch(formUrl, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", ...(cookies ? { cookie: cookies } : {}) },
      body: new URLSearchParams({ ...hidden, username: email, password, credentialId: "" }),
    });
    const location = loginRes.headers.get("location") ?? "";
    return { start: s, nonce, formUrl, hidden, loginStatus: loginRes.status, location };
  }

  // 2. app oidc/start
  const startRes = await fetch(`${appUrl}/api/auth/oidc/start`);
  const start = await startRes.json();
  check("oidc/start 200", startRes.status === 200, `status=${startRes.status}`);
  check("oidc/start issuer", start.issuer === issuer);
  log(`authorization_url host=${new URL(start.authorizationUrl).host} state_len=${String(start.state).length} nonce_len=${String(new URL(start.authorizationUrl).searchParams.get("nonce") ?? "").length}`);

  // 3. Keycloak login page + POST alice credentials (round 1: app callback path)
  const round1 = await loginViaKeycloak("alice@example.test", ALICE_PASSWORD);
  check("keycloak login POST 302 to app callback", round1.loginStatus === 302 && round1.location.startsWith(redirectUri), `status=${round1.loginStatus} location=${round1.location.slice(0, 120)}`);
  const cbUrl = new URL(round1.location);
  const code = cbUrl.searchParams.get("code") ?? "";
  check("callback code issued", code.length > 50, `code_len=${code.length}`);
  check("callback state matches start", cbUrl.searchParams.get("state") === round1.start.state);

  // 4. app callback (server path). The OIDC redirectUri is fixed to
  // 127.0.0.1:8080, but the test app listens on a random port, so rewrite
  // only the host:port before fetching (code/state travel in the query).
  const cbFetchUrl = new URL(round1.location);
  cbFetchUrl.host = new URL(appUrl).host;
  const cbRes = await fetch(cbFetchUrl.toString(), { redirect: "manual" });
  const cbBody = await cbRes.json().catch(() => null);
  check("app callback 200", cbRes.status === 200, `status=${cbRes.status}`);
  check("callback user is alice", cbBody?.user?.email === "alice@example.test", `email=${cbBody?.user?.email}`);
  check("callback authSource oidc", cbBody?.user?.authSource === "oidc", `authSource=${cbBody?.user?.authSource}`);
  const cookie = (cbRes.headers.get("set-cookie") ?? "").split(";")[0];
  check("callback sets session cookie", cookie.length > 0);

  // 5. session + meta with the cookie
  const sessRes = await fetch(`${appUrl}/api/auth/session`, { headers: { cookie } });
  const sess = await sessRes.json();
  check("session user alice", sess?.user?.email === "alice@example.test");
  const metaRes = await fetch(`${appUrl}/api/meta`, { headers: { cookie } });
  const meta = await metaRes.json();
  check("meta oidcConfigured", meta.oidcConfigured === true, `authMethods=${JSON.stringify(meta.authMethods)}`);

  // 6. Round 2 (manual code exchange): the id_token carries the nonce
  // claim, so the nonce checks are meaningful here. Direct-grant tokens
  // carry no nonce claim, so they are verified without one (bob below).
  const round2 = await loginViaKeycloak("alice@example.test", ALICE_PASSWORD);
  check("round 2 login POST 302 to app callback", round2.loginStatus === 302 && round2.location.startsWith(redirectUri), `status=${round2.loginStatus}`);
  const code2 = new URL(round2.location).searchParams.get("code") ?? "";
  check("round 2 code issued", code2.length > 50, `code_len=${code2.length}`);
  const { idToken } = await exchangeCode(discovery, { code: code2, redirectUri, clientId, clientSecret });
  const header2 = JSON.parse(Buffer.from(idToken.split(".")[0], "base64url").toString("utf8"));
  check("round 2 id_token RS256", header2.alg === "RS256", `alg=${header2.alg} kid=${header2.kid}`);
  const claims2 = await verifyIdToken(idToken, { issuer, audience: clientId, nonce: round2.nonce });
  check("round 2 verifyIdToken OK with correct nonce", claims2.email === "alice@example.test" && claims2.nonce === round2.nonce, `sub=${claims2.sub} email=${claims2.email} nonce_len=${String(claims2.nonce ?? "").length}`);

  // 7. NEGATIVES on round 2's real token.
  const parts = idToken.split(".");
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}${parts[2].endsWith("AA") ? "BB" : "AA"}`;
  try {
    await verifyIdToken(tampered, { issuer, audience: clientId, nonce: round2.start.nonce });
    fail("NEGATIVE tampered-signature rejected", "tampered token verified (must not)");
  } catch (e) {
    check("NEGATIVE tampered-signature rejected", e?.code === "OIDC_TOKEN_INVALID", e?.message);
  }
  try {
    await verifyIdToken(idToken, { issuer, audience: "wrong-client", nonce: round2.start.nonce });
    fail("NEGATIVE wrong-audience rejected", "wrong-audience token verified (must not)");
  } catch (e) {
    check("NEGATIVE wrong-audience rejected", e?.code === "OIDC_TOKEN_INVALID", e?.message);
  }
  try {
    await verifyIdToken(idToken, { issuer, audience: clientId, nonce: "wrong-nonce" });
    fail("NEGATIVE wrong-nonce rejected", "wrong-nonce token verified (must not)");
  } catch (e) {
    check("NEGATIVE wrong-nonce rejected", e?.code === "OIDC_TOKEN_INVALID", e?.message);
  }

  // 8. Direct grant for bob: a real RS256 id_token verifies (no nonce
  // claim on direct-grant tokens, so none is passed).
  const bobRes = await fetch(discovery.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "password", client_id: clientId, client_secret: clientSecret, username: "bob@example.test", password: BOB_PASSWORD, scope: "openid email profile" }),
  });
  check("bob direct grant 200", bobRes.status === 200, `status=${bobRes.status}`);
  const bobTok = await bobRes.json();
  const bobHeader = JSON.parse(Buffer.from(bobTok.id_token.split(".")[0], "base64url").toString("utf8"));
  check("bob id_token RS256", bobHeader.alg === "RS256", `alg=${bobHeader.alg} kid=${bobHeader.kid}`);
  const bobClaims = await verifyIdToken(bobTok.id_token, { issuer, audience: clientId });
  check("bob verifyIdToken OK", bobClaims.email === "bob@example.test", `sub=${bobClaims.sub}`);

  // 9. Wrong password: no code issued.
  const badRound = await loginViaKeycloak("alice@example.test", "definitely-wrong-password");
  check(
    "NEGATIVE wrong password gets no callback code",
    !(badRound.loginStatus === 302 && badRound.location.startsWith(redirectUri)),
    `status=${badRound.loginStatus} location=${badRound.location.slice(0, 80)}`,
  );
} catch (error) {
  failures += 1;
  log(`ERROR ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
} finally {
  await app.close();
}

const pass = failures === 0 && results.every((r) => r.ok);
log(`RESULT: REAL KEYCLOAK LOGIN FLOW ${pass ? "PASS" : "FAIL"} (${results.filter((r) => r.ok).length}/${results.length} checks)`);
writeFileSync(OUT, `${lines.join("\n")}\n`);
process.exit(pass ? 0 : 1);
