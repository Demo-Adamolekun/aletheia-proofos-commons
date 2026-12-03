// v22 client-coverage gap script: re-records branches the five existing
// PG-mode e2e inputs exercise but lose (page churn / mid-script navigation),
// and drives the genuinely-new reachable branches through the UI.
//
// Design: one FRESH Playwright page per section; each page ENDS on the
// state it covered (no navigation away afterwards), because branches
// exercised mid-script on a page that later navigates tend to be lost
// from the V8 coverage. Every step asserts real behavior (visible UI
// state, API responses, verification outcomes).
//
// Covers: App routing (#/demo, #/account, OIDC success via an intercepted
// /api/auth/oidc/start, session-load abort), api.ts intercepts (network
// abort, empty body, non-JSON, error-object, download failures +
// no-content-disposition), i18n (reload-after-ES, navigator-language es,
// broken localStorage), password reset re-record (sent / done / expired /
// invalid, each on a fresh page ending on that state), forced + voluntary
// password change re-record, TOTP enrol form + step-up with a real code,
// draft-from-suggestion, proposer note, admin-execute denial (real 403 +
// decision), gate-preview / evaluation-details / evidence-preview load
// errors, manifest preview close on a real matter, ACL tab as a non-admin,
// consent with no recipient and no expiry, overlapping findings +
// keyboard toggle in the draft editor, replay re-record, hash-chain
// breakage (matter timeline + audit chains), policy integrity failure
// (#/policy + admin details), admin reset form + policy details +
// invalid-JSON / invalid-definition notices + empty-prompt approve,
// restricted-role admin/audit pages, Verify variants ({}, null, empty
// keys, fixture + fixture keys, tampered manifest, malformed JSON), and
// the evidence-download failure paths.
//
// Run (from the repo root, after `npm run build` with the non-minified
// coverage bundle swapped into dist/web/assets/app.js):
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=evidence/v22/coverage/client-js-coverage-gap.json \
//   node tests/e2e/v22-client-gap.e2e.mjs
//
// Chromium only (JS coverage is a CDP feature). Synthetic data only.
// The server is opened with worker:false: nothing dispatches until the
// test calls app.tick(). Direct API calls are setup only; every covered
// UI state is reached through the browser.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { openE2EServer } = await import("./e2e-server.mjs");
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { createUserAsync } = await import(join(root, "dist/src/server/auth/users.js"));
const { totpCode } = await import(join(root, "dist/src/server/auth/totp.js"));

const PASSWORD = "e2e-password-not-secret-123";
const NEW_PASSWORD = "e2e-new-password-1234";
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v22-gap-"));
const downloads = join(dir, "downloads");
mkdirSync(downloads);

const capturedMail = [];
const capturingMailer = {
  kind: "capture",
  async send(mail) {
    capturedMail.push(mail);
    return { messageId: "<capture@aletheia.invalid>", accepted: true, transport: "capture", detail: "captured for the e2e test" };
  },
};

const { app } = await openE2EServer({
  root,
  env: {
    ALETHEIA_DATA_DIR: dir,
    ALETHEIA_INSTITUTION_NAME: "Gap Coverage (synthetic)",
    ALETHEIA_OIDC_ISSUER: "https://idp.example.invalid",
    ALETHEIA_OIDC_CLIENT_ID: "aletheia-test",
    ALETHEIA_OIDC_CLIENT_SECRET: "test-secret-not-real",
    ALETHEIA_OIDC_REDIRECT_URI: "http://127.0.0.1/callback",
  },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
  mailer: capturingMailer,
});
const sys = { kind: "system", userId: null };
const users = {};
for (const [email, name, roles] of [
  ["dana@demo.invalid", "Dana Admin", ["admin"]],
  ["casey@demo.invalid", "Casey Caseworker", ["caseworker"]],
  ["riley@demo.invalid", "Riley Reviewer", ["reviewer"]],
  ["robin@demo.invalid", "Robin Reviewer", ["reviewer"]],
  ["avery@demo.invalid", "Avery Auditor", ["auditor"]],
  ["sam@demo.invalid", "Sam Dual", ["caseworker", "reviewer"]],
  ["pat@demo.invalid", "Pat Caseworker", ["caseworker"]],
  ["tess@demo.invalid", "Tess Caseworker", ["caseworker"]],
  ["uma@demo.invalid", "Uma Caseworker", ["caseworker"]],
  ["quinn@demo.invalid", "Quinn Caseworker", ["caseworker"]],
]) {
  users[email] = await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD }, sys);
}
// A user whose password must be changed at first sign-in, seeded the way
// the deployment CLI seeds the bootstrap administrator (the flag set at
// creation). Section M's forced-change pages use Fran: since F11 an
// admin-created account enrols with a self-chosen password and never sees
// the forced page, so the flag can now only come from provisioning.
users["fran@demo.invalid"] = await createUserAsync(app.context, { email: "fran@demo.invalid", displayName: "Fran Forced", roles: ["caseworker"], password: PASSWORD, passwordChangeRequired: true }, sys);
// Served from localhost (not 127.0.0.1): Chromium rejects IP-literal
// WebAuthn RP IDs, so the default RP ID "localhost" only works here.
const { url } = await app.listen(0, "localhost");
console.log(`server ${url}`);

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v22", "coverage", "client-js-coverage-gap.json");
if (!JS_COVERAGE) throw new Error("this script only exists to collect JS coverage: set ALETHEIA_E2E_JS_COVERAGE=1");

