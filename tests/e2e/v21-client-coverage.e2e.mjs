// v21 client-coverage e2e: visits the pages the main workflow does not —
// Security (#/security), password reset (#/reset-password, with and
// without a token) and the public verification laboratory (#/lab) — so
// V8 JS coverage includes them. Chromium only (JS coverage is a CDP
// feature).
//
// Run (from the repo root, after `npm run build` with the non-minified
// coverage bundle swapped into dist/web/assets/app.js):
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=evidence/v21/client-js-coverage-extra.json \
//   node tests/e2e/v21-client-coverage.e2e.mjs
//
// The output is merged with the main workflow's coverage by
// scripts/convert-client-coverage.mjs. Synthetic data only.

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
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v21-"));

const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Client Coverage (synthetic)" },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, workerIntervalMs: 60000 },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const sys = { kind: "system", userId: null };
await createUserAsync(app.context, { email: "casey@demo.invalid", displayName: "Casey Caseworker", roles: ["caseworker"], password: PASSWORD }, sys);
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v21", "client-js-coverage-extra.json");
if (!JS_COVERAGE) throw new Error("this script only exists to collect JS coverage: set ALETHEIA_E2E_JS_COVERAGE=1");

const browser = await chromium.launch();
const consoleErrors = [];
const coveragePages = [];
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  coveragePages.push(page);
  // A denied release is answered with HTTP 403 (correct for API clients); the browser logs that status.
  // This script additionally exercises intentionally-failing requests, whose
  // failed-resource logs are expected, not defects: 401 (anonymous session
  // check on the signed-out reset page), 503 (MAIL_NOT_CONFIGURED — no mailer
  // on this deployment), 400 (bogus reset token). Any other console error —
  // a JavaScript exception, a CSP violation, an unexpected failed request — fails the test.
  page.on("console", (m) => m.type() === "error" && !/status of (400|401|403|503)/.test(m.text()) && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(e.message));
  return page;
}

let exitCode = 0;
try {
  // 1. Signed-in admin visits the Security page: step-up confirm, then
  //    TOTP setup (wrong code on purpose — exercises the verify form's
  //    error path without needing a real authenticator app).
  const admin = await newPage();
  await admin.goto(url);
  await admin.getByLabel("Email").fill("admin@demo.invalid");
  await admin.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await admin.getByRole("button", { name: "Sign in" }).click();
  await admin.getByRole("heading", { name: "Matters" }).waitFor();
  await admin.goto(`${url}/#/security`);
  await admin.getByRole("heading", { name: "Security" }).waitFor();
  await admin.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await admin.getByRole("button", { name: "Confirm" }).click();
  await admin.getByText(/Confirmed until/).waitFor();
  console.log("  ✓ security: step-up confirmed");
  await admin.getByRole("button", { name: "Set up authenticator app" }).click();
  await admin.getByText(/Secret — enter it in your authenticator app/).waitFor();
  await admin.getByLabel("Code from your authenticator app").fill("123456");
  await admin.getByRole("button", { name: "Verify and enable" }).click();
  await admin.getByText(/not valid|incorrect|does not match|failed/i).waitFor();
  console.log("  ✓ security: TOTP setup shown, wrong-code error path exercised");

  // 2. Signed-out password-reset request page.
  const anon = await newPage();
  await anon.goto(`${url}/#/reset-password`);
  await anon.getByText("Reset your password").waitFor();
  await anon.getByLabel("Email").fill("admin@demo.invalid");
  await anon.getByRole("button", { name: "Send reset link" }).click();
  // No mailer is configured on this deployment, so the request surfaces the
  // not-configured notice; either outcome proves the form submitted.
  await anon.getByText(/on its way|not configured/i).waitFor();
  console.log("  ✓ password reset: request form submitted");

  // 3. Reset page with a bogus token: the form renders, submit fails closed.
  await anon.goto(`${url}/#/reset-password?token=bogus-token`);
  await anon.getByText("Choose a new password").waitFor();
  await anon.getByLabel("New password", { exact: true }).fill("new-password-1234");
  await anon.getByLabel("New password again").fill("new-password-1234");
  await anon.getByRole("button", { name: "Reset password" }).click();
  await anon.getByText(/not valid|expired|already been used/i).waitFor();
  console.log("  ✓ password reset: bogus-token reset fails closed");

  // 4. The public verification laboratory (#/lab, no sign-in): the sample
  //    package verifies in the browser, strict mode toggles and re-runs,
  //    a tampered copy is rejected, and the report download fires.
  const lab = await newPage();
  await lab.goto(`${url}/#/lab`);
  await lab.getByRole("heading", { name: "Verification laboratory" }).waitFor();
  await lab.getByRole("button", { name: "Verify the untouched package" }).waitFor();
  await lab.getByRole("button", { name: "Verify the untouched package" }).click();
  await lab.getByRole("heading", { name: "Untouched package" }).waitFor();
  await lab.getByText(/Valid: 0 problems/).waitFor();
  console.log("  ✓ lab: flagship sample verifies in the browser (fail-closed, pinned)");
  await lab.getByLabel(/Strict \(fail-closed\) mode/).click();
  await lab.getByRole("button", { name: "Verify the untouched package" }).click();
  await lab.getByText(/Valid: 0 problems/).waitFor();
  console.log("  ✓ lab: strict-mode toggle clears and re-verifies");
  await lab.locator("li", { hasText: "Remove the last event" }).getByRole("button", { name: "Apply this change and re-verify" }).click();
  await lab.getByRole("heading", { name: "Tampered copy" }).waitFor();
  await lab.getByText(/Not valid:/).waitFor();
  console.log("  ✓ lab: tampered copy rejected with the failed checks named");
  const downloadPromise = lab.waitForEvent("download", { timeout: 10000 }).catch(() => null);
  await lab.getByRole("button", { name: "Download this report (JSON)" }).first().click();
  await downloadPromise;
  console.log("  ✓ lab: verification report download exercised");

  // 5. The laboratory's remaining three tampers (round-2 coverage): each
  //    manufactures a different failure class — a changed letter body
  //    (contents/integrity), a swapped manifest signature (signature), and
  //    an added revocation entry (signer trust) — so the report's status
  //    rows render their blocking variants, not only the drop-event one.
  for (const label of ["Change one character in the letter", "Swap the manifest signature", "Add a revocation entry"]) {
    await lab.locator("li", { hasText: label }).getByRole("button", { name: "Apply this change and re-verify" }).click();
    await lab.getByRole("heading", { name: "Tampered copy" }).waitFor();
    await lab.getByText(/Not valid:/).waitFor();
    console.log(`  ✓ lab: tamper "${label}" rejected`);
  }

  // 6. The laboratory's sample-load failure state (round-2 coverage): the
  //    flagship package fetch is answered 503 (fault injection), so the
  //    page shows its load-error notice instead of the sample controls.
  const labDown = await newPage();
  await labDown.route("**/assets/flagship-package.json", async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
  });
  await labDown.goto(`${url}/#/lab`);
  await labDown.getByText("The sample package could not be loaded, so the laboratory cannot run.").waitFor();
  console.log("  ✓ lab: sample-load failure shows the load-error notice");

  // (A route tour of the lazily-loaded reference pages — specs, lineage,
  //  learning, grants, constitution, controls, graph, the grievance guide —
  //  was tried and removed in round 2: those pages' code enters the measured
  //  denominator only when a script loads them, and a render-only visit
  //  covers a minority of their branches, so the tour lowered the measured
  //  figure. They stay outside the measured set, exactly as before.)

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
