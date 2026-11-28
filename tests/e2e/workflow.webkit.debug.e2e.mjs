// End-to-end acceptance test through the real interface (build prompt §6):
// a representative matter from creation through approval, authorization, execution, consent, replay,
// closing, evidence export and verification, using only the browser UI — four people, four separate
// browser sessions.
// Afterwards the downloaded evidence package is checked with both offline verifiers.
//
// Run: npm run build && node tests/e2e/workflow.e2e.mjs
//   ALETHEIA_E2E_BROWSER=chromium|firefox|webkit (default chromium)
//   ALETHEIA_E2E_JS_COVERAGE=1 collects V8 JS coverage on every page (Chromium
//   only) and writes the raw ranges to ALETHEIA_E2E_JS_COVERAGE_OUT (default
//   evidence/v20/coverage/client-js-coverage.json); convert to per-file line
//   coverage with v8-to-istanbul afterwards.
// Screenshots are written to evidence/screenshots/.

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { loadConfig } = await import(join(root, "dist/src/server/config.js"));
const { initializeDeploymentAsync, openAppAsync, packageRoot } = await import(join(root, "dist/src/server/app.js"));
const { Database, migrate } = await import(join(root, "dist/src/server/db/database.js"));
const { SqliteStore } = await import(join(root, "dist/src/server/db/store.js"));
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { createUserAsync } = await import(join(root, "dist/src/server/auth/users.js"));

