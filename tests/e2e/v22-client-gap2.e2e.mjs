// v22 client-coverage gap script, part 2: the early-return LoadError
// branches. The main matter load error flipped in the gap-1 measurement,
// so this script tests whether the same class flips for the sub-tab and
// sub-page loaders (evidence / timeline / ACL / action / audit chains /
// system / security-log / metrics / admin users / policies / pending /
// retention / security status / webauthn credentials / security users /
// policy page) by intercepting each GET to 500 (404 for the action) on
// a fresh page ending on the LoadError.
//
// Run (from the repo root, after `npm run build` with the non-minified
// coverage bundle swapped into dist/web/assets/app.js):
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=evidence/v22/coverage/client-js-coverage-gap2.json \
//   node tests/e2e/v22-client-gap2.e2e.mjs
//
// Chromium only (JS coverage is a CDP feature). Synthetic data only.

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

const PASSWORD = "e2e-password-not-secret-123";
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v22-gap2-"));

const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Gap2 Coverage (synthetic)" },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const sys = { kind: "system", userId: null };
const users = {};
for (const [email, name, roles] of [
  ["dana@demo.invalid", "Dana Admin", ["admin"]],
  ["casey@demo.invalid", "Casey Caseworker", ["caseworker"]],
  ["riley@demo.invalid", "Riley Reviewer", ["reviewer"]],
  ["avery@demo.invalid", "Avery Auditor", ["auditor"]],
]) {
  users[email] = await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD }, sys);
}
const { url } = await app.listen(0, "localhost");
console.log(`server ${url}`);

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v22", "coverage", "client-js-coverage-gap2.json");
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
async function newPage() {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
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
  // Expected fail-closed responses: the deliberately intercepted 500s/404.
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
const step = (n) => console.log(`  ✓ ${n}`);
// Intercept one GET to fail with a distinctive message; the LoadError
// shows errorText, so the message is the assertion.
async function failGet(page, pattern, tag, status = 500) {
  await page.route(pattern, (r) =>
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error: { code: "ERROR", message: `boom-${tag}` } }) }));
}

