// Licensing vertical slice (v22, Agent C): the professional licensing /
// accommodation decision from examples/licensing-decision/, driven through
// the real browser UI and the real API — four people, four separate browser
// sessions — plus the Audit tabs (the worst client-coverage file in v21,
// Audit.tsx 37.5% line) and the tampered-evidence path.
//
// Flow: demo page (public) -> create synthetic matter -> template suggestion
// (advisory, labelled) -> draft decision letter -> submit -> reviewer
// redaction review + approval -> step-up -> authorized release -> signed
// receipt -> denial path (third-party release: no approval, no redaction
// review, consent names a different recipient) -> consent record -> replay
// -> manifest preview + evidence export -> in-browser verification with the
// distinct status block -> tampered package fails verification -> matter
// sealed -> Audit tabs.
//
// Run: npm run build && node tests/e2e/licensing-vertical-slice.e2e.mjs
//   ALETHEIA_E2E_BROWSER=chromium|firefox|webkit (default chromium)
//   ALETHEIA_E2E_JS_COVERAGE=1 collects V8 JS coverage on every page
//   (Chromium only) and writes the raw ranges to
//   ALETHEIA_E2E_JS_COVERAGE_OUT (default
//   evidence/v22/coverage/client-js-coverage-licensing.json).
// STATUS: NOT RUN in the v22 build shell (no node binary, no Playwright
// browsers there). The assertions below are written against the real UI +
// API as read in web/src and src/server; they must be executed where node
// and a browser exist before being quoted as passing.
// Screenshots are written to evidence/screenshots/.

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { openE2EServer } = await import("./e2e-server.mjs");
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { createUserAsync } = await import(join(root, "dist/src/server/auth/users.js"));

const PASSWORD = "e2e-password-not-secret-123";
const shots = join(root, "evidence", "screenshots");
mkdirSync(shots, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-licensing-"));
const downloads = join(dir, "downloads");
mkdirSync(downloads);

const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Meridian State Board of Professional Licensing (synthetic demo)" },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, workerIntervalMs: 200 },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
  worker: true,
  logger: jsonLogger(process.stdout, true),
});
const sys = { kind: "system", userId: null };
for (const [email, name, roles] of [
  ["casey@demo.invalid", "Casey Caseworker", ["caseworker"]],
  ["riley@demo.invalid", "Riley Reviewer", ["reviewer"]],
  ["robin@demo.invalid", "Robin Reviewer", ["reviewer"]],
  ["avery@demo.invalid", "Avery Auditor", ["auditor"]],
]) {
  await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD, passwordChangeRequired: false }, sys);
}
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const BROWSER_NAME = process.env.ALETHEIA_E2E_BROWSER ?? "chromium";
const BROWSERS = { chromium, firefox, webkit };
if (!BROWSERS[BROWSER_NAME]) throw new Error(`unknown ALETHEIA_E2E_BROWSER: ${BROWSER_NAME} (chromium|firefox|webkit)`);
const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
if (JS_COVERAGE && BROWSER_NAME !== "chromium") throw new Error("ALETHEIA_E2E_JS_COVERAGE=1 requires ALETHEIA_E2E_BROWSER=chromium");
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v22", "coverage", "client-js-coverage-licensing.json");
const coveragePages = [];
const browser = await BROWSERS[BROWSER_NAME].launch();
console.log(`browser ${BROWSER_NAME}`);

