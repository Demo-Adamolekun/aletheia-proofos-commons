// v21 client-coverage follow-up, file 2: administration, audit, identity,
// verification and the policy/approval-expiry flows.
//
// Drives the built web client through Admin (users / pending changes /
// policies / retention / keys, all two-person), Audit (chains / system
// events / security log / metrics / jobs), Security (step-up incl. the
// stale-session STEP_UP_REQUIRED notice, TOTP enrol/verify/disable,
// WebAuthn register + sign-in via a CDP virtual authenticator, OIDC link
// and the configured-OIDC section), password reset with a capturing mailer
// (valid token, expired token, mismatch), the Verify page (server keys,
// invalid package, tampered package), login failure paths, forced and
// voluntary password changes, and a policy version with a 60 s approval
// TTL whose approval expires before execution.
//
// Run (from the repo root, after `npm run build` with the non-minified
// coverage bundle swapped into dist/web/assets/app.js):
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=evidence/v21/client-js-coverage-admin.json \
//   node tests/e2e/v21-client-admin.e2e.mjs
//
// Chromium only (JS coverage is a CDP feature). Synthetic data only.
// The server is opened with worker:false: nothing dispatches until the
// test calls app.tick(). The mailer captures reset links in memory.
// Direct API calls (page.context().request with the session CSRF token)
// are setup only: reading user ids and the current policy definition.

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
const NEW_PASSWORD = "e2e-new-password-1234";
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v21-admin-"));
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
    ALETHEIA_INSTITUTION_NAME: "Admin Coverage (synthetic)",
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
]) {
  users[email] = await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD }, sys);
}
// F11 leaves one producer of the forced first-sign-in password change: an
// account whose password was set WITH the flag, as the CLI bootstrap does
// (src/server/cli.ts). Frank is that account; section H covers the forced
// page with him. (Admin-created accounts can no longer reach it — they
// enrol instead; see section B.)
users["frank@demo.invalid"] = await createUserAsync(app.context, { email: "frank@demo.invalid", displayName: "Frank Forced", roles: ["caseworker"], password: PASSWORD, passwordChangeRequired: true }, sys);
// Served from localhost (not 127.0.0.1): Chromium rejects IP-literal
// WebAuthn RP IDs ("This is an invalid domain"), so the default RP ID
// "localhost" only works on a localhost origin.
const { url } = await app.listen(0, "localhost");
console.log(`server ${url}`);

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v21", "client-js-coverage-admin.json");
if (!JS_COVERAGE) throw new Error("this script only exists to collect JS coverage: set ALETHEIA_E2E_JS_COVERAGE=1");