let exitCode = 0;
let matterUrl;
let matterId;
let actionUrl;
try {
  // Setup: a matter + a submitted action (UI, as in the matter script).
  const cw = await session("casey@demo.invalid");
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Gap2 coverage matter");
  await cw.locator("#m-category").selectOption("immigration");
  await cw.getByLabel("Client name").fill("Jordan Example");
  await cw.getByLabel("What happened").fill("Gap2 coverage synthetic matter. Synthetic.");
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  matterUrl = cw.url();
  matterId = matterUrl.split("/matters/")[1].split("/")[0];
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Gap2 action");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, gap2. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  actionUrl = cw.url();
  step("setup: matter + submitted action");

  // 1. Matter evidence LoadError (evaluations GET fails).
  const pEv = await session("casey@demo.invalid");
  await failGet(pEv, `**/api/matters/${matterId}/evaluations`, "evidence");
  await nav(pEv, matterUrl);
  await pEv.getByRole("tab", { name: "Evidence" }).click();
  await pEv.getByText("boom-evidence").waitFor();
  step("matter evidence LoadError");
  // 2. Matter timeline LoadError (events GET fails).
  const pTl = await session("casey@demo.invalid");
  await failGet(pTl, `**/api/matters/${matterId}/events`, "timeline");
  await nav(pTl, matterUrl);
  await pTl.getByRole("tab", { name: "Timeline" }).click();
  await pTl.getByText("boom-timeline").waitFor();
  step("matter timeline LoadError");
  // 3. Matter ACL LoadError (acl GET fails).
  const pAcl = await session("casey@demo.invalid");
  await failGet(pAcl, `**/api/matters/${matterId}/acl`, "acl");
  await nav(pAcl, matterUrl);
  await pAcl.getByRole("tab", { name: "Access" }).click();
  await pAcl.getByText("boom-acl").waitFor();
  step("matter ACL LoadError");
  // 4. Action load error (action GET 404s).
  const pAct = await session("riley@demo.invalid");
  await failGet(pAct, `**/api/actions/${actionUrl.split("/actions/")[1]}`, "action", 404);
  await pAct.goto(actionUrl);
  await pAct.getByText("boom-action").waitFor();
  step("action load error");
  // 5. Audit chains LoadError.
  const pChains = await session("avery@demo.invalid");
  await failGet(pChains, "**/api/audit/chains", "chains");
  await pChains.goto(`${url}/#/audit`);
  await pChains.getByText("boom-chains").waitFor();
  step("audit chains LoadError");
  // 6. Audit system-events LoadError.
  const pSys = await session("avery@demo.invalid");
  await failGet(pSys, "**/api/audit/events?scope=system", "system");
  await pSys.goto(`${url}/#/audit`);
  await pSys.getByRole("tab", { name: "System events" }).click();
  await pSys.getByText("boom-system").waitFor();
  step("audit system-events LoadError");
  // 7. Audit security-log LoadError.
  const pSecLog = await session("avery@demo.invalid");
  await failGet(pSecLog, "**/api/audit/security-log", "seclog");
  await pSecLog.goto(`${url}/#/audit`);
  await pSecLog.getByRole("tab", { name: "Security log" }).click();
  await pSecLog.getByText("boom-seclog").waitFor();
  step("audit security-log LoadError");
  // 8. Audit metrics LoadError.
  const pMet = await session("avery@demo.invalid");
  await failGet(pMet, "**/api/metrics", "metrics");
  await pMet.goto(`${url}/#/audit`);
  await pMet.getByRole("tab", { name: "Metrics" }).click();
  await pMet.getByText("boom-metrics").waitFor();
  step("audit metrics LoadError");
  // 9. Admin users LoadError.
  const pAdmUsers = await session("admin@demo.invalid");
  await failGet(pAdmUsers, "**/api/admin/users", "admusers");
  await pAdmUsers.goto(`${url}/#/admin`);
  await pAdmUsers.getByText("boom-admusers").waitFor();
  step("admin users LoadError");
  // 10. Admin policies LoadError.
  const pAdmPol = await session("admin@demo.invalid");
  await failGet(pAdmPol, "**/api/policies", "admpol");
  await pAdmPol.goto(`${url}/#/admin`);
  await pAdmPol.getByRole("tab", { name: "Release policy" }).click();
  await pAdmPol.getByText("boom-admpol").waitFor();
  step("admin policies LoadError");
  // 11. Admin pending-changes LoadError.
  const pAdmPend = await session("admin@demo.invalid");
  await failGet(pAdmPend, "**/api/admin/pending-changes?status=pending", "admpend");
  await pAdmPend.goto(`${url}/#/admin`);
  await pAdmPend.getByRole("tab", { name: "Pending approvals" }).click();
  await pAdmPend.getByText("boom-admpend").waitFor();
  step("admin pending-changes LoadError");
  // 12. Admin retention LoadError.
  const pAdmRet = await session("admin@demo.invalid");
  await failGet(pAdmRet, "**/api/admin/retention", "admret");
  await pAdmRet.goto(`${url}/#/admin`);
  await pAdmRet.getByRole("tab", { name: "Retention" }).click();
  await pAdmRet.getByText("boom-admret").waitFor();
  step("admin retention LoadError");
  // 13. Security TOTP-status LoadError.
  const pSecStatus = await session("casey@demo.invalid");
  await failGet(pSecStatus, "**/api/auth/totp/status", "secstatus");
  await pSecStatus.goto(`${url}/#/security`);
  await pSecStatus.getByText("boom-secstatus").waitFor();
  step("security TOTP-status LoadError");
  // 14. Security WebAuthn-credentials LoadError.
  const pSecCreds = await session("casey@demo.invalid");
  await failGet(pSecCreds, "**/api/auth/webauthn/credentials", "seccreds");
  await pSecCreds.goto(`${url}/#/security`);
  await pSecCreds.getByText("boom-seccreds").waitFor();
  step("security WebAuthn-credentials LoadError");
  // 15. Security users LoadError (OidcLink loader, admin only).
  const pSecUsers = await session("admin@demo.invalid");
  await failGet(pSecUsers, "**/api/admin/users", "secusers");
  await pSecUsers.goto(`${url}/#/security`);
  await pSecUsers.getByText("boom-secusers").waitFor();
  step("security users LoadError");
  // 16. Policy page LoadError.
  const pPol = await session("casey@demo.invalid");
  await failGet(pPol, "**/api/policies", "polpage");
  await pPol.goto(`${url}/#/policy`);
  await pPol.getByText("boom-polpage").waitFor();
  step("policy page LoadError");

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