// Screenshots are skipped on WebKit for the same Playwright-injected-inline-
// style CSP reason documented in tests/e2e/workflow.e2e.mjs.
const TAKE_SCREENSHOTS = BROWSER_NAME !== "webkit";
async function shot(page, path, options = {}) {
  if (TAKE_SCREENSHOTS) await page.screenshot({ path, ...options });
}
const consoleErrors = [];
// goto() to the URL the page is already on is a same-document no-op:
// the Matter page keeps its active tab, so a "Draft an action" button that
// lives in the Work tab stays hidden after the Consent tab was used (step 5
// failure). Reload when already there.
async function nav(page, target) {
  if (page.url() === target) await page.reload();
  else await page.goto(target);
}
async function session(email, password = PASSWORD) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  if (JS_COVERAGE) {
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    coveragePages.push(page);
  }
  // A denied release is answered with HTTP 403 (correct for API clients); the browser logs that status.
  page.on("console", (m) => m.type() === "error" && !/status of 403/.test(m.text()) && consoleErrors.push(`${email}: ${m.text()}`));
  page.on("pageerror", (e) => consoleErrors.push(`${email}: ${e.message}`));
  await page.goto(url);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Matters" }).waitFor();
  return page;
}
// Release is a protected change: the requester must have authenticated within
// the last 5 minutes (step-up, server-enforced). Confirm explicitly instead
// of relying on the sign-in still being fresh.
async function stepUp(page) {
  await page.goto(`${url}/#/security`);
  await page.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByText(/Confirmed until/).waitFor();
}
const step = (n) => console.log(`  ✓ ${n}`);

const DECISION_LETTER = [
  "Dear Alexandra Fictional,",
  "",
  "Re: Accommodation request AR-2026-0117",
  "",
  "We have reviewed your written request for additional time on the licensing examination and the evaluation summary EV-2026-0042.",
  "",
  "The board grants 50% additional time and a separate room for your examination, as recommended in the evaluation. This decision rests on the evaluation, not on any other consideration.",
  "",
  "If anything in your circumstances changes, please contact our office at 555-014-2287.",
  "",
  "Sincerely,",
  "Meridian State Board of Professional Licensing (fictional)",
].join("\n");

