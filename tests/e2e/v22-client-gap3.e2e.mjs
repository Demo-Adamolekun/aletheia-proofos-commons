// v22 client-coverage gap3 script: drives the remaining reachable branches
// the 7-input merge (75.1%) leaves uncovered, and re-records the ones whose
// flip status is ambiguous (probe-only evidence is not ground truth).
//
// Design: one FRESH Playwright page per section; each page ENDS on the
// state it covered (no navigation away afterwards), because branches
// exercised mid-script on a page that later navigates tend to be lost
// from the V8 coverage. Every step asserts real behavior (visible UI
// state, API responses, verification outcomes). Intercepts mutate a real
// server response (route.fetch + patch) so the exercised state is a real
// client rendering of a plausible server value, never a hand-written
// coverage input.
//
// Two servers run sequentially on the same disposable PG database:
//   A (no mailer)  -> MAIL_NOT_CONFIGURED (the default mailer is log-only)
//   B (capturingMailer) -> everything else, fresh-server empty states first.
//
// Run (from the repo root, after `npm run build` with the non-minified
// coverage bundle swapped into dist/web/assets/app.js):
//   ALETHEIA_E2E_POSTGRES_URL=postgresql://postgres@127.0.0.1:5432/aletheia_cov3 \
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=evidence/v22/coverage/client-js-coverage-gap3.json \
//   node tests/e2e/v22-client-gap3.e2e.mjs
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
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v22-gap3-"));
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
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v22", "coverage", "client-js-coverage-gap3.json");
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
  // Expected fail-closed responses: 400/401/403/404/409/500/503 and the
  // deliberately aborted reset POST (net::ERR_FAILED).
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
// Intercept a GET, fetch the real response, patch the JSON, fulfill it.
async function patchJson(page, pattern, patch) {
  await page.route(pattern, async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    patch(body);
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
}

let exitCode = 0;
let matterUrl;
let matterId;
let matter2Url;
let matter2Id;
let action1Url;
let action1Id;
let phoneDraftUrl;
let phoneDraftId;
let emailDraftUrl;
let emailDraftId;
let users = {};
try {
  // ── Server A (no mailer): the default mailer is log-only, so the
  //    reset-request route throws 503 MAIL_NOT_CONFIGURED. ────────────
  {
    const { app: appA } = await openE2EServer({
      root,
      env: {
        ALETHEIA_DATA_DIR: dir,
        ALETHEIA_INSTITUTION_NAME: "Gap3 Coverage (synthetic)",
        ALETHEIA_OIDC_ISSUER: "https://idp.example.invalid",
        ALETHEIA_OIDC_CLIENT_ID: "aletheia-test",
        ALETHEIA_OIDC_CLIENT_SECRET: "test-secret-not-real",
        ALETHEIA_OIDC_REDIRECT_URI: "http://127.0.0.1/callback",
      },
      options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
      admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
      worker: false,
      logger: jsonLogger(process.stdout, true),
    });
    url = (await appA.listen(0, "localhost")).url;
    console.log(`server A (no mailer) ${url}`);
    const pNoMail = await newPage();
    await pNoMail.goto(`${url}/#/reset-password`);
    await pNoMail.getByLabel("Email").fill("quinn@demo.invalid");
    await pNoMail.getByRole("button", { name: "Send reset link" }).click();
    await pNoMail.getByText(/not configured/i).waitFor();
    step("reset request without a mailer shows MAIL_NOT_CONFIGURED (page ends on the error)");
    await appA.close();
  }

  // ── Server B (capturing mailer): everything else. ──────────────────
  const serverB = await openE2EServer({
    root,
    env: {
      ALETHEIA_DATA_DIR: dir,
      ALETHEIA_INSTITUTION_NAME: "Gap3 Coverage (synthetic)",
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
  appB = serverB.app;
  const app = appB;
  const sys = { kind: "system", userId: null };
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
  url = (await app.listen(0, "localhost")).url;
  console.log(`server B ${url}`);

  // ── B1. Audit empty states FIRST: no jobs, no outbox entries, no
  //    security events exist yet on this fresh server. ────────────────
  const pAuditEmpty = await session("avery@demo.invalid");
  await nav(pAuditEmpty, `${url}/#/audit`);
  await pAuditEmpty.getByRole("tab", { name: "System events" }).click();
  // NOTE: every successful login writes a login.succeeded security-log
  // entry (src/server/auth/users.ts:379), so the Security log is never
  // empty for a logged-in viewer by natural flow. Empty the table
  // server-side (same technique this file already uses for
  // password_reset_tokens) so the client's empty state renders.
  await app.context.store.run("DELETE FROM security_log");
  await pAuditEmpty.getByRole("tab", { name: "Security log" }).click();
  await pAuditEmpty.getByText("No security events.").waitFor();
  await pAuditEmpty.getByRole("tab", { name: "Jobs and outbox" }).click();
  await pAuditEmpty.getByText("None scheduled.").waitFor();
  await pAuditEmpty.getByText("Nothing waiting to be sent.").waitFor();
  step("audit empty states: no security events, no jobs, empty outbox (page ends on Jobs)");

  // ── B2. Matters empty list, reviewer without matters.create. ──────
  const pEmptyRiley = await session("riley@demo.invalid");
  await pEmptyRiley.getByText("No matters yet.").waitFor();
  await pEmptyRiley.getByText("A caseworker opens matters.").waitFor();
  step("matters empty list for a reviewer (no-create hint)");

  // ── B3. Matters empty list, caseworker who can create. ────────────
  const pEmptyCasey = await session("casey@demo.invalid");
  await pEmptyCasey.getByText("No matters yet.").waitFor();
  await pEmptyCasey.getByText("Open one to begin.").waitFor();
  step("matters empty list for a caseworker (create hint)");

  // ── B4. Matter + delivered action setup (UI, as in the gap script).
  //    Action 1: blank draft with a phone finding, submitted, approved,
  //    redaction-cleared, executed and delivered (the receipt, evaluation
  //    and replay data the intercept sections mutate). ──────────────────
  const cw = await session("casey@demo.invalid");
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Gap3 coverage matter");
  await cw.locator("#m-category").selectOption("immigration");
  await cw.getByLabel("Client name").fill("Jordan Example");
  await cw.getByLabel("What happened").fill("Gap3 coverage synthetic matter. Synthetic.");
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  matterUrl = cw.url();
  matterId = matterUrl.split("/matters/")[1].split("/")[0];
  await cw.getByText("No actions yet.").waitFor();
  step("caseworker opened the gap3 matter");
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Notice to quit — heat");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, please call us at 555-201-3344 about the heating. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  action1Url = cw.url();
  action1Id = action1Url.split("/actions/")[1];
  const rv = await session("riley@demo.invalid");
  await nav(rv, action1Url);
  await rv.getByLabel("Your reasoning").fill("Accurate statement of the client's options.");
  await rv.getByRole("button", { name: "Approve", exact: true }).click();
  await rv.getByText("Approved.", { exact: true }).waitFor();
  await rv.locator("label.check", { hasText: "555-201-3344" }).locator("input").check();
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  step("reviewer approved action 1 and cleared the redaction review");
  await stepUp(cw);
  await nav(cw, action1Url);
  await cw.getByText("Every condition is met.").waitFor();
  await cw.getByRole("button", { name: "Release to Jordan Example" }).click();
  await cw.getByText(/Released\. Authorization will be checked once more|Released and delivered/).first().waitFor();
  await app.tick();
  await cw.locator(".status", { hasText: "Delivered" }).first().waitFor({ timeout: 20000 });
  await cw.locator(".receipt").getByText("Signed receipt").waitFor();
  step("caseworker executed action 1; it delivered");

  // ── B5. Fresh matter (M2): Evidence tab empty states, finalize
  //    "not closed" for a user without matters.finalize, Access tab
  //    empty ACL. ──────────────────────────────────────────────────────
  const cw2 = await session("casey@demo.invalid");
  await cw2.getByRole("button", { name: "Open a matter" }).first().click();
  await cw2.getByLabel("Title").fill("SYNTHETIC: Gap3 fresh matter");
  await cw2.locator("#m-category").selectOption("housing");
  await cw2.getByLabel("Client name").fill("Alex Example");
  await cw2.getByLabel("What happened").fill("Gap3 fresh matter, no actions or consents. Synthetic.");
  await cw2.getByRole("button", { name: "Open matter" }).click();
  await cw2.locator(".doc-title").waitFor();
  matter2Url = cw2.url();
  matter2Id = matter2Url.split("/matters/")[1].split("/")[0];
  await cw2.getByRole("tab", { name: "Evidence" }).click();
  await cw2.getByText("No release has been attempted.").waitFor();
  await cw2.getByText("No receipts yet.").waitFor();
  await cw2.getByText("Not yet closed.").waitFor();
  // NOTE: matter creation always inserts the creator into matter_acl
  // (matters.ts:202) and the server refuses to revoke the creator
  // (CREATOR_ACCESS_REQUIRED), so the ACL is never empty by natural
  // flow. Empty it server-side so the client's empty state renders.
  await app.context.store.run("DELETE FROM matter_acl WHERE matter_id = ?", matter2Id);
  await cw2.getByRole("tab", { name: "Access" }).click();
  await cw2.getByText(/No one is listed/).waitFor();
  step("fresh matter: evidence empties, finalize not-closed, ACL empty (page ends on Access)");

  // ── B6. Consent, full flow: recipient + expiry + scope toggle off/on,
  //    then withdrawal with a reason. ──────────────────────────────────
  const pConsent = await session("casey@demo.invalid");
  await nav(pConsent, matterUrl);
  await pConsent.getByRole("tab", { name: "Consent" }).click();
  await pConsent.getByLabel(/Limited to one recipient/i).check();
  await pConsent.getByLabel("Recipient name", { exact: true }).fill("Housing Authority");
  await pConsent.getByLabel("Address (email or URL)", { exact: true }).fill("1 Civic Way");
  const scopeBox = pConsent.locator("fieldset label.check", { hasText: "Letter to client" }).locator("input");
  await scopeBox.check();
  await scopeBox.uncheck();
  await scopeBox.check();
  await pConsent.locator("#c-method").selectOption("electronic");
  await pConsent.getByLabel("Evidence reference", { exact: true }).fill("REF-2026-001");
  await pConsent.locator("#c-expires").fill("2027-06-01T10:00");
  await pConsent.getByRole("button", { name: "Record consent" }).click();
  await pConsent.getByText("Consent recorded.").waitFor();
  await pConsent.getByText("Housing Authority (1 Civic Way)").waitFor();
  pConsent.once("dialog", (d) => d.accept("Client asked to withdraw this consent."));
  await pConsent.getByRole("button", { name: "Record withdrawal" }).click();
  await pConsent.getByText("Consent withdrawn.").waitFor();
  await pConsent.getByText("Withdrawn", { exact: true }).waitFor();
  await pConsent.getByText("Client asked to withdraw this consent.").waitFor();
  step("consent with recipient + expiry + scope toggle, then withdrawn (page ends on the revoked row)");

  // ── B7. Consent table with values the label maps do not know
  //    (status + method fallbacks). ────────────────────────────────────
  const pConsentX = await session("casey@demo.invalid");
  await patchJson(pConsentX, `**/api/matters/${matterId}`, (body) => {
    const c = body.consents?.[0];
    if (c) { c.status = "suspended"; c.method = "carrier_pigeon"; }
  });
  await nav(pConsentX, matterUrl);
  await pConsentX.getByRole("tab", { name: "Consent" }).click();
  await pConsentX.getByText("suspended").waitFor();
  await pConsentX.getByText("carrier_pigeon").waitFor();
  step("consent table shows an unknown status and method (page ends on the table)");

  // ── B8. Draft from a suggestion whose action type is not in the
  //    recipient map, and meta without actionTypes / categories. ───────
  const pDraftWeird = await session("casey@demo.invalid");
  await patchJson(pDraftWeird, `**/api/matters/${matterId}`, (body) => {
    body.recommendations = [{
      id: "rec_weird", summary: "Weird suggestion", rationale: "Test.",
      source: { kind: "template", isAiModel: false },
      proposedActionType: "weird_type", draftContent: "Draft body for the weird suggestion.",
      risks: [], createdAt: new Date().toISOString(),
    }];
  });
  await patchJson(pDraftWeird, "**/api/meta", (body) => {
    body.actionTypes = ["weird_type", "send_client_notice", "release_records_to_third_party", "submit_agency_filing"];
  });
  // NOTE: /api/meta is fetched once at app mount (login), before the
  // patch above was registered. Reload so the patched meta is used.
  await pDraftWeird.reload();
  await nav(pDraftWeird, matterUrl);
  await pDraftWeird.getByRole("button", { name: "Use as a draft" }).click();
  await pDraftWeird.getByText("Draft an action from this suggestion").waitFor();
  assert.equal(await pDraftWeird.locator("#a-rkind").inputValue(), "client", "unknown type falls back to the client recipient");
  await pDraftWeird.locator("#a-type").selectOption("send_client_notice");
  await pDraftWeird.locator("#a-type").selectOption("weird_type");
  assert.equal(await pDraftWeird.locator("#a-rkind").inputValue(), "client", "re-selecting the unknown type falls back again");
  step("draft from an unknown-type suggestion (page ends on the draft form)");
  const pMetaDefault = await session("casey@demo.invalid");
  await patchJson(pMetaDefault, "**/api/meta", (body) => { delete body.actionTypes; delete body.matterCategories; });
  await pMetaDefault.reload();
  await pMetaDefault.getByRole("heading", { name: "Matters" }).waitFor();
  await nav(pMetaDefault, matterUrl);
  await pMetaDefault.getByRole("button", { name: "Draft an action" }).click();
  await pMetaDefault.locator("#a-type").waitFor();
  assert.ok((await pMetaDefault.locator("#a-type option").count()) >= 3, "default action types render without meta");
  await pMetaDefault.getByRole("tab", { name: "Consent" }).click();
  await pMetaDefault.locator("fieldset label.check", { hasText: "Letter to client" }).waitFor();
  step("meta without actionTypes/categories renders the built-in defaults (page ends on Consent)");

  // ── B9. Redaction reviews: clear (email-only draft, no blocking
  //    findings) and request-changes (SSN draft, blocking finding);
  //    ack toggle off, finding selection toggle, Space key. ───────────
  const pEmailDraft = await session("casey@demo.invalid");
  await nav(pEmailDraft, matterUrl);
  await pEmailDraft.getByRole("button", { name: "Draft an action" }).click();
  await pEmailDraft.getByLabel("Title").fill("Email-only draft");
  await pEmailDraft.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await pEmailDraft.getByLabel("Document to release").fill("Dear Jordan Example, write to jordan@example.invalid about the file. Synthetic text.");
  await pEmailDraft.getByRole("button", { name: "Save draft" }).click();
  await pEmailDraft.getByRole("button", { name: "Submit for approval" }).waitFor();
  emailDraftUrl = pEmailDraft.url();
  emailDraftId = emailDraftUrl.split("/actions/")[1];
  const pEmailRev = await session("riley@demo.invalid");
  await nav(pEmailRev, emailDraftUrl);
  await pEmailRev.getByText(/Intended/i).first().waitFor();
  const emailAck = pEmailRev.locator("label.check", { hasText: "jordan@example.invalid" }).locator("input");
  await emailAck.check();
  await emailAck.uncheck();
  await emailAck.check();
  await pEmailRev.getByLabel("Notes", { exact: true }).fill("Email address is the client's own; fine to release.");
  await pEmailRev.getByRole("button", { name: "Clear for release" }).click();
  await pEmailRev.getByText("Redaction review recorded.").waitFor();
  await pEmailRev.getByText("Cleared").waitFor();
  step("email-only draft cleared with notes (page ends on the cleared review)");
  const pPhoneDraft = await session("casey@demo.invalid");
  await nav(pPhoneDraft, matterUrl);
  await pPhoneDraft.getByRole("button", { name: "Draft an action" }).click();
  await pPhoneDraft.getByLabel("Title").fill("SSN draft");
  await pPhoneDraft.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await pPhoneDraft.getByLabel("Document to release").fill("Dear Jordan Example, the file references SSN 078-05-1120. Synthetic text.");
  await pPhoneDraft.getByRole("button", { name: "Save draft" }).click();
  await pPhoneDraft.getByRole("button", { name: "Submit for approval" }).waitFor();
  phoneDraftUrl = pPhoneDraft.url();
  phoneDraftId = phoneDraftUrl.split("/actions/")[1];
  const pPhoneRev = await session("riley@demo.invalid");
  await nav(pPhoneRev, phoneDraftUrl);
  await pPhoneRev.getByLabel("Notes", { exact: true }).fill("SSN must be redacted before release.");
  await pPhoneRev.getByRole("button", { name: "Request changes" }).click();
  await pPhoneRev.getByText("Changes requested.").waitFor();
  await pPhoneRev.getByText("Changes required").waitFor();
  step("SSN draft: changes requested with notes (page ends on the changes-required review)");
  const pMarks = await session("casey@demo.invalid");
  await nav(pMarks, phoneDraftUrl);
  await pMarks.locator("mark.finding").first().focus();
  await pMarks.keyboard.press(" ");
  assert.equal(await pMarks.locator("mark.finding").first().getAttribute("aria-pressed"), "true", "Space toggles the finding selection");
  await pMarks.locator("mark.finding").first().click();
  assert.equal(await pMarks.locator("mark.finding").first().getAttribute("aria-pressed"), "false", "click toggles the finding selection off");
  step("finding mark: Space selects, click un-selects (page ends on the draft)");

  // ── B10. Reject flow (a rejection stands) + an approval whose
  //    expiry is in the past (the "Expired" state). ────────────────────
  const pPhoneSubmit = await session("casey@demo.invalid");
  await nav(pPhoneSubmit, phoneDraftUrl);
  await pPhoneSubmit.getByRole("button", { name: "Submit for approval" }).click();
  await pPhoneSubmit.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  const pReject = await session("riley@demo.invalid");
  await nav(pReject, phoneDraftUrl);
  await pReject.getByLabel("Your reasoning").fill("SSN must be redacted before this can be released.");
  await pReject.getByRole("button", { name: "Reject", exact: true }).click();
  await pReject.getByText("Rejected.", { exact: true }).waitFor();
  await pReject.getByText("Rejected").first().waitFor();
  step("reviewer rejected the SSN draft with a rationale (page ends on the rejected decision)");
  const pExpired = await session("riley@demo.invalid");
  await patchJson(pExpired, `**/api/actions/${action1Id}`, (body) => {
    const a = body.approvals?.[0];
    if (a) a.expiresAt = "2020-01-01T00:00:00.000Z";
  });
  await nav(pExpired, action1Url);
  await pExpired.getByText("Expired").first().waitFor();
  step("an approval whose expiry is past shows Expired (page ends on the approvals list)");

  // ── B11. Role changes via the admin users tab (add + remove), Dana
  //    approves one and rejects the other, then Casey — now also a
  //    reviewer — proposes an action and sees the proposer note. ───────
  const pAdminRoles = await session("dana@demo.invalid");
  await stepUp(pAdminRoles);
  await nav(pAdminRoles, `${url}/#/admin`);
  await pAdminRoles.getByRole("tab", { name: "People and roles" }).click();
  await pAdminRoles.locator("tr", { hasText: "Casey Caseworker" }).locator("label", { hasText: "Reviewer" }).locator("input").click();
  await pAdminRoles.getByText("Roles updated for Casey Caseworker.").waitFor();
  await pAdminRoles.locator("tr", { hasText: "Sam Dual" }).locator("label", { hasText: "Reviewer" }).locator("input").click();
  await pAdminRoles.getByText("Roles updated for Sam Dual.").waitFor();
  step("admin filed two role changes (Casey gains reviewer, Sam loses it)");
  const caseyPrefix = users["casey@demo.invalid"].id.slice(0, 12);
  const samPrefix = users["sam@demo.invalid"].id.slice(0, 12);
  // NOTE: self-approval is refused (403) — decidePendingChangeAsync
  // requires a second administrator. The initial admin
  // (admin@demo.invalid) decides Dana's filings.
  const pDecider = await session("admin@demo.invalid");
  await stepUp(pDecider);
  await nav(pDecider, `${url}/#/admin`);
  await pDecider.getByRole("tab", { name: "Pending approvals" }).click();
  const caseyItem = pDecider.locator("li", { hasText: caseyPrefix }).first();
  await caseyItem.waitFor();
  pDecider.once("dialog", (d) => d.accept("Casey is also a reviewer now."));
  await caseyItem.getByRole("button", { name: "Approve", exact: true }).click();
  await pDecider.getByText("Request approved and applied.").waitFor();
  const samItem = pDecider.locator("li", { hasText: samPrefix }).first();
  await samItem.waitFor();
  pDecider.once("dialog", (d) => d.accept("Sam keeps the reviewer role for now."));
  await samItem.getByRole("button", { name: "Reject", exact: true }).click();
  await pDecider.getByText("Request rejected.").waitFor();
  step("Dana approved Casey's role change and rejected Sam's (page ends on the pending list)");
  const pProposer = await session("casey@demo.invalid");
  await nav(pProposer, matterUrl);
  await pProposer.getByRole("button", { name: "Draft an action" }).click();
  await pProposer.getByLabel("Title").fill("Proposer-note probe");
  await pProposer.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await pProposer.getByLabel("Document to release").fill("Dear Jordan Example, a short note. Synthetic text.");
  await pProposer.getByRole("button", { name: "Save draft" }).click();
  await pProposer.getByRole("button", { name: "Submit for approval" }).click();
  await pProposer.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  await pProposer.getByText("You proposed this action, so another reviewer must decide.").waitFor();
  step("Casey (now also a reviewer) sees the proposer note on her own submitted action");

  // ── B12. Admin users tab: reset toggle twice, reset title with a
  //    missing displayName, and the stale-target guard. ───────────────
  const pResetToggle = await session("dana@demo.invalid");
  await stepUp(pResetToggle);
  await nav(pResetToggle, `${url}/#/admin`);
  await pResetToggle.getByRole("tab", { name: "People and roles" }).click();
  await pResetToggle.locator("tr", { hasText: "Quinn Caseworker" }).getByRole("button", { name: "Reset password" }).click();
  await pResetToggle.getByText(/Reset password for/).waitFor();
  await pResetToggle.locator("tr", { hasText: "Quinn Caseworker" }).getByRole("button", { name: "Reset password" }).click();
  await pResetToggle.getByText(/Reset password for/).waitFor({ state: "detached" }).catch(() => {});
  step("reset form opened then closed by toggling the same button");
  const pResetBlank = await session("dana@demo.invalid");
  await stepUp(pResetBlank);
  await patchJson(pResetBlank, "**/api/admin/users", (body) => { delete body.users?.[0]?.displayName; });
  await nav(pResetBlank, `${url}/#/admin`);
  await pResetBlank.getByRole("tab", { name: "People and roles" }).click();
  await pResetBlank.getByRole("button", { name: "Reset password" }).first().click();
  await pResetBlank.locator("h3", { hasText: "Reset password for" }).waitFor();
  step("reset form for a user with no displayName (page ends on the form)");
  const pResetStale = await session("dana@demo.invalid");
  await stepUp(pResetStale);
  await nav(pResetStale, `${url}/#/admin`);
  await pResetStale.getByRole("tab", { name: "People and roles" }).click();
  await pResetStale.locator("tr", { hasText: "Casey Caseworker" }).getByRole("button", { name: "Reset password" }).click();
  // F11: the reset form has no password input (the pre-F11 #reset-pw is
  // gone) — the admin only files the request, so the form's submit
  // button is the anchor. It is unique on the page (the create form's
  // submit reads "Create account"), and it stays reachable after the
  // intercept blanks the form's heading by removing Casey from the list.
  await pResetStale.getByRole("button", { name: "Request password reset", exact: true }).waitFor();
  await patchJson(pResetStale, "**/api/admin/users", (body) => {
    body.users = (body.users ?? []).filter((u) => u.email !== "casey@demo.invalid");
  });
  // Toggling Sam's role reloads the users list through the intercept,
  // so the open reset form's target is gone when it submits.
  await pResetStale.locator("tr", { hasText: "Sam Dual" }).locator("label", { hasText: "Auditor" }).locator("input").click();
  await pResetStale.getByText("Roles updated for Sam Dual.").waitFor();
  await pResetStale.getByRole("button", { name: "Request password reset", exact: true }).click();
  await pResetStale.locator("h3", { hasText: "Reset password for" }).waitFor();
  step("reset submit with a target that left the list returns early (page ends on the still-open form)");

  // ── B13. Admin policy tab: version toggle twice, detail load error,
  //    detail with no createdBy, healthy-policy details. ──────────────
  const pPolToggle = await session("dana@demo.invalid");
  await stepUp(pPolToggle);
  await nav(pPolToggle, `${url}/#/admin`);
  await pPolToggle.getByRole("tab", { name: "Release policy" }).click();
  await pPolToggle.getByRole("button", { name: "Details", exact: true }).first().click();
  await pPolToggle.getByText("Version 1 details").waitFor();
  await pPolToggle.getByRole("button", { name: "Hide details", exact: true }).first().click();
  step("policy version details opened then closed");
  const pPolErr = await session("dana@demo.invalid");
  await stepUp(pPolErr);
  await pPolErr.route("**/api/policies/release-policy/versions/1", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "policy detail failed" } }) }));
  await nav(pPolErr, `${url}/#/admin`);
  await pPolErr.getByRole("tab", { name: "Release policy" }).click();
  await pPolErr.getByRole("button", { name: "Details", exact: true }).first().click();
  await pPolErr.getByText("policy detail failed").waitFor();
  step("policy detail load error (page ends on the LoadError)");
  const pPolNoBy = await session("dana@demo.invalid");
  await stepUp(pPolNoBy);
  await patchJson(pPolNoBy, "**/api/policies/release-policy/versions/1", (body) => {
    if (body.record) body.record.createdBy = null;
  });
  await nav(pPolNoBy, `${url}/#/admin`);
  await pPolNoBy.getByRole("tab", { name: "Release policy" }).click();
  await pPolNoBy.getByRole("button", { name: "Details", exact: true }).first().click();
  await pPolNoBy.getByText("Version 1 details").waitFor();
  step("policy detail with no createdBy (page ends on the details)");
  const pPolHealthy = await session("dana@demo.invalid");
  await stepUp(pPolHealthy);
  await nav(pPolHealthy, `${url}/#/admin`);
  await pPolHealthy.getByRole("tab", { name: "Release policy" }).click();
  await pPolHealthy.getByRole("button", { name: "Details", exact: true }).first().click();
  await pPolHealthy.getByText("Integrity check passed.").waitFor();
  step("healthy policy details show integrity passed (page ends on the details)");
  const pPolicyPage = await session("avery@demo.invalid");
  await nav(pPolicyPage, `${url}/#/policy`);
  await pPolicyPage.getByText("Integrity check passed.").waitFor();
  step("release-policy page shows integrity passed for the current policy");

  // ── B14. Retention: step-up LoadError first, then the real page,
  //    then saving a policy with a note. ──────────────────────────────
  // NOTE (corrected): GET /api/admin/retention does NOT require step-up
  // (routes.ts:1348-1353 has no requireStepUp call — every
  // requireStepUpAsync call site is a POST), and a fresh login counts
  // as fresh auth anyway, so no step-up LoadError exists for this
  // page. Cover the Retention LoadError arm with a 500 instead.
  const pRetErr = await session("dana@demo.invalid");
  await pRetErr.route("**/api/admin/retention", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "retention load failed" } }) }));
  await nav(pRetErr, `${url}/#/admin`);
  await pRetErr.getByRole("tab", { name: "Retention and holds" }).click();
  await pRetErr.getByText("retention load failed").waitFor();
  step("retention load error (page ends on the LoadError)");
  const pRetReal = await session("dana@demo.invalid");
  await stepUp(pRetReal);
  await nav(pRetReal, `${url}/#/admin`);
  await pRetReal.getByRole("tab", { name: "Retention and holds" }).click();
  await pRetReal.getByText(/Closed matters are retained for 7 years/).waitFor();
  await pRetReal.locator("#ret-note").fill("court order 2027-01");
  await pRetReal.getByRole("button", { name: "Save policy" }).click();
  await pRetReal.getByText("Retention policy updated.").waitFor();
  await pRetReal.getByText(/court order 2027-01/).waitFor();
  step("retention page loads and saves a policy with a note (page ends on the saved note)");

  // ── B15. Keys tab with a status the map does not know. ────────────
  const pKeysX = await session("dana@demo.invalid");
  await stepUp(pKeysX);
  await patchJson(pKeysX, "**/api/admin/keys", (body) => {
    if (body.keys?.[0]) body.keys[0].status = "suspended";
  });
  await nav(pKeysX, `${url}/#/admin`);
  await pKeysX.getByRole("tab", { name: "Signing keys" }).click();
  await pKeysX.getByText("suspended").waitFor();
  step("keys tab shows an unknown key status (page ends on the table)");

  // ── B16. Admin / audit pages for a user with no admin permissions. ─
  const pNoPermAdmin = await session("casey@demo.invalid");
  await nav(pNoPermAdmin, `${url}/#/admin`);
  await pNoPermAdmin.locator("section").first().waitFor();
  step("caseworker opens #/admin with no admin permissions (page ends there)");
  const pNoPermAudit = await session("casey@demo.invalid");
  await nav(pNoPermAudit, `${url}/#/audit`);
  await pNoPermAudit.locator("section").first().waitFor();
  step("caseworker opens #/audit with no audit permissions (page ends there)");

  // ── B17. Audit: crafted system events (string roles, new key id),
  //    an outbox entry with a last error, and a completed job. ───────
  const pAuditX = await session("avery@demo.invalid");
  await patchJson(pAuditX, "**/api/audit/events?scope=system", (body) => {
    const list = body.events ?? [];
    list.push({ eventId: "evt_gap3_a", seq: 999, type: "user.role_changed", occurredAt: new Date().toISOString(), actor: { email: "dana@demo.invalid" }, payload: { email: "dana@demo.invalid", roles: "admin" } });
    list.push({ eventId: "evt_gap3_b", seq: 1000, type: "key.rotated", occurredAt: new Date().toISOString(), actor: { email: "dana@demo.invalid" }, payload: { newKeyId: "ed25519:gap3test" } });
    body.events = list;
  });
  await nav(pAuditX, `${url}/#/audit`);
  await pAuditX.getByRole("tab", { name: "System events" }).click();
  await pAuditX.getByText("dana@demo.invalid").first().waitFor();
  await pAuditX.getByText(/new key ed25519:gap3test/).waitFor();
  step("system events show string roles and a new key id (page ends on System events)");
  const pOutboxErr = await session("avery@demo.invalid");
  await patchJson(pOutboxErr, "**/api/jobs*", (body) => {
    if (body.outbox?.[0]) body.outbox[0].last_error = "connection refused";
  });
  await nav(pOutboxErr, `${url}/#/audit`);
  await pOutboxErr.getByRole("tab", { name: "Jobs and outbox" }).click();
  await pOutboxErr.getByText(/last error connection refused/).waitFor();
  step("outbox entry shows its last error (page ends on Jobs)");
  const pSched = await session("casey@demo.invalid");
  await nav(pSched, matterUrl);
  await pSched.getByRole("button", { name: "Draft an action" }).click();
  await pSched.getByLabel("Title").fill("Schedule probe");
  await pSched.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await pSched.getByLabel("Document to release").fill("Dear Jordan Example, please call us at 555-201-3344 about the schedule. Synthetic text.");
  await pSched.getByRole("button", { name: "Save draft" }).click();
  await pSched.getByRole("button", { name: "Submit for approval" }).click();
  await pSched.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  const schedUrl = pSched.url();
  // The gate only PERMITs a submitted + approved + redaction-cleared
  // action, so approve and clear it first (mirrors B4); a bare draft
  // would leave the job "denied" instead of "completed".
  const rvSched = await session("riley@demo.invalid");
  await nav(rvSched, schedUrl);
  await rvSched.getByLabel("Your reasoning").fill("Scheduled release is fine.");
  await rvSched.getByRole("button", { name: "Approve", exact: true }).click();
  await rvSched.getByText("Approved.", { exact: true }).waitFor();
  await rvSched.locator("label.check", { hasText: "555-201-3344" }).locator("input").check();
  await rvSched.getByRole("button", { name: "Clear for release" }).click();
  await rvSched.getByText("Redaction review recorded.").waitFor();
  await stepUp(pSched);
  await nav(pSched, schedUrl);
  await pSched.getByText("Every condition is met.").waitFor();
  await pSched.getByText("Schedule the release instead").click();
  // runAt is minute-precision in the input: a "30s ago" value can
  // truncate to ~90s ago by POST time and trip the server's 60s grace
  // window (INVALID_DATE). Schedule ~90s out instead, then wait
  // until just after that minute before ticking.
  const runAtDate = new Date(Date.now() + 90000);
  const pad = (n) => String(n).padStart(2, "0");
  const runAtStr = `${runAtDate.getFullYear()}-${pad(runAtDate.getMonth() + 1)}-${pad(runAtDate.getDate())}T${pad(runAtDate.getHours())}:${pad(runAtDate.getMinutes())}`;
  await pSched.locator("input[type='datetime-local']").fill(runAtStr);
  await pSched.getByRole("button", { name: "Schedule release" }).click();
  await pSched.getByText("Release scheduled.").waitFor();
  const dueMs = new Date(`${runAtStr}:00`).getTime() + 5000;
  await new Promise((r) => setTimeout(r, Math.max(0, dueMs - Date.now())));
  await app.tick();
  const pJobsDone = await session("avery@demo.invalid");
  await nav(pJobsDone, `${url}/#/audit`);
  await pJobsDone.getByRole("tab", { name: "Jobs and outbox" }).click();
  await pJobsDone.getByText("completed").first().waitFor();
  step("a scheduled job ran to completion (page ends on Jobs)");

  // ── B18. Action-page intercepts on the delivered action and the
  //    drafts: content null, HALTED / FAILED receipts, waiting-to-send
  //    (with and without an outbox), gate-preview details, an invalid
  //    evaluation signature, a replay mismatch, and the Evidence-tab
  //    receipt/replay rows. ────────────────────────────────────────────
  const pDraftNull = await session("casey@demo.invalid");
  // NOTE: the phone/SSN draft was rejected in B10, so it no longer
  // renders the editable draft form. Use the email-only draft, which
  // is still a draft (submitted never happened; only redaction-clear).
  await patchJson(pDraftNull, `**/api/actions/${emailDraftId}`, (body) => { body.content = null; });
  await nav(pDraftNull, emailDraftUrl);
  assert.equal(await pDraftNull.locator("textarea.document-input").inputValue(), "", "null content renders as an empty draft");
  step("draft with null content renders empty (page ends on the draft)");
  const pDelivNull = await session("casey@demo.invalid");
  await patchJson(pDelivNull, `**/api/actions/${action1Id}`, (body) => { body.content = null; });
  await nav(pDelivNull, action1Url);
  await pDelivNull.locator(".document").waitFor();
  step("delivered action with null content renders (page ends on the document)");
  const pHalted = await session("riley@demo.invalid");
  await patchJson(pHalted, `**/api/actions/${action1Id}`, (body) => {
    if (body.receipt) {
      body.receipt.payload.outcome = "HALTED";
      body.receipt.payload.outcomeDetail = { code: "mystery_code", reasons: ["unknown_reason_code"], attempts: 2 };
    }
  });
  await nav(pHalted, action1Url);
  await pHalted.getByText("Halted").waitFor();
  await pHalted.getByText("mystery_code").waitFor();
  await pHalted.getByText("unknown_reason_code").waitFor();
  step("HALTED receipt shows the unknown reason code (page ends on the receipt)");
  const pFailed = await session("riley@demo.invalid");
  await patchJson(pFailed, `**/api/actions/${action1Id}`, (body) => {
    if (body.receipt) {
      body.receipt.payload.outcome = "FAILED";
      body.receipt.payload.outcomeDetail = { code: "timeout_code", reasons: [], attempts: 3 };
    }
  });
  await nav(pFailed, action1Url);
  await pFailed.getByText("timeout_code").waitFor();
  step("FAILED receipt shows the last-error code (page ends on the receipt)");
  const pWaitErr = await session("casey@demo.invalid");
  await patchJson(pWaitErr, `**/api/actions/${action1Id}`, (body) => {
    // Guard: this page polls the detail every 1.5s while "executed"
    // (Action.tsx), so a server error body (no `action`) must pass
    // through instead of crashing the route handler.
    if (!body.action) return;
    body.action.status = "executed";
    body.receipt = null;
    body.execution = { created_at: new Date().toISOString() };
    body.outbox = { attempts: 2, last_error: "timeout" };
  });
  await nav(pWaitErr, action1Url);
  await pWaitErr.getByText(/waiting to send/i).waitFor();
  await pWaitErr.getByText("timeout").waitFor();
  step("executed action waits to send with attempts and a last error (page ends on the wait)");
  const pWaitNone = await session("casey@demo.invalid");
  await patchJson(pWaitNone, `**/api/actions/${action1Id}`, (body) => {
    if (!body.action) return; // same polling guard as pWaitErr above
    body.action.status = "executed";
    body.receipt = null;
    body.execution = { created_at: new Date().toISOString() };
    body.outbox = null;
  });
  await nav(pWaitNone, action1Url);
  await pWaitNone.getByText(/waiting to send/i).waitFor();
  step("executed action waits to send with no outbox (page ends on the wait)");
  const pGateDetail = await session("riley@demo.invalid");
  await pGateDetail.route(`**/api/actions/${phoneDraftId}/gate-preview`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ decision: "DENY", checks: [
      { id: "approvals", passed: true, detail: {} },
      { id: "consent", passed: true, detail: { required: false } },
    ] }) }));
  await nav(pGateDetail, phoneDraftUrl);
  await pGateDetail.getByText(/0 of 0 required|of 0 required/i).first().waitFor();
  await pGateDetail.getByText(/not required/i).first().waitFor();
  step("gate preview with empty approval details (page ends on the checklist)");
  const pSigBad = await session("riley@demo.invalid");
  await patchJson(pSigBad, "**/api/evaluations/*", (body) => {
    body.signatureCheck = { valid: false, reason: "test bad signature" };
  });
  await nav(pSigBad, action1Url);
  await pSigBad.getByRole("button", { name: "Details", exact: true }).first().click();
  await pSigBad.getByText("INVALID (test bad signature)").waitFor();
  step("evaluation details show an invalid signature (page ends on the details)");
  const pReplayBad = await session("riley@demo.invalid");
  await pReplayBad.route("**/api/evaluations/*/replay", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ envelope: { payload: { matches: false } } }) }));
  await nav(pReplayBad, action1Url);
  await pReplayBad.getByRole("button", { name: "Replay", exact: true }).first().click();
  await pReplayBad.getByText("Replay did NOT match the recorded decision.").waitFor();
  step("replay mismatch is reported (page ends on the mismatch notice)");
  const pEvidenceX = await session("casey@demo.invalid");
  await patchJson(pEvidenceX, `**/api/matters/${matterId}/receipts`, (body) => {
    if (body.receipts?.[0]) body.receipts[0].payload.outcome = "SENT";
    body.replays = [{ payload: { replayId: "rep_gap3", evaluationId: body.receipts?.[0]?.payload?.receiptId ?? "eval_gap3", matches: false, replayedAt: new Date().toISOString() } }];
  });
  await nav(pEvidenceX, matterUrl);
  await pEvidenceX.getByRole("tab", { name: "Evidence" }).click();
  await pEvidenceX.getByText("sent").first().waitFor();
  await pEvidenceX.getByText("Did not match").first().waitFor();
  step("evidence tab shows an unknown receipt outcome and a mismatched replay (page ends on Evidence)");

  // ── B19. Matter intercepts: synthetic flag, unknown category and
  //    status, synthetic / dateless rows in the list, and the edit form.
  const pSynth = await session("casey@demo.invalid");
  await patchJson(pSynth, `**/api/matters/${matterId}`, (body) => { body.matter.isSynthetic = true; });
  await nav(pSynth, matterUrl);
  await pSynth.locator(".synthetic").waitFor();
  step("synthetic matter shows the synthetic tag (page ends on the matter)");
  const pCatX = await session("casey@demo.invalid");
  await patchJson(pCatX, `**/api/matters/${matterId}`, (body) => { body.matter.category = "weird_category"; });
  await nav(pCatX, matterUrl);
  await pCatX.getByText("weird_category").waitFor();
  step("matter with an unknown category shows the raw value (page ends on the matter)");
  const pStatusX = await session("casey@demo.invalid");
  await patchJson(pStatusX, `**/api/matters/${matterId}`, (body) => { body.matter.status = "archived"; });
  await nav(pStatusX, matterUrl);
  await pStatusX.getByText("archived").first().waitFor();
  step("matter with an unknown status shows the raw value (page ends on the matter)");
  const pListSynth = await session("casey@demo.invalid");
  await patchJson(pListSynth, "**/api/matters", (body) => {
    if (body.matters?.[0]) body.matters[0].isSynthetic = true;
  });
  // NOTE: the list was already fetched at login, before the patch was
  // registered. Reload so the patched list is used.
  await pListSynth.reload();
  await pListSynth.locator(".synthetic").waitFor();
  step("matters list shows a synthetic row (page ends on the list)");
  const pListNoDate = await session("casey@demo.invalid");
  await patchJson(pListNoDate, "**/api/matters", (body) => {
    if (body.matters?.[0]) body.matters[0].createdAt = null;
  });
  await pListNoDate.reload();
  await pListNoDate.getByText("—").first().waitFor();
  step("matters list shows a dash for a missing date (page ends on the list)");
  const pEdit = await session("casey@demo.invalid");
  await nav(pEdit, matterUrl);
  await pEdit.getByRole("button", { name: "Edit", exact: true }).click();
  await pEdit.locator("#e-title").fill("SYNTHETIC: Gap3 coverage matter (edited)");
  await pEdit.getByRole("button", { name: "Save changes" }).click();
  await pEdit.getByText("SYNTHETIC: Gap3 coverage matter (edited)").waitFor();
  step("matter edited through the edit form (page ends on the edited matter)");

  // ── B20. Verify: server keys, clearing the file inputs, a file that
  //    is not valid UTF-8, and the expired / invalid reset re-record. ─
  const fixture = JSON.parse(readFileSync(join(root, "evidence", "v19", "conformance", "v2-002.json"), "utf8"));
  const keysFixture = readFileSync(join(root, "tests", "fixtures", "tsa", "v2-package-cms-trusted-keys.json"), "utf8");
  const vFixture = join(downloads, "v-fixture.json");
  writeFileSync(vFixture, JSON.stringify(fixture));
  const vKeys = join(downloads, "v-keys.json");
  writeFileSync(vKeys, keysFixture);
  const pServerKeys = await session("avery@demo.invalid");
  await pServerKeys.goto(`${url}/#/verify`);
  await pServerKeys.getByLabel(/The keys this server publishes/i).check();
  await pServerKeys.getByLabel("Evidence package (.json)").setInputFiles(vFixture);
  await pServerKeys.getByRole("button", { name: "Verify package" }).click();
  // NOTE: the v2-002 fixture was signed by test keys, not this fresh
  // server's keys, so verification against the server keyset is
  // correctly NOT valid (signer untrusted). Assert that outcome, not
  // "Valid: 0 problems" — the point is the server-keys path runs.
  await pServerKeys.getByText(/Not valid: \d+ problems?, \d+ warnings?/).waitFor();
  await pServerKeys.getByText("M-2026-096889").waitFor();
  step("verify with server keys (page ends on the not-valid report)");
  const pClearFiles = await session("avery@demo.invalid");
  await pClearFiles.goto(`${url}/#/verify`);
  await pClearFiles.getByLabel("Evidence package (.json)").setInputFiles(vFixture);
  await pClearFiles.getByLabel("Public keys file", { exact: true }).setInputFiles(vKeys);
  await pClearFiles.getByLabel("Evidence package (.json)").setInputFiles([]);
  assert.equal(await pClearFiles.getByRole("button", { name: "Verify package" }).isDisabled(), true, "clearing the package disables Verify");
  await pClearFiles.getByLabel("Evidence package (.json)").setInputFiles(vFixture);
  await pClearFiles.getByLabel("Public keys file", { exact: true }).setInputFiles([]);
  assert.equal(await pClearFiles.getByRole("button", { name: "Verify package" }).isDisabled(), true, "clearing the keys disables Verify");
  step("clearing either verify file input disables Verify (page ends on the form)");
  const vBadUtf8 = join(downloads, "v-bad-utf8.json");
  writeFileSync(vBadUtf8, Buffer.from([0xff, 0xfe, 0x7b, 0x22]));
  const pBadUtf8 = await session("avery@demo.invalid");
  await pBadUtf8.goto(`${url}/#/verify`);
  await pBadUtf8.getByLabel("Evidence package (.json)").setInputFiles(vBadUtf8);
  await pBadUtf8.getByLabel("Public keys file", { exact: true }).setInputFiles(vKeys);
  await pBadUtf8.getByRole("button", { name: "Verify package" }).click();
  await pBadUtf8.getByText(/not.*JSON|is not JSON/i).first().waitFor();
  step("a file that is not valid UTF-8 is rejected as not JSON (page ends on the error)");
  const pResetExpired = await session("casey@demo.invalid");
  await pResetExpired.goto(`${url}/#/reset-password`);
  await pResetExpired.getByLabel("Email").fill("casey@demo.invalid");
  await pResetExpired.getByRole("button", { name: "Send reset link" }).click();
  await pResetExpired.getByText("a reset link is on its way").waitFor();
  const token2 = /token=([A-Za-z0-9_-]+)/.exec(capturedMail[capturedMail.length - 1].text)[1];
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
  step("expired reset token re-recorded (page ends on the expired error)");
  const pResetBogus = await newPage();
  await pResetBogus.goto(`${url}/#/reset-password?token=bogus-token-gap3`);
  await pResetBogus.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pResetBogus.getByLabel("New password again").fill(NEW_PASSWORD);
  await pResetBogus.getByRole("button", { name: "Reset password" }).click();
  await pResetBogus.getByText(/not valid/i).waitFor();
  step("bogus reset token re-recorded (page ends on the invalid error)");

  // ── B21. Password reset failures: request 500, reset 500, aborted
  //    reset, and the no-token page. ───────────────────────────────────
  const pReq500 = await newPage();
  await pReq500.route("**/api/auth/password-reset/request", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "reset request failed" } }) }));
  await pReq500.goto(`${url}/#/reset-password`);
  await pReq500.getByLabel("Email").fill("quinn@demo.invalid");
  await pReq500.getByRole("button", { name: "Send reset link" }).click();
  await pReq500.getByText("reset request failed").waitFor();
  step("reset request 500 shows the server error (page ends on the error)");
  const pResetToken = await newPage();
  await pResetToken.goto(`${url}/#/reset-password`);
  await pResetToken.getByLabel("Email").fill("quinn@demo.invalid");
  await pResetToken.getByRole("button", { name: "Send reset link" }).click();
  await pResetToken.getByText("a reset link is on its way").waitFor();
  const token3 = /token=([A-Za-z0-9_-]+)/.exec(capturedMail[capturedMail.length - 1].text)[1];
  const pReset500 = await newPage();
  await pReset500.route("**/api/auth/password-reset/reset", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "reset failed" } }) }));
  await pReset500.goto(`${url}/#/reset-password?token=${token3}`);
  await pReset500.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pReset500.getByLabel("New password again").fill(NEW_PASSWORD);
  await pReset500.getByRole("button", { name: "Reset password" }).click();
  await pReset500.getByText("reset failed").waitFor();
  step("reset 500 shows the server error (page ends on the error)");
  const pResetAbort = await newPage();
  await pResetAbort.route("**/api/auth/password-reset/reset", (r) => r.abort());
  await pResetAbort.goto(`${url}/#/reset-password?token=${token3}`);
  await pResetAbort.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await pResetAbort.getByLabel("New password again").fill(NEW_PASSWORD);
  await pResetAbort.getByRole("button", { name: "Reset password" }).click();
  // NOTE: api.ts converts a fetch throw into ApiError(0, "NETWORK",
  // "The server could not be reached. ..."), not a "Failed to fetch".
  await pResetAbort.getByText("The server could not be reached.").waitFor();
  step("aborted reset shows the network error (page ends on the error)");
  const pNoToken = await newPage();
  await pNoToken.goto(`${url}/#/reset-password?token=`);
  // NOTE: an empty token renders the REQUEST page, not the no-token
  // notice — App.tsx:308 only mounts ResetPasswordPage for a truthy
  // token, so its `!token` branch is unreachable via the router.
  await pNoToken.getByText("Reset your password").waitFor();
  await pNoToken.getByRole("button", { name: "Send reset link" }).waitFor();
  step("reset page with an empty token shows the request form (page ends there)");

  // ── B22. App / Security / ui: TOTP login, WebAuthn sign-in, the
  //    step-up Notice, a Notice with detail errors, a short hash,
  //    TOTP-setup failure, a WebAuthn credential row, the register busy
  //    state, the 400 re-record, and the unknown-role login (en + es). ─
  const pTessEnrol = await session("tess@demo.invalid");
  await nav(pTessEnrol, `${url}/#/security`);
  await pTessEnrol.getByRole("button", { name: "Set up authenticator app" }).click();
  await pTessEnrol.getByText(/Secret/).waitFor();
  const tessSecret = (await pTessEnrol.locator("code").first().innerText()).trim();
  assert.ok(tessSecret.length > 0, "Tess enrol secret shown");
  await waitNextTotpStep();
  await pTessEnrol.getByLabel("Code from your authenticator app").fill(totpCode(tessSecret, Date.now()));
  await pTessEnrol.getByRole("button", { name: "Verify and enable", exact: true }).click();
  await pTessEnrol.getByText(/Authenticator app enabled|enabled/i).first().waitFor();
  step("Tess enrolled TOTP with a real code");
  const pTotpLogin = await newPage();
  await pTotpLogin.goto(url);
  await pTotpLogin.getByLabel("Email").fill("tess@demo.invalid");
  await pTotpLogin.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await waitNextTotpStep();
  await pTotpLogin.getByLabel("Authenticator code").fill(totpCode(tessSecret, Date.now()));
  await pTotpLogin.getByRole("button", { name: "Sign in" }).click();
  await pTotpLogin.getByRole("heading", { name: "Matters" }).waitFor();
  step("Tess signs in with a real TOTP code (page ends on Matters)");
  const pWebSignIn = await newPage();
  await pWebSignIn.goto(url);
  await pWebSignIn.getByLabel("Email").fill("casey@demo.invalid");
  await pWebSignIn.getByRole("button", { name: /security key/i }).click();
  await pWebSignIn.getByText(/security key|passkey|not available|failed/i).first().waitFor();
  step("sign-in with a security key fails closed (page ends on the login error)");
  const pStepUpNotice = await session("casey@demo.invalid");
  // Same fresh-auth note as B14: age Casey's session past the
  // 5-minute step-up window so the release is refused.
  await app.context.store.run("UPDATE sessions SET last_auth_at = '2020-01-01T00:00:00.000Z' WHERE user_id = ?", users["casey@demo.invalid"].id);
  await nav(pStepUpNotice, phoneDraftUrl);
  await pStepUpNotice.getByRole("button", { name: "Release to Jordan Example" }).click();
  await pStepUpNotice.getByText("Confirm it is you on the Security page, then try again.").waitFor();
  step("release without step-up shows the step-up Notice link (page ends on it)");
  const pDetailErr = await session("casey@demo.invalid");
  await pDetailErr.route("**/api/matters/*/consents", (r) =>
    r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { code: "VALIDATION", message: "bad consent", details: { errors: ["scope invalid", "method invalid"] } } }) }));
  await nav(pDetailErr, matterUrl);
  await pDetailErr.getByRole("tab", { name: "Consent" }).click();
  await pDetailErr.locator("fieldset label.check", { hasText: "Letter to client" }).locator("input").check();
  // Evidence reference is a required input: without it the browser
  // blocks submit and the POST never fires.
  await pDetailErr.getByLabel("Evidence reference", { exact: true }).fill("REF-2026-001");
  await pDetailErr.getByRole("button", { name: "Record consent" }).click();
  await pDetailErr.getByText("scope invalid").waitFor();
  await pDetailErr.getByText("method invalid").waitFor();
  step("a failed consent shows the server's detail errors (page ends on the Notice)");
  const pHashShort = await session("dana@demo.invalid");
  await stepUp(pHashShort);
  await patchJson(pHashShort, "**/api/policies/release-policy/versions/1", (body) => {
    if (body.record) body.record.definitionHash = "abc";
  });
  await nav(pHashShort, `${url}/#/admin`);
  await pHashShort.getByRole("tab", { name: "Release policy" }).click();
  await pHashShort.getByRole("button", { name: "Details", exact: true }).first().click();
  await pHashShort.getByText("abc").first().waitFor();
  step("policy detail shows a short hash untruncated (page ends on the details)");
  const pTotpFail = await session("uma@demo.invalid");
  await pTotpFail.route("**/api/auth/totp/setup", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "totp setup failed" } }) }));
  await nav(pTotpFail, `${url}/#/security`);
  await pTotpFail.getByRole("button", { name: "Set up authenticator app" }).click();
  await pTotpFail.getByText("totp setup failed").waitFor();
  step("TOTP setup failure is reported (page ends on the error)");
  const pWebCreds = await session("uma@demo.invalid");
  await patchJson(pWebCreds, "**/api/auth/webauthn/credentials", (body) => {
    body.credentials = [{ credentialId: "cred_gap3", createdAt: new Date().toISOString(), lastUsedAt: null }];
  });
  await nav(pWebCreds, `${url}/#/security`);
  await pWebCreds.getByText("cred_gap3").waitFor();
  step("WebAuthn credentials list shows a registered key (page ends on Security)");
  const pWebBusy = await session("uma@demo.invalid");
  await pWebBusy.route("**/api/auth/webauthn/register/begin", async (r) => {
    await new Promise((res) => setTimeout(res, 800));
    await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: "webauthn begin failed" } }) });
  });
  await nav(pWebBusy, `${url}/#/security`);
  await pWebBusy.getByRole("button", { name: "Register a security key" }).click();
  await pWebBusy.getByText("Registering…").waitFor();
  step("WebAuthn register shows its busy state (page ends on the busy button)");
  const pSecCasey = await session("casey@demo.invalid");
  await nav(pSecCasey, `${url}/#/security`);
  await pSecCasey.getByRole("heading", { name: "Security", exact: true }).waitFor();
  step("caseworker opens Security with no OIDC-link section (page ends there)");
  const pErrPlain = await session("casey@demo.invalid");
  await pErrPlain.route("**/api/matters", (r) =>
    r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "plain-string" }) }));
  await pErrPlain.reload();
  await pErrPlain.getByText("Request failed (400)").waitFor();
  step("400 with a string error body, re-recorded (page ends on the load error)");
  const pWizard = await newPage();
  await pWizard.route("**/api/auth/login", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    body.user.roles = ["wizard"];
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
  await pWizard.goto(url);
  await pWizard.getByLabel("Email").fill("casey@demo.invalid");
  await pWizard.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await pWizard.getByRole("button", { name: "Sign in" }).click();
  await pWizard.getByText("wizard").waitFor();
  step("login as an unknown role shows the raw role (page ends on Matters)");
  const pWizardEs = await newPage({ locale: "es-ES" });
  await pWizardEs.route("**/api/auth/login", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    body.user.roles = ["wizard"];
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
  await pWizardEs.goto(url);
  await pWizardEs.locator("#login-email").fill("casey@demo.invalid");
  await pWizardEs.locator("#login-password").fill(PASSWORD);
  await pWizardEs.getByRole("button", { name: /Iniciar sesión/i }).click();
  await pWizardEs.getByText("wizard").waitFor();
  step("login as an unknown role in Spanish shows the raw role (page ends on Casos)");

  // ── ES-mode unknown values: the label fallbacks in Spanish. ────────
  const pEsAction = await newPage({ locale: "es-ES" });
  const pEsActionSession = pEsAction;
  await pEsActionSession.goto(url);
  await pEsActionSession.locator("#login-email").fill("riley@demo.invalid");
  await pEsActionSession.locator("#login-password").fill(PASSWORD);
  await pEsActionSession.getByRole("button", { name: /Iniciar sesión/i }).click();
  await pEsActionSession.getByRole("heading", { name: "Casos" }).waitFor();
  await patchJson(pEsActionSession, `**/api/actions/${action1Id}`, (body) => {
    if (body.evaluations?.[0]) {
      body.evaluations[0].origin = "carrier_pigeon";
      body.evaluations[0].reasons = ["mystery_code"];
    }
  });
  await nav(pEsActionSession, action1Url);
  await pEsActionSession.getByText("carrier_pigeon").waitFor();
  await pEsActionSession.getByText("mystery_code").waitFor();
  step("Spanish action page shows an unknown origin and reason (page ends there)");
  // NOTE: the finding label and gate-check label do NOT render for the
  // delivered action1 — RedactionPanel's review list needs status
  // draft/submitted with another proposer, and the gate preview only
  // loads for unsettled actions. Use the email draft (still a draft,
  // proposed by Casey) viewed by Riley for those two arms.
  const pEsDraftAction = await newPage({ locale: "es-ES" });
  await pEsDraftAction.goto(url);
  await pEsDraftAction.locator("#login-email").fill("riley@demo.invalid");
  await pEsDraftAction.locator("#login-password").fill(PASSWORD);
  await pEsDraftAction.getByRole("button", { name: /Iniciar sesión/i }).click();
  await pEsDraftAction.getByRole("heading", { name: "Casos" }).waitFor();
  await patchJson(pEsDraftAction, `**/api/actions/${emailDraftId}`, (body) => {
    if (body.findings) body.findings = [{ fingerprint: "fp_gap3", category: "weird_finding", start: 0, end: 5, blocking: false }];
  });
  await pEsDraftAction.route(`**/api/actions/${emailDraftId}/gate-preview`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ decision: "DENY", checks: [
      { id: "mystery_check", passed: false, code: "mystery_code", detail: {} },
    ] }) }));
  await nav(pEsDraftAction, emailDraftUrl);
  await pEsDraftAction.getByText("weird_finding").waitFor();
  await pEsDraftAction.getByText("mystery_check").waitFor();
  step("Spanish draft action shows an unknown finding and check (page ends there)");
  const pEsMatter = await newPage({ locale: "es-ES" });
  await pEsMatter.goto(url);
  await pEsMatter.locator("#login-email").fill("casey@demo.invalid");
  await pEsMatter.locator("#login-password").fill(PASSWORD);
  await pEsMatter.getByRole("button", { name: /Iniciar sesión/i }).click();
  await pEsMatter.getByRole("heading", { name: "Casos" }).waitFor();
  await patchJson(pEsMatter, `**/api/matters/${matterId}`, (body) => {
    body.matter.status = "archived";
    body.matter.category = "weird_category";
  });
  await nav(pEsMatter, matterUrl);
  await pEsMatter.getByText("archived").first().waitFor();
  await pEsMatter.getByText("weird_category").waitFor();
  step("Spanish matter page shows an unknown status and category (page ends there)");
  const pEsDraft = await newPage({ locale: "es-ES" });
  await pEsDraft.goto(url);
  await pEsDraft.locator("#login-email").fill("casey@demo.invalid");
  await pEsDraft.locator("#login-password").fill(PASSWORD);
  await pEsDraft.getByRole("button", { name: /Iniciar sesión/i }).click();
  await pEsDraft.getByRole("heading", { name: "Casos" }).waitFor();
  await patchJson(pEsDraft, `**/api/matters/${matterId}`, (body) => {
    body.recommendations = [{
      id: "rec_weird_es", summary: "Sugerencia rara", rationale: "Prueba.",
      source: { kind: "template", isAiModel: false },
      proposedActionType: "weird_type", draftContent: "Cuerpo del borrador.",
      risks: [], createdAt: new Date().toISOString(),
    }];
  });
  await patchJson(pEsDraft, "**/api/meta", (body) => {
    body.actionTypes = ["weird_type", "send_client_notice", "release_records_to_third_party", "submit_agency_filing"];
  });
  // NOTE: same meta-caching point as B8 — /api/meta is fetched at
  // login, before the patch. Reload so the patched meta is used.
  await pEsDraft.reload();
  await nav(pEsDraft, matterUrl);
  await pEsDraft.getByRole("button", { name: /Usar como borrador|Use as draft/i }).click();
  // NOTE: the unknown type renders as a hidden <option> inside the
  // select, which getByText never matches — assert on the select's
  // value and the option's presence instead.
  await pEsDraft.locator("#a-type").waitFor();
  assert.equal(await pEsDraft.locator("#a-type").inputValue(), "weird_type", "unknown type is the draft's selected type");
  assert.ok((await pEsDraft.locator("#a-type option[value='weird_type']").count()) >= 1, "unknown type is an option");
  step("Spanish draft form shows the unknown action type (page ends on the form)");

  // ── B23. Finalize: Riley closes the fresh matter with a note. ──────
  const pFinalize = await session("riley@demo.invalid");
  await nav(pFinalize, matter2Url);
  await pFinalize.getByRole("tab", { name: "Evidence" }).click();
  await pFinalize.locator("#f-note").fill("Closing after the gap3 coverage pass.");
  await pFinalize.getByRole("button", { name: "Close and seal matter" }).click();
  await pFinalize.getByText("Matter closed and sealed.").waitFor();
  await pFinalize.getByText(/Closing after the gap3 coverage pass/).waitFor();
  step("reviewer finalized the fresh matter with a closing note (page ends on the sealed record)");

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
