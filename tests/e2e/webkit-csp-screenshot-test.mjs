// Decisive test for the WebKit CSP root cause (diagnostic only).
//
// Hypothesis: every `page.screenshot()` in WebKit evaluates Playwright's
// inPagePrepareForScreenshots with syncAnimations=true (WebKit's
// shouldToggleStyleSheetToSyncAnimations() returns true; Chromium's returns
// false), which creates a transient inline <style>body {}</style> to force a
// style recalc. The app's CSP (style-src 'self', no 'unsafe-inline')
// correctly refuses it, and WebKit logs "Refused to apply a stylesheet..."
// as a console error. The app itself creates no inline styles.
//
// Experiment A: sign in, take 3 screenshots, do nothing else.
//   Expect: exactly 3 style-src-elem violations, one per screenshot.
// Experiment B: sign in, open a matter, reload twice, hash-navigate —
//   NO screenshots anywhere.
//   Expect: zero style-src-elem violations.
//
// Usage: node tests/e2e/webkit-csp-screenshot-test.mjs

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { webkit } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { loadConfig } = await import(join(root, "dist/src/server/config.js"));
const { initializeDeploymentAsync, openAppAsync, packageRoot } = await import(join(root, "dist/src/server/app.js"));
const { Database, migrate } = await import(join(root, "dist/src/server/db/database.js"));
const { SqliteStore } = await import(join(root, "dist/src/server/db/store.js"));
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { createUserAsync } = await import(join(root, "dist/src/server/auth/users.js"));

const PASSWORD = "e2e-password-not-secret-123";
const dir = mkdtempSync(join(tmpdir(), "aletheia-webkit-shot-"));
const config = loadConfig(
  { ALETHEIA_DATA_DIR: dir },
  { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, workerIntervalMs: 60000 },
);
const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
migrate(db, join(packageRoot(), "migrations"), new Date().toISOString());
const store = new SqliteStore(db);
await initializeDeploymentAsync(config, { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD }, undefined, undefined, { storeOverride: store });
const app = await openAppAsync({ config, worker: false, logger: jsonLogger(process.stdout, true) , storeOverride: store });
const sys = { kind: "system", userId: null };
await createUserAsync(app.context, { email: "casey@demo.invalid", displayName: "Casey Caseworker", roles: ["caseworker"], password: PASSWORD, passwordChangeRequired: false }, sys);
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const browser = await webkit.launch();

async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__cspViolations.push({ at: new Date().toISOString(), url: location.href, blockedURI: e.blockedURI, violatedDirective: e.violatedDirective, effectiveDirective: e.effectiveDirective, sourceFile: e.sourceFile, lineNumber: e.lineNumber, columnNumber: e.columnNumber });
    });
  });
  const consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  return { context, page, consoleErrors };
}

async function signIn(page) {
  await page.goto(url);
  await page.getByLabel("Email").fill("casey@demo.invalid");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Matters" }).waitFor();
}

async function dump(page, label) {
  const v = await page.evaluate(() => window.__cspViolations ?? []);
  console.log(`${label}: violations=${v.length} ${JSON.stringify(v)}`);
  await page.evaluate(() => { window.__cspViolations = []; });
  return v;
}

try {
  // Experiment A: screenshots only.
  {
    const { context, page, consoleErrors } = await newPage();
    await signIn(page);
    await page.waitForTimeout(800);
    await dump(page, "A-after-signin (expect 0)");
    for (let i = 1; i <= 3; i++) {
      await page.screenshot({ path: join(root, "evidence", "v20", `shot-test-A${i}.png`) });
      await page.waitForTimeout(500);
      await dump(page, `A-after-screenshot-${i} (expect 1 new elem violation)`);
    }
    console.log(`A console errors: ${consoleErrors.length} ${JSON.stringify(consoleErrors)}`);
    await context.close();
  }

  // Experiment B: navigation / reload / clicks, zero screenshots.
  {
    const { context, page, consoleErrors } = await newPage();
    await signIn(page);
    await page.waitForTimeout(800);
    await dump(page, "B-after-signin (expect 0)");
    await page.getByRole("button", { name: "Open a matter" }).first().click();
    await page.getByLabel("Title").fill("SYNTHETIC: probe");
    await page.getByLabel("Client name").fill("Jordan Example");
    await page.getByLabel("What happened").fill("No heat for three weeks.");
    await page.getByLabel("Mark as synthetic demonstration data").check();
    await page.getByRole("button", { name: "Open matter" }).click();
    await page.locator(".doc-title").waitFor();
    await page.waitForTimeout(800);
    await dump(page, "B-after-open-matter (expect 0 elem)");
    await page.reload();
    await page.waitForTimeout(800);
    await dump(page, "B-after-reload-1 (expect 0 elem)");
    await page.reload();
    await page.waitForTimeout(800);
    await dump(page, "B-after-reload-2 (expect 0 elem)");
    await page.goto(`${url}/#/verify`);
    await page.waitForTimeout(800);
    await dump(page, "B-after-goto-verify (expect 0 elem)");
    console.log(`B console errors: ${consoleErrors.length} ${JSON.stringify(consoleErrors)}`);
    await context.close();
  }
} finally {
  await browser.close();
  await app.close();
}
console.log("SCREENSHOT TEST DONE");
process.exit(0);
