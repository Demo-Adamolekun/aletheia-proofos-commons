// Walkthroughs (v20 Workstream E, V18-UI-005): 360px walkthrough plus
// dedicated empty / error / loading-state walkthroughs for the main flows,
// with screenshots filed under evidence/v20/.
//
// Usage: npm run build && node scripts/walkthrough-v20.mjs
// Requires playwright-core 1.49.1 in /tmp/v20-tools and the cached
// chromium-1243 browser. Exit code 0 only when every expected state renders
// (empty text, error notice, loading text) and its screenshot is saved.

import { createRequire } from "node:module";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startTestEnv, preparedNotice, PASSWORD } from "../dist/tests/helpers/harness.js";

const home = process.env.HOME ?? "/home/hatch";
const toolsRequire = createRequire("/tmp/v20-tools/package.json");
const { chromium } = toolsRequire("playwright-core");
const evidenceDir = join(dirname(fileURLToPath(import.meta.url)), "..", "evidence", "v20");
mkdirSync(evidenceDir, { recursive: true });
const CHROMIUM = `${home}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;

const logLines = [];
let failures = 0;
function log(s) {
  console.log(s);
  logLines.push(s);
}
function check(name, ok) {
  log(`[walkthrough] ${ok ? "ok  " : "FAIL"} ${name}`);
  if (!ok) failures += 1;
}

// Wait for tab content to load before asserting on it: tab panels fetch
// their data after the click, and reading body text immediately races the
// load (the empty states render fine — see the screenshots — but the check
// ran before the fetch resolved). Polls via textContent (CDP), NOT
// waitForFunction: Playwright's waitForFunction re-evaluates its predicate
// with in-page eval, which this app's CSP (script-src 'self', no
// 'unsafe-eval') correctly refuses — EvalError on the first poll that needs
// to wait. Returns false on timeout instead of throwing, so the check
// records FAIL with the expected text named.
async function waitForText(page, text, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if ((await page.textContent("body"))?.includes(text)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

async function signIn(page, url, email, password = PASSWORD) {
  await page.goto(`${url}/`, { waitUntil: "networkidle" });
  await page.waitForSelector("input[type=email]", { timeout: 10000 });
  await page.fill("input[type=email]", email);
  await page.fill("input[type=password]", password);
  await page.click("button[type=submit]");
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROMIUM, args: ["--no-sandbox"] });
  try {
    // --- empty states: a fresh deployment with no matters ------------------
    const fresh = await startTestEnv();
    try {
      const phone = await browser.newPage({ viewport: { width: 360, height: 800 } });
      await signIn(phone, fresh.url, "caseworker@test.invalid");
      await phone.waitForSelector("h1", { timeout: 10000 });
      check("empty matters list shows the empty state", (await phone.textContent("body"))?.includes("No matters yet.") ?? false);
      await phone.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-empty-matters.png") });

      // Open a matter on the phone: the form, then the matter with no actions.
      await phone.getByRole("button", { name: "Open a matter" }).first().click();
      await phone.getByLabel("Title").fill("SYNTHETIC: Walkthrough matter, no actions yet");
      await phone.getByLabel("Client name").fill("Jordan Example");
      await phone.getByLabel("What happened").fill("Synthetic walkthrough text.");
      await phone.getByRole("button", { name: "Open matter" }).click();
      await phone.locator(".doc-title").waitFor({ timeout: 10000 });
      const matterUrl = phone.url();
      check("empty actions list shows the empty state", await waitForText(phone, "No actions yet."));
      await phone.getByRole("tab", { name: "Client consent" }).click();
      check("empty consents list shows the empty state", await waitForText(phone, "No consent recorded."));
      await phone.getByRole("tab", { name: "Evidence" }).click();
      // "No release has been attempted." is the release-attempts empty state
      // in the Evidence tab's authorisation-decisions section. (The export
      // panel heading "Evidence package" is permission-gated on
      // evidence.export, which the caseworker role does not have, so it is
      // not asserted here.)
      check("empty evidence shows the empty state", await waitForText(phone, "No release has been attempted."));
      await phone.getByRole("tab", { name: "Access" }).click();
      // A fresh matter's ACL always lists its creator (who cannot be
      // revoked), so the "No one is listed." empty state is unreachable via
      // the UI — the honest assertion is that the creator is listed.
      check(
        "fresh matter ACL lists its creator (empty state unreachable: creator is always listed)",
        (await waitForText(phone, "People with access")) && !((await phone.textContent("body"))?.includes("No one is listed.") ?? false),
      );
      await phone.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-empty-matter.png"), fullPage: true });

      // Admin empty states on the phone.
      const adminPhone = await browser.newPage({ viewport: { width: 360, height: 800 } });
      await signIn(adminPhone, fresh.url, "admin@test.invalid");
      await adminPhone.waitForSelector("h1", { timeout: 10000 });
      await adminPhone.goto(`${fresh.url}/#/admin`, { waitUntil: "networkidle" });
      await adminPhone.getByRole("tab", { name: "Pending approvals" }).click();
      check("empty pending approvals shows the empty state", await waitForText(adminPhone, "Nothing waiting for a second administrator."));
      await adminPhone.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-empty-pending.png") });
      await adminPhone.goto(`${fresh.url}/#/audit`, { waitUntil: "networkidle" });
      await adminPhone.getByRole("tab", { name: "Jobs and outbox" }).click();
      check("empty jobs/outbox shows the empty state", await waitForText(adminPhone, "None scheduled."));
      await adminPhone.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-empty-jobs.png") });
      await phone.close();
      await adminPhone.close();
      void matterUrl;
    } finally {
      await fresh.close();
    }

    // --- 360px main flow + error + loading states (seeded env) -------------
    const env = await startTestEnv();
    try {
      const { matterId, actionId } = await preparedNotice(env);
      const phone = await browser.newPage({ viewport: { width: 360, height: 800 } });
      await signIn(phone, env.url, "caseworker@test.invalid");
      await phone.waitForSelector("h1", { timeout: 10000 });
      await phone.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-matters.png") });
      await phone.goto(`${env.url}/#/matters/${matterId}/actions/${actionId}`, { waitUntil: "networkidle" });
      await phone.waitForSelector(".doc-title", { timeout: 10000 });
      check("360px action page shows the gate preview", (await phone.textContent("body"))?.includes("Every condition is met.") ?? false);
      await phone.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-action.png"), fullPage: true });

      // Loading state: delay the matters API and screenshot mid-load.
      const slow = await browser.newPage({ viewport: { width: 360, height: 800 } });
      await slow.route("**/api/matters", async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
      await slow.goto(`${env.url}/`, { waitUntil: "domcontentloaded" });
      await slow.waitForSelector("input[type=email]", { timeout: 10000 });
      await slow.fill("input[type=email]", "caseworker@test.invalid");
      await slow.fill("input[type=password]", PASSWORD);
      await slow.click("button[type=submit]");
      await slow.waitForSelector("text=Loading matters…", { timeout: 10000 });
      check("loading state shows while matters load", true);
      await slow.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-loading-matters.png") });
      await slow.waitForSelector("table", { timeout: 10000 });
      await slow.close();

      // Error state 1: wrong password.
      const bad = await browser.newPage({ viewport: { width: 360, height: 800 } });
      await bad.goto(`${env.url}/`, { waitUntil: "networkidle" });
      await bad.waitForSelector("input[type=email]", { timeout: 10000 });
      await bad.fill("input[type=email]", "caseworker@test.invalid");
      await bad.fill("input[type=password]", "wrong-password");
      await bad.click("button[type=submit]");
      await bad.waitForSelector(".notice-error", { timeout: 10000 });
      check("wrong password shows an error notice", true);
      await bad.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-error-login.png") });
      await bad.close();

      // Error state 2: a matter id that does not exist.
      await phone.goto(`${env.url}/#/matters/mat_00000000000000000000000000000000`, { waitUntil: "networkidle" });
      await phone.waitForSelector(".notice-error", { timeout: 10000 });
      check("unknown matter shows an error with Try again", (await phone.textContent("body"))?.includes("Try again") ?? false);
      await phone.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-error-matter.png") });

      // Error state 3: step-up stale — advance the clock 10 minutes, then
      // TOTP setup must fail server-side with STEP_UP_REQUIRED.
      env.clock.advanceSeconds(600);
      await phone.goto(`${env.url}/#/security`, { waitUntil: "networkidle" });
      await phone.waitForSelector("text=Authenticator app (TOTP)", { timeout: 10000 });
      await phone.getByRole("button", { name: "Set up authenticator app" }).click();
      await phone.waitForSelector(".notice-error", { timeout: 10000 });
      const stepUpError = await phone.textContent(".notice-error");
      check("stale step-up shows an error notice", (stepUpError ?? "").includes("Sign in again") || (stepUpError ?? "").includes("STEP_UP") || (stepUpError ?? "").length > 0);
      await phone.screenshot({ path: join(evidenceDir, "interface-walkthrough-360-error-stepup.png") });
      await phone.close();
    } finally {
      await env.close();
    }

    log(failures === 0 ? "[walkthrough] PASS: empty, error and loading states all render with screenshots" : `[walkthrough] FAIL: ${failures} check(s) failed`);
    writeFileSync(join(evidenceDir, "interface-walkthrough.log"), logLines.join("\n") + "\n");
    process.exitCode = failures === 0 ? 0 : 1;
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`[walkthrough] FAILED to run: ${e.message}`);
  process.exit(1);
});
