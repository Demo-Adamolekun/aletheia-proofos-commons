// PROBE: does visiting #/security record Security.tsx branches, and does
// navigating away afterwards lose them? Two pages: one stays on #/security,
// one visits #/security then navigates to #/matters before coverage stops.
import { mkdtempSync } from "node:fs";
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
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-probe-"));
const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Probe (synthetic)" },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const sys = { kind: "system", userId: null };
await createUserAsync(app.context, { email: "casey@demo.invalid", displayName: "Casey Caseworker", roles: ["caseworker"], password: PASSWORD }, sys);
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const browser = await chromium.launch();
const coveragePages = [];
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  coveragePages.push(page);
  return page;
}
async function session(email) {
  const page = await newPage();
  await page.goto(url);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Matters" }).waitFor();
  return page;
}

let exitCode = 0;
try {
  // Page A: visit #/security and STAY there (step-up confirm).
  const a = await session("casey@demo.invalid");
  await a.goto(`${url}/#/security`);
  await a.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await a.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await a.getByRole("button", { name: "Confirm" }).click();
  await a.getByText(/Confirmed until/).waitFor();
  console.log("  probe A: security page visited, step-up confirmed, staying put");

  // Page B: visit #/security, then navigate away to #/matters.
  const b = await session("casey@demo.invalid");
  await b.goto(`${url}/#/security`);
  await b.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await b.goto(`${url}/#/matters`);
  await b.getByRole("heading", { name: "Matters" }).waitFor();
  console.log("  probe B: security page visited, then navigated to matters");
} catch (err) {
  console.error("probe failed:", err);
  exitCode = 1;
} finally {
  const all = [];
  for (const pg of coveragePages) {
    const cov = await pg.coverage.stopJSCoverage();
    all.push(...cov);
  }
  const { writeFileSync } = await import("node:fs");
  writeFileSync("/tmp/probe-sec.json", JSON.stringify(all));
  console.log(`wrote /tmp/probe-sec.json entries=${all.length}`);
  await browser.close();
  await app.close();
}
process.exit(exitCode);