const browser = await chromium.launch();
const consoleErrors = [];
const coveragePages = [];
// Live-page cap (2026-11-29): every newPage() opens a fresh browser
// context + page and pushes it here, and pages were never closed — gap3
// accumulated ~66 live pages (each holding JS coverage over the ~980 KB
// non-minified bundle) and Chromium died with "Target crashed" /
// ERR_INSUFFICIENT_RESOURCES at step 72, twice, on an 8 GB host. Cap
// live pages at 6: when a seventh is created, the oldest page's coverage
// is harvested first (stopJSCoverage) and only then is its context
// closed, so NO coverage is lost and no step, assertion, or navigation
// changes. The cap is safe here: in these five scripts no page is used
// after more than 1 newer page was created (verified by scanning every
// session/newPage assignment against its last use). The other coverage
// scripts are untouched: admin/matter reuse a page across many newer
// pages, and they pass as-is.
const harvestedCoverage = [];
const MAX_LIVE_COVERAGE_PAGES = 6;
async function newPage(options = {}, initScript = null) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 }, ...options });
  const page = await context.newPage();
  if (initScript) await page.addInitScript(initScript);
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  coveragePages.push(page);
  // Bound live Chromium pages (see the cap note above): harvest the
  // oldest page's coverage, then close its context.
  while (coveragePages.length > MAX_LIVE_COVERAGE_PAGES) {
    const old = coveragePages.shift();
    try {
      harvestedCoverage.push(...(await old.coverage.stopJSCoverage()));
    } catch {
      // Page already closed (e.g. after a mid-run failure); its ranges are lost.
    }
    try {
      await old.context().close();
    } catch {
      // Already closed; nothing to free.
    }
  }
  // Expected fail-closed responses: 400/401/403/404/409/500/503. The 500s
  // are the deliberately intercepted gate-preview / evaluation / preview
  // failures and the OIDC discovery failure (fake issuer). The
  // net::ERR_FAILED is the deliberately aborted session load (section D).
  page.on("console", (m) => m.type() === "error" && !/status of (400|401|403|404|409|500|503)|net::ERR_FAILED/.test(m.text()) && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(e.message));
  return page;
}
async function session(email, password = PASSWORD) {
  const page = await newPage();
  await page.goto(url);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Matters" }).waitFor();
  return page;
}
// Fresh authentication (step-up) so protected calls are not refused.
async function stepUp(page, password = PASSWORD) {
  await page.goto(`${url}/#/security`);
  await page.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByText(/Confirmed until/).waitFor();
}
async function api(page, method, path, body) {
  const req = page.context().request;
  const sess = await req.get(`${url}/api/auth/session`);
  const { csrfToken } = await sess.json();
  const res = await req.fetch(`${url}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
    data: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok()) throw new Error(`${method} ${path} -> ${res.status()}: ${text}`);
  return text ? JSON.parse(text) : null;
}
// Hash-routed app: goto() to the URL the page is already on is a no-op
// (same-document navigation, no reload, no re-fetch). Reload instead.
async function nav(page, target) {
  if (page.url() === target) await page.reload();
  else await page.goto(target);
}
async function waitNextTotpStep() {
  const now = Date.now();
  await new Promise((r) => setTimeout(r, 30000 - (now % 30000) + 500));
}
const step = (n) => console.log(`  ✓ ${n}`);

let exitCode = 0;
let matterUrl;
let matterId;
let action1Url;
let action2Url;
let samActionUrl;
try {
  // ── A. Demo page WITH coverage (the licensing script's #/demo visit
  //    used a page without startJSCoverage, so App's #/demo branch never
  //    registered). ──────────────────────────────────────────────────────
  const pDemo = await newPage();
  await pDemo.goto(`${url}/#/demo`);
  await pDemo.getByText(/demonstration|demo/i).first().waitFor();
  step("demo page visited on a coverage page");

  // ── B. i18n: navigator language es (fresh context, locale es-ES, no
  //    saved lang) and saved-lang reload after switching to ES. ────────
  const pEs = await newPage({ locale: "es-ES" });
  await pEs.goto(url);
  await pEs.getByRole("button", { name: /Iniciar sesión/i }).waitFor();
  step("navigator language es renders the Spanish sign-in page");
  const pEsReload = await session("casey@demo.invalid");
  await pEsReload.getByRole("button", { name: "ES", exact: true }).click();
  await pEsReload.getByRole("heading", { name: "Casos" }).waitFor();
  await pEsReload.reload();
  await pEsReload.getByRole("heading", { name: "Casos" }).waitFor();
  await pEsReload.getByRole("button", { name: "EN", exact: true }).click();
  await pEsReload.getByRole("heading", { name: "Matters" }).waitFor();
  step("saved language read on reload (ES survives reload, EN switch back)");

  // ── C. i18n: localStorage getItem/setItem throwing (getLang and
  //    setLang catch arms). ────────────────────────────────────────────
  const pStorage = await newPage({}, () => {
    Storage.prototype.getItem = () => { throw new Error("storage unavailable"); };
    Storage.prototype.setItem = () => { throw new Error("storage unavailable"); };
  });
  await pStorage.goto(url);
  await pStorage.getByRole("button", { name: "Sign in" }).waitFor();
  await pStorage.getByLabel("Email").fill("casey@demo.invalid");
  await pStorage.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await pStorage.getByRole("button", { name: "Sign in" }).click();
  await pStorage.getByRole("heading", { name: "Matters" }).waitFor();
  step("app works with localStorage throwing (getLang/setLang fallbacks)");

  // ── D. api.ts: network abort on the session load (api catch + App
  //    session-load catch). ────────────────────────────────────────────
  const pSessAbort = await newPage();
  await pSessAbort.route("**/api/auth/session", (r) => r.abort());
  await pSessAbort.goto(url);
  await pSessAbort.getByRole("button", { name: "Sign in" }).waitFor();
  step("aborted session load falls back to the sign-in page");

  // ── E. api.ts: empty-body 200 on GET /api/matters (data: null arm). ──
  const pEmptyBody = await session("casey@demo.invalid");
  await pEmptyBody.route("**/api/matters", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "" }));
  await pEmptyBody.reload();
  await pEmptyBody.getByRole("heading", { name: "Matters" }).waitFor();
  assert.equal(await pEmptyBody.locator(".empty").count(), 0, "empty body renders the heading with no list rows");
  step("empty-body matters response renders the heading only");

  // ── F. api.ts: non-JSON 200 on GET /api/meta (JSON-parse catch,
  //    data = text). ───────────────────────────────────────────────────
  const pNonJson = await newPage();
  await pNonJson.route("**/api/meta", (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "not json" }));
  await pNonJson.goto(url);
  await pNonJson.getByLabel("Email").fill("casey@demo.invalid");
  await pNonJson.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await pNonJson.getByRole("button", { name: "Sign in" }).click();
  await pNonJson.getByRole("heading", { name: "Matters" }).waitFor();
  step("non-JSON meta response falls back to defaults");

  // ── G. api.ts: 400 with {"error": "plain-string"} on GET /api/matters
  //    (err = {} arm + message fallback). ──────────────────────────────
  const pErrPlain = await session("casey@demo.invalid");
  await pErrPlain.route("**/api/matters", (r) =>
    r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "plain-string" }) }));
  await pErrPlain.reload();
  await pErrPlain.getByText("Request failed (400)").waitFor();
  step("400 with a string error body shows the load error");

  // ── H. api.ts: 400 with non-string code/message (code "ERROR" +
  //    empty-message fallback). ────────────────────────────────────────
  const pErrTypes = await session("casey@demo.invalid");
  await pErrTypes.route("**/api/matters", (r) =>
    r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { code: 123, message: 456 } }) }));
  await pErrTypes.reload();
  await pErrTypes.getByText("Request failed (400)").waitFor();
  step("400 with non-string error code/message shows the load error");

  // ── I. App: OIDC success via an intercepted /api/auth/oidc/start
  //    returning a same-origin authorizationUrl (the fake issuer can
  //    never return one itself). ───────────────────────────────────────
  const pOidcOk = await newPage();
  await pOidcOk.route("**/api/auth/oidc/start", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authorizationUrl: `${url}/#/matters` }) }));
  await pOidcOk.goto(url);
  await pOidcOk.getByRole("button", { name: "Continue with your identity provider" }).click();
  await pOidcOk.waitForURL(/\/\#\/matters$/);
  // The redirect is same-origin, so the hash navigation does not reload
  // the app and the OIDC handler's busy flag stays set: the sign-in
  // button reads "Signing in…" rather than "Sign in". The Email field
  // is the stable proof the login page is showing.
  await pOidcOk.getByLabel("Email").waitFor();
  step("intercepted OIDC start navigates to the returned authorization URL");

  // ── J. App: wrong-password login error + OIDC button failure, ending
  //    on the login error (re-record of the admin script's bad page). ──
  const pLoginFail = await newPage();
  await pLoginFail.goto(url);
  await pLoginFail.getByLabel("Email").fill("casey@demo.invalid");
  await pLoginFail.getByLabel("Password", { exact: true }).fill("wrong-password");
  await pLoginFail.getByRole("button", { name: "Sign in" }).click();
  await pLoginFail.getByText(/incorrect/i).waitFor();
  await pLoginFail.getByRole("button", { name: "Continue with your identity provider" }).click();
  await pLoginFail.getByText(/identity provider|OIDC|discovery|failed|not configured/i).first().waitFor();
  step("wrong-password login rejected; login OIDC button fails closed");

  // ── K. Password reset, re-recorded: request sent, valid token done,
  //    expired token, bogus token — each on a fresh page ENDING on the
  //    resulting state. ────────────────────────────────────────────────
  const pResetSent = await newPage();
  await pResetSent.goto(`${url}/#/reset-password`);
  await pResetSent.getByLabel("Email").fill("quinn@demo.invalid");
  await pResetSent.getByRole("button", { name: "Send reset link" }).click();
  await pResetSent.getByText("a reset link is on its way").waitFor();
  assert.equal(capturedMail.length, 1, "one reset mail captured");
  const token = /token=([A-Za-z0-9_-]+)/.exec(capturedMail[0].text)[1];
  step("reset request sent (page ends on the sent notice)");
  const pResetDone = await newPage();
  await pResetDone.goto(`${url}/#/reset-password?token=${token}`);
  await pResetDone.getByText("Choose a new password").waitFor();
  await pResetDone.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pResetDone.getByLabel("New password again").fill("different-password-1");
  await pResetDone.getByRole("button", { name: "Reset password" }).click();
  await pResetDone.getByText("The two new passwords are different.").waitFor();
  await pResetDone.getByLabel("New password again").fill(NEW_PASSWORD);
  await pResetDone.getByRole("button", { name: "Reset password" }).click();
  await pResetDone.getByText("Your password has been changed. Sign in with your new password.").waitFor();
  step("valid token: mismatch, then done (page ends on the done notice)");
  const pResetExpired = await newPage();
  await pResetExpired.goto(`${url}/#/reset-password`);
  await pResetExpired.getByLabel("Email").fill("casey@demo.invalid");
  await pResetExpired.getByRole("button", { name: "Send reset link" }).click();
  await pResetExpired.getByText("a reset link is on its way").waitFor();
  const token2 = /token=([A-Za-z0-9_-]+)/.exec(capturedMail[capturedMail.length - 1].text)[1];
  // Tokens are immutable by DB trigger (only used_at may change), so an
  // expired token is built by replacing the row with an identical one
  // whose expires_at is in the past — the token itself is unchanged.
  const row = await app.context.store.get("SELECT id, user_id, token_hash, created_at, requested_ip FROM password_reset_tokens WHERE user_id = ?", users["casey@demo.invalid"].id);
  assert.ok(row, "expected a password-reset token row for Casey");
  await app.context.store.run("DELETE FROM password_reset_tokens WHERE id = ?", row.id);
  await app.context.store.run(
    "INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at, requested_ip) VALUES (?, ?, ?, ?, ?, ?)",
    row.id, row.user_id, row.token_hash, row.created_at, new Date(Date.now() - 60000).toISOString(), row.requested_ip,
  );
  await pResetExpired.goto(`${url}/#/reset-password?token=${token2}`);
  await pResetExpired.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pResetExpired.getByLabel("New password again").fill(NEW_PASSWORD);
  await pResetExpired.getByRole("button", { name: "Reset password" }).click();
  await pResetExpired.getByText(/expired/i).waitFor();
  step("expired token error (page ends on the expired error, no request-again click)");
  const pResetInvalid = await newPage();
  await pResetInvalid.goto(`${url}/#/reset-password?token=bogus-token-not-real`);
  await pResetInvalid.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pResetInvalid.getByLabel("New password again").fill(NEW_PASSWORD);
  await pResetInvalid.getByRole("button", { name: "Reset password" }).click();
  await pResetInvalid.getByText("This reset link is not valid. Request a new one.").waitFor();
  step("bogus token error (page ends on the invalid error)");

  // ── L. Voluntary password change via #/account (non-forced
  //    ChangePassword): mismatch, wrong current password, then success
  //    — all on one fresh page ending on the done notice. Uses Pat so
  //    no other section's password is disturbed. ───────────────────────
  const pVoluntary = await session("pat@demo.invalid");
  await nav(pVoluntary, `${url}/#/account`);
  await pVoluntary.getByRole("heading", { name: "Change password", exact: true }).waitFor();
  await pVoluntary.getByText("You will be signed out everywhere and can sign in again with the new password.").waitFor();
  await pVoluntary.getByLabel("Current password").fill(PASSWORD);
  await pVoluntary.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pVoluntary.getByLabel("New password again").fill("different-password-1");
  await pVoluntary.getByRole("button", { name: "Save new password" }).click();
  await pVoluntary.getByText("The two new passwords are different.").waitFor();
  await pVoluntary.getByLabel("Current password").fill("wrong-current-password-1");
  await pVoluntary.getByLabel("New password again").fill(NEW_PASSWORD);
  await pVoluntary.getByRole("button", { name: "Save new password" }).click();
  await pVoluntary.getByText(/incorrect|wrong/i).first().waitFor();
  await pVoluntary.getByLabel("Current password").fill(PASSWORD);
  await pVoluntary.getByRole("button", { name: "Save new password" }).click();
  await pVoluntary.getByText("Password changed. Sign in with your new password.").waitFor();
  step("voluntary change: mismatch, wrong current password, then done");

  // ── M. Forced password change. The admin create flow is exercised
  //    first (pending create, approved by Dana), but since F11 it no
  //    longer sets a password: Temp enrols with a self-chosen password
  //    and never sees the forced page (the admin script's enrolment
  //    coverage drives that path). The forced-change pages therefore use
  //    Fran, seeded with the must-change flag the way the deployment CLI
  //    seeds the bootstrap administrator. Mismatch on one fresh page
  //    ending on the forced form with the error; sign-out on a second
  //    fresh page. The change never completes here, so Fran's seeded
  //    password stays current for both pages. ─────────────────────────
  const pAdminSetup = await session("admin@demo.invalid");
  await pAdminSetup.goto(`${url}/#/admin`);
  await pAdminSetup.getByText("Riley Reviewer").waitFor();
  await pAdminSetup.getByLabel("Name", { exact: true }).fill("Temp Test");
  await pAdminSetup.getByLabel("Email", { exact: true }).fill("temp@demo.invalid");
  // F11: the create form has no password field at all.
  assert.equal(await pAdminSetup.getByLabel("Initial password").count(), 0, "F11: no Initial password field on the create form");
  await pAdminSetup.getByRole("button", { name: "Create account" }).click();
  await pAdminSetup.getByText("Account created.").waitFor();
  const pDanaApproveTemp = await session("dana@demo.invalid");
  await pDanaApproveTemp.goto(`${url}/#/admin`);
  await pDanaApproveTemp.getByRole("tab", { name: "Pending approvals" }).click();
  pDanaApproveTemp.once("dialog", (d) => d.accept("Temp account approved."));
  await pDanaApproveTemp.locator("li", { hasText: "account/create" }).getByRole("button", { name: "Approve", exact: true }).click();
  await pDanaApproveTemp.getByText("Request approved and applied.").waitFor();
  const pForcedMismatch = await newPage();
  await pForcedMismatch.goto(url);
  await pForcedMismatch.getByLabel("Email").fill("fran@demo.invalid");
  await pForcedMismatch.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await pForcedMismatch.getByRole("button", { name: "Sign in" }).click();
  await pForcedMismatch.getByText("someone else set your current password").waitFor();
  await pForcedMismatch.getByLabel("Current password").fill(PASSWORD);
  await pForcedMismatch.getByLabel("New password", { exact: true }).fill("temp-chosen-password-1");
  await pForcedMismatch.getByLabel("New password again").fill("different-password-1");
  await pForcedMismatch.getByRole("button", { name: "Save new password" }).click();
  await pForcedMismatch.getByText("The two new passwords are different.").waitFor();
  step("forced change: mismatch error (page ends on the forced form)");
  const pForcedSignOut = await newPage();
  await pForcedSignOut.goto(url);
  await pForcedSignOut.getByLabel("Email").fill("fran@demo.invalid");
  await pForcedSignOut.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await pForcedSignOut.getByRole("button", { name: "Sign in" }).click();
  await pForcedSignOut.getByText("someone else set your current password").waitFor();
  await pForcedSignOut.getByRole("button", { name: "Sign out" }).click();
  await pForcedSignOut.getByLabel("Email").waitFor();
  step("forced change: sign-out button returns to the sign-in page");

  // ── N. TOTP: Uma opens the enrol form and leaves it visible (the
  //    secret is shown); Tess enrols, then a fresh Tess page steps up
  //    with password + a real TOTP code and ends on #/security. ───────
  const pTotpEnrol = await session("uma@demo.invalid");
  await nav(pTotpEnrol, `${url}/#/security`);
  await pTotpEnrol.getByRole("button", { name: "Set up authenticator app" }).click();
  await pTotpEnrol.getByText(/Secret — enter it in your authenticator app/).waitFor();
  assert.ok((await pTotpEnrol.locator("code").first().innerText()).length > 0, "enrol secret shown");
  step("TOTP enrol form visible with the secret (page ends there)");
  const pTessSetup = await session("tess@demo.invalid");
  await nav(pTessSetup, `${url}/#/security`);
  await pTessSetup.getByRole("button", { name: "Set up authenticator app" }).click();
  await pTessSetup.getByText(/Secret — enter it in your authenticator app/).waitFor();
  const tessSecret = await pTessSetup.locator("code").first().innerText();
  await waitNextTotpStep();
  await pTessSetup.getByLabel("Code from your authenticator app").fill(totpCode(tessSecret, Date.now()));
  await pTessSetup.getByRole("button", { name: "Verify and enable" }).click();
  await pTessSetup.getByText("Two-factor authentication enabled.").waitFor();
  step("Tess enrolled TOTP with a real code");
  const pTotpStepUp = await newPage();
  await pTotpStepUp.goto(url);
  await pTotpStepUp.getByLabel("Email").fill("tess@demo.invalid");
  await pTotpStepUp.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await waitNextTotpStep();
  await pTotpStepUp.getByLabel("Authenticator code").fill(totpCode(tessSecret, Date.now()));
  await pTotpStepUp.getByRole("button", { name: "Sign in" }).click();
  await pTotpStepUp.getByRole("heading", { name: "Matters" }).waitFor();
  await pTotpStepUp.goto(`${url}/#/security`);
  await pTotpStepUp.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await pTotpStepUp.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await waitNextTotpStep();
  await pTotpStepUp.getByLabel("Authenticator code").fill(totpCode(tessSecret, Date.now()));
  await pTotpStepUp.getByRole("button", { name: "Confirm" }).click();
  await pTotpStepUp.getByText(/Confirmed until/).waitFor();
  step("step-up with password + TOTP code (page ends on #/security)");

  // ── O. Matter + action setup (UI, as in the matter script). ────────
  const cw = await session("casey@demo.invalid");
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Gap coverage matter");
  await cw.locator("#m-category").selectOption("immigration");
  await cw.getByLabel("Client name").fill("Jordan Example");
  await cw.getByLabel("What happened").fill("Gap coverage synthetic matter. Synthetic.");
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  matterUrl = cw.url();
  matterId = matterUrl.split("/matters/")[1].split("/")[0];
  await cw.getByText("No actions yet.").waitFor();
  step("caseworker opened the gap matter");
  // Action 1: blank draft with a phone finding, submitted, approved,
  // then executed and delivered (for replay + evaluation details).
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Notice to quit — heat");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, please call us at 555-201-3344 about the heating. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  action1Url = cw.url();
  step("action 1 drafted and submitted");
  const rv = await session("riley@demo.invalid");
  await nav(rv, action1Url);
  await rv.getByLabel("Your reasoning").fill("Accurate statement of the client's options.");
  await rv.getByRole("button", { name: "Approve", exact: true }).click();
  await rv.getByText("Approved.", { exact: true }).waitFor();
  // The phone finding needs a redaction review before the gate is
  // PERMIT; clearing it here lets the caseworker execute below. A clear
  // requires every finding to be acknowledged first (the server
  // rejects an unacknowledged clear with FINDINGS_NOT_ACKNOWLEDGED).
  await rv.locator("label.check", { hasText: "555-201-3344" }).locator("input").check();
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  step("reviewer approved action 1 and cleared the redaction review (page ends on the approved action)");
  await stepUp(cw);
  await nav(cw, action1Url);
  await cw.getByText("Every condition is met.").waitFor();
  await cw.getByRole("button", { name: "Release to Jordan Example" }).click();
  await cw.getByText(/Released\. Authorization will be checked once more|Released and delivered/).first().waitFor();
  await app.tick();
  await cw.locator(".status", { hasText: "Delivered" }).first().waitFor({ timeout: 20000 });
  await cw.locator(".receipt").getByText("Signed receipt").waitFor();
  step("caseworker executed action 1; it delivered");
  // Action 2 (draft, stays a draft): overlapping findings — an SSN
  // inside an email address, so the second finding starts before the
  // first ends and renderFindings' `continue` fires. Then the keyboard
  // toggle: focus the finding mark and press Enter.
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Overlap probe");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, reach the client at 078-05-1120@example.com about the file. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).waitFor();
  action2Url = cw.url();
  const detail2 = await api(cw, "GET", `/api/actions/${action2Url.split("/actions/")[1]}`);
  const overlap = detail2.findings.filter((f) => f.start === detail2.findings[0]?.start);
  assert.ok(detail2.findings.length >= 2, `expected >=2 findings, got ${detail2.findings.length}`);
  assert.ok(overlap.length >= 2 || detail2.findings.some((f, i) => i > 0 && f.start < detail2.findings[i - 1].end),
    `expected overlapping findings: ${JSON.stringify(detail2.findings)}`);
  assert.equal(await cw.locator("mark.finding").count(), 1, "the overlapping finding is skipped in the render");
  await cw.locator("mark.finding").first().focus();
  await cw.keyboard.press("Enter");
  assert.equal(await cw.locator("mark.finding").first().getAttribute("aria-pressed"), "true", "Enter toggles the finding selection");
  await cw.getByRole("button", { name: /Redact selected/ }).waitFor();
  step("overlapping findings rendered once; Enter on a finding toggles it (page ends on the draft)");
  // Human recommendation -> draft from suggestion (the NewActionForm
  // initial/draft-from-suggestion heading), ending with the form open.
  await api(cw, "POST", `/api/matters/${matterId}/recommendations`, {
    summary: "Release the tenancy file to the housing authority",
    rationale: "The authority asked for the file to decide the benefit claim.",
    proposedActionType: "release_records_to_third_party",
    proposedRecipientKind: "third_party",
    draftContent: "Dear Housing Authority, the client's file follows. SSN 078-05-1120. Synthetic text.",
    risks: ["Contains the client's Social Security number", "Contains a phone number"],
  });
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "Use as a draft" }).first().click();
  await cw.getByText("Draft an action from this suggestion").waitFor();
  await cw.getByLabel("Title").waitFor();
  step("draft-from-suggestion form open (page ends on the form)");
  // Sam (dual role) proposes an action: the proposer note shows.
  const sam = await session("sam@demo.invalid");
  await nav(sam, matterUrl);
  await sam.getByRole("button", { name: "Draft an action" }).click();
  await sam.getByLabel("Title").fill("Sam draft — intake note");
  await sam.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await sam.getByLabel("Document to release").fill("Dear Jordan Example, intake note. Synthetic text.");
  await sam.getByRole("button", { name: "Save draft" }).click();
  await sam.getByRole("button", { name: "Submit for approval" }).click();
  await sam.getByText("You proposed this action, so another reviewer must decide.").waitFor();
  samActionUrl = sam.url();
  step("dual-role proposer sees the proposer note (page ends there)");
  // Admin execute denied: Dana clicks "Execute as administrator" on
  // Sam's submitted action. The server returns a real 403 with a
  // decision body, which api() returns instead of throwing.
  const danaExec = await session("admin@demo.invalid");
  await danaExec.goto(samActionUrl);
  await stepUp(danaExec);
  await danaExec.goto(samActionUrl);
  await danaExec.getByRole("button", { name: "Execute as administrator" }).click();
  await danaExec.getByText("Not released. The decision and its reasons were recorded.").waitFor();
  await danaExec.getByText("Your role cannot release this kind of action under the policy.").first().waitFor();
  step("admin execute denied (page ends on the denial)");
  // Gate-preview load error: intercept the preview GET to 500. Must
  // use a NON-settled action: the preview loader skips the fetch for
  // settled actions (settled ? Promise.resolve(null) : get(...)), so
  // Sam's submitted action is the target, not the delivered action 1.
  const pGateErr = await session("riley@demo.invalid");
  await pGateErr.route(`**/api/actions/${samActionUrl.split("/actions/")[1]}/gate-preview`, (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "preview failed" } }) }));
  await pGateErr.goto(samActionUrl);
  await pGateErr.getByText("preview failed").waitFor();
  step("gate-preview 500 shows the preview load error");
  // Evaluation-details load error: intercept the evaluation GET to 500,
  // then open Details on the delivered action.
  const pEvalErr = await session("riley@demo.invalid");
  await pEvalErr.route("**/api/evaluations/*", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "evaluation failed" } }) }));
  await pEvalErr.goto(action1Url);
  await pEvalErr.getByRole("button", { name: "Details" }).first().click();
  await pEvalErr.getByText("evaluation failed").waitFor();
  step("evaluation-details 500 shows the error");
  // Replay + evaluation details, re-recorded on a fresh page ending on
  // the delivered action with the details open.
  const pReplay = await session("riley@demo.invalid");
  await pReplay.goto(action1Url);
  await pReplay.getByRole("button", { name: "Replay" }).first().click();
  await pReplay.getByText("Replay matched the recorded decision.").waitFor();
  await pReplay.getByRole("button", { name: "Details" }).first().click();
  await pReplay.getByText(/Stored hash/).waitFor();
  await pReplay.getByText(/signature check: valid/).waitFor();
  step("replay matched; evaluation details shown (page ends there)");

  // ── P. Consent with no recipient and no expiry (the hasRecipient /
  //    expiresAt false arms), ending on the consent list showing
  //    "any recipient". ───────────────────────────────────────────────
  const pConsent = await session("casey@demo.invalid");
  await nav(pConsent, matterUrl);
  await pConsent.getByRole("tab", { name: "Consent" }).click();
  await pConsent.locator("label.check", { hasText: "Letter to client" }).locator("input").check();
  await pConsent.getByLabel("Evidence reference").fill("gap-consent-ref-1");
  await pConsent.getByRole("button", { name: "Record consent" }).click();
  await pConsent.getByText("Consent recorded.").waitFor();
  await pConsent.getByText(/any recipient/i).first().waitFor();
  step("consent recorded with no recipient and no expiry (page ends on the list)");

  // ── Q. ACL tab as a non-admin (users loader null -> raw ids shown),
  //    re-recorded on a fresh page ending on the Access tab. Setup: the
  //    admin enables the wall, grants Riley, then disables the wall so
  //    the grant stays but the matter stays visible to Casey. ─────────
  const pAclSetup = await session("admin@demo.invalid");
  await nav(pAclSetup, matterUrl);
  await pAclSetup.getByRole("tab", { name: "Access" }).click();
  await pAclSetup.getByRole("button", { name: "Enable ethical wall" }).click();
  await pAclSetup.getByText("Ethical wall is on.").waitFor();
  await pAclSetup.locator("#acl-user").selectOption(users["riley@demo.invalid"].id);
  await pAclSetup.getByRole("button", { name: "Grant access" }).click();
  await pAclSetup.getByText("Access granted.").waitFor();
  await pAclSetup.getByRole("button", { name: "Disable ethical wall" }).click();
  await pAclSetup.getByText("Ethical wall is off").waitFor();
  const pAcl = await session("casey@demo.invalid");
  await nav(pAcl, matterUrl);
  await pAcl.getByRole("tab", { name: "Access" }).click();
  assert.equal(await pAcl.getByRole("button", { name: "Enable ethical wall" }).count(), 0, "caseworker sees no wall controls");
  assert.equal(await pAcl.getByRole("button", { name: "Grant access" }).count(), 0, "caseworker sees no grant controls");
  await pAcl.getByText(users["riley@demo.invalid"].id).waitFor();
  step("ACL tab as caseworker: raw user ids shown, no manage controls");

  // ── R. Manifest preview on a REAL (non-synthetic) matter, then close
  //    it (the preview-close arm), ending on the evidence tab. ────────
  const pPreviewClose = await session("avery@demo.invalid");
  await nav(pPreviewClose, matterUrl);
  await pPreviewClose.getByRole("tab", { name: "Evidence" }).click();
  await pPreviewClose.getByRole("button", { name: "Preview package manifest" }).click();
  await pPreviewClose.getByText(/Real data/).waitFor();
  await pPreviewClose.getByRole("button", { name: "Hide preview" }).click();
  await pPreviewClose.getByText(/Real data/).waitFor({ state: "detached" }).catch(() => {});
  assert.equal(await pPreviewClose.locator(".manifest-preview").count(), 0, "preview closed");
  step("real-matter manifest previewed, then closed (page ends on the evidence tab)");
  // ── S. Evidence-preview load error: intercept the preview GET to 500.
  const pPreviewErr = await session("avery@demo.invalid");
  await pPreviewErr.route(`**/api/matters/${matterId}/evidence-package?mode=full`, (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "preview failed" } }) }));
  await nav(pPreviewErr, matterUrl);
  await pPreviewErr.getByRole("tab", { name: "Evidence" }).click();
  await pPreviewErr.getByRole("button", { name: "Preview package manifest" }).click();
  await pPreviewErr.getByText("preview failed").waitFor();
  step("evidence-preview 500 shows the preview error notice");
  // ── T. Evidence-download failures and the no-content-disposition
  //    success (api.ts download arms). ────────────────────────────────
  const pDl404Text = await session("avery@demo.invalid");
  await pDl404Text.route(`**/api/matters/${matterId}/evidence-package?mode=full`, (r) =>
    r.fulfill({ status: 404, contentType: "text/plain", body: "not found" }));
  await nav(pDl404Text, matterUrl);
  await pDl404Text.getByRole("tab", { name: "Evidence" }).click();
  await pDl404Text.getByRole("button", { name: "Download evidence package" }).click();
  await pDl404Text.getByText("Download failed (404)").waitFor();
  step("download 404 plain-text keeps the default message");
  const pDl404Json = await session("avery@demo.invalid");
  await pDl404Json.route(`**/api/matters/${matterId}/evidence-package?mode=full`, (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { message: "gone" } }) }));
  await nav(pDl404Json, matterUrl);
  await pDl404Json.getByRole("tab", { name: "Evidence" }).click();
  await pDl404Json.getByRole("button", { name: "Download evidence package" }).click();
  await pDl404Json.getByText("gone").waitFor();
  step("download 404 JSON shows the body message");
  const pDlNoDisp = await session("avery@demo.invalid");
  await pDlNoDisp.route(`**/api/matters/${matterId}/evidence-package?mode=full`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ synthetic: true }) }));
  await nav(pDlNoDisp, matterUrl);
  await pDlNoDisp.getByRole("tab", { name: "Evidence" }).click();
  const [dl] = await Promise.all([
    pDlNoDisp.waitForEvent("download"),
    pDlNoDisp.getByRole("button", { name: "Download evidence package" }).click(),
  ]);
  assert.equal(dl.suggestedFilename(), "evidence.json", "no content-disposition -> fallback filename");
  step("download without content-disposition uses the fallback filename");

  // ── U. Hash-chain breakage: tamper one matter event's payload, then
  //    view the matter Timeline tab and the Audit chains tab, each on a
  //    fresh page ending on the broken state. The events table is
  //    append-only (a BEFORE UPDATE OR DELETE trigger raises
  //    "table events is append-only"), so the tamper drops that trigger
  //    in this disposable test database, updates the row, and recreates
  //    the trigger — the product code is untouched; only the test's own
  //    disposable data is tampered, exactly as the admin script ages
  //    sessions and reset-token rows to build its states. ────────────
  const evRow = await app.context.store.get("SELECT event_id FROM events WHERE scope = ? ORDER BY seq ASC LIMIT 1", `matter:${matterId}`);
  assert.ok(evRow, "expected a matter event to tamper");
  await app.context.store.run("DROP TRIGGER events_no_change ON events");
  await app.context.store.run("UPDATE events SET payload_json = ? WHERE event_id = ?", '{"tampered":true}', evRow.event_id);
  await app.context.store.run("CREATE TRIGGER events_no_change BEFORE UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION forbid_change()");
  const pChainMatter = await session("casey@demo.invalid");
  await nav(pChainMatter, matterUrl);
  await pChainMatter.getByRole("tab", { name: "Timeline" }).click();
  await pChainMatter.getByText(/Hash chain broken/).waitFor();
  step("matter timeline shows the broken chain (page ends there)");
  const pChainAudit = await session("avery@demo.invalid");
  await pChainAudit.goto(`${url}/#/audit`);
  await pChainAudit.getByText(/chain\(s\) failed verification/).waitFor();
  await pChainAudit.locator(".verdict-block").first().waitFor();
  step("audit chains tab shows the broken chain (page ends there)");

  // ── V. Policy integrity failure + policy details + invalid JSON /
  //    invalid definition notices + empty-prompt approve + restricted
  //    roles. First create v2 (so a clean version exists to expand),
  //    then tamper v1's definition_hash. ──────────────────────────────
  const pPolSetup = await session("admin@demo.invalid");
  await pPolSetup.goto(`${url}/#/admin`);
  await pPolSetup.getByRole("tab", { name: "Release policy" }).click();
  await pPolSetup.getByRole("button", { name: "Start from the version in force" }).click();
  await pPolSetup.getByRole("button", { name: "Create version" }).click();
  await pPolSetup.getByText(/Version 2 created/).waitFor();
  const pDanaPol = await session("dana@demo.invalid");
  await pDanaPol.goto(`${url}/#/admin`);
  await pDanaPol.getByRole("tab", { name: "Pending approvals" }).click();
  pDanaPol.once("dialog", (d) => d.accept("Version 2 approved."));
  await pDanaPol.locator("li", { hasText: "policy/create" }).getByRole("button", { name: "Approve", exact: true }).click();
  await pDanaPol.getByText("Request approved and applied.").waitFor();
  const polRow = await app.context.store.get("SELECT policy_id, version FROM policy_versions ORDER BY version ASC LIMIT 1");
  assert.ok(polRow, "expected a policy version to tamper");
  // policy_versions is append-only too (same forbid_change trigger), so
  // the tamper drops it in this disposable test database, updates the
  // row's definition_hash copy, and recreates the trigger. The sealed
  // record in record_json is untouched, so only the integrity check
  // (recordHash vs row hash) breaks — which is exactly the state under
  // test.
  await app.context.store.run("DROP TRIGGER policy_versions_no_change ON policy_versions");
  await app.context.store.run("UPDATE policy_versions SET definition_hash = ? WHERE policy_id = ? AND version = ?",
    "0000000000000000000000000000000000000000000000000000000000000000", polRow.policy_id, polRow.version);
  await app.context.store.run("CREATE TRIGGER policy_versions_no_change BEFORE UPDATE OR DELETE ON policy_versions FOR EACH ROW EXECUTE FUNCTION forbid_change()");
  const pPolicyPage = await session("casey@demo.invalid");
  await pPolicyPage.goto(`${url}/#/policy`);
  await pPolicyPage.getByText(/integrity/i).first().waitFor();
  step("policy page shows the integrity failure (page ends there)");
  const pAdminPol = await session("admin@demo.invalid");
  await nav(pAdminPol, `${url}/#/admin`);
  await pAdminPol.getByRole("tab", { name: "Release policy" }).click();
  await pAdminPol.getByText("INTEGRITY FAILURE").waitFor();
  await pAdminPol.locator("li", { hasText: "INTEGRITY FAILURE" }).getByRole("button", { name: "Details" }).click();
  await pAdminPol.getByText("Integrity check FAILED.").waitFor();
  step("admin policies tab shows INTEGRITY FAILURE and the details panel (page ends there)");
  // Invalid JSON + invalid definition notices, re-recorded on fresh
  // pages ending on the notices.
  const pPolJson = await session("admin@demo.invalid");
  await pPolJson.goto(`${url}/#/admin`);
  await pPolJson.getByRole("tab", { name: "Release policy" }).click();
  await pPolJson.locator("textarea.code-input").fill("{not json");
  await pPolJson.getByRole("button", { name: "Create version" }).click();
  await pPolJson.getByText("The policy is not valid JSON.").waitFor();
  step("policy invalid-JSON notice (page ends there)");
  const pPolDef = await session("admin@demo.invalid");
  await pPolDef.goto(`${url}/#/admin`);
  await pPolDef.getByRole("tab", { name: "Release policy" }).click();
  await pPolDef.locator("textarea.code-input").fill("{}");
  await pPolDef.getByRole("button", { name: "Create version" }).click();
  await pPolDef.getByText("The policy definition is invalid.").waitFor();
  await pPolDef.locator(".notice-error li").first().waitFor();
  step("policy invalid-definition notice with the errors list (page ends there)");
  // Admin users reset form, re-recorded: file the reset, then Dana
  // approves it on a fresh page ending on the approval notice.
  const pAdminReset = await session("admin@demo.invalid");
  await pAdminReset.goto(`${url}/#/admin`);
  await pAdminReset.locator("tr", { hasText: "Temp Test" }).getByRole("button", { name: "Reset password" }).click();
  // F11: the reset form sets no password — the admin only files the
  // request; on approval the person enrols a new password themselves.
  assert.equal(await pAdminReset.getByLabel("New password", { exact: true }).count(), 0, "F11: no New password field on the reset form");
  await pAdminReset.getByRole("button", { name: "Request password reset" }).click();
  await pAdminReset.getByText("Password reset requested for Temp Test.").waitFor();
  step("admin users reset form filed (page ends on the notice)");
  const pDanaReset = await session("dana@demo.invalid");
  await pDanaReset.goto(`${url}/#/admin`);
  await pDanaReset.getByRole("tab", { name: "Pending approvals" }).click();
  pDanaReset.once("dialog", (d) => d.accept("Reset approved."));
  await pDanaReset.locator("li", { hasText: "account/password" }).getByRole("button", { name: "Approve", exact: true }).click();
  await pDanaReset.getByText("Request approved and applied.").waitFor();
  step("second admin approved the reset (page ends there)");
  // Empty-prompt approve (accept with an empty string): the change
  // stays pending. The admin script covers the dismiss case; this is
  // the empty-accept case on the same branch.
  const pEmptyReason = await session("admin@demo.invalid");
  await pEmptyReason.goto(`${url}/#/admin`);
  await pEmptyReason.locator("tr", { hasText: "Riley Reviewer" }).getByLabel("Caseworker").click();
  await pEmptyReason.getByText("Roles updated for Riley Reviewer.").waitFor();
  const pDanaEmpty = await session("dana@demo.invalid");
  await pDanaEmpty.goto(`${url}/#/admin`);
  await pDanaEmpty.getByRole("tab", { name: "Pending approvals" }).click();
  pDanaEmpty.once("dialog", (d) => d.accept(""));
  await pDanaEmpty.locator("li", { hasText: "account/update" }).getByRole("button", { name: "Approve", exact: true }).click();
  await pDanaEmpty.getByText("account/update").waitFor();
  assert.ok(await pDanaEmpty.locator("li", { hasText: "account/update" }).count() >= 1, "empty-prompt approve leaves the change pending");
  step("empty-prompt approve is a no-op (page ends on the pending list)");
  // Restricted roles, re-recorded on fresh pages ending on each state.
  const pAuditorAdmin = await session("avery@demo.invalid");
  await pAuditorAdmin.goto(`${url}/#/admin`);
  await pAuditorAdmin.getByRole("tab", { name: "Signing keys" }).waitFor();
  assert.equal(await pAuditorAdmin.getByRole("tab").count(), 1, "auditor sees only the keys tab");
  step("auditor admin page: keys tab only (page ends there)");
  const pCwAudit = await session("casey@demo.invalid");
  await pCwAudit.goto(`${url}/#/audit`);
  await pCwAudit.getByRole("heading", { name: "Audit" }).waitFor();
  assert.equal(await pCwAudit.getByRole("tab").count(), 0, "caseworker sees no audit tabs");
  step("caseworker audit page: no tabs (page ends there)");

  // ── W. Verify variants, each on a fresh auditor page ending on the
  //    report (or the error). Fixture + keys verified offline against
  //    dist/src/server/verify-core.js (see the coverage log). ─────────
  const fixture = JSON.parse(readFileSync(join(root, "evidence", "v19", "conformance", "v2-002.json"), "utf8"));
  const keysFixture = readFileSync(join(root, "tests", "fixtures", "tsa", "v2-package-cms-trusted-keys.json"), "utf8");
  const vEmpty = join(downloads, "v-empty.json");
  writeFileSync(vEmpty, "{}");
  const vNull = join(downloads, "v-null.json");
  writeFileSync(vNull, "null");
  const vEmptyKeys = join(downloads, "v-empty-keys.json");
  writeFileSync(vEmptyKeys, "[]");
  const vTampered = join(downloads, "v-tampered.json");
  const tampered = JSON.parse(JSON.stringify(fixture));
  delete tampered.manifest.payload.institution;
  delete tampered.manifest.payload.generatedAt;
  writeFileSync(vTampered, JSON.stringify(tampered));
  const vFixture = join(downloads, "v-fixture.json");
  writeFileSync(vFixture, JSON.stringify(fixture));
  const vKeys = join(downloads, "v-keys.json");
  writeFileSync(vKeys, keysFixture);
  const vMalformed = join(downloads, "v-malformed.json");
  writeFileSync(vMalformed, "{not json");
  async function verifyAs(pkgPath, keysPath) {
    const p = await session("avery@demo.invalid");
    await p.goto(`${url}/#/verify`);
    await p.getByLabel("Evidence package (.json)").setInputFiles(pkgPath);
    if (keysPath) await p.getByLabel("Public keys file", { exact: true }).setInputFiles(keysPath);
    await p.getByRole("button", { name: "Verify package" }).click();
    return p;
  }
  const pVEmpty = await verifyAs(vEmpty, vKeys);
  await pVEmpty.getByText("Not valid: 1 problem, 0 warnings.").waitFor();
  step("verify {}: 1 problem, incomplete rows (page ends on the report)");
  const pVNull = await verifyAs(vNull, vKeys);
  await pVNull.getByText("Not valid: 1 problem, 0 warnings.").waitFor();
  await pVNull.getByText(/Incomplete/i).first().waitFor();
  step("verify null: 1 problem, incomplete row (page ends on the report)");
  const pVFixture = await verifyAs(vFixture, vKeys);
  await pVFixture.getByText("Valid: 0 problems").waitFor();
  step("verify conformance fixture + fixture keys: valid (page ends on the report)");
  const pVEmptyKeys = await verifyAs(vFixture, vEmptyKeys);
  await pVEmptyKeys.getByText("Not valid: 2 problems").waitFor();
  step("verify fixture + empty keys: 2 problems (page ends on the report)");
  const pVTampered = await verifyAs(vTampered, vKeys);
  await pVTampered.getByText("Not valid").waitFor();
  step("verify tampered manifest (no institution/generatedAt): not valid (page ends on the report)");
  const pVMalformed = await verifyAs(vMalformed, vKeys);
  await pVMalformed.getByText(/not valid evidence JSON/i).waitFor();
  step("verify malformed JSON: not-valid-JSON error (page ends on the error)");

  assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join(" | ")}`);
} catch (e) {
  console.error(e);
  exitCode = 1;
} finally {
  if (JS_COVERAGE) {
    const all = [...harvestedCoverage];
    for (const page of coveragePages) {
      try {
        all.push(...(await page.coverage.stopJSCoverage()));
      } catch {
        // Page already closed (e.g. after a mid-run failure); its ranges are lost.
      }
    }
    mkdirSync(dirname(JS_COVERAGE_OUT), { recursive: true });
    writeFileSync(JS_COVERAGE_OUT, `${JSON.stringify(all, null, 2)}\n`);
    console.log(`js coverage: ${all.length} entries -> ${JS_COVERAGE_OUT}`);
  }
  await browser.close();
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(exitCode);