let exitCode = 0;
try {
  // 0. The demo page is public: no sign-in needed, fictional disclaimer shown.
  const anon = await browser.newContext({ viewport: { width: 1360, height: 900 } }).then((c) => c.newPage());
  await anon.goto(`${url}/#/demo`);
  await anon.getByRole("heading", { name: "Demonstration: a licensing decision, end to end" }).waitFor();
  await anon.getByText("Every person, policy and piece of evidence in this demonstration is fictional and synthetic.").waitFor();
  await shot(anon, join(shots, "20-demo-page.png"), { fullPage: true });
  step("demo page renders without sign-in, fictional disclaimer shown");

  // 1. Caseworker opens the licensing matter and asks the advisor.
  const cw = await session("casey@demo.invalid");
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Professional licensing — accommodation decision");
  await cw.getByLabel("Client name").fill("Alexandra Fictional");
  await cw.getByLabel("What happened").fill("SYNTHETIC DEMONSTRATION RECORD. Fictional applicant Alexandra Fictional asked the fictional Meridian State Board of Professional Licensing for extra time on its licensing examination, supported by a fictional evaluation summary (processing speed at the 2nd percentile). Applicant phone 555-014-2287 (fictional).");
  await cw.getByLabel("Mark as synthetic demonstration data").check();
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  const matterUrl = cw.url();
  step("caseworker opened the synthetic licensing matter");

  // The release policy is the governance for this decision: read it first.
  await cw.goto(`${url}/#/policy`);
  await cw.getByRole("heading", { name: "Release policy" }).waitFor();
  await cw.getByText("Standard release policy").waitFor();
  await cw.goto(matterUrl);
  step("policy page shows the rules that will govern the decision letter");

  await cw.getByRole("button", { name: "Get a template suggestion" }).click();
  await cw.getByText("Template, not an AI model").waitFor();
  await cw.getByText("Suggestions are advisory. They cannot approve, authorize or release anything.").waitFor();
  await cw.getByRole("button", { name: "Use as a draft" }).click();
  await cw.getByLabel("Address (email or URL)").fill("alexandra@example.invalid");
  await cw.getByLabel("Document to release").fill(DECISION_LETTER);
  await shot(cw, join(shots, "21-decision-draft.png"), { fullPage: true });
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).waitFor();
  // The fictional office phone number is highlighted for redaction review.
  assert.ok(await cw.locator("mark.finding").count() >= 1, "the phone number is highlighted for redaction review");
  // Keyboard access to findings: focusing a finding and pressing Enter
  // selects it for redaction (WCAG 2.2 AA practice, v22).
  await cw.locator("mark.finding").first().focus();
  await cw.keyboard.press("Enter");
  await cw.getByRole("button", { name: /Redact selected/ }).waitFor();
  await cw.keyboard.press("Escape");
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  await cw.getByText("Not releasable yet.").waitFor();
  const actionUrl = cw.url();
  step("advisory suggestion adopted as the decision-letter draft, submitted; gate shows what is missing");

  // 2. Reviewer clears the redaction review and approves.
  const rv = await session("riley@demo.invalid");
  await rv.goto(actionUrl);
  await rv.getByRole("button", { name: "Clear for release" }).waitFor();
  await rv.getByLabel(/Phone number/).check();
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  await rv.getByLabel("Your reasoning").fill("Decision follows the evaluation summary; contact number is the office intake line.");
  await rv.getByRole("button", { name: "Approve", exact: true }).click();
  await rv.getByText("Approved.", { exact: true }).waitFor();
  step("reviewer cleared redaction and approved revision 1");

  // 3. Caseworker steps up, then releases. Authorized, re-checked, delivered.
  await stepUp(cw);
  await cw.goto(actionUrl);
  await cw.getByText("Every condition is met.").waitFor();
  await cw.getByRole("button", { name: "Release to Alexandra Fictional" }).click();
  await cw.getByText(/Released\. Authorization will be checked once more|Released and delivered/).first().waitFor();
  await cw.locator(".status", { hasText: "Delivered" }).first().waitFor({ timeout: 15000 });
  await cw.locator(".receipt").getByText("Signed receipt").waitFor();
  await shot(cw, join(shots, "22-licensing-delivered.png"), { fullPage: true });
  step("release authorized, re-checked at dispatch, delivered, signed receipt shown");

  // 4. Caseworker records the applicant's consent, limited to her
  // representative. This must come BEFORE the denial path: the denial's
  // consent reason is CONSENT_RECIPIENT_MISMATCH (the consent names Jordan
  // Advocate, not the Records Office), not CONSENT_MISSING.
  await cw.goto(matterUrl);
  await cw.getByRole("tab", { name: /Client consent/ }).click();
  await cw.getByLabel("Person giving consent").fill("Alexandra Fictional");
  await cw.getByLabel("Release records to a third party").check();
  await cw.getByLabel("Limited to one recipient").check();
  await cw.getByLabel("Recipient name").fill("Jordan Advocate (applicant's representative)");
  await cw.getByLabel("Address (email or URL)").fill("advocate@example.invalid");
  await cw.getByLabel("Evidence reference").fill("Accommodation request AR-2026-0117 (synthetic)");
  await cw.getByRole("button", { name: "Record consent" }).click();
  await cw.getByText("Consent recorded.", { exact: true }).waitFor();
  await cw.locator("table").getByText("Accommodation request AR-2026-0117 (synthetic)").waitFor();
  step("caseworker recorded the applicant's consent, limited to her representative");

  // 5. Denial path: records release to the Board Records Office. The consent
  // on file (step 4) names Jordan Advocate, not this recipient; there are no
  // approvals and no redaction review. All three reasons must be recorded.
  // nav(), not goto(): step 4 ended on this same URL with the Consent tab
  // active, and a plain goto() there is a no-op that leaves the Work tab
  // (and its "Draft an action" button) hidden.
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Records release to the Board Records Office (denied)");
  await cw.getByLabel("Kind of action").selectOption("release_records_to_third_party");
  await cw.getByLabel("Recipient name").fill("Meridian Board Records Office");
  await cw.getByLabel("Address (email or URL)").fill("records-office@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Meridian Board Records Office, please find enclosed the applicant's file. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  const deniedUrl = cw.url();
  await stepUp(cw);
  await cw.goto(deniedUrl);
  await cw.getByRole("button", { name: "Release to Meridian Board Records Office" }).click();
  await cw.getByText("Not released. The decision and its reasons were recorded.").waitFor();
  await cw.getByText("No reviewer has approved this version yet.").first().waitFor();
  await cw.getByText("A reviewer has not completed the redaction review.").first().waitFor();
  await cw.getByText("The consent on file names a different recipient.").first().waitFor();
  await shot(cw, join(shots, "23-release-denied-reasons.png"), { fullPage: true });
  step("third-party release denied; approval, redaction and consent-recipient reasons displayed and recorded");
  await cw.getByRole("button", { name: "Cancel this action" }).waitFor();
  cw.once("dialog", (d) => d.accept("Not needed after all."));
  await cw.getByRole("button", { name: "Cancel this action" }).click();
  await cw.locator(".status", { hasText: "Cancelled" }).first().waitFor();

  // 6. Reviewer replays the decision that authorized the first release.
  await rv.goto(actionUrl);
  await rv.reload();
  await rv.getByRole("button", { name: "Replay" }).first().click();
  await rv.getByText("Replay matched the recorded decision.").waitFor();
  step("reviewer replayed the authorizing decision: the recorded decision follows from its recorded inputs");

  // 7. Auditor: manifest preview, evidence export, keys, matter sealed.
  const au = await session("avery@demo.invalid");
  await au.goto(matterUrl);
  await au.getByRole("tab", { name: "Evidence" }).click();
  await au.getByRole("button", { name: "Preview package manifest" }).click();
  await au.getByText("records listed").waitFor();
  await au.getByText("Synthetic demonstration data").waitFor();
  await shot(au, join(shots, "24-manifest-preview.png"), { fullPage: true });
  const [pkgDownload] = await Promise.all([au.waitForEvent("download"), au.getByRole("button", { name: "Download evidence package" }).click()]);
  const pkgPath = join(downloads, pkgDownload.suggestedFilename());
  await pkgDownload.saveAs(pkgPath);
  const [keysDownload] = await Promise.all([au.waitForEvent("download"), au.getByRole("button", { name: "Download public keys" }).click()]);
  const keysPath = join(downloads, keysDownload.suggestedFilename());
  await keysDownload.saveAs(keysPath);
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  assert.equal(pkg.records.consents.length, 1, "the consent is in the package");
  assert.ok(pkg.records.replayVerifications.length >= 1, "the replay record is in the package");
  assert.ok(pkg.records.evaluations.some((e) => e.payload.decision === "DENY"), "the denial is in the package");
  assert.ok(pkg.records.evaluations.some((e) => e.payload.decision === "PERMIT"), "the authorization is in the package");
  step(`auditor previewed the manifest and downloaded ${pkgDownload.suggestedFilename()} (consent, replay, denial, authorization) and the public keys`);

  await au.getByRole("tab", { name: "Timeline" }).click();
  await au.getByText(/Hash chain intact/).waitFor();

  // 8. In-browser verification: valid package, distinct statuses.
  await au.goto(`${url}/#/verify`);
  await au.getByLabel("Evidence package (.json)").setInputFiles(pkgPath);
  await au.getByLabel("Public keys file", { exact: true }).setInputFiles(keysPath);
  await au.getByRole("button", { name: "Verify package" }).click();
  await au.getByText(/^Valid: 0 problems/).waitFor();
  await au.getByText("Signature valid").waitFor();
  await au.getByText("Signer trusted").waitFor();
  await au.getByText("Integrity valid").waitFor();
  await au.getByText("Replay successful").waitFor();
  await au.getByText("Not independently anchored").waitFor();
  await shot(au, join(shots, "25-licensing-verified.png"), { fullPage: true });
  step("in-browser verification: valid, 0 problems; signature / signer / integrity / replay / anchoring shown as distinct statuses");

  // 9. Tampered package: same files, one signed fact changed -> Not valid.
  const tampered = join(downloads, "tampered-package.json");
  const tamperedPkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  tamperedPkg.records.evaluations[0].payload.decision = tamperedPkg.records.evaluations[0].payload.decision === "PERMIT" ? "DENY" : "PERMIT";
  writeFileSync(tampered, JSON.stringify(tamperedPkg));
  await au.getByLabel("Evidence package (.json)").setInputFiles(tampered);
  await au.getByRole("button", { name: "Verify package" }).click();
  await au.getByText(/Not valid/i).waitFor();
  await au.getByText("Signature invalid").waitFor();
  await au.getByText("Integrity failed").waitFor();
  await shot(au, join(shots, "26-licensing-tampered.png"), { fullPage: true });
  step("tampered package fails verification: Not valid, signature invalid, integrity failed");

  // The same downloaded files, verified offline by both independent verifiers.
  const node = spawnSync(process.execPath, [join(root, "dist", "web", "downloads", "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath], { encoding: "utf8" });
  assert.equal(node.status, 0, node.stdout + node.stderr);
  const py = spawnSync("python3", ["-I", join(root, "dist", "web", "downloads", "aletheia_verify.py"), pkgPath, "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
  assert.equal(py.status, 0, py.stdout + py.stderr);
  step("downloaded package verified offline by the bundled Node verifier and the independent Python verifier");

  // 10. Reviewer closes the matter; a signed ledger record seals its hash chain.
  await rv.goto(matterUrl);
  await rv.getByRole("tab", { name: "Evidence" }).click();
  await rv.getByLabel("Closing note").fill("Decision letter delivered; denial recorded. Synthetic demonstration.");
  await rv.getByRole("button", { name: "Close and seal matter" }).click();
  await rv.getByText("Matter closed and sealed.").waitFor();
  await rv.getByText(/The chain is sealed at event/).waitFor();
  step("reviewer closed the matter; the signed ledger record seals its hash chain");

  // 11. Audit tabs (auditor): chains + check again, system events, security
  // log, metrics + refresh, jobs. This is the Audit.tsx coverage the v21
  // admin e2e never reached (D11).
  await au.goto(`${url}/#/audit`);
  await au.getByText(/hash chains recomputed and intact/).waitFor();
  await au.getByRole("button", { name: "Check again" }).click();
  await au.getByText(/hash chains recomputed and intact/).waitFor();
  await au.getByRole("tab", { name: "System events" }).click();
  await au.locator(".timeline li").first().waitFor();
  await au.getByRole("tab", { name: "Security log" }).click();
  await au.getByText(/No security events|login/).first().waitFor();
  await au.getByRole("tab", { name: "Metrics" }).click();
  await au.locator("pre.code-block").waitFor();
  await au.getByRole("button", { name: "Refresh" }).click();
  await au.getByRole("tab", { name: "Jobs and outbox" }).click();
  await au.getByText("None scheduled.").waitFor();
  // No "Nothing waiting to be sent.": listOutboxAsync returns every outbox
  // row including done ones, and step 3 delivered a release, so the outbox
  // lists one done entry (the audit trail keeps it). Expect that row.
  await au.locator(".verdict", { hasText: "done" }).first().waitFor();
  await shot(au, join(shots, "27-licensing-audit.png"), { fullPage: true });
  step("audit: chains, system events, security log, metrics, jobs empty, outbox done entry");

  assert.deepEqual(consoleErrors, [], `browser console errors:\n${consoleErrors.join("\n")}`);
  step("no browser console errors (including Content-Security-Policy violations)");
  console.log("LICENSING E2E PASSED");
} catch (error) {
  exitCode = 1;
  console.error("LICENSING E2E FAILED:", error);
  console.error("console errors:", consoleErrors);
} finally {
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
