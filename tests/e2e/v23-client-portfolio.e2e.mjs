// Package 2 client coverage: the Portfolio operations board (A7) and the
// per-matter proof-readiness checklist (A10).
//
// Drives the built web client: signs in as a caseworker, seeds one matter
// with a draft action through the API (setup only), then reaches every new
// UI state through the browser — the Portfolio page with its queues and
// matter table, and the matter's Readiness tab with satisfied/blocking
// checklist items and their "who must act" lines.
//
// Run (from the repo root, after `npm run build` with the non-minified
// coverage bundle swapped into dist/web/assets/app.js):
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=coverage-client/portfolio.json \
//   node tests/e2e/v23-client-portfolio.e2e.mjs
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
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v23-portfolio-"));

const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Portfolio Coverage (synthetic)" },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const sys = { kind: "system", userId: null };
await createUserAsync(app.context, { email: "casey@demo.invalid", displayName: "Casey Caseworker", roles: ["caseworker"], password: PASSWORD }, sys);
await createUserAsync(app.context, { email: "riley@demo.invalid", displayName: "Riley Reviewer", roles: ["reviewer"], password: PASSWORD }, sys);
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v23", "client-js-coverage-portfolio.json");
if (!JS_COVERAGE) throw new Error("this script only exists to collect JS coverage: set ALETHEIA_E2E_JS_COVERAGE=1");

const browser = await chromium.launch();
const consoleErrors = [];
const coveragePages = [];
async function newPage() {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  coveragePages.push(page);
  page.on("console", (m) => m.type() === "error" && !/status of (400|401|403|404|503)/.test(m.text()) && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(e.message));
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
const step = (n) => console.log(`  ✓ ${n}`);

let exitCode = 0;
try {
  const cw = await session("casey@demo.invalid");

  // Setup via API: one matter with one draft client notice.
  const matter = await api(cw, "POST", "/api/matters", {
    title: "SYNTHETIC portfolio coverage matter",
    category: "housing",
    clientName: "Jordan Example",
    description: "Synthetic coverage data.",
    isSynthetic: true,
  });
  const matterId = matter.matter.id;
  await api(cw, "POST", `/api/matters/${matterId}/actions`, {
    type: "send_client_notice",
    title: "Advice letter",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content: "Synthetic advice letter. Call the office on 555-201-3344.",
    recommendationId: null,
  });
  step("seeded one matter with a draft action");

  // Portfolio board: nav link, totals, the awaiting-submission queue, and
  // the per-matter row with its blocking-item count.
  await cw.getByRole("link", { name: "Portfolio" }).click();
  await cw.getByRole("heading", { name: "Portfolio", exact: true }).waitFor();
  await cw.getByRole("heading", { name: /Waiting to be submitted/ }).waitFor();
  await cw.getByRole("heading", { name: /Records complete/ }).waitFor();
  assert.ok((await cw.locator("body").innerText()).includes("1 open matters"), "totals line counts the open matter");
  step("portfolio board renders queues and totals");

  // Follow the queue link into the matter, then open the Readiness tab.
  await cw.getByRole("link", { name: "Advice letter" }).first().click();
  await cw.getByRole("heading", { name: /Advice letter/ }).waitFor();
  await cw.goBack();
  await cw.getByRole("link", { name: matter.matter.reference }).first().click();
  await cw.getByRole("tab", { name: "Readiness" }).click();
  await cw.getByText(/What the release gate will check/).waitFor();
  const checklist = await cw.locator("ol.gate").first().innerText();
  assert.ok(checklist.includes("Matter open"), `matter-level items render: ${checklist}`);
  const actionList = await cw.locator("ol.gate").nth(1).innerText();
  assert.ok(actionList.includes("Blocking"), `draft action shows blocking items: ${actionList}`);
  assert.ok(actionList.includes("Who must act"), `blocking items name who must act: ${actionList}`);
  assert.ok(actionList.includes("Approvals"), `approvals item renders: ${actionList}`);
  step("readiness tab renders satisfied/blocking items with actors");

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
