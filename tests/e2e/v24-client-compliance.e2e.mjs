// Section 10 client coverage: the Compliance Workspace page
// (Aletheia Compliance Intelligence).
//
// Drives the built web client through the analyst's whole workflow on
// the page: the empty state, a rejected invalid-seed import, a real
// dataset import (development, then outcome), the scenario metrics and
// the failures queue before and after detection, the transaction
// records page, the sealed compliance report (generate + re-open), and
// the Spanish rendering of the page. A second session as an auditor
// covers the permission-shaped branches the caseworker cannot reach:
// no import form, no detection or report buttons, and the evaluation
// and measurement panels that only financial.evaluate unlocks.
//
// Run (from the repo root, after `npm run build` with the non-minified
// coverage bundle swapped into dist/web/assets/app.js):
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=coverage-client/compliance.json \
//   node tests/e2e/v24-client-compliance.e2e.mjs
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
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v24-compliance-"));

const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Compliance Coverage (synthetic)" },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const sys = { kind: "system", userId: null };
await createUserAsync(app.context, { email: "casey@demo.invalid", displayName: "Casey Caseworker", roles: ["caseworker"], password: PASSWORD }, sys);
await createUserAsync(app.context, { email: "audrey@demo.invalid", displayName: "Audrey Auditor", roles: ["auditor"], password: PASSWORD }, sys);
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v24", "client-js-coverage-compliance.json");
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
const step = (n) => console.log(`  ✓ ${n}`);
// The financial flows are server-heavy: a 10,000-record import takes
// ~97s against Postgres on a loaded 1.5-vCPU box (measured 2026-12-25;
// the SQLite benchmark import is ~12s), and detection re-scans the
// tenant graph. Waits on those results get a wide margin.
const LONG = { timeout: 300_000 };

