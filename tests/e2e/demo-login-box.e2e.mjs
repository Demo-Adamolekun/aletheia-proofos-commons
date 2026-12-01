// Public-demo sign-in box on the login page (tests the built client against
// a real server, Chromium by default).
//
// Two deployments are booted:
//   A — demo deployment: ALETHEIA_ALLOW_DEMO_SEED=1 and
//       ALETHEIA_DEMO_PASSWORD set in the server environment. The login
//       page must show the "Public demo" box with the sign-in the endpoint
//       returns, the "Fill these in for me" button must populate both
//       fields, and signing in with the filled values must succeed.
//   B — ordinary deployment: neither variable set. The login page must
//       show no demo box at all (the negative case is security-critical:
//       the box and the password exist only on the opted-in demo).
//
// Run: npm run build && node tests/e2e/demo-login-box.e2e.mjs
//   ALETHEIA_E2E_BROWSER=chromium|firefox|webkit (default chromium)
// All data is synthetic; the demo password below is a test-only value,
// not the public demo's real shared password.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { openE2EServer } = await import("./e2e-server.mjs");
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { createUserAsync } = await import(join(root, "dist/src/server/auth/users.js"));

const ADMIN_PASSWORD = "e2e-admin-password-not-secret";
const DEMO_PASSWORD = "e2e-demo-password-not-secret";
const DEMO_EMAIL = "caseworker@demo.invalid";

const BROWSER_NAME = process.env.ALETHEIA_E2E_BROWSER ?? "chromium";
const BROWSERS = { chromium, firefox, webkit };
if (!BROWSERS[BROWSER_NAME]) throw new Error(`unknown ALETHEIA_E2E_BROWSER: ${BROWSER_NAME}`);

async function boot(extraEnv) {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-demo-box-"));
  const { app } = await openE2EServer({
    root,
    env: { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test", ...extraEnv },
    options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false },
    admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: ADMIN_PASSWORD },
    worker: false,
    logger: jsonLogger(process.stdout, true),
  });
  const { url } = await app.listen(0, "127.0.0.1");
  return { app, dir, url };
}

const browser = await BROWSERS[BROWSER_NAME].launch();
const boots = [];
try {
  // --- A: demo deployment shows the box, fill works, sign-in succeeds ----
  const a = await boot({ ALETHEIA_ALLOW_DEMO_SEED: "1", ALETHEIA_DEMO_PASSWORD: DEMO_PASSWORD });
  boots.push(a);
  await createUserAsync(
    a.app.context,
    { email: DEMO_EMAIL, displayName: "Casey Caseworker (demo)", roles: ["caseworker"], password: DEMO_PASSWORD, passwordChangeRequired: false },
    { kind: "system", userId: null },
  );
  const pageA = await browser.newPage();
  await pageA.goto(a.url);
  await pageA.getByText("Public demo", { exact: true }).waitFor();
  const boxText = await pageA.locator(".notice-demo").innerText();
  assert.ok(boxText.includes(DEMO_EMAIL), `box names the demo account: ${boxText}`);
  assert.ok(boxText.includes(DEMO_PASSWORD), "box shows the shared demo password from the environment");
  assert.ok(boxText.includes("Synthetic data only."), "box carries the synthetic-data wording");
  await pageA.getByRole("button", { name: "Fill these in for me" }).click();
  assert.equal(await pageA.getByLabel("Email").inputValue(), DEMO_EMAIL);
  assert.equal(await pageA.getByLabel("Password", { exact: true }).inputValue(), DEMO_PASSWORD);
  await pageA.getByRole("button", { name: "Sign in" }).click();
  await pageA.getByRole("heading", { name: "Matters" }).waitFor();
  console.log("A: demo box rendered, fill button populated both fields, filled sign-in succeeded");
  await pageA.close();

  // --- B: ordinary deployment shows nothing extra -------------------------
  const b = await boot({});
  boots.push(b);
  const pageB = await browser.newPage();
  await pageB.goto(b.url);
  await pageB.getByLabel("Email").waitFor();
  // Give the hint fetch a chance to land before asserting absence.
  await pageB.waitForTimeout(500);
  assert.equal(await pageB.getByText("Public demo", { exact: true }).count(), 0, "no demo box without the demo gates");
  assert.equal(await pageB.locator(".notice-demo").count(), 0);
  console.log("B: no demo box on an ordinary deployment");
  await pageB.close();

  console.log("PASS demo-login-box");
} finally {
  await browser.close();
  for (const b of boots) {
    await b.app.close();
    rmSync(b.dir, { recursive: true, force: true });
  }
}