const PASSWORD = "e2e-password-not-secret-123";
const shots = join(root, "evidence", "screenshots");
mkdirSync(shots, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-"));
const downloads = join(dir, "downloads");
mkdirSync(downloads);

const config = loadConfig(
  { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Riverside Legal Aid (synthetic demo)" },
  { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, workerIntervalMs: 200 },
);
const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
migrate(db, join(packageRoot(), "migrations"), new Date().toISOString());
const store = new SqliteStore(db);
await initializeDeploymentAsync(config, { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD }, undefined, undefined, { storeOverride: store });
const app = await openAppAsync({ config, worker: true, logger: jsonLogger(process.stdout, true) , storeOverride: store });
const sys = { kind: "system", userId: null };
for (const [email, name, roles, passwordChangeRequired] of [
  ["casey@demo.invalid", "Casey Caseworker", ["caseworker"], false],
  ["riley@demo.invalid", "Riley Reviewer", ["reviewer"], false],
  // An administrator set up this account, so its holder must choose a password at first sign-in.
  ["avery@demo.invalid", "Avery Auditor", ["auditor"], true],
]) {
  await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD, passwordChangeRequired }, sys);
}
const OWN_PASSWORD = "avery-chose-this-password-1";
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const BROWSER_NAME = process.env.ALETHEIA_E2E_BROWSER ?? "chromium";
const BROWSERS = { chromium, firefox, webkit };
if (!BROWSERS[BROWSER_NAME]) throw new Error(`unknown ALETHEIA_E2E_BROWSER: ${BROWSER_NAME} (chromium|firefox|webkit)`);
// V8 JS coverage is a Chromium/CDP feature; refuse it on other browsers rather
// than silently recording nothing.
const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
if (JS_COVERAGE && BROWSER_NAME !== "chromium") throw new Error("ALETHEIA_E2E_JS_COVERAGE=1 requires ALETHEIA_E2E_BROWSER=chromium");
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v20", "coverage", "client-js-coverage.json");
const coveragePages = [];
const browser = await BROWSERS[BROWSER_NAME].launch();
console.log(`browser ${BROWSER_NAME}`);
const consoleErrors = [];
const allPages = []; // {email, page} for the final CSP-violation dump
const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
async function session(email, password = PASSWORD, firstSignIn = false) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  if (JS_COVERAGE) {
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    coveragePages.push(page);
  }
  // A denied release is answered with HTTP 403 (correct for API clients); the browser logs that status.
  // Any other console error — a JavaScript exception, a CSP violation, an unexpected failed request — fails the test.
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__cspViolations.push({ at: new Date().toISOString(), url: location.href, blockedURI: e.blockedURI, violatedDirective: e.violatedDirective, effectiveDirective: e.effectiveDirective, sourceFile: e.sourceFile, lineNumber: e.lineNumber, columnNumber: e.columnNumber, disposition: e.disposition, originalPolicy: e.originalPolicy, statusCode: e.statusCode });
    });
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !/status of 403/.test(m.text())) {
      consoleErrors.push(`${email}: ${m.text()}`);
      const loc = m.location();
      console.log(`CONSOLE-ERR ${elapsed()} ${email} page=${page.url()} loc=${loc?.url ?? ""}:${loc?.lineNumber ?? ""} :: ${m.text()}`);
    }
  });
  allPages.push({ email, page });
  page.on("pageerror", (e) => consoleErrors.push(`${email}: ${e.message}`));
  await page.goto(url);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (firstSignIn) {
    // The server refuses everything else until the person chooses their own password.
    await page.getByText("someone else set your current password").waitFor();
    await page.screenshot({ path: join(shots, "17-choose-own-password.png") });
    await page.getByLabel("Current password").fill(password);
    await page.getByLabel("New password", { exact: true }).fill(OWN_PASSWORD);
    await page.getByLabel("New password again").fill(OWN_PASSWORD);
    await page.getByRole("button", { name: "Save new password" }).click();
    await page.getByText("Password changed. Sign in with your new password.").waitFor();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(OWN_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await page.getByRole("heading", { name: "Matters" }).waitFor();
  return page;
}
const step = (n) => console.log(`  ✓ ${n}`);

let exitCode = 0;
try {
  // 1. Caseworker opens a matter, asks the advisor, drafts an action, submits it.
  const cw = await session("casey@demo.invalid");
  await cw.screenshot({ path: join(shots, "01-matters-empty.png") });
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Notice to quit, no heat for three weeks");
  await cw.getByLabel("Client name").fill("Jordan Example");
  await cw.getByLabel("What happened").fill("Tenant reported no heat for three weeks and then received a 14-day notice to quit. Client can be reached at 555-201-3344.");
  await cw.getByLabel("Mark as synthetic demonstration data").check();
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  const matterUrl = cw.url();
  step("caseworker opened a matter (synthetic)");

  await cw.getByRole("button", { name: "Get a template suggestion" }).click();
  await cw.getByText("Template, not an AI model").waitFor();
  await cw.getByRole("button", { name: "Use as a draft" }).click();
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.screenshot({ path: join(shots, "02-draft-from-suggestion.png") });
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).waitFor();
  const actionUrl = cw.url();
  assert.ok(await cw.locator("mark.finding").count() >= 1, "the phone number is highlighted for redaction review");
  await cw.screenshot({ path: join(shots, "03-draft-with-findings.png"), fullPage: true });
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  assert.equal(await cw.getByRole("button", { name: /Release to/ }).isVisible(), true);
  await cw.getByText("Not releasable yet.").waitFor();
  await cw.screenshot({ path: join(shots, "04-gate-before-approval.png"), fullPage: true });
  step("advisor suggestion adopted as a draft, findings highlighted, submitted; gate shows what is missing");

  // 2. Reviewer performs the redaction review and approves.
  const rv = await session("riley@demo.invalid");
  await rv.goto(actionUrl);
  await rv.getByRole("button", { name: "Clear for release" }).waitFor();
  await rv.getByLabel(/Phone number/).check();
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  await rv.getByLabel("Your reasoning").fill("Accurate statement of the client's options; contact number is our office's intake line.");
  await rv.getByRole("button", { name: "Approve", exact: true }).click();
  await rv.getByText("Approved.", { exact: true }).waitFor();
  await rv.screenshot({ path: join(shots, "05-reviewer-approved.png"), fullPage: true });
  step("reviewer cleared redaction and approved revision 1");

  // 3. Caseworker releases. The gate runs on the server; the dispatcher re-checks and delivers.
  await cw.reload();
  await cw.getByText("Every condition is met.").waitFor();
  await cw.getByRole("button", { name: "Release to Jordan Example" }).click();
  // Either still sending, or (the dispatcher is fast) already delivered.
  await cw.getByText(/Released\. Authorization will be checked once more|Released and delivered/).first().waitFor();
  await cw.locator(".status", { hasText: "Delivered" }).first().waitFor({ timeout: 15000 });
  await cw.locator(".receipt").getByText("Signed receipt").waitFor();
  await cw.screenshot({ path: join(shots, "06-released-and-delivered.png"), fullPage: true });
  step("release permitted, re-checked at dispatch, delivered, signed receipt shown");

  // 4. A second action without approval is refused, with reasons, through the same button.
  await cw.goto(matterUrl);
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Follow-up letter");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, please send us a copy of your lease. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.getByRole("button", { name: "Release to Jordan Example" }).click();
  await cw.getByText("Not released. The decision and its reasons were recorded.").waitFor();
  await cw.getByText("No reviewer has approved this version yet.").first().waitFor();
  await cw.getByText("A reviewer has not completed the redaction review.").first().waitFor();
  await cw.screenshot({ path: join(shots, "07-release-denied-with-reasons.png"), fullPage: true });
  step("unapproved release denied; plain-language reasons displayed; denial recorded");
  await cw.getByRole("button", { name: "Cancel this action" }).waitFor();
  cw.once("dialog", (d) => d.accept("Not needed after all."));
  await cw.getByRole("button", { name: "Cancel this action" }).click();
  await cw.locator(".status", { hasText: "Cancelled" }).first().waitFor();

  // 4b. Caseworker records the client's written consent (inspectable, and bound into the evidence).
  await cw.goto(matterUrl);
  await cw.getByRole("tab", { name: /Client consent/ }).click();
  await cw.getByLabel("Person giving consent").fill("Jordan Example");
  await cw.getByLabel("Release records to a third party").check();
  await cw.getByLabel("Evidence reference").fill("Signed form C-12 (synthetic)");
  await cw.getByRole("button", { name: "Record consent" }).click();
  await cw.getByText("Consent recorded.", { exact: true }).waitFor();
  await cw.locator("table").getByText("Signed form C-12 (synthetic)").waitFor();
  await cw.screenshot({ path: join(shots, "14-consent-recorded.png"), fullPage: true });
  step("caseworker recorded the client's consent; it is listed with its scope and evidence reference");

  // 4c. Reviewer replays the decision that authorized the first release.
  await rv.goto(actionUrl);
  await rv.reload(); // the reviewer's tab still shows the action as it was before the release
  await rv.getByRole("button", { name: "Replay" }).first().click();
  await rv.getByText("Replay matched the recorded decision.").waitFor();
  await rv.screenshot({ path: join(shots, "15-replay-matched.png"), fullPage: true });
  step("reviewer replayed the authorizing decision: the recorded decision follows from its recorded inputs");

  // 4d. Reviewer closes the matter; a signed ledger record seals its hash chain.
  await rv.goto(matterUrl);
  await rv.getByRole("tab", { name: "Evidence" }).click();
  await rv.getByLabel("Closing note").fill("Client advised; notice delivered. Synthetic demonstration.");
  await rv.getByRole("button", { name: "Close and seal matter" }).click();
  await rv.getByText("Matter closed and sealed.").waitFor();
  await rv.getByText(/The chain is sealed at event/).waitFor();
  await rv.screenshot({ path: join(shots, "16-matter-sealed.png"), fullPage: true });
  step("reviewer closed the matter; the signed ledger record seals its hash chain");

  // 5. Auditor exports the evidence package and the public keys, then verifies in the browser.
  const au = await session("avery@demo.invalid", PASSWORD, true);
  step("auditor, whose account an administrator set up, had to choose a password before anything else");
  await au.goto(matterUrl);
  await au.getByRole("tab", { name: "Evidence" }).click();
  const [pkgDownload] = await Promise.all([au.waitForEvent("download"), au.getByRole("button", { name: "Download evidence package" }).click()]);
  const pkgPath = join(downloads, pkgDownload.suggestedFilename());
  await pkgDownload.saveAs(pkgPath);
  const [keysDownload] = await Promise.all([au.waitForEvent("download"), au.getByRole("button", { name: "Download public keys" }).click()]);
  const keysPath = join(downloads, keysDownload.suggestedFilename());
  await keysDownload.saveAs(keysPath);
  await au.screenshot({ path: join(shots, "08-evidence-tab.png"), fullPage: true });
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  assert.equal(pkg.records.consents.length, 1, "the consent is in the package");
  assert.ok(pkg.records.replayVerifications.length >= 1, "the replay record is in the package");
  assert.equal(pkg.records.ledgerRecords.length, 1, "the ledger record is in the package");
  assert.ok(pkg.records.evaluations.some((e) => e.payload.decision === "DENY"), "the denial is in the package");
  step(`auditor downloaded ${pkgDownload.suggestedFilename()} (with the consent, replay, denial and ledger records) and the public keys`);

  await au.getByRole("tab", { name: "Timeline" }).click();
  await au.getByText(/Hash chain intact/).waitFor();
  await au.screenshot({ path: join(shots, "09-timeline-chain.png"), fullPage: true });

  await au.goto(`${url}/#/verify`);
  await au.getByLabel("Evidence package (.json)").setInputFiles(pkgPath);
  await au.getByLabel("Public keys file", { exact: true }).setInputFiles(keysPath);
  await au.getByRole("button", { name: "Verify package" }).click();
  await au.getByText(/^Valid: 0 problems/).waitFor();
  await au.screenshot({ path: join(shots, "10-browser-verification.png"), fullPage: true });
  step("in-browser verification: valid, 0 problems");

  // 6. The same downloaded files, verified offline by both independent verifiers.
  const node = spawnSync(process.execPath, [join(root, "dist", "web", "downloads", "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath], { encoding: "utf8" });
  assert.equal(node.status, 0, node.stdout + node.stderr);
  const py = spawnSync("python3", ["-I", join(root, "dist", "web", "downloads", "aletheia_verify.py"), pkgPath, "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
  assert.equal(py.status, 0, py.stdout + py.stderr);
  step("downloaded package verified offline by the bundled Node verifier and the independent Python verifier");

  // 7. Administration and policy pages render real data.
  const ad = await session("admin@demo.invalid");
  await ad.goto(`${url}/#/admin`);
  await ad.getByText("Riley Reviewer").waitFor();
  await ad.getByRole("tab", { name: "Signing keys" }).click();
  await ad.locator(".fingerprint").first().waitFor();
  await ad.screenshot({ path: join(shots, "11-admin-keys.png"), fullPage: true });
  await ad.goto(`${url}/#/policy`);
  await ad.getByRole("heading", { name: "Release policy" }).waitFor();
  await ad.screenshot({ path: join(shots, "12-release-policy.png"), fullPage: true });
  await ad.goto(`${url}/#/audit`);
  await ad.getByText(/hash chains recomputed and intact/).waitFor();
  step("admin, policy and audit pages show live data");

  // Mobile layout check.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await phone.newPage();
  await p.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__cspViolations.push({ at: new Date().toISOString(), url: location.href, blockedURI: e.blockedURI, violatedDirective: e.violatedDirective, effectiveDirective: e.effectiveDirective, sourceFile: e.sourceFile, lineNumber: e.lineNumber, columnNumber: e.columnNumber, disposition: e.disposition, originalPolicy: e.originalPolicy, statusCode: e.statusCode });
    });
  });
  p.on("console", (m) => {
    if (m.type() === "error" && !/status of 403/.test(m.text())) {
      consoleErrors.push(`mobile: ${m.text()}`);
      console.log(`CONSOLE-ERR ${elapsed()} mobile page=${p.url()} :: ${m.text()}`);
    }
  });
  allPages.push({ email: "mobile-casey@demo.invalid", page: p });
  if (JS_COVERAGE) {
    await p.coverage.startJSCoverage({ resetOnNavigation: false });
    coveragePages.push(p);
  }
  await p.goto(url);
  await p.getByLabel("Email").fill("casey@demo.invalid");
  await p.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.goto(actionUrl);
  await p.locator(".status", { hasText: "Delivered" }).first().waitFor();
  await p.screenshot({ path: join(shots, "13-mobile-action.png"), fullPage: true });
  step("mobile layout renders");

  assert.deepEqual(consoleErrors, [], `browser console errors:\n${consoleErrors.join("\n")}`);
  step("no browser console errors (including Content-Security-Policy violations)");
  console.log("E2E PASSED");
} catch (error) {
  exitCode = 1;
  console.error("E2E FAILED:", error);
  console.error("console errors:", consoleErrors);
} finally {
  for (const { email: em, page: pg } of allPages) {
    try {
      const v = await pg.evaluate(() => window.__cspViolations ?? []);
      const sheets = await pg.evaluate(() => [...document.styleSheets].map((s) => ({ href: s.href, rules: (() => { try { return s.cssRules.length; } catch (e) { return `ERR:${e.message}`; } })(), disabled: s.disabled })));
      const styleEls = await pg.evaluate(() => document.querySelectorAll("style").length);
      const cssTiming = await pg.evaluate(() => performance.getEntriesByName(location.origin + "/assets/styles.css").map((e) => ({ transferSize: e.transferSize, duration: Math.round(e.duration) })));
      console.log(`CSP-DUMP ${em} finalUrl=${pg.url()} styleElements=${styleEls} sheets=${JSON.stringify(sheets)} cssTiming=${JSON.stringify(cssTiming)} violations=${JSON.stringify(v)}`);
    } catch (e) { console.log(`CSP-DUMP ${em} FAILED ${e.message}`); }
  }
  if (JS_COVERAGE) {
    const all = [];
    for (const pg of coveragePages) {
      try {
        all.push(...(await pg.coverage.stopJSCoverage()));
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