const browser = await chromium.launch();
const consoleErrors = [];
const coveragePages = [];
async function newPage() {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  coveragePages.push(page);
  // Expected fail-closed responses: 400/401/403/404/409/500/503. The 409 is
  // the app's standard conflict status (stale revision, not reviewable,
  // expired approvals on execute); the 500 is the OIDC discovery failure
  // (fake issuer): the server honestly returns "The request failed. No
  // partial changes were saved."
  page.on("console", (m) => m.type() === "error" && !/status of (400|401|403|404|409|500|503)/.test(m.text()) && consoleErrors.push(m.text()));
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
async function nav(page, target) {
  if (page.url() === target) await page.reload();
  else await page.goto(target);
}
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
// TOTP codes change every 30 s; wait for the next step so a fresh code is
// never a replay of the one just used.
async function waitNextTotpStep() {
  const now = Date.now();
  const wait = 30000 - (now % 30000) + 500;
  await new Promise((r) => setTimeout(r, wait));
}
const step = (n) => console.log(`  ✓ ${n}`);

let exitCode = 0;
try {
  // A. Mini workflow so later pages have live data (delivered action,
  // evidence package, matter-scoped chains, system events).
  const cw = await session("casey@demo.invalid");
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Admin coverage matter");
  await cw.getByLabel("Client name").fill("Jordan Example");
  await cw.getByLabel("What happened").fill("Synthetic matter for admin/audit coverage.");
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  const matterUrl = cw.url();
  const matterId = matterUrl.split("/matters/")[1].split("/")[0];
  await cw.getByRole("button", { name: "Get a template suggestion" }).click();
  await cw.getByText("Template, not an AI model").waitFor();
  await cw.getByRole("button", { name: "Use as a draft" }).click();
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByRole("button", { name: "Save draft" }).click();
  // The draft save navigates to the new action page; wait for that
  // navigation (and for the submitted status after Submit) before reading
  // cw.url() — reading it mid-navigation returned a stale URL and made the
  // reviewer open the wrong action (flaky 409 ACTION_NOT_REVIEWABLE).
  await cw.waitForURL(/\/actions\/act_/);
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  const actionUrl = cw.url();
  const rv = await session("riley@demo.invalid");
  await rv.goto(actionUrl);
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  await rv.getByLabel("Your reasoning").fill("Accurate statement of the client's options.");
  await rv.getByRole("button", { name: "Approve", exact: true }).click();
  await rv.getByText("Approved.", { exact: true }).waitFor();
  await stepUp(cw);
  await nav(cw, actionUrl);
  await cw.getByRole("button", { name: "Release to Jordan Example" }).click();
  await cw.getByText(/Released\. Authorization will be checked once more|Released and delivered/).first().waitFor();
  await app.tick();
  await cw.locator(".status", { hasText: "Delivered" }).first().waitFor({ timeout: 20000 });
  const au = await session("avery@demo.invalid");
  await nav(au, matterUrl);
  await au.getByRole("tab", { name: "Evidence" }).click();
  const [pkgDownload] = await Promise.all([au.waitForEvent("download"), au.getByRole("button", { name: "Download evidence package" }).click()]);
  const pkgPath = join(downloads, pkgDownload.suggestedFilename());
  await pkgDownload.saveAs(pkgPath);
  const [keysDownload] = await Promise.all([au.waitForEvent("download"), au.getByRole("button", { name: "Download public keys", exact: true }).click()]);
  const keysPath = join(downloads, keysDownload.suggestedFilename());
  await keysDownload.saveAs(keysPath);
  step("mini workflow delivered; auditor downloaded evidence package + keys");

  // B. Admin users: role toggle to empty (no call), role add (pending),
  // duplicate-email error, create Temp (pending), disable/enable, reset.
  const ad = await session("admin@demo.invalid");
  await ad.goto(`${url}/#/admin`);
  await ad.getByText("Riley Reviewer").waitFor();
  const rileyRow = ad.locator("tr", { hasText: "Riley Reviewer" });
  // Unchecking Riley's only role would leave none: no request is made and
  // the (controlled) checkbox stays checked.
  await rileyRow.getByLabel("Reviewer").click();
  await ad.waitForTimeout(500);
  assert.equal(await rileyRow.getByLabel("Reviewer").isChecked(), true, "empty role set is not filed");
  // Add Caseworker to Riley: files a pending change. The checkbox stays
  // unchecked until a second administrator approves (two-person rule).
  await rileyRow.getByLabel("Caseworker").click();
  await ad.getByText("Roles updated for Riley Reviewer.").waitFor();
  assert.equal(await rileyRow.getByLabel("Caseworker").isChecked(), false, "role change is pending, not applied");
  // Create Temp via the form; duplicate email first (409 error notice).
  // F11: the form has no password field — on approval the account is
  // created and a single-use enrolment link is issued instead.
  await ad.getByLabel("Name", { exact: true }).fill("Casey Clone");
  await ad.getByLabel("Email", { exact: true }).fill("casey@demo.invalid");
  assert.equal(await ad.getByLabel("Initial password").count(), 0, "F11: the create form has no admin-chosen password field");
  await ad.getByRole("button", { name: "Create account" }).click();
  await ad.getByText(/already exists/i).waitFor();
  await ad.getByLabel("Name", { exact: true }).fill("Temp Test");
  await ad.getByLabel("Email", { exact: true }).fill("temp@demo.invalid");
  await ad.getByRole("button", { name: "Create account" }).click();
  await ad.getByText("Account created.").waitFor();
  step("admin users: empty-role no-op, role change + create filed, duplicate rejected");
  // Dana approves the role change via the UI (fresh sign-in). The Temp
  // creation is approved through the API (setup): the apply step returns
  // the single-use enrolment token ONLY in the decide response — the web
  // UI does not surface it (there is no enrolment landing page yet) — so
  // the token is captured here and Temp sets their own password with it,
  // the F11 flow the integration suite pins end to end.
  let dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  await dana.getByText("account/update").first().waitFor();
  dana.once("dialog", (d) => d.accept("Role change looks right."));
  await dana.locator("li", { hasText: "account/update" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  const pendingNow = await api(dana, "GET", "/api/admin/pending-changes?status=pending");
  const createChange = pendingNow.pendingChanges.find((c) => c.action === "account/create");
  assert.ok(createChange, "the account/create change is pending for Dana");
  const applied = await api(dana, "POST", `/api/admin/pending-changes/${createChange.id}/approve`, { reason: "Temp account approved." });
  const enrolToken = applied.pendingChange?.enrolment?.token;
  assert.ok(enrolToken, "the apply step issued the enrolment token in the decide response");
  const enrolRes = await fetch(`${url}/api/auth/enrol`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: enrolToken, newPassword: "temp-password-1234" }) });
  assert.equal(enrolRes.status, 200, `Temp enrols with a self-chosen password: ${await enrolRes.text()}`);
  await nav(dana, `${url}/#/admin`);
  await dana.getByText("Temp Test").waitFor();
  step("second admin approved role change + Temp creation; Temp enrolled with a self-chosen password");
  // Temp: disable (approve), enable (reject — stays disabled), reset (approve).
  await nav(ad, `${url}/#/admin`);
  await ad.getByText("Temp Test").waitFor();
  await ad.locator("tr", { hasText: "Temp Test" }).getByRole("button", { name: "Disable" }).click();
  await ad.getByText("Account disabled; sessions ended.").waitFor();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Disabling the temp account."));
  await dana.locator("li", { hasText: "account/update" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  await nav(ad, `${url}/#/admin`);
  await ad.getByText("Disabled").first().waitFor();
  await ad.locator("tr", { hasText: "Temp Test" }).getByRole("button", { name: "Enable" }).click();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Not re-enabling yet."));
  await dana.locator("li", { hasText: "account/update" }).getByRole("button", { name: "Reject", exact: true }).click();
  await dana.getByText("Request rejected.").waitFor();
  step("Temp disabled (approved); re-enable rejected (stays disabled)");
  // Re-enable on a second request (approved) so Temp is active again for
  // the forced-password-change flow later.
  await nav(ad, `${url}/#/admin`);
  await ad.locator("tr", { hasText: "Temp Test" }).getByRole("button", { name: "Enable" }).click();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Re-enabling the temp account."));
  await dana.locator("li", { hasText: "account/update" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  await nav(ad, `${url}/#/admin`);
  await ad.locator("tr", { hasText: "Temp Test" }).getByText("Active").waitFor();
  step("Temp re-enabled (approved on second request)");
  // Reset password form (F11): no administrator-chosen password exists —
  // the form carries only the explanatory note and the request button;
  // on approval the person receives a single-use enrolment (reset) link
  // and sets their own.
  await nav(ad, `${url}/#/admin`);
  await ad.locator("tr", { hasText: "Temp Test" }).getByRole("button", { name: "Reset password" }).click();
  await ad.getByText("No administrator chooses this password").waitFor();
  assert.equal(await ad.getByLabel("New password", { exact: true }).count(), 0, "F11: the reset form has no admin-chosen password field");
  await ad.getByRole("button", { name: "Cancel" }).click();
  await ad.locator("tr", { hasText: "Temp Test" }).getByRole("button", { name: "Reset password" }).click();
  await ad.getByRole("button", { name: "Request password reset" }).click();
  await ad.getByText("Password reset requested for Temp Test.").waitFor();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Reset approved."));
  await dana.locator("li", { hasText: "account/password" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  step("Temp password reset filed + approved by second admin");
  // Approve with an empty prompt does nothing; self-approval is refused.
  await nav(ad, `${url}/#/admin`);
  await ad.getByRole("tab", { name: "Signing keys" }).click();
  await ad.getByRole("button", { name: "Request key rotation" }).click();
  await ad.getByText("Key rotation requested. A second administrator must approve it.").waitFor();
  await ad.getByRole("tab", { name: "Pending approvals" }).click();
  ad.once("dialog", (d) => d.dismiss());
  await ad.locator("li", { hasText: "key/rotate" }).getByRole("button", { name: "Approve", exact: true }).click();
  await ad.getByText("key/rotate").waitFor();
  ad.once("dialog", (d) => d.accept("Approving my own request."));
  await ad.locator("li", { hasText: "key/rotate" }).getByRole("button", { name: "Approve", exact: true }).click();
  await ad.getByText("The administrator who requested a change cannot approve it. A second, distinct administrator must decide.").waitFor();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Rotation approved."));
  await dana.locator("li", { hasText: "key/rotate" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  await nav(ad, `${url}/#/admin`);
  await ad.getByRole("tab", { name: "Signing keys" }).click();
  await ad.getByText("Retired").waitFor();
  step("key rotation: empty prompt no-op, self-approval refused, second admin approved; old key retired");
  // Revoke the active key, then rotate again so an active key remains.
  ad.once("dialog", (d) => d.accept("Key no longer trusted."));
  await ad.getByRole("button", { name: "Request revocation" }).first().click();
  await ad.getByText("Key revocation requested. A second administrator must approve it.").waitFor();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Revocation approved."));
  await dana.locator("li", { hasText: "key/revoke" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  await nav(ad, `${url}/#/admin`);
  await ad.getByRole("tab", { name: "Signing keys" }).click();
  await ad.getByText("Revoked").waitFor();
  await ad.getByRole("button", { name: "Request key rotation" }).click();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Rotation approved."));
  await dana.locator("li", { hasText: "key/rotate" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  const [keysDl] = await Promise.all([ad.waitForEvent("download"), (async () => {
    await nav(ad, `${url}/#/admin`);
    await ad.getByRole("tab", { name: "Signing keys" }).click();
    await ad.getByRole("button", { name: "Download public keys file" }).click();
  })()]);
  assert.ok(keysDl.suggestedFilename().includes("trusted-keys"));
  step("active key revoked (approved), rotated again; keys downloaded");

  // C. Policies: details, invalid JSON, invalid policy (details list),
  // v2 with 60 s TTL (approve + activate, confirm dismissed once).
  await nav(ad, `${url}/#/admin`);
  await ad.getByRole("tab", { name: "Release policy" }).click();
  await ad.getByRole("button", { name: "Details" }).first().click();
  await ad.getByText("Integrity check passed.").waitFor();
  await ad.getByRole("button", { name: "Hide details" }).click();
  await ad.locator("textarea.code-input").fill("{not json");
  await ad.getByRole("button", { name: "Create version" }).click();
  await ad.getByText("The policy is not valid JSON.").waitFor();
  await ad.locator("textarea.code-input").fill("{}");
  await ad.getByRole("button", { name: "Create version" }).click();
  await ad.getByText("The policy definition is invalid.").waitFor();
  await ad.locator(".notice-error li").first().waitFor();
  const policies = await api(ad, "GET", "/api/policies");
  const def = JSON.parse(JSON.stringify(policies.active.definition));
  for (const rule of Object.values(def.actionRules)) rule.approvalTtlSeconds = 60;
  def.actionRules.submit_agency_filing.redaction.reviewRequired = false;
  def.actionRules.submit_agency_filing.redaction.blockingCategories = [];
  await ad.getByRole("button", { name: "Start from the version in force" }).click();
  await ad.locator("textarea.code-input").fill(JSON.stringify(def, null, 2));
  await ad.getByRole("button", { name: "Create version" }).click();
  await ad.getByText("Version 2 created. It is not in force until you put it in force.").waitFor();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Short TTL for the expiry test."));
  await dana.locator("li", { hasText: "policy/create" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  await nav(ad, `${url}/#/admin`);
  await ad.getByRole("tab", { name: "Release policy" }).click();
  await ad.getByText("Version 2").waitFor();
  ad.once("dialog", (d) => d.dismiss());
  await ad.getByRole("button", { name: "Put in force" }).click();
  await ad.getByText("Version 2").waitFor();
  ad.once("dialog", (d) => d.accept());
  await ad.getByRole("button", { name: "Put in force" }).click();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Activating v2."));
  await dana.locator("li", { hasText: "policy/activate" }).getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  await ad.goto(`${url}/#/policy`);
  await ad.getByText("1 minutes").first().waitFor();
  await ad.getByText("Not required").first().waitFor();
  step("policy v2 (60 s TTL, agency redaction off) created + activated; policy page shows minutes + not-required");

  // D. Retention: update policy, place + release a hold (confirm dismissed once).
  await nav(ad, `${url}/#/admin`);
  await ad.getByRole("tab", { name: "Retention and holds" }).click();
  await ad.getByLabel("Retain closed matters (years)").fill("5");
  await ad.getByLabel("Note").fill("Court order 2026-11 (synthetic).");
  await ad.getByRole("button", { name: "Save policy" }).click();
  await ad.getByText("Retention policy updated.").waitFor();
  await ad.getByText("Court order 2026-11 (synthetic).").waitFor();
  await ad.getByLabel("Matter ID").fill(matterId);
  await ad.getByLabel("Reason").fill("Litigation hold (synthetic).");
  await ad.getByRole("button", { name: "Place hold" }).click();
  await ad.getByText("Legal hold placed.").waitFor();
  await ad.getByText("Litigation hold (synthetic).").waitFor();
  ad.once("dialog", (d) => d.dismiss());
  await ad.getByRole("button", { name: "Release" }).click();
  await ad.getByText("Litigation hold (synthetic).").waitFor();
  ad.once("dialog", (d) => d.accept());
  await ad.getByRole("button", { name: "Release" }).click();
  await ad.getByText("Legal hold released.").waitFor();
  await ad.getByText("Released", { exact: true }).first().waitFor();
  step("retention policy updated; legal hold placed, release dismissed then accepted");

  // E. Expired approval under v2 (TTL 60 s): approve, bump the revision so
  // the first approval reads "For revision 1", approve again, wait it out.
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Expiry probe — client notice");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, expiry probe. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.waitForURL(/\/actions\/act_/);
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  const expUrl = cw.url();
  await nav(rv, expUrl);
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  await rv.getByLabel("Your reasoning").fill("First approval (will be for an old revision).");
  await rv.getByRole("button", { name: "Approve", exact: true }).click();
  await rv.getByText("Approved.", { exact: true }).waitFor();
  await nav(cw, expUrl);
  await cw.getByRole("button", { name: "Withdraw to edit" }).click();
  await cw.getByText("Withdrawn to draft.").waitFor();
  await nav(rv, expUrl);
  await rv.getByText("For revision 1").waitFor();
  await nav(cw, expUrl);
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await nav(rv, expUrl);
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  await rv.getByLabel("Your reasoning").fill("Second approval (will expire).");
  await rv.getByRole("button", { name: "Approve", exact: true }).click();
  await rv.getByText("Approved.", { exact: true }).waitFor();
  await new Promise((r) => setTimeout(r, 65000));
  await nav(rv, expUrl);
  await rv.getByText("Expired", { exact: true }).first().waitFor();
  await stepUp(cw);
  await nav(cw, expUrl);
  // The gate sees two invalid approvals with different statuses (the first
  // is STALE for revision 1, the second EXPIRED), so gate-decision.js
  // collapses them to the generic code by design — a single-approval action
  // would be needed for a clean APPROVAL_EXPIRED preview.
  await cw.getByText("More approvals from different reviewers are needed.").waitFor();
  await cw.getByRole("button", { name: "Release to Jordan Example" }).click();
  await cw.getByText("Not released. The decision and its reasons were recorded.").waitFor();
  await cw.getByText("More approvals from different reviewers are needed.").first().waitFor();
  step("approval expired after 60 s TTL; execute denied (mixed stale + expired approvals)");

  // F. Security: stale step-up, TOTP enrol/verify/disable, WebAuthn,
  // OIDC section + OIDC link, step-up with a TOTP code.
  // Age Casey's session past the 5-minute step-up window (server store:
  // app.context.store works on both backends; context.db is SQLite-only).
  await app.context.store.run("UPDATE sessions SET last_auth_at = ? WHERE user_id = ?", new Date(Date.now() - 10 * 60 * 1000).toISOString(), users["casey@demo.invalid"].id);
  await nav(cw, `${url}/#/security`);
  await cw.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await cw.getByRole("button", { name: "Set up authenticator app" }).click();
  await cw.getByText("Sign in again to confirm this change.").waitFor();
  await cw.getByText("Confirm it is you on the Security page, then try again.").waitFor();
  await stepUp(cw);
  // WebAuthn error paths first, while TOTP is not yet enabled: a page
  // with no authenticator cannot register or sign in with a key.
  // NOTE: sign in here as Riley, not Casey: signing in revokes the user's
  // other sessions (single-session login), and Casey's cw session is still
  // needed for the TOTP enrolment below. Using Casey here signed cw out,
  // so the second Security visit landed on the sign-in page instead.
  const noKey = await newPage();
  await noKey.goto(url);
  await noKey.getByRole("button", { name: "Use a security key" }).click();
  await noKey.getByText("Enter your email first, then use your security key.").waitFor();
  await noKey.getByLabel("Email").fill("riley@demo.invalid");
  await noKey.getByRole("button", { name: "Use a security key" }).click();
  await noKey.getByText("Security-key sign-in failed.").waitFor();
  await noKey.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await noKey.getByRole("button", { name: "Sign in" }).click();
  await noKey.getByRole("heading", { name: "Matters" }).waitFor();
  // NOT covered: registering without an authenticator. navigator.credentials
  // .create() pends for the server's 5-minute WebAuthn timeout before it
  // rejects, so asserting that error notice would stall the run for 5 min.
  // The register-success path is covered on the main page below.
  step("WebAuthn error paths (no email, no authenticator on sign-in)");
  await nav(cw, `${url}/#/security`);
  await cw.getByRole("button", { name: "Set up authenticator app" }).click();
  await cw.getByText(/Secret — enter it in your authenticator app/).waitFor();
  const secret = await cw.locator("code").first().innerText();
  await waitNextTotpStep();
  await cw.getByLabel("Code from your authenticator app").fill(totpCode(secret, Date.now()));
  await cw.getByRole("button", { name: "Verify and enable" }).click();
  await cw.getByText("Two-factor authentication enabled.").waitFor();
  step("stale step-up refused, then TOTP enrolled with a real code");
  // Step-up with a TOTP code as the second factor.
  await cw.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await waitNextTotpStep();
  await cw.getByLabel("Authenticator code").fill(totpCode(secret, Date.now()));
  await cw.getByRole("button", { name: "Confirm" }).click();
  await cw.getByText(/Confirmed until/).waitFor();
  // WebAuthn: register with a virtual authenticator, then sign in with it.
  const cdp = await cw.context().newCDPSession(cw);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await cw.getByRole("button", { name: "Register a security key" }).click();
  await cw.getByText("Security key registered.").waitFor();
  await cw.locator("li", { hasText: "Credential" }).waitFor();
  step("step-up with TOTP code; WebAuthn key registered");
  // Sign out, then try to sign in with the security key. The registered
  // credential is non-discoverable (registration never requests a resident
  // key) and sign-in is discoverable-only, so this honestly fails — the
  // documented V20-UI-003 limitation. Sign-in success via the UI is not
  // reachable without a product change (request a resident key at
  // registration, or an allowCredentials list from the server).
  await cw.getByRole("button", { name: "Sign out" }).click();
  await cw.getByLabel("Email").waitFor();
  await cw.getByLabel("Email").fill("casey@demo.invalid");
  await cw.getByRole("button", { name: "Use a security key" }).click();
  await cw.getByText("Security-key sign-in failed.").waitFor();
  step("WebAuthn sign-in fails for a UI-registered key (discoverable-only, V20-UI-003)");
  // Sign back in with password + a fresh TOTP code for the remaining steps.
  await cw.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await waitNextTotpStep();
  await cw.getByLabel("Authenticator code").fill(totpCode(secret, Date.now()));
  await cw.getByRole("button", { name: "Sign in" }).click();
  await cw.getByRole("heading", { name: "Matters" }).waitFor();
  await nav(cw, `${url}/#/security`);
  // The credential row renders with no last-used time (never signed in).
  await cw.locator("li", { hasText: "Credential" }).waitFor();
  step("signed back in with password + TOTP; credential row renders (never used)");
  // TOTP disable: wrong code, then the right one.
  await nav(cw, `${url}/#/security`);
  await cw.getByLabel("Code from your authenticator app").fill("000000");
  await cw.getByRole("button", { name: "Disable two-factor authentication" }).click();
  await cw.getByText(/incorrect or expired/i).waitFor();
  await waitNextTotpStep();
  await cw.getByLabel("Code from your authenticator app").fill(totpCode(secret, Date.now()));
  await cw.getByRole("button", { name: "Disable two-factor authentication" }).click();
  await cw.getByText("Two-factor authentication disabled.").waitFor();
  step("TOTP disabled (wrong code rejected, right code accepted)");
  // OIDC section (configured issuer, discovery fails) + OIDC link (admin).
  await cw.getByRole("button", { name: "Continue with your identity provider" }).click();
  await cw.getByText(/identity provider|OIDC|discovery|failed/i).first().waitFor();
  await nav(ad, `${url}/#/security`);
  await ad.getByText("Link an identity-provider account").waitFor();
  await ad.locator("#oidc-user").selectOption(users["casey@demo.invalid"].id);
  await ad.getByLabel("Issuer").fill("https://idp.example.invalid");
  await ad.getByLabel("Subject").fill("casey-sub-1");
  await ad.getByRole("button", { name: "Request link" }).click();
  await ad.getByText("Identity-provider link requested.").waitFor();
  // Second link request, this time with an email (covers the email spread).
  await ad.locator("#oidc-user").selectOption(users["casey@demo.invalid"].id);
  await ad.getByLabel("Issuer").fill("https://idp.example.invalid");
  await ad.getByLabel("Subject").fill("casey-sub-2");
  await ad.getByLabel("Email", { exact: true }).fill("casey@demo.invalid");
  await ad.getByRole("button", { name: "Request link" }).click();
  await ad.getByText("Identity-provider link requested.").waitFor();
  dana = await session("dana@demo.invalid");
  await dana.goto(`${url}/#/admin`);
  await dana.getByRole("tab", { name: "Pending approvals" }).click();
  dana.once("dialog", (d) => d.accept("Link approved."));
  await dana.locator("li", { hasText: "account/oidc_link" }).first().getByRole("button", { name: "Approve", exact: true }).click();
  await dana.getByText("Request approved and applied.").waitFor();
  step("OIDC section shown (discovery fails, honestly); OIDC link approved");
  // Login with TOTP: sign out, sign in with password + a fresh TOTP code.
  // (Casey re-enrols first: TOTP was disabled above.)
  // F10: the setup call behind "Set up authenticator app" needs a fresh
  // authentication (requireStepUpAsync), and the password-only stepUp()
  // helper can no longer refresh it here — with a passkey registered and
  // TOTP disabled, step-up demands a passkey assertion
  // (requiredStepUpFactorsAsync in src/server/auth/stepup.ts), which the
  // Security page's form cannot produce. A fresh sign-in is the
  // reachable refresh: TOTP is disabled at this point, so the password
  // alone signs Casey in and records last_auth_at anew.
  await nav(cw, `${url}/#/security`);
  await cw.getByRole("button", { name: "Sign out" }).click();
  await cw.getByLabel("Email").waitFor();
  await cw.getByLabel("Email").fill("casey@demo.invalid");
  await cw.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await cw.getByRole("button", { name: "Sign in" }).click();
  await cw.getByRole("heading", { name: "Matters" }).waitFor();
  await nav(cw, `${url}/#/security`);
  await cw.getByRole("button", { name: "Set up authenticator app" }).click();
  await cw.getByText(/Secret — enter it in your authenticator app/).waitFor();
  const secret2 = await cw.locator("code").first().innerText();
  await waitNextTotpStep();
  await cw.getByLabel("Code from your authenticator app").fill(totpCode(secret2, Date.now()));
  await cw.getByRole("button", { name: "Verify and enable" }).click();
  await cw.getByText("Two-factor authentication enabled.").waitFor();
  await cw.getByRole("button", { name: "Sign out" }).click();
  await cw.getByLabel("Email").waitFor();
  await cw.getByLabel("Email").fill("casey@demo.invalid");
  await cw.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await waitNextTotpStep();
  await cw.getByLabel("Authenticator code").fill(totpCode(secret2, Date.now()));
  await cw.getByRole("button", { name: "Sign in" }).click();
  await cw.getByRole("heading", { name: "Matters" }).waitFor();
  step("login with password + TOTP code");

  // G. Password reset with the capturing mailer: request (sent), valid
  // token (mismatch, then done), expired token (aged in the test DB).
  const anon = await newPage();
  await anon.goto(`${url}/#/reset-password`);
  await anon.getByText("Reset your password").waitFor();
  await anon.getByLabel("Email").fill("admin@demo.invalid");
  await anon.getByRole("button", { name: "Send reset link" }).click();
  await anon.getByText("a reset link is on its way").waitFor();
  await anon.getByRole("link", { name: "Back to sign in" }).click();
  await anon.getByLabel("Email").waitFor();
  assert.equal(capturedMail.length, 1, "one reset mail captured");
  const token = /token=([A-Za-z0-9_-]+)/.exec(capturedMail[0].text)[1];
  await anon.goto(`${url}/#/reset-password?token=${token}`);
  await anon.getByText("Choose a new password").waitFor();
  await anon.getByLabel("New password", { exact: true }).fill("reset-password-1234");
  await anon.getByLabel("New password again").fill("different-password-1");
  await anon.getByRole("button", { name: "Reset password" }).click();
  await anon.getByText("The two new passwords are different.").waitFor();
  await anon.getByLabel("New password again").fill("reset-password-1234");
  await anon.getByRole("button", { name: "Reset password" }).click();
  await anon.getByText("Your password has been changed. Sign in with your new password.").waitFor();
  await anon.getByRole("link", { name: "Back to sign in" }).click();
  await anon.getByLabel("Email").fill("admin@demo.invalid");
  await anon.getByLabel("Password", { exact: true }).fill("reset-password-1234");
  await anon.getByRole("button", { name: "Sign in" }).click();
  await anon.getByRole("heading", { name: "Matters" }).waitFor();
  step("password reset: request sent, valid token used, signed in with the new password");
  // Expired token: request another, age its row, use it.
  const anon2 = await newPage();
  await anon2.goto(`${url}/#/reset-password`);
  await anon2.getByLabel("Email").fill("casey@demo.invalid");
  await anon2.getByRole("button", { name: "Send reset link" }).click();
  await anon2.getByText("a reset link is on its way").waitFor();
  const token2 = /token=([A-Za-z0-9_-]+)/.exec(capturedMail[capturedMail.length - 1].text)[1];
  // Tokens are immutable by DB trigger (only used_at may change), so an
  // expired token is built by replacing the row with an identical one whose
  // expires_at is in the past — the token itself is unchanged.
  const row = await app.context.store.get("SELECT id, user_id, token_hash, created_at, requested_ip FROM password_reset_tokens WHERE user_id = ?", users["casey@demo.invalid"].id);
  assert.ok(row, "expected a password-reset token row for Casey");
  await app.context.store.run("DELETE FROM password_reset_tokens WHERE id = ?", row.id);
  await app.context.store.run(
    "INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at, requested_ip) VALUES (?, ?, ?, ?, ?, ?)",
    row.id,
    row.user_id,
    row.token_hash,
    row.created_at,
    new Date(Date.now() - 60000).toISOString(),
    row.requested_ip,
  );
  await anon2.goto(`${url}/#/reset-password?token=${token2}`);
  await anon2.getByLabel("New password", { exact: true }).fill("reset-password-1234");
  await anon2.getByLabel("New password again").fill("reset-password-1234");
  await anon2.getByRole("button", { name: "Reset password" }).click();
  await anon2.getByText(/expired/i).waitFor();
  await anon2.getByRole("link", { name: "Request a new reset link" }).click();
  await anon2.getByText("Reset your password").waitFor();
  step("expired reset token distinguished from invalid; request-again link works");

  // H. Temp signs in with the password set through the enrolment link:
  // enrolment cleared the change-required flag, so no forced page
  // follows. The forced page itself is covered right after with Frank,
  // whose password was set with the flag on (the CLI bootstrap path) —
  // mismatch, sign-out button, then a completed change.
  // (session() waits for the Matters heading, which a forced-change user
  // never reaches — sign in inline instead.)
  const temp = await newPage();
  await temp.goto(url);
  await temp.getByLabel("Email").fill("temp@demo.invalid");
  await temp.getByLabel("Password", { exact: true }).fill("temp-password-1234");
  await temp.getByRole("button", { name: "Sign in" }).click();
  await temp.getByRole("heading", { name: "Matters" }).waitFor();
  step("Temp signed in with the enrolment-set password (no forced change)");
  const frank = await newPage();
  await frank.goto(url);
  await frank.getByLabel("Email").fill("frank@demo.invalid");
  await frank.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await frank.getByRole("button", { name: "Sign in" }).click();
  await frank.getByText("someone else set your current password").waitFor();
  await frank.getByRole("button", { name: "Sign out" }).click();
  await frank.getByLabel("Email").waitFor();
  await frank.getByLabel("Email").fill("frank@demo.invalid");
  await frank.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await frank.getByRole("button", { name: "Sign in" }).click();
  await frank.getByText("someone else set your current password").waitFor();
  await frank.getByLabel("Current password").fill(PASSWORD);
  await frank.getByLabel("New password", { exact: true }).fill("frank-password-1234");
  await frank.getByLabel("New password again").fill("frank-password-9999");
  await frank.getByRole("button", { name: "Save new password" }).click();
  await frank.getByText("The two new passwords are different.").waitFor();
  await frank.getByLabel("New password again").fill("frank-password-1234");
  await frank.getByRole("button", { name: "Save new password" }).click();
  await frank.getByText("Password changed. Sign in with your new password.").waitFor();
  await frank.getByLabel("Email").fill("frank@demo.invalid");
  await frank.getByLabel("Password", { exact: true }).fill("frank-password-1234");
  await frank.getByRole("button", { name: "Sign in" }).click();
  await frank.getByRole("heading", { name: "Matters" }).waitFor();
  step("forced password change: sign-out button, mismatch, changed, signed in");
  // Wrong-password login (security-log row-alert later) + OIDC button error.
  const bad = await newPage();
  await bad.goto(url);
  await bad.getByLabel("Email").fill("casey@demo.invalid");
  await bad.getByLabel("Password", { exact: true }).fill("wrong-password-123");
  await bad.getByRole("button", { name: "Sign in" }).click();
  await bad.getByText(/incorrect/i).waitFor();
  await bad.getByRole("button", { name: "Continue with your identity provider" }).click();
  await bad.getByText(/identity provider|OIDC|discovery|failed|not configured/i).waitFor();
  step("wrong-password login rejected; login OIDC button fails closed");
  // Voluntary change via #/account (non-forced ChangePassword).
  await nav(cw, `${url}/#/account`);
  await cw.getByRole("heading", { name: "Change password", exact: true }).waitFor();
  await cw.getByLabel("Current password").fill(PASSWORD);
  await cw.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await cw.getByLabel("New password again").fill(NEW_PASSWORD);
  await cw.getByRole("button", { name: "Save new password" }).click();
  await cw.getByText("Password changed. Sign in with your new password.").waitFor();
  await cw.getByLabel("Email").fill("casey@demo.invalid");
  await cw.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  // D11 fix: Casey still has TOTP enabled (re-enrolled with secret2 in
  // section F, never disabled after). Password-only sign-in is refused with
  // 401 MFA_REQUIRED (src/server/auth/users.ts), so the sign-in after the
  // voluntary change needs a fresh code — without it the test waited forever
  // for the Matters heading and sections I (Verify) and J (Audit) never ran.
  await waitNextTotpStep();
  await cw.getByLabel("Authenticator code").fill(totpCode(secret2, Date.now()));
  await cw.getByRole("button", { name: "Sign in" }).click();
  await cw.getByRole("heading", { name: "Matters" }).waitFor();
  step("voluntary password change via #/account");

  // I. Verify page: invalid JSON package, server keys, tampered package.
  const badPkg = join(downloads, "bad-package.json");
  writeFileSync(badPkg, "{not json");
  await nav(au, `${url}/#/verify`);
  await au.getByLabel("Evidence package (.json)").setInputFiles(badPkg);
  await au.getByLabel("Public keys file", { exact: true }).setInputFiles(keysPath);
  await au.getByRole("button", { name: "Verify package" }).click();
  // The Verify page reports a JSON-syntax failure with verify.notValidJson:
  // "{name} is not valid evidence JSON: ..." — "not valid JSON" (without
  // "evidence") does not occur in that message, so match it exactly.
  await au.getByText(/not valid evidence JSON/i).waitFor();
  await au.getByLabel("Evidence package (.json)").setInputFiles(pkgPath);
  await au.getByRole("radio", { name: "The keys this server publishes" }).click();
  await au.getByText(/trusts this server to report its own keys honestly/i).waitFor();
  await au.getByRole("button", { name: "Verify package" }).click();
  // Problems must be 0; warnings are legitimate here (e.g. no revocation
  // list, unanchored timestamp — the same package the workflow e2e checks
  // with /^Valid: 0 problems/"). Demanding "0 warnings" failed even
  // though the package verifies.
  await au.getByText(/^Valid: 0 problems/).waitFor();
  const tampered = join(downloads, "tampered-package.json");
  const pkgJson = JSON.parse((await import("node:fs")).readFileSync(pkgPath, "utf8"));
  // Tamper a record that always exists. (Emptying records.consents was a
  // no-op: the mini-workflow package has no consents, so the "tampered" file
  // verified as valid. Changing the matter title breaks its manifest hash.)
  pkgJson.records.matterCreation[0].title = "TAMPERED - not the real title";
  writeFileSync(tampered, JSON.stringify(pkgJson));
  await au.getByLabel("Evidence package (.json)").setInputFiles(tampered);
  await au.getByRole("button", { name: "Verify package" }).click();
  await au.getByText(/Not valid/i).waitFor();
  step("verify page: invalid JSON rejected, server keys valid, tampered package invalid");

  // J. Audit tabs (auditor): chains + check again, system events,
  // security log (failed login rows), metrics + refresh, jobs.
  // Schedule a release first so Jobs has rows: job 1 runs denied (no
  // approvals) after its time passes; job 2 stays scheduled for the
  // cancel flow.
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Scheduled probe");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, scheduled probe. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  // Wait for the draft-save navigation to land before doing anything else:
  // its late onCreated navigate() otherwise yanks the page back to the
  // action page mid-stepUp (section J failure: su-password detached because
  // the page was back on #/matters/.../actions/... when the fill ran).
  await cw.waitForURL(/\/actions\/act_/);
  const schedUrl = cw.url();
  // D11 fix (continued): Casey's password is NEW_PASSWORD since section H,
  // so the step-up here must confirm with it, not the original PASSWORD.
  // F10: Casey also has TOTP enrolled (secret2, section F), and step-up
  // for a TOTP-enrolled account requires the current code as well as the
  // password (requiredStepUpFactorsAsync in src/server/auth/stepup.ts) —
  // the password-only stepUp() helper cannot confirm here, so present
  // both factors exactly as section F's manual step-up does.
  await cw.goto(`${url}/#/security`);
  await cw.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await cw.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await waitNextTotpStep();
  await cw.getByLabel("Authenticator code").fill(totpCode(secret2, Date.now()));
  await cw.getByRole("button", { name: "Confirm" }).click();
  await cw.getByText(/Confirmed until/).waitFor();
  await nav(cw, schedUrl);
  await cw.locator("details.schedule summary").click();
  const runAt = new Date(Date.now() + 10000).toISOString().slice(0, 16);
  await cw.getByLabel("Release time").fill(runAt);
  await cw.getByRole("button", { name: "Schedule release" }).click();
  await cw.getByText("Release scheduled.").waitFor();
  await new Promise((r) => setTimeout(r, 11000));
  await app.tick();
  await nav(cw, schedUrl);
  await cw.locator("details.schedule summary").click();
  const runAt2 = new Date(Date.now() + 60000).toISOString().slice(0, 16);
  await cw.getByLabel("Release time").fill(runAt2);
  await cw.getByRole("button", { name: "Schedule release" }).click();
  await cw.getByText("Release scheduled.").waitFor();
  await nav(au, `${url}/#/audit`);
  await au.getByText(/hash chains recomputed and intact/).waitFor();
  await au.getByRole("button", { name: "Check again" }).click();
  await au.getByText(/hash chains recomputed and intact/).waitFor();
  await au.getByRole("tab", { name: "System events" }).click();
  await au.locator(".timeline li").first().waitFor();
  await au.getByRole("tab", { name: "Security log" }).click();
  await au.locator("tr.row-alert").first().waitFor();
  await au.getByRole("tab", { name: "Metrics" }).click();
  await au.locator("pre.code-block").waitFor();
  await au.getByRole("button", { name: "Refresh" }).click();
  await au.getByRole("tab", { name: "Jobs and outbox" }).click();
  await au.locator(".verdict", { hasText: "denied" }).first().waitFor();
  await au.locator(".verdict", { hasText: "scheduled" }).first().waitFor();
  // Cancel as the ADMIN, not the auditor: cancelJobAsync only allows the
  // scheduler (Casey) or an admin, so the auditor's cancel 403s and the
  // "Scheduled release cancelled." notice never appears (pg7 failure).
  // (The Jobs tab still offers Cancel to any jobs.read viewer — a UI wart
  // worth gating on scheduler-or-admin, but the server refusal is correct.)
  // Fresh admin session: ad's original session was revoked in section G,
  // when the anon page reset ADMIN's password and signed in as admin (login
  // revokes the user's other sessions), so ad's page now shows the sign-in
  // screen (pg9 failure). Admin's password since then is the reset one.
  const ad2 = await session("admin@demo.invalid", "reset-password-1234");
  await nav(ad2, `${url}/#/audit`);
  await ad2.getByText(/hash chains recomputed and intact/).waitFor();
  await ad2.getByRole("tab", { name: "Jobs and outbox" }).click();
  await ad2.locator(".verdict", { hasText: "scheduled" }).first().waitFor();
  ad2.once("dialog", (d) => d.dismiss());
  await ad2.getByRole("button", { name: "Cancel" }).first().click();
  await ad2.locator(".verdict", { hasText: "scheduled" }).first().waitFor();
  ad2.once("dialog", (d) => d.accept());
  await ad2.getByRole("button", { name: "Cancel" }).first().click();
  await ad2.getByText("Scheduled release cancelled.").waitFor();
  step("audit: chains, system events, security log (alert rows), metrics, denied + scheduled jobs, cancel dismissed then accepted");
  // Admin / Audit pages with restricted roles.
  await nav(cw, `${url}/#/admin`);
  await cw.getByText("Your role does not permit this action.").waitFor();
  await nav(cw, `${url}/#/audit`);
  await cw.getByRole("heading", { name: "Audit" }).waitFor();
  assert.equal(await cw.getByRole("tab").count(), 0, "caseworker sees no audit tabs");
  await nav(au, `${url}/#/admin`);
  await au.getByRole("tab", { name: "Signing keys" }).waitFor();
  assert.equal(await au.getByRole("tab").count(), 1, "auditor sees only the keys tab");
  step("admin/audit pages with restricted roles (keys load error, no tabs)");

  assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join(" | ")}`);
} catch (e) {
  console.error(e);
  exitCode = 1;
} finally {
  if (JS_COVERAGE) {
    const all = [];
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
