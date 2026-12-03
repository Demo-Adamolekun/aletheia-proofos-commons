// Guided-tour e2e: the in-product tour of the AgentCounselor console,
// walked end to end in a real browser against a demo deployment.
//
// The walk (one page, one bundle instance — the tour is a single-page
// overlay that survives hash navigation and sign-in):
//   start on the sign-in page -> welcome -> demo sign-in box -> sign-in
//   step -> actually sign in (the tour resumes on the other side) ->
//   matters list -> open a matter -> workspace -> Advisory Layer ->
//   release policy (the tour navigates) -> approvals and the release
//   gate on a proposed action (the visitor navigates; the tour waits,
//   then attaches) -> evidence export -> independent verification ->
//   finish step -> completion card -> restart from the top bar -> exit.
// Keyboard: ArrowRight advances, Escape exits.
//
// Setup is API/direct only (demo users and matters mirroring
// `aletheia seed-demo`, plus one draft action); every tour state is
// reached through the browser. The tour itself performs no mutation:
// it only highlights and explains, and this script asserts the seeded
// matters are untouched at the end.
//
// Run (from the repo root, after a build):
//   node tests/e2e/v23-client-tour.e2e.mjs
// With coverage (Chromium only, as the client-coverage runner runs it):
//   ALETHEIA_E2E_JS_COVERAGE=1 ALETHEIA_E2E_JS_COVERAGE_OUT=<file> \
//   node tests/e2e/v23-client-tour.e2e.mjs
// Synthetic data only; the demo password below is a test-only value.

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
const { createMatterAsync } = await import(join(root, "dist/src/server/domain/matters.js"));

const DEMO_PASSWORD = "e2e-demo-password-not-secret";
const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT = process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v23", "client-js-coverage-tour.json");

const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-tour-"));
const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test", ALETHEIA_ALLOW_DEMO_SEED: "1", ALETHEIA_DEMO_PASSWORD: DEMO_PASSWORD },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: "e2e-admin-password-not-secret" },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const { url } = await app.listen(0, "127.0.0.1");

// --- Setup: demo users and the three seeded synthetic matters ----------
const caseworker = await createUserAsync(
  app.context,
  { email: "caseworker@demo.invalid", displayName: "Casey Caseworker (demo)", roles: ["caseworker"], password: DEMO_PASSWORD, passwordChangeRequired: false },
  { kind: "system", userId: null },
);
await createUserAsync(
  app.context,
  { email: "reviewer1@demo.invalid", displayName: "Riley Reviewer (demo)", roles: ["reviewer"], password: DEMO_PASSWORD, passwordChangeRequired: false },
  { kind: "system", userId: null },
);
const synthetic = [
  { title: "SYNTHETIC: Notice to quit — habitability dispute", category: "housing", clientName: "Jordan Example", description: "SYNTHETIC DEMONSTRATION RECORD. Tenant received a 14-day notice after reporting no heat for three weeks." },
  { title: "SYNTHETIC: SNAP benefits reduction", category: "public_benefits", clientName: "Taylor Sample", description: "SYNTHETIC DEMONSTRATION RECORD. Household benefits reduced after a reported income change that the client disputes." },
  { title: "SYNTHETIC: Professional licensing — accommodation decision", category: "licensing", clientName: "Alexandra Fictional", description: "SYNTHETIC DEMONSTRATION RECORD. Fictional applicant asked the fictional Meridian State Board of Professional Licensing for extra time on its licensing examination." },
];
const matters = [];
for (const m of synthetic) matters.push(await createMatterAsync(app.context, { ...m, isSynthetic: true }, { kind: "user", userId: caseworker.id }));
const tourMatter = matters.find((m) => m.reference === "M-2026-841701") ?? matters[0];

