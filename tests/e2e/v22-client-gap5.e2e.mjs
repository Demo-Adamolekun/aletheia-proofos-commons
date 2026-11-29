// v22 client-coverage gap5 script: flips the remaining reachable branches
// the 9-input merge (77.3%) leaves uncovered.
//
// Mechanism (established by micro-experiments + a live probe in this round):
// V8's precise coverage materialises the alternate-arm range of a ?? / || /
// && / ternary / catch ONLY when the function evaluates BOTH paths within a
// single bundle-load (one page instance). Rendering the two paths on
// separate pages (the gap3/gap4 "one fresh page per section" design) never
// flips them — which is why the "ARTIFACT" arms stayed 0 despite rendering.
// This script therefore drives BOTH paths of each target on ONE page
// (SPA navigation and logout/login keep the same bundle instance; a full
// reload or a new page starts a new instance).
//
// Sections:
//   S0  Matters empty list, canCreate true + false (one page, before setup)
//   S1  messages.ts EN labels: gate preview + evaluations + findings with
//       known AND unknown values on one action page (reviewer)
//   S2  messages.ts ES labels: same data on one ES page
//   S3  roleLabel + recipientLabel + findingLabel via a patched /api/policies
//       (EN page + ES page)
//   S4  App: login error matrix (abort / JSON+details / plain-text / success),
//       TOTP login with code, forced + voluntary password change, nav
//       permission chains for two roles, reload-while-logged-in, #/demo,
//       OIDC failure then success — all on ONE page
//   S5  api.ts: 403 matrix on one action page (400 / 403-no-decision /
//       403-with-decision) + download matrix on one matter page
//       (200+filename / 200-no-disposition / 404 JSON / 404 text)
//   S6  Action clusters on one page: approvals in every state, redaction
//       reviews cleared/changes, receipts DELIVERED/HALTED/FAILED, waiting
//       outbox variants, replay matched/mismatch, content null vs present,
//       proposer note, keyboard Enter + Space, EvaluationDetails signatures
//   S7  Matter clusters on one page: section conditions for two roles,
//       consent form with/without recipient + expiry (+ a failed submit),
//       draft-from-suggestion vs blank draft, consent status/method
//       fallbacks, manifest real vs synthetic, preview load fail + success,
//       replay matched/mismatch, chain valid/broken/empty-errors, ACL
//       admin + non-admin, revoke condition
//
// Run (from the repo root, with the non-minified coverage bundle in
// dist/web/assets/app.js):
//   ALETHEIA_E2E_POSTGRES_URL=postgres://postgres@127.0.0.1:5433/aletheia_cov5 \
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=evidence/v22/coverage/client-js-coverage-gap5.json \
//   node tests/e2e/v22-client-gap5.e2e.mjs
//
// Chromium only (JS coverage is a CDP feature). Synthetic data only.
// The server is opened with worker:false: nothing dispatches until the
// test calls app.tick(). Direct API calls are setup only; every covered
// UI state is reached through the browser.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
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
const NEW_PASSWORD = "e2e-new-password-456";
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v22-gap5-"));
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

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v22", "coverage", "client-js-coverage-gap5.json");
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
let url = "";
let appB = null;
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
// Login on an EXISTING page (keeps the same bundle instance): the page must
// currently show the login form.
async function loginOnPage(page, email, password = PASSWORD, totp = "") {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  if (totp) await page.getByLabel("Authenticator code").fill(totp);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Matters" }).waitFor();
}
async function logout(page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email").waitFor();
}
async function stepUp(page, password = PASSWORD) {
  await page.goto(`${url}/#/security`);
  await page.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByText(/Confirmed until/).waitFor();
}
async function nav(page, target) {
  if (page.url() === target) await page.reload();
  else await page.goto(target);
}
const step = (n) => console.log(`  ✓ ${n}`);
async function patchJson(page, pattern, patch) {
  await page.route(pattern, async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    patch(body);
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
}
async function waitNextTotpStep() {
  const now = Date.now();
  await new Promise((r) => setTimeout(r, 30000 - (now % 30000) + 500));
}
const nowIso = () => new Date().toISOString();
const soonIso = (ms) => new Date(Date.now() + ms).toISOString();

let exitCode = 0;
let matterUrl;
let matterId;
let action1Url;
let action1Id;
let draft2Url;
let draft2Id;
let draft3Url;
let draft3Id;
let matter2Url;
let matter2Id;
let users = {};
let tessSecret = "";
try {
  const serverB = await openE2EServer({
    root,
    env: {
      ALETHEIA_DATA_DIR: dir,
      ALETHEIA_INSTITUTION_NAME: "Gap5 Coverage (synthetic)",
      ALETHEIA_OIDC_ISSUER: "https://idp.example.invalid",
      ALETHEIA_OIDC_CLIENT_ID: "aletheia-test",
      ALETHEIA_OIDC_CLIENT_SECRET: "e2e-test-secret-not-real",
      ALETHEIA_OIDC_REDIRECT_URI: "http://127.0.0.1/callback",
    },
    options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
    admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
    worker: false,
    logger: jsonLogger(process.stdout, true),
    mailer: capturingMailer,
  });
  appB = serverB.app;
  const app = appB;
  const sys = { kind: "system", userId: null };
  for (const [email, name, roles, extra] of [
    ["dana@demo.invalid", "Dana Admin", ["admin"], {}],
    ["casey@demo.invalid", "Casey Caseworker", ["caseworker"], {}],
    ["riley@demo.invalid", "Riley Reviewer", ["reviewer"], {}],
    ["avery@demo.invalid", "Avery Auditor", ["auditor"], {}],
    ["quinn@demo.invalid", "Quinn Caseworker", ["caseworker"], {}],
    ["uma@demo.invalid", "Uma Caseworker", ["caseworker"], {}],
    ["tess@demo.invalid", "Tess Caseworker", ["caseworker"], {}],
    ["ford@demo.invalid", "Ford Forced", ["caseworker"], { passwordChangeRequired: true }],
    ["dual@demo.invalid", "Dual Caseworker-Reviewer", ["caseworker", "reviewer"], {}],
  ]) {
    users[email] = await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD, ...extra }, sys);
  }
  url = (await app.listen(0, "localhost")).url;
  console.log(`server B ${url}`);

  // ── S0. Matters empty list, canCreate true + false, ONE page. ───────
  // Must run before any matter exists.
  const pEmpty = await session("casey@demo.invalid");
  await pEmpty.getByText("No matters yet.").waitFor().catch(() => {});
  await pEmpty.getByText(/Open one to begin/).waitFor();
  await logout(pEmpty);
  await loginOnPage(pEmpty, "avery@demo.invalid");
  await pEmpty.getByText("No matters yet.").waitFor().catch(() => {});
  await pEmpty.getByText("A caseworker opens matters.").waitFor();
  step("empty matters list for a creator and a non-creator on one page");

  // ── Setup: matter + submitted action + bare draft. ───────────────────
  const cw = await session("casey@demo.invalid");
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Gap5 coverage matter");
  await cw.locator("#m-category").selectOption("immigration");
  await cw.getByLabel("Client name").fill("Jordan Example");
  await cw.getByLabel("What happened").fill("Gap5 coverage synthetic matter. Synthetic.");
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  matterUrl = cw.url();
  matterId = matterUrl.split("/matters/")[1].split("/")[0];
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Notice to quit — heat");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, please call us at 555-201-3344 about the heating. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  action1Url = cw.url();
  action1Id = action1Url.split("/actions/")[1];
  step("submitted action 1");
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Schedule probe draft");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, a bare draft for the denied-job probe. Call 555-201-3344. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByText("Draft saved.").waitFor().catch(() => {});
  draft2Url = cw.url();
  draft2Id = draft2Url.split("/actions/")[1];
  step("bare draft 2 saved");
  // Second matter (synthetic-mode + suggestions-empty + chain targets).
  await nav(cw, `${url}/#/matters`);
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Gap5 second matter");
  await cw.locator("#m-category").selectOption("housing");
  await cw.getByLabel("Client name").fill("Sam Second");
  await cw.getByLabel("What happened").fill("Gap5 coverage second matter. Synthetic.");
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  matter2Url = cw.url();
  matter2Id = matter2Url.split("/matters/")[1].split("/")[0];
  step("second matter opened");

  // ── Setup: enrol TOTP for Tess (secret reused by S4). ───────────────
  const pTessEnrol = await session("tess@demo.invalid");
  await nav(pTessEnrol, `${url}/#/security`);
  await pTessEnrol.getByRole("button", { name: "Set up authenticator app" }).click();
  await pTessEnrol.getByText(/Secret/).waitFor();
  tessSecret = (await pTessEnrol.locator("code").first().innerText()).trim();
  assert.ok(tessSecret.length > 0, "Tess enrol secret shown");
  await waitNextTotpStep();
  await pTessEnrol.getByLabel("Code from your authenticator app").fill(totpCode(tessSecret, Date.now()));
  await pTessEnrol.getByRole("button", { name: "Verify and enable", exact: true }).click();
  await pTessEnrol.getByText(/Authenticator app enabled|enabled/i).first().waitFor();
  step("Tess enrolled TOTP with a real code");

  // ── Setup: Dual (caseworker + reviewer) drafts an action (proposer note).
  const pDualSetup = await session("dual@demo.invalid");
  await nav(pDualSetup, matterUrl);
  await pDualSetup.getByRole("button", { name: "Draft an action" }).click();
  await pDualSetup.getByLabel("Title").fill("Dual proposer draft");
  await pDualSetup.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await pDualSetup.getByLabel("Document to release").fill("Dear Jordan Example, please call us at 555-201-3344 about the heating. Synthetic text.");
  await pDualSetup.getByRole("button", { name: "Save draft" }).click();
  await pDualSetup.getByText("Draft saved.").waitFor().catch(() => {});
  draft3Url = pDualSetup.url();
  draft3Id = draft3Url.split("/actions/")[1];
  step("dual-role draft 3 saved");

  // Shared patches for the action page: gate preview with known AND unknown
  // checks/codes, evaluations with known AND unknown origins, findings with
  // known AND unknown categories — all on ONE page per language.
  const gateChecks = [
    { id: "approvals", passed: true, code: "OK", detail: { valid: 1, required: 1 } },
    { id: "approvals", passed: true, code: "OK", detail: {} },
    { id: "consent", passed: true, code: "OK", detail: { required: false } },
    { id: "policy.active", passed: false, code: "APPROVAL_MISSING", detail: {} },
    { id: "mystery_check", passed: false, code: "mystery_code", detail: {} },
  ];
  const evalPair = (suffix) => [
    { evaluationId: `ev_known_${suffix}`, decision: "PERMIT", phase: "release", origin: "api", evaluatedAt: nowIso(), reasons: ["OK"] },
    { evaluationId: `ev_odd_${suffix}`, decision: "PERMIT", phase: "release", origin: "carrier_pigeon", evaluatedAt: nowIso(), reasons: [] },
  ];
  const findingPair = [
    { fingerprint: "fp_known", category: "phone", start: 60, end: 72, blocking: true },
    { fingerprint: "fp_odd", category: "weird_finding", start: 0, end: 5, blocking: false },
  ];

  // ── S1. EN labels on one action page (reviewer). ────────────────────
  const pEn = await session("riley@demo.invalid");
  await pEn.route(`**/api/actions/${action1Id}/gate-preview`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ decision: "DENY", checks: gateChecks }) }));
  await patchJson(pEn, `**/api/actions/${action1Id}`, (body) => {
    body.evaluations = evalPair("en");
    body.findings = findingPair;
  });
  await nav(pEn, action1Url);
  await pEn.getByText("mystery_check").waitFor();
  await pEn.getByText("mystery_code").first().waitFor();
  await pEn.getByText("carrier_pigeon").waitFor();
  await pEn.getByText("weird_finding").waitFor();
  await pEn.getByText("Approvals").first().waitFor();
  // EvaluationDetails signatures: valid + invalid on the same page.
  await pEn.route(`**/api/evaluations/ev_known_en`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ envelope: { payload: { decision: "PERMIT" } }, envelopeHash: "aabbccddeeff00112233", signatureCheck: { valid: true, reason: "" } }) }));
  await pEn.route(`**/api/evaluations/ev_odd_en`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ envelope: { payload: { decision: "PERMIT" } }, envelopeHash: "ddeeff00112233aabbcc", signatureCheck: { valid: false, reason: "bad signature" } }) }));
  const evalButtons = pEn.getByRole("button", { name: "Details", exact: true });
  await evalButtons.nth(0).click();
  await pEn.getByText("signature check: valid").waitFor();
  // The first button now reads "Hide details", so the second evaluation's
  // button is the only remaining "Details" button.
  await pEn.getByRole("button", { name: "Details", exact: true }).first().click();
  await pEn.getByText("INVALID (bad signature)").waitFor();
  step("EN gate preview + evaluations + findings with known and unknown values (page ends on the action)");

  // ── S2. ES labels on one ES action page (reviewer). ────────────────
  const pEs = await newPage({}, () => { window.localStorage.setItem("aletheia-lang", "es"); });
  await pEs.goto(url);
  await pEs.getByLabel("Correo electrónico").fill("riley@demo.invalid");
  await pEs.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await pEs.getByRole("button", { name: "Iniciar sesión" }).click();
  await pEs.getByRole("heading", { name: "Casos" }).waitFor();
  await pEs.route(`**/api/actions/${action1Id}/gate-preview`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ decision: "DENY", checks: gateChecks }) }));
  await patchJson(pEs, `**/api/actions/${action1Id}`, (body) => {
    body.evaluations = evalPair("es");
    body.findings = findingPair;
  });
  await nav(pEs, action1Url);
  await pEs.getByText("mystery_check").waitFor();
  await pEs.getByText("mystery_code").first().waitFor();
  await pEs.getByText("carrier_pigeon").waitFor();
  await pEs.getByText("weird_finding").waitFor();
  await pEs.getByText("Aprobaciones").first().waitFor();
  step("ES gate preview + evaluations + findings with known and unknown values (page ends on the action)");

  // ── S3. roleLabel / recipientLabel / findingLabel via /api/policies. ──
  // Patch the first action rule of the real policy definition to add
  // unknown values alongside known ones.
  const patchPolicies = (body, integrityVerified = true) => {
    body.active.integrityVerified = integrityVerified;
    const rules = body.active?.definition?.actionRules;
    if (!rules) return;
    const first = Object.values(rules)[0];
    if (!first) return;
    first.approverRoles = [...(first.approverRoles ?? []), "wizard"];
    first.allowedRecipientKinds = [...(first.allowedRecipientKinds ?? ["client"]), "smoke_signal"];
    first.redaction = first.redaction ?? {};
    first.redaction.blockingCategories = [...(first.redaction.blockingCategories ?? []), "weird_finding"];
  };
  const pPolEn = await session("dana@demo.invalid");
  await patchJson(pPolEn, "**/api/policies", patchPolicies);
  await nav(pPolEn, `${url}/#/policy`);
  await pPolEn.getByText("wizard").waitFor();
  await pPolEn.getByText("smoke_signal").waitFor();
  await pPolEn.getByText("weird_finding").waitFor();
  step("policy page EN: known + unknown roles, recipients, categories");
  const pPolEs = await newPage({}, () => { window.localStorage.setItem("aletheia-lang", "es"); });
  await pPolEs.goto(url);
  await pPolEs.getByLabel("Correo electrónico").fill("dana@demo.invalid");
  await pPolEs.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await pPolEs.getByRole("button", { name: "Iniciar sesión" }).click();
  await pPolEs.getByRole("heading", { name: "Casos" }).waitFor();
  await patchJson(pPolEs, "**/api/policies", (body) => patchPolicies(body, false));
  await nav(pPolEs, `${url}/#/policy`);
  await pPolEs.getByText("wizard").waitFor();
  await pPolEs.getByText("smoke_signal").waitFor();
  await pPolEs.getByText("weird_finding").waitFor();
  step("policy page ES: known + unknown roles, recipients, categories");

  // ── S4. App: login matrix, TOTP login, forced + voluntary password
  // change, nav permission chains, reload, OIDC, demo — ONE page. ──────
  const pApp = await newPage();
  await pApp.goto(url);
  let loginMode = "abort";
  await pApp.route("**/api/auth/login", async (r) => {
    if (loginMode === "abort") return r.abort();
    if (loginMode === "json")
      return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { code: "BAD_CREDENTIALS", message: "Bad credentials for this test", details: { field: "email" } } }) });
    if (loginMode === "text") return r.fulfill({ status: 400, contentType: "text/plain", body: "plain failure text" });
    return r.continue();
  });
  const submitLogin = async (email, password, totp = "") => {
    await pApp.getByLabel("Email").fill(email);
    await pApp.getByLabel("Password", { exact: true }).fill(password);
    if (totp) await pApp.getByLabel("Authenticator code").fill(totp);
    await pApp.getByRole("button", { name: "Sign in" }).click();
  };
  // (a) abort -> network error; JSON with message+details; plain text.
  await submitLogin("casey@demo.invalid", "wrong-password-1");
  await pApp.getByText("The server could not be reached. Check your connection and try again.").waitFor();
  loginMode = "json";
  await submitLogin("casey@demo.invalid", "wrong-password-2");
  await pApp.getByText("Bad credentials for this test").waitFor();
  loginMode = "text";
  await submitLogin("casey@demo.invalid", "wrong-password-3");
  await pApp.getByText("Request failed (400)").waitFor();
  loginMode = "ok";
  await pApp.unrouteAll({ behavior: "wait" });
  await submitLogin("casey@demo.invalid", PASSWORD);
  await pApp.getByRole("heading", { name: "Matters" }).waitFor();
  step("login matrix: abort / JSON error+details / plain-text error / success");
  // (b) TOTP login as Tess.
  await logout(pApp);
  await waitNextTotpStep();
  await submitLogin("tess@demo.invalid", PASSWORD, totpCode(tessSecret, Date.now()));
  await pApp.getByRole("heading", { name: "Matters" }).waitFor();
  step("TOTP login with a fresh code");
  // (c) Forced password change (mismatch, then wrong current, then success),
  // then the voluntary change at #/account — same instance.
  await logout(pApp);
  await submitLogin("ford@demo.invalid", PASSWORD);
  await pApp.getByText(/someone else set your current password/).waitFor();
  await pApp.getByLabel("Current password").fill(PASSWORD);
  await pApp.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pApp.getByLabel("New password again").fill("mismatch-password-1");
  await pApp.getByRole("button", { name: "Save new password" }).click();
  await pApp.getByText("The two new passwords are different.").waitFor();
  await pApp.getByLabel("Current password").fill("wrong-current-password");
  await pApp.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pApp.getByLabel("New password again").fill(NEW_PASSWORD);
  await pApp.getByRole("button", { name: "Save new password" }).click();
  await pApp.locator(".notice", { hasText: /incorrect|wrong|Current/i }).first().waitFor().catch(() => {});
  await pApp.getByLabel("Current password").fill(PASSWORD);
  await pApp.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pApp.getByLabel("New password again").fill(NEW_PASSWORD);
  await pApp.getByRole("button", { name: "Save new password" }).click();
  await pApp.getByText("Password changed. Sign in with your new password.").waitFor();
  step("forced password change: mismatch, wrong current, success");
  await submitLogin("ford@demo.invalid", NEW_PASSWORD);
  await pApp.getByRole("heading", { name: "Matters" }).waitFor();
  await nav(pApp, `${url}/#/account`);
  await pApp.getByRole("heading", { name: "Change password" }).waitFor();
  await pApp.getByLabel("Current password").fill(NEW_PASSWORD);
  await pApp.getByLabel("New password", { exact: true }).fill("e2e-third-password-789");
  await pApp.getByLabel("New password again").fill("e2e-third-password-789");
  await pApp.getByRole("button", { name: "Save new password" }).click();
  await pApp.getByText("Password changed. Sign in with your new password.").waitFor();
  step("voluntary password change at #/account");
  // (d) Nav permission chains: admin (LHS true) then caseworker (RHS).
  // The voluntary change signed Ford out, so the page is the login form.
  await submitLogin("dana@demo.invalid", PASSWORD);
  await pApp.getByRole("heading", { name: "Matters" }).waitFor();
  await logout(pApp);
  await submitLogin("casey@demo.invalid", PASSWORD);
  await pApp.getByRole("heading", { name: "Matters" }).waitFor();
  step("nav chains for an admin and a caseworker");
  // (g) Reload while logged in: loadSession returns the user.
  await pApp.reload();
  await pApp.getByRole("heading", { name: "Matters" }).waitFor();
  step("reload while logged in (loadSession returns the user)");
  // (f) OIDC: failure, then success (navigates away — new instance).
  await logout(pApp);
  let oidcMode = "fail";
  await pApp.route("**/api/auth/oidc/start", async (r) => {
    if (oidcMode === "fail") return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "OIDC", message: "OIDC is not configured for this test" } }) });
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authorizationUrl: `${url}/#/matters` }) });
  });
  await pApp.getByRole("button", { name: "Continue with your identity provider" }).click();
  await pApp.getByText("OIDC is not configured for this test").waitFor();
  oidcMode = "ok";
  await pApp.getByRole("button", { name: "Continue with your identity provider" }).click();
  await pApp.getByLabel("Email").waitFor();
  step("OIDC failure then success");
  // (e) Demo page (public; renders on the post-OIDC instance).
  await nav(pApp, `${url}/#/demo`);
  await pApp.getByRole("heading", { name: "Demo", exact: true }).waitFor().catch(() => {});
  step("demo page visited");

  // ── S5. api.ts 403 matrix + download matrix. ────────────────────────
  // 403 matrix: three "Execute as administrator" clicks on one action
  // page (admin): 400 JSON / 403 no-decision / 403 with a decision.
  const p403 = await session("dana@demo.invalid");
  let execMode = "400";
  await p403.route(`**/api/admin/actions/${action1Id}/execute`, async (r) => {
    if (execMode === "400")
      return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { code: "BAD", message: "bad request for test" } }) });
    if (execMode === "403")
      return r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: { code: "FORBIDDEN", message: "forbidden for test" } }) });
    return r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ decision: "DENY", checks: [{ id: "approvals", passed: false, code: "APPROVAL_MISSING" }] }) });
  });
  await nav(p403, action1Url);
  await p403.getByRole("button", { name: "Execute as administrator" }).waitFor();
  await p403.getByRole("button", { name: "Execute as administrator" }).click();
  await p403.getByText("bad request for test").waitFor();
  execMode = "403";
  await p403.getByRole("button", { name: "Execute as administrator" }).click();
  await p403.getByText("forbidden for test").waitFor();
  execMode = "403d";
  await p403.getByRole("button", { name: "Execute as administrator" }).click();
  await p403.getByText("Not released. The decision and its reasons were recorded.").waitFor();
  step("403 matrix: 400 / 403 no-decision / 403 with decision on one page");
  // Download matrix: four clicks on one matter page (reviewer, who has
  // evidence.export): 200 + filename / 200 no disposition / 404 JSON /
  // 404 plain text.
  const pDl = await session("riley@demo.invalid");
  let dlMode = "file";
  await pDl.route(
    (u) => u.pathname === `/api/matters/${matterId}/evidence-package` && u.searchParams.get("mode") === "full",
    async (r) => {
      if (dlMode === "file")
        return r.fulfill({ status: 200, contentType: "application/json", headers: { "content-disposition": 'attachment; filename="ev.zip"' }, body: JSON.stringify({ ok: true }) });
      if (dlMode === "nofile") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
      if (dlMode === "404json") return r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { message: "gone for test" } }) });
      return r.fulfill({ status: 404, contentType: "text/plain", body: "nope" });
    },
  );
  await nav(pDl, matterUrl);
  await pDl.getByRole("tab", { name: "Evidence" }).click();
  const dlButton = pDl.getByRole("button", { name: "Download evidence package" });
  await dlButton.waitFor();
  await dlButton.click();
  await pDl.getByText("Downloaded ev.zip.").waitFor();
  dlMode = "nofile";
  await dlButton.click();
  await pDl.getByText("Downloaded evidence.json.").waitFor();
  dlMode = "404json";
  await dlButton.click();
  await pDl.getByText("gone for test").waitFor();
  dlMode = "404text";
  await dlButton.click();
  await pDl.getByText("Download failed (404)").waitFor();
  step("download matrix: 200+filename / 200 no disposition / 404 JSON / 404 text");

  // ── S6. Action clusters on ONE page (multi-visit, mutable patch). ────
  const pAct = await session("riley@demo.invalid");
  let actionPatch = null;
  let actionPatchId = null;
  await pAct.route("**/api/actions/*", async (r) => {
    const u = r.request().url();
    if (r.request().method() !== "GET" || !actionPatch || !u.endsWith(`/${actionPatchId}`)) return r.continue();
    const res = await r.fetch();
    const body = await res.json();
    actionPatch(body);
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
  const visitAction = async (targetUrl, patch, patchId) => {
    actionPatch = patch;
    actionPatchId = patchId;
    await nav(pAct, matterUrl);
    await nav(pAct, targetUrl);
    await pAct.getByRole("heading", { name: "Release" }).waitFor();
  };
  const dispatchEval = (id) => ({ evaluationId: id, decision: "PERMIT", phase: "dispatch", origin: "api", evaluatedAt: nowIso(), reasons: ["OK"] });
  // V1: approvals in every state + redaction reviews both ways.
  await visitAction(action1Url, (body) => {
    const rev = body.action.revision;
    body.approvals = [
      { id: "ap_withdrawn", reviewerId: users["quinn@demo.invalid"].id, reviewerName: "Quinn Caseworker", actionRevision: rev, decision: "approve", rationale: "was fine", expiresAt: null, revocation: { reason: "changed mind", at: nowIso() }, createdAt: nowIso() },
      { id: "ap_stale", reviewerId: users["quinn@demo.invalid"].id, reviewerName: "Quinn Caseworker", actionRevision: rev + 99, decision: "approve", rationale: "", expiresAt: null, revocation: null, createdAt: nowIso() },
      { id: "ap_rejected", reviewerId: users["quinn@demo.invalid"].id, reviewerName: "Quinn Caseworker", actionRevision: rev, decision: "reject", rationale: "no", expiresAt: null, revocation: null, createdAt: nowIso() },
      { id: "ap_expired", reviewerId: users["quinn@demo.invalid"].id, reviewerName: "Quinn Caseworker", actionRevision: rev, decision: "approve", rationale: "", expiresAt: new Date(Date.now() - 3600000).toISOString(), revocation: null, createdAt: nowIso() },
      { id: "ap_ok", reviewerId: users["quinn@demo.invalid"].id, reviewerName: "Quinn Caseworker", actionRevision: rev, decision: "approve", rationale: "", expiresAt: new Date(Date.now() + 3600000).toISOString(), revocation: null, createdAt: nowIso() },
    ];
    body.redactionReviews = [
      { id: "rr1", reviewerId: users["quinn@demo.invalid"].id, reviewerName: "Quinn", actionRevision: rev, decision: "cleared", notes: "looks fine", createdAt: nowIso() },
      { id: "rr2", reviewerId: users["quinn@demo.invalid"].id, reviewerName: "Quinn", actionRevision: rev, decision: "changes_required", notes: null, createdAt: nowIso() },
    ];
    body.findings = findingPair;
    body.evaluations = evalPair("s6");
  }, action1Id);
  await pAct.getByText("Withdrawn").first().waitFor();
  await pAct.getByText(/For revision 100|For revision/).first().waitFor();
  await pAct.getByText("Rejected").first().waitFor();
  await pAct.getByText("Expired").first().waitFor();
  await pAct.getByText("Approved").first().waitFor();
  await pAct.getByText("looks fine").waitFor();
  await pAct.getByRole("button", { name: "Approve", exact: true }).waitFor();
  await pAct.getByRole("button", { name: "Clear for release" }).waitFor();
  await pAct.getByRole("button", { name: "Request changes" }).waitFor();
  step("approvals in every state + redaction reviews both ways");
  // V1b: Riley has already approved -> decide form hides, withdraw shows.
  await visitAction(action1Url, (body) => {
    const rev = body.action.revision;
    body.approvals = [
      { id: "ap_riley", reviewerId: users["riley@demo.invalid"].id, reviewerName: "Riley Reviewer", actionRevision: rev, decision: "approve", rationale: "mine", expiresAt: new Date(Date.now() + 3600000).toISOString(), revocation: null, createdAt: nowIso() },
    ];
    body.findings = [];
    body.evaluations = [];
  }, action1Id);
  await pAct.getByRole("button", { name: "Withdraw", exact: true }).waitFor();
  assert.equal(await pAct.getByRole("button", { name: "Approve", exact: true }).count(), 0, "decide form hidden once Riley approved");
  await pAct.getByText("The automated scan found nothing to flag.").waitFor();
  step("already-approved hides the decide form, shows withdraw, scan-none");
  // V2: receipts DELIVERED / HALTED / FAILED.
  const receiptBase = (outcome, detail) => ({
    payload: { receiptId: "rc_s6", outcome, outcomeDetail: detail, recipient: { name: "Jordan Example", address: "jordan@example.invalid" }, transport: { kind: "email" }, completedAt: nowIso() },
    envelopeHash: "aabbccddeeff00112233",
    signature: { keyId: "key-abcdef0123456789" },
  });
  await visitAction(action1Url, (body) => {
    body.receipt = receiptBase("DELIVERED", { code: "OK", attempts: 1, reasons: ["APPROVAL_MISSING", "mystery_code"] });
    body.execution = { created_at: nowIso() };
    body.evaluations = [dispatchEval("ev_d")];
  }, action1Id);
  await pAct.getByText("Delivered").first().waitFor();
  await pAct.getByText(/Delivered to Jordan Example/).waitFor();
  await pAct.getByText("mystery_code").first().waitFor();
  step("receipt DELIVERED with known + unknown reasons");
  await visitAction(action1Url, (body) => {
    body.receipt = receiptBase("HALTED", { code: "mystery_code", attempts: 1, reasons: ["APPROVAL_MISSING"] });
    body.execution = { created_at: nowIso() };
    body.evaluations = [dispatchEval("ev_d")];
  }, action1Id);
  await pAct.getByText("Halted").first().waitFor();
  await pAct.getByText("mystery_code").first().waitFor();
  step("receipt HALTED with an unknown halt code");
  await visitAction(action1Url, (body) => {
    body.receipt = receiptBase("FAILED", { code: "SMTP_REFUSED", attempts: 3, reasons: [] });
    body.execution = { created_at: nowIso() };
    body.evaluations = [dispatchEval("ev_d")];
  }, action1Id);
  await pAct.getByText("Not confirmed").first().waitFor();
  await pAct.getByText(/SMTP_REFUSED/).first().waitFor();
  step("receipt FAILED with attempts");
  // V3: waiting-to-send outbox variants.
  await visitAction(action1Url, (body) => {
    body.receipt = null;
    body.execution = { created_at: nowIso() };
    body.outbox = { attempts: 2, last_error: "SMTP refused" };
    body.evaluations = [dispatchEval("ev_d")];
  }, action1Id);
  await pAct.getByText("SMTP refused").waitFor();
  step("waiting with attempts + last error");
  await visitAction(action1Url, (body) => {
    body.receipt = null;
    body.execution = { created_at: nowIso() };
    body.outbox = null;
    body.evaluations = [dispatchEval("ev_d")];
  }, action1Id);
  await pAct.getByText(/waiting to send/).waitFor();
  step("waiting with no outbox");
  await visitAction(action1Url, (body) => {
    body.receipt = null;
    body.execution = { created_at: nowIso() };
    body.outbox = { attempts: 2, last_error: null };
    body.evaluations = [dispatchEval("ev_d")];
  }, action1Id);
  await pAct.getByText(/attempt 2/).waitFor();
  step("waiting with attempts but no last error");
  // V4: replay matched + mismatch (auditor; same page, new session).
  await logout(pAct);
  await loginOnPage(pAct, "avery@demo.invalid");
  let replayCalls = 0;
  await pAct.route("**/api/evaluations/ev_replay/replay", async (r) => {
    replayCalls += 1;
    const matches = replayCalls === 1;
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ envelope: { payload: { matches } } }) });
  });
  await visitAction(action1Url, (body) => {
    body.receipt = null;
    body.execution = { created_at: nowIso() };
    body.outbox = null;
    body.evaluations = [dispatchEval("ev_replay")];
  }, action1Id);
  await pAct.getByRole("button", { name: "Replay", exact: true }).click();
  await pAct.getByText("Replay matched the recorded decision.").waitFor();
  await pAct.getByRole("button", { name: "Replay", exact: true }).click();
  await pAct.getByText("Replay did NOT match the recorded decision.").waitFor();
  step("replay matched then mismatched on one page");
  // V5: Casey on A1 (submitted, content null): mayDecide/mayReview false,
  // mayExecute true, withdraw button renders for the proposer.
  await logout(pAct);
  await loginOnPage(pAct, "casey@demo.invalid");
  await visitAction(action1Url, (body) => { body.content = null; body.findings = []; body.evaluations = []; }, action1Id);
  await pAct.getByRole("button", { name: /Withdraw|Withdraw for editing/i }).first().waitFor().catch(() => {});
  assert.equal(await pAct.getByRole("button", { name: "Approve", exact: true }).count(), 0, "Casey cannot decide");
  step("Casey on the submitted action: no decide form, content null");
  // V6a: Casey on draft A2 (real content + real findings): keyboard
  // Enter then Space on the phone finding mark.
  await visitAction(draft2Url, null, draft2Id);
  const phoneMark = pAct.getByRole("button", { name: /^Phone number:/ });
  await phoneMark.waitFor();
  await phoneMark.focus();
  await pAct.keyboard.press("Enter");
  await pAct.waitForFunction(() => {
    const b = [...document.querySelectorAll("button")].find((x) => /Redact selected \(1\)/.test(x.textContent ?? ""));
    return Boolean(b && !b.disabled);
  });
  await pAct.keyboard.press(" ");
  await pAct.waitForFunction(() => {
    const b = [...document.querySelectorAll("button")].find((x) => /Redact selected/.test(x.textContent ?? ""));
    return Boolean(b && b.disabled);
  });
  step("draft keyboard: Enter selects the finding, Space deselects it");
  // V6b: Casey on draft A2 with content null (DraftEditor 429:46).
  await visitAction(draft2Url, (body) => { body.content = null; }, draft2Id);
  await pAct.getByRole("button", { name: "Submit for approval" }).waitFor();
  step("draft with null content renders the editor");
  // V7: Avery on draft A2: schedule <details> hides (no jobs.schedule).
  await logout(pAct);
  await loginOnPage(pAct, "avery@demo.invalid");
  await visitAction(draft2Url, null, draft2Id);
  assert.equal(await pAct.locator("details.schedule").count(), 0, "no schedule details for an auditor on a draft");
  step("auditor on a draft: no schedule details");
  // V8: Dual on own draft D3: proposer note + editor.
  await logout(pAct);
  await loginOnPage(pAct, "dual@demo.invalid");
  await visitAction(draft3Url, null, draft3Id);
  await pAct.getByText("You proposed this action, so another reviewer must decide.").waitFor();
  step("dual-role proposer sees the proposer note");

  // ── S7. Matter clusters on ONE page (Casey, then Dana for Access). ───
  const pMat = await session("casey@demo.invalid");
  let matterPatch = null;
  let matterPatchId = null;
  await pMat.route("**/api/matters/*", async (r) => {
    const u = r.request().url();
    if (r.request().method() !== "GET" || !matterPatch || !u.endsWith(`/${matterPatchId}`)) return r.continue();
    const res = await r.fetch();
    const body = await res.json();
    matterPatch(body);
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
  const visitMatter = async (targetUrl, patch, patchId) => {
    matterPatch = patch;
    matterPatchId = patchId;
    const other = targetUrl === matterUrl ? matter2Url : matterUrl;
    if (pMat.url() !== other) await nav(pMat, other);
    await nav(pMat, targetUrl);
    await pMat.locator(".doc-title").waitFor();
  };
  const clickTab = async (name) => {
    await pMat.getByRole("tab", { name }).click();
  };
  const rec = (id, type, kind, content) => ({
    id, summary: `Suggestion ${id}`, rationale: `Because ${id}.`, risks: id === "rec_weird" ? ["risk one"] : [],
    source: { kind: "template", isAiModel: false, model: null, providerRequestId: null },
    proposedActionType: type, proposedRecipientKind: kind, draftContent: content, createdAt: nowIso(),
  });
  // M1 Work: suggestions (weird type + agency), synthetic tag, draft buttons.
  await visitMatter(matterUrl, (body) => {
    body.matter.isSynthetic = true;
    body.recommendations = [
      rec("rec_weird", "weird_type", undefined, "Dear Jordan Example, a weird-type suggestion. Synthetic text."),
      rec("rec_agency", "send_client_notice", "agency", "Dear agency, a normal suggestion. Synthetic text."),
    ];
  }, matterId);
  await pMat.getByText("Synthetic", { exact: true }).first().waitFor().catch(() => {});
  await pMat.getByRole("button", { name: "Use as a draft" }).first().waitFor();
  await pMat.getByRole("button", { name: "Draft an action" }).waitFor();
  await pMat.getByRole("button", { name: "Use as a draft" }).nth(0).click();
  await pMat.getByRole("heading", { name: "Draft an action from this suggestion" }).waitFor();
  await pMat.getByRole("button", { name: "Cancel" }).click();
  await pMat.getByRole("button", { name: "Use as a draft" }).nth(1).click();
  await pMat.getByRole("heading", { name: "Draft an action from this suggestion" }).waitFor();
  await pMat.getByRole("button", { name: "Cancel" }).click();
  await pMat.getByRole("button", { name: "Draft an action" }).click();
  await pMat.getByRole("heading", { name: "Draft an action", exact: true }).waitFor();
  await pMat.getByRole("button", { name: "Cancel" }).click();
  step("suggestions: weird type, agency recipient, blank draft, synthetic tag");
  // M2 Work: no suggestions.
  await visitMatter(matter2Url, null, matter2Id);
  await pMat.getByText("No suggestions recorded.").waitFor();
  step("second matter: no suggestions");
  // M1 Consents: status/method fallbacks + three submits.
  await visitMatter(matterUrl, (body) => {
    body.consents = [
      { id: "cons_mystery", subjectName: "Jordan Example", scope: ["send_client_notice"], recipient: null, evidenceReference: "EV-9", method: "smoke_signal", status: "mystery_status", grantedAt: nowIso(), revocation: null },
      { id: "cons_ok", subjectName: "Jordan Example", scope: ["send_client_notice"], recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, evidenceReference: "EV-1", method: "written", status: "active", grantedAt: nowIso(), revocation: null },
    ];
  }, matterId);
  await clickTab("Client consent");
  await pMat.getByText("mystery_status").waitFor();
  await pMat.getByText("smoke_signal").waitFor();
  let consentMode = "ok";
  await pMat.route(`**/api/matters/${matterId}/consents`, async (r) => {
    if (r.request().method() !== "POST" || consentMode === "ok") return r.continue();
    return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { message: "consent rejected for test" } }) });
  });
  await pMat.locator("fieldset input[type='checkbox']").first().check();
  await pMat.getByText("Limited to one recipient").click();
  await pMat.locator("#c-rname").fill("Riley Reviewer");
  await pMat.locator("#c-raddr").fill("riley@example.invalid");
  await pMat.locator("#c-evidence").fill("EV-2");
  await pMat.locator("#c-expires").fill("2030-01-01T12:00");
  await pMat.getByRole("button", { name: "Record consent", exact: true }).click();
  await pMat.getByText("Consent recorded.").waitFor();
  await pMat.getByText("Limited to one recipient").click();
  await pMat.locator("#c-expires").fill("");
  await pMat.getByRole("button", { name: "Record consent", exact: true }).click();
  await pMat.getByText("Consent recorded.").waitFor();
  consentMode = "fail";
  await pMat.getByRole("button", { name: "Record consent", exact: true }).click();
  await pMat.getByText("consent rejected for test").waitFor();
  step("consents: status/method fallbacks, with/without recipient+expiry, failed submit");
  // M1 Evidence (Casey: no evidence.export): receipts + replays + preview.
  await patchJson(pMat, `**/api/matters/${matterId}/receipts`, (body) => {
    body.receipts = [{
      payload: { receiptId: "rc_m", outcome: "MYSTERY_OUTCOME", recipient: { name: "Jordan Example", address: "jordan@example.invalid" }, transport: { kind: "email" }, completedAt: nowIso() },
      envelopeHash: "aabbccddeeff00112233", signature: { keyId: "key-abcdef0123456789" },
    }];
    body.replays = [
      { payload: { replayId: "rp1", matches: true, evaluationId: "ev1", replayedAt: nowIso() } },
      { payload: { replayId: "rp2", matches: false, evaluationId: "ev2", replayedAt: nowIso() } },
    ];
    body.ledger = null;
  });
  let previewMode = "fail";
  const manifestPreview = (synthetic) => ({
    manifest: {
      payload: { matterReference: "SB-1", institution: "Gap5 Coverage (synthetic)", generatedAt: nowIso(), exportMode: "full", isSyntheticData: synthetic, chainHead: { seq: 3, eventHash: "aabbccddeeff00112233445566778899" }, entries: [{ collection: "matters", id: "x" }, { collection: "actions", id: "y" }] },
      envelopeHash: "ddeeff00112233aabbcc", signature: { keyId: "key-abcdef0123456789" },
    },
  });
  await pMat.route(
    (u) => u.pathname === `/api/matters/${matterId}/evidence-package` && u.searchParams.get("mode") === "full",
    async (r) => {
      if (previewMode === "fail") return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { message: "preview broke for test" } }) });
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(manifestPreview(previewMode === "synthetic")) });
    },
  );
  await clickTab("Evidence");
  await pMat.getByText("mystery_outcome").waitFor();
  await pMat.getByText("Matched").first().waitFor();
  await pMat.getByText("Did not match").first().waitFor();
  step("evidence as caseworker: mystery outcome, replays both ways, no export panel");
  // The preview panel needs evidence.export: switch to Riley on this page.
  await logout(pMat);
  await loginOnPage(pMat, "riley@demo.invalid");
  await nav(pMat, matterUrl);
  await clickTab("Evidence");
  await pMat.getByRole("button", { name: "Preview package manifest" }).click();
  await pMat.getByText("preview broke for test").waitFor();
  previewMode = "synthetic";
  await pMat.getByRole("button", { name: "Preview package manifest" }).click();
  await pMat.getByText("Synthetic demonstration data").waitFor();
  await pMat.getByRole("button", { name: "Hide preview" }).click();
  previewMode = "real";
  await pMat.getByRole("button", { name: "Preview package manifest" }).click();
  await pMat.getByText("Real data").waitFor();
  step("evidence preview as reviewer: fail, synthetic, real");
  // M1 Timeline: valid, broken with errors, broken with empty errors.
  const timelineEvents = [
    { eventId: "ev_1", seq: 1, type: "matter.opened", occurredAt: nowIso(), eventHash: "aabbccddeeff00112233" },
    { eventId: "ev_2", seq: 2, type: "action.submitted", occurredAt: nowIso(), eventHash: "ddeeff00112233aabbcc" },
  ];
  let chainState = { valid: true, errors: [] };
  await pMat.route(`**/api/matters/${matterId}/events`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ events: timelineEvents, chain: chainState }) }));
  await clickTab("Timeline");
  await pMat.getByText(/Hash chain intact: 2 events/).waitFor();
  chainState = { valid: false, errors: ["hash mismatch at seq 2"] };
  await clickTab("Work");
  await clickTab("Timeline");
  await pMat.getByText("Hash chain broken: hash mismatch at seq 2").waitFor();
  chainState = { valid: false, errors: [] };
  await clickTab("Work");
  await clickTab("Timeline");
  await pMat.getByText("Hash chain broken:").waitFor();
  step("timeline: intact, broken with errors, broken with empty errors");
  // M1 Access as Riley (no users.manage): wall off, no manage controls.
  await clickTab("Access");
  await pMat.getByText("Ethical wall is off: everyone with matter access can see this matter.").waitFor();
  assert.equal(await pMat.getByRole("button", { name: /ethical wall/i }).count(), 0, "Riley has no wall toggle");
  step("access as reviewer: wall off, no manage controls");
  // M1 Access as Dana (admin): toggle + grant form + revoke for a non-creator.
  let aclPatch = null;
  await pMat.route(`**/api/matters/${matterId}/acl`, async (r) => {
    if (r.request().method() !== "GET" || !aclPatch) return r.continue();
    const res = await r.fetch();
    const body = await res.json();
    aclPatch(body);
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
  await logout(pMat);
  await loginOnPage(pMat, "dana@demo.invalid");
  aclPatch = (body) => {
    body.ethicalWall = false;
    body.acl = [
      { userId: users["casey@demo.invalid"].id, grantedAt: nowIso() },
      { userId: users["riley@demo.invalid"].id, grantedAt: nowIso() },
    ];
  };
  await nav(pMat, matterUrl);
  await clickTab("Access");
  await pMat.getByRole("button", { name: "Enable ethical wall" }).waitFor();
  await pMat.getByRole("button", { name: "Revoke" }).waitFor();
  await pMat.getByRole("heading", { name: "Grant access" }).waitFor();
  aclPatch = (body) => {
    body.ethicalWall = true;
    body.acl = [
      { userId: users["casey@demo.invalid"].id, grantedAt: nowIso() },
      { userId: users["riley@demo.invalid"].id, grantedAt: nowIso() },
    ];
  };
  await clickTab("Work");
  await clickTab("Access");
  await pMat.getByText("Ethical wall is on.").waitFor();
  await pMat.getByRole("button", { name: "Disable ethical wall" }).waitFor();
  step("access as admin: wall off/on labels, revoke for a non-creator, grant form");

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
  if (typeof appB !== "undefined" && appB) await appB.close();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(exitCode);
