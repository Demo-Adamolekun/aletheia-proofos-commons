// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Automated accessibility check (v23 Phase 8, F15, ADR 048): axe-core
// (WCAG 2.2 AA tags) via Playwright against the real app, run as a CI
// job. This supersedes the one-off agent runs behind
// evidence/v22/automated-checks-2026-11-29.md and the /tmp-tools-based
// scripts/a11y-check.mjs / a11y-check-v20.mjs / a11y-check-v21.mjs:
// axe-core and Playwright now come from the committed lockfile
// (devDependencies), so the check is reproducible from a clean checkout.
//
// This is an AUTOMATED check only — it does not replace the human
// screen-reader audit (docs/ACCESSIBILITY_AUDIT_CHECKLIST.md; human gate,
// NOT RUN).
//
// Usage: npm run build && npx playwright install chromium && npm run test:a11y
// Exit code 0 only when every scanned page has 0 axe violations.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startTestEnv, PASSWORD } from "../dist/tests/helpers/harness.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "package.json"));
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

async function runAxe(page, label) {
  await page.evaluate(axeSource);
  const results = await page.evaluate(() =>
    window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag22aa"] } }),
  );
  const violations = results.violations;
  console.log(`[axe] ${label}: ${violations.length} violation(s)`);
  for (const v of violations) {
    console.log(`  - [${v.impact ?? "n/a"}] ${v.id}: ${v.help} (${v.nodes.length} node(s))`);
  }
  return violations.length;
}

const env = await startTestEnv();
let failures = 0;
let browser;
try {
  browser = await chromium.launch();
  for (const width of [1280, 360]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await page.waitForSelector("input[type=email]", { timeout: 15000 });
    failures += await runAxe(page, `sign-in @${width}px`);
    await page.fill("input[type=email]", "caseworker@test.invalid");
    await page.fill("input[type=password]", PASSWORD);
    await page.click("button[type=submit]");
    await page.waitForSelector("h1", { timeout: 15000 });
    failures += await runAxe(page, `matters home @${width}px`);
    await page.goto(`${env.url}/#/demo`, { waitUntil: "networkidle" });
    failures += await runAxe(page, `demo page @${width}px`);
    await page.close();
  }
} finally {
  await browser?.close().catch(() => undefined);
  await env.close();
}
console.log(failures === 0 ? "[a11y] PASS: 0 axe violations on every scanned page" : `[a11y] FAIL: ${failures} violation(s)`);
process.exit(failures === 0 ? 0 : 1);