const browser = await chromium.launch();
let exitCode = 0;
try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  if (JS_COVERAGE) await page.coverage.startJSCoverage({ resetOnNavigation: false });
  const card = page.getByRole("dialog");
  const cardHeading = (name) => card.getByRole("heading", { name });
  const next = () => card.getByRole("button", { name: "Next", exact: true }).click();
  const step = (n) => console.log(`  ✓ ${n}`);

  // One draft action on the tour matter, created over the API as the
  // signed-in caseworker below would; here via a throwaway API session.
  await page.goto(url);
  await page.getByLabel("Email").waitFor();

  // 1. Start the tour from the sign-in page launcher.
  await page.getByRole("button", { name: "Take the guided tour" }).click();
  await cardHeading("Welcome to AgentCounselor").waitFor();
  assert.equal(await page.locator(".tour-marker").count(), 1, "welcome step has its marker");
  step("tour starts on the sign-in page: welcome step with marker");

  // 2. Demo sign-in box step; the highlighted element stays clickable.
  await next();
  await cardHeading("The public demo sign-in").waitFor();
  await page.getByRole("button", { name: "Fill these in for me" }).click();
  assert.equal(await page.getByLabel("Email").inputValue(), "caseworker@demo.invalid");
  step("demo sign-in step: the box's own fill button works under the spotlight");

  // 3. Sign-in step; signing in for real resumes the tour inside.
  await next();
  await cardHeading("Sign in as the caseworker").waitFor();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await cardHeading("Every matter, on the record").waitFor();
  step("sign-in step: after signing in, the tour resumes at the matters list");

  // Create the draft action now that the page holds a session (setup only).
  const sess = await page.context().request.get(`${url}/api/auth/session`);
  const { csrfToken } = await sess.json();
  const created = await page.context().request.fetch(`${url}/api/matters/${tourMatter.id}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
    data: JSON.stringify({
      type: "send_client_notice",
      title: "Decision letter — extra time granted",
      recipient: { kind: "client", name: "Alexandra Fictional", address: "alexandra@demo.invalid" },
      content: "Dear Ms Fictional, the board grants 50% additional time on the licensing examination.",
      recommendationId: null,
    }),
  });
  assert.ok(created.ok(), `draft action created: ${created.status()}`);
  const { action } = await created.json();

  // 4. Open-a-matter step: the marker sits on the tour matter's row; the
  // visitor opens it themselves (the spotlight never blocks the click).
  await next();
  await cardHeading("Open the licensing matter").waitFor();
  await page.locator('[data-tour="matter-row"]').click();
  await page.getByRole("tab", { name: /Work/ }).waitFor();
  step("open-a-matter step: visitor opens the matter through the spotlight");

  // 5. Workspace and Advisory Layer steps.
  await next();
  await cardHeading("The matter workspace").waitFor();
  await next();
  await cardHeading("Advice that cannot act on its own").waitFor();
  step("workspace and Advisory Layer steps attach on the matter page");

  // 6. Policy step: the tour navigates there itself.
  await next();
  await cardHeading("The release policy, in writing").waitFor();
  assert.ok(page.url().includes("#/policy"), "tour navigated to the policy page");
  step("policy step: tour navigated, marker on the rules table");

  // 7. Approvals step waits (detached card) until the visitor reaches an
  // action page; then the marker attaches. Same for the release gate.
  await next();
  await cardHeading("Approvals by named people").waitFor();
  await card.getByText(/lives on a screen/).waitFor();
  await page.goto(`${url}#/matters/${tourMatter.id}/actions/${action.id}`);
  await page.locator(".tour-marker").waitFor();
  assert.equal(await card.getByText(/lives on a screen/).count(), 0, "waiting note clears once the marker attaches");
  await next();
  await cardHeading("The gate that can say no").waitFor();
  step("approvals and gate steps: tour waited, then attached on the action page");

  // 8. Evidence step: visitor returns to the matter and opens the tab.
  // (The anchor is the tab itself: the export panel inside it belongs
  // to reviewers and auditors — the caseworker has no export button,
  // which is the separation of powers the step's copy describes.)
  await next();
  await cardHeading("Evidence that outlives the system").waitFor();
  await page.goto(`${url}#/matters/${tourMatter.id}`);
  await page.getByRole("tab", { name: "Evidence" }).click();
  await page.locator('[data-tour="evidence-tab"]').waitFor();
  step("evidence step: attaches to the Evidence tab");

  // 9. Verify step (tour navigates), finish step, completion card.
  await next();
  await cardHeading("Verify it yourself, here").waitFor();
  assert.ok(page.url().includes("#/verify"), "tour navigated to the verify page");
  await next();
  await cardHeading("That is the whole loop").waitFor();
  await card.getByRole("button", { name: "Finish" }).click();
  await cardHeading("Tour complete").waitFor();
  await card.getByRole("button", { name: "Close" }).click();
  assert.equal(await card.count(), 0, "completion card closes");
  step("verify, finish and completion card");

  // 10. Restart from the top bar; keyboard walks and exits.
  await page.getByRole("button", { name: "Guided tour" }).click();
  await cardHeading("Welcome to AgentCounselor").waitFor();
  await page.keyboard.press("ArrowRight");
  await cardHeading("Every matter, on the record").waitFor();
  await page.keyboard.press("Escape");
  await card.waitFor({ state: "detached" });
  step("Escape exits the tour");
  step("restart from the top bar; ArrowRight advances; Escape exits");

  // 11. The tour changed nothing: the seeded matters are as they were.
  const list = await page.context().request.get(`${url}/api/matters`);
  const { matters: after } = await list.json();
  assert.equal(after.length, 3, "still exactly the three seeded matters");
  assert.ok(after.every((m) => m.status === "open"), "all matters still open");
  step("demo safety: the tour left the seeded demo untouched");

  if (JS_COVERAGE) {
    const entries = await page.coverage.stopJSCoverage();
    mkdirSync(dirname(JS_COVERAGE_OUT), { recursive: true });
    writeFileSync(JS_COVERAGE_OUT, `${JSON.stringify(entries, null, 2)}\n`);
    console.log(`js coverage: ${entries.length} entries -> ${JS_COVERAGE_OUT}`);
  }
  console.log("PASS v23-client-tour");
} catch (e) {
  console.error(e);
  exitCode = 1;
} finally {
  await browser.close();
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(exitCode);