let exitCode = 0;
try {
  const cw = await session("casey@demo.invalid");

  // Empty state: no datasets, the synthetic notice, and the import form
  // (the caseworker holds financial.import). No detail panels exist yet.
  await cw.getByRole("link", { name: "Compliance workspace" }).click();
  await cw.getByRole("heading", { name: "Compliance workspace — Aletheia Compliance Intelligence" }).waitFor();
  await cw.getByText("No dataset has been loaded yet.").waitFor();
  await cw.getByText(/Every record in this workspace is synthetic/).waitFor();
  assert.equal(await cw.getByRole("button", { name: "Run detection" }).count(), 0, "no detail actions before a dataset is opened");
  step("compliance workspace renders its empty state with the import form");

  // An invalid seed is rejected client-side: no import happens and the
  // empty state stays. (Import success is asserted by state, not by the
  // "Dataset imported." notice: openDataset reuses the same action hook
  // and clears the notice in the same tick, so it is never observable.)
  await cw.getByLabel("Seed").fill("abc");
  await cw.getByRole("button", { name: "Import dataset" }).click();
  await cw.waitForTimeout(1000);
  await cw.getByText("No dataset has been loaded yet.").waitFor();
  assert.equal(await cw.locator("table").count(), 0, "invalid seed produced no dataset");
  step("invalid seed is rejected without an import");

  // Import the development split (seed 1): the detail view opens with
  // scenario metrics and an empty failures queue (detection has not run).
  await cw.getByLabel("Seed").fill("1");
  await cw.getByRole("button", { name: "Import dataset" }).click();
  await cw.getByRole("heading", { name: "Scenario metrics" }).waitFor(LONG);
  await cw.getByText("No findings recorded for this dataset yet. Run detection to evaluate it.").waitFor();
  assert.ok((await cw.locator("body").innerText()).includes("Records evaluated"), "metrics table renders");
  // The caseworker holds graph.write and reports.generate but NOT
  // financial.evaluate: detection and report buttons show, evaluation
  // and the measurement panel do not.
  await cw.getByRole("button", { name: "Run detection" }).waitFor();
  await cw.getByRole("button", { name: "Generate compliance report" }).waitFor();
  assert.equal(await cw.getByRole("button", { name: "Run evaluation" }).count(), 0, "caseworker has no evaluation action");
  assert.equal(await cw.getByRole("heading", { name: /Measurement — before and after/ }).count(), 0, "caseworker has no measurement panel");
  step("development import opens metrics with an empty failures queue");

  // Transaction records: the first page renders amounts and the
  // governed Yes/No column. The section heading is always present once
  // a dataset is open, so wait on the table itself (identified by its
  // Initiator column) rather than the heading.
  await cw.getByRole("button", { name: "Load transactions" }).click();
  const txnTable = cw.locator("table").filter({ hasText: "Initiator" });
  await txnTable.waitFor(LONG);
  const txnText = await txnTable.innerText();
  assert.ok(txnText.includes("$"), `transaction amounts render: ${txnText.slice(0, 120)}`);
  assert.ok(txnText.includes("Yes"), "governed transactions are marked Yes");
  step("transaction records render amounts and governed flags");

  // Detection populates the failures queue by rule class. (Same
  // transient-notice mechanics as import: success is the queue filling.)
  await cw.getByRole("button", { name: "Run detection" }).click();
  await cw.getByText("evidence_completeness").waitFor(LONG);
  await cw.getByRole("heading", { name: "Failures queue — findings by class" }).waitFor(LONG);
  const failures = await cw.locator("body").innerText();
  assert.ok(failures.includes("evidence_completeness"), "failures queue lists the evidence-completeness class");
  assert.ok(failures.includes("approval_sequence"), "failures queue lists the approval-sequence class");
  step("detection populates the failures queue");

  // The sealed report: generate shows its hash; re-opening the sealed
  // report returns the same record.
  await cw.getByRole("button", { name: "Generate compliance report" }).click();
  await cw.getByText("Compliance report generated and sealed.").waitFor(LONG);
  await cw.getByText(/Report hash/).waitFor();
  await cw.getByRole("button", { name: "Re-open the sealed report" }).click();
  await cw.waitForTimeout(500);
  assert.ok((await cw.locator("body").innerText()).includes("Report hash"), "sealed report re-opens with its hash");
  step("compliance report generates, seals and re-opens");

  // A second import (outcome split) adds a row to the datasets table
  // and switches the detail view to it.
  await cw.getByLabel("Split").selectOption("outcome");
  await cw.getByRole("button", { name: "Import dataset" }).click();
  // The metrics heading is already on screen from the first dataset, so
  // wait for the datasets table itself to gain its second row.
  await cw.locator("table").first().locator("tbody tr").nth(1).waitFor(LONG);
  const datasetRows = await cw.locator("table").first().locator("tbody tr").count();
  assert.equal(datasetRows, 2, "both imported datasets are listed");
  step("outcome import lists two datasets");

  // The page renders in Spanish under the ES switcher, and back.
  await cw.getByRole("button", { name: "ES", exact: true }).click();
  await cw.getByRole("heading", { name: "Espacio de cumplimiento — Aletheia Compliance Intelligence" }).waitFor();
  await cw.getByRole("heading", { name: "Conjuntos de datos" }).waitFor();
  await cw.getByRole("button", { name: "EN", exact: true }).click();
  await cw.getByRole("heading", { name: "Compliance workspace — Aletheia Compliance Intelligence" }).waitFor();
  step("compliance workspace renders in Spanish and back");

  // Auditor session: financial.evaluate only. No import form, no
  // detection or report actions; evaluation and measurement unlock.
  const au = await session("audrey@demo.invalid");
  await au.getByRole("link", { name: "Compliance workspace" }).click();
  await au.getByRole("heading", { name: "Compliance workspace — Aletheia Compliance Intelligence" }).waitFor();
  assert.equal(await au.getByRole("button", { name: "Import dataset" }).count(), 0, "auditor has no import form");
  await au.getByRole("button", { name: "Open" }).first().click();
  await au.getByRole("heading", { name: "Scenario metrics" }).waitFor(LONG);
  assert.equal(await au.getByRole("button", { name: "Run detection" }).count(), 0, "auditor has no detection action");
  assert.equal(await au.getByRole("button", { name: "Generate compliance report" }).count(), 0, "auditor has no report action");
  await au.getByRole("button", { name: "Run evaluation" }).waitFor();
  step("auditor sees the datasets without import, detection or report actions");

  // Evaluation shows aggregate metrics only.
  await au.getByRole("button", { name: "Run evaluation" }).click();
  await au.getByRole("heading", { name: "Evaluation (aggregate metrics only)" }).waitFor(LONG);
  const evalText = await au.locator("body").innerText();
  assert.ok(evalText.includes("Precision"), "evaluation renders precision");
  assert.ok(evalText.includes("Recall"), "evaluation renders recall");
  step("evaluation renders aggregate metrics");

  // Measurement: the Measure button stays disabled until an outcome
  // dataset is chosen, then renders the before/after rates.
  await au.getByRole("heading", { name: /Measurement — before and after/ }).waitFor();
  const measureButton = au.getByRole("button", { name: "Measure" });
  assert.ok(await measureButton.isDisabled(), "Measure is disabled until an outcome dataset is chosen");
  await au.getByLabel("Outcome dataset").selectOption({ index: 1 });
  assert.ok(!(await measureButton.isDisabled()), "Measure enables once an outcome dataset is chosen");
  await measureButton.click();
  await au.getByText("Labelled violations before").waitFor(LONG);
  assert.ok((await au.locator("body").innerText()).includes("Recurrence groups before → after"), "measurement renders recurrence movement");
  step("measurement compares the outcome window against the baseline");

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
