// Enrolment landing page coverage (#/enrol?token=.., ADR 040).
//
// The single-use enrolment link issued at provisioning used to land on
// the sign-in page: the client had no #/enrol route, so the token was
// never redeemed and no error was shown. This script drives the built
// client through the page's states, signed out throughout:
//   * no token in the link -> the "needs an enrolment link" notice, no form
//   * a garbled token -> the form renders, submit shows the INVALID error
//   * mismatched passwords -> the mismatch message, token not consumed
//   * an expired token -> submit shows the EXPIRED error
//   * a valid invite -> password is set, sign-in with it succeeds
//   * re-using the redeemed link -> the INVALID (already used) error
//
// Each section uses a fresh page that ENDS on the state it covered and
// stays open until the run ends, so its V8 coverage ranges survive to
// collection (the gap scripts' discipline).
//
// Setup uses the real provisioning path (template advisor, synthetic
// data only): provisionPilotInstanceAsync issues the four role invites
// exactly as the production provisioner does. One extra account's token
// is backdated in the store to produce a genuinely expired token.
//
// Run (from the repo root, after `npm run build`):
//   node tests/e2e/enrol.e2e.mjs
// With ALETHEIA_E2E_JS_COVERAGE=1 (Chromium only) it also writes V8 JS
// coverage to ALETHEIA_E2E_JS_COVERAGE_OUT for the client-coverage gate.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { openE2EServer } = await import("./e2e-server.mjs");
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { buildPilotProvisionPlan, provisionPilotInstanceAsync, resolvePilotAdvisor } = await import(join(root, "dist/src/server/pilot/provision.js"));
const { createUserAsync, loadUserByEmailAsync } = await import(join(root, "dist/src/server/auth/users.js"));
const { issueEnrolmentTokenTx } = await import(join(root, "dist/src/server/auth/enrolment.js"));

const ADMIN_PASSWORD = "e2e-admin-password-not-secret";
const NEW_PASSWORD = "e2e-enrolled-password-456";
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-enrol-"));

const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Enrol Coverage (synthetic)", NODE_ENV: "test" },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
  // NB: the bootstrap accounts must not use @demo.invalid — the PRV-2
  // pre-flight refuses to provision a pilot into a database that hosts
  // public-demo accounts.
  admin: { email: "admin@enrol.invalid", displayName: "Alex Admin", password: ADMIN_PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

// Provision the four pilot role invites through the production path.
const plan = buildPilotProvisionPlan("Enrol Coverage Clinic", resolvePilotAdvisor("template", {}));
const provisioned = await provisionPilotInstanceAsync(app.context, plan, new Date());
const inviteFor = (role) => provisioned.invites.find((i) => i.roles.includes(role));
const caseworker = inviteFor("caseworker");
const auditor = inviteFor("auditor");
assert.ok(caseworker && auditor, "provisioning issued the role invites");

// A genuinely expired invite for a throwaway account: issue a real token,
// then move its expiry into the past.
const sys = { kind: "system", userId: null };
await createUserAsync(
  app.context,
  { email: "expired@enrol.invalid", displayName: "Expired Invite", roles: ["caseworker"], password: "e2e-unusable-password-789", passwordChangeRequired: true },
  sys,
);
const expiredUser = await loadUserByEmailAsync(app.context, "expired@enrol.invalid");
const expiredToken = await app.context.store.transaction(async (tx) => {
  const issued = await issueEnrolmentTokenTx(tx, expiredUser.id, "invite", new Date());
  await tx.run("UPDATE enrolment_tokens SET expires_at = ? WHERE user_id = ? AND used_at IS NULL", "2000-01-01T00:00:00.000Z", expiredUser.id);
  return issued.token;
});

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v23", "client-js-coverage-enrol.json");

const browser = await chromium.launch();
const consoleErrors = [];
const coveragePages = [];
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  if (JS_COVERAGE) {
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    coveragePages.push(page);
  }
  page.on("console", (m) => m.type() === "error" && !/status of (400|401|403|404|503)/.test(m.text()) && consoleErrors.push(m.text()));
  return page;
}
function step(name) {
  console.log(`ok - ${name}`);
}

let exitCode = 0;
try {
  // --- No token: visible notice, no form, no silent sign-in page --------
  {
    const page = await newPage();
    await page.goto(`${url}/#/enrol`);
    await page.getByText("This page needs an enrolment link.").waitFor();
    assert.equal(await page.locator("#enrol-new").count(), 0, "no password form without a token");
    step("no-token link shows the enrolment-link notice");
  }

  // --- Garbled token: form renders signed-out, INVALID error shows -----
  {
    const page = await newPage();
    await page.goto(`${url}/#/enrol?token=not-a-real-token`);
    await page.getByText("Set your password", { exact: true }).waitFor();
    await page.locator("#enrol-new").waitFor();
    assert.equal(await page.getByLabel("Email").count(), 0, "enrol page is not the sign-in form");
    await page.locator("#enrol-new").fill(NEW_PASSWORD);
    await page.locator("#enrol-repeat").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Set password" }).click();
    await page.getByText("This enrolment link is not valid or has already been used.").waitFor();
    step("garbled token renders the form signed-out and shows the INVALID error");
  }

  // --- Mismatched passwords: message shown, token not consumed ----------
  {
    const page = await newPage();
    await page.goto(`${url}/#/enrol?token=${auditor.token}`);
    await page.locator("#enrol-new").waitFor();
    await page.locator("#enrol-new").fill(NEW_PASSWORD);
    await page.locator("#enrol-repeat").fill(`${NEW_PASSWORD}-different`);
    await page.getByRole("button", { name: "Set password" }).click();
    await page.getByText("The two new passwords are different.").waitFor();
    step("mismatched passwords show the mismatch message");
  }

  // --- Expired token: EXPIRED error shows --------------------------------
  {
    const page = await newPage();
    await page.goto(`${url}/#/enrol?token=${expiredToken}`);
    await page.locator("#enrol-new").waitFor();
    await page.locator("#enrol-new").fill(NEW_PASSWORD);
    await page.locator("#enrol-repeat").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Set password" }).click();
    await page.getByText("This enrolment link has expired.").waitFor();
    step("expired token shows the EXPIRED error");
  }

  // --- Valid invite: password set, then sign-in with it succeeds ---------
  {
    const page = await newPage();
    await page.goto(`${url}/#/enrol?token=${caseworker.token}`);
    await page.locator("#enrol-new").waitFor();
    await page.locator("#enrol-new").fill(NEW_PASSWORD);
    await page.locator("#enrol-repeat").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Set password" }).click();
    await page.getByText("Your password is set.").waitFor();
    await page.getByRole("link", { name: "Back to sign in" }).click();
    await page.getByLabel("Email").waitFor();
    await page.getByLabel("Email").fill(caseworker.email);
    await page.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("heading", { name: "Matters" }).waitFor();
    step("valid invite sets the password and sign-in with it succeeds");
  }

  // --- Re-using the redeemed link: INVALID (already used) error ---------
  {
    const page = await newPage();
    await page.goto(`${url}/#/enrol?token=${caseworker.token}`);
    await page.locator("#enrol-new").waitFor();
    await page.locator("#enrol-new").fill(NEW_PASSWORD);
    await page.locator("#enrol-repeat").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Set password" }).click();
    await page.getByText("This enrolment link is not valid or has already been used.").waitFor();
    step("re-using a redeemed link shows the INVALID error");
  }

  assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join(" | ")}`);
  console.log("PASS enrol");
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
        // Page already closed; its ranges are lost.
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
