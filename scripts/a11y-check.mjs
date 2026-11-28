// Accessibility check (v19 WS5, V18-UI-005): axe-core (WCAG 2.2 AA tags)
// via Playwright against the real app, plus a keyboard walkthrough and a
// 360px mobile pass with screenshots. This is an AUTOMATED check only — it
// does not replace a human screen-reader audit (see KNOWN_LIMITATIONS).
// Usage: node scripts/a11y-check.mjs
// Requires `npm run build` first (imports dist/) and playwright-core +
// axe-core in /tmp/ws5-tools (browsers cached in ~/.cache/ms-playwright).

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startTestEnv, PASSWORD } from "../dist/tests/helpers/harness.js";

const toolsRequire = createRequire("/tmp/ws5-tools/package.json");
const { chromium } = toolsRequire("playwright-core");
const axeSource = readFileSync("/tmp/ws5-tools/node_modules/axe-core/axe.min.js", "utf8");
const evidenceDir = join(dirname(fileURLToPath(import.meta.url)), "..", "evidence", "v19");

async function runAxe(page, label) {
  await page.evaluate(axeSource);
  const results = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag22aa"] } }));
  const violations = results.violations;
  console.log(`[axe] ${label}: ${violations.length} violation(s)`);
  for (const v of violations) {
    console.log(`  - [${v.impact ?? "n/a"}] ${v.id}: ${v.help} (${v.nodes.length} node(s))`);
    for (const n of v.nodes.slice(0, 3)) console.log(`      ${n.target.join(" ")} — ${n.failureSummary?.split("\n")[0] ?? ""}`);
  }
  return violations;
}

async function main() {
  const env = await startTestEnv();
  // Use the browser binary already cached in this VM (chromium-1243) rather
  // than the revision playwright-core 1.49.1 expects (1148).
  const browser = await chromium.launch({ executablePath: "/home/hatch/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome", args: ["--no-sandbox"] });
  let failures = 0;
  try {
    // --- desktop login page -------------------------------------------------
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await page.waitForSelector("input[type=email]", { timeout: 10000 });
    failures += (await runAxe(page, "login (1280px)")).length;

    // --- keyboard walkthrough on the login form ----------------------------
    const tabOrder = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      const el = await page.evaluate(() => {
        const a = document.activeElement;
        if (!a) return "none";
        const style = getComputedStyle(a);
        return `${a.tagName.toLowerCase()}${a.id ? `#${a.id}` : ""} outline=${style.outlineStyle} ${style.outlineWidth}`;
      });
      tabOrder.push(el);
    }
    console.log(`[keyboard] tab order on login: ${tabOrder.join(" | ")}`);
    const reachesSubmit = tabOrder.some((t) => t.startsWith("button"));
    const focusVisible = tabOrder.some((t) => !t.includes("outline=none"));
    console.log(`[keyboard] reaches a button: ${reachesSubmit}; visible focus outline on some stop: ${focusVisible}`);
    if (!reachesSubmit || !focusVisible) failures += 1;

    // --- sign in through the real form, then the matters list --------------
    await page.fill("input[type=email]", "caseworker@test.invalid");
    await page.fill("input[type=password]", PASSWORD);
    await page.click("button[type=submit]");
    await page.waitForSelector("h1", { timeout: 10000 });
    console.log(`[login] signed in as caseworker; landed on: ${await page.textContent("h1")}`);
    failures += (await runAxe(page, "matters list (1280px)")).length;

    // --- 360px mobile pass ---------------------------------------------------
    const mobile = await browser.newPage({ viewport: { width: 360, height: 800 } });
    await mobile.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await mobile.waitForSelector("input[type=email]", { timeout: 10000 });
    const overflowLogin = await mobile.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
    console.log(`[360px] login horizontal overflow: ${overflowLogin}px`);
    await mobile.screenshot({ path: join(evidenceDir, "a11y-360-login.png") });
    await mobile.fill("input[type=email]", "caseworker@test.invalid");
    await mobile.fill("input[type=password]", PASSWORD);
    await mobile.click("button[type=submit]");
    await mobile.waitForSelector("h1", { timeout: 10000 });
    const overflowMatters = await mobile.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
    console.log(`[360px] matters horizontal overflow: ${overflowMatters}px`);
    await mobile.screenshot({ path: join(evidenceDir, "a11y-360-matters.png") });
    failures += (await runAxe(mobile, "matters list (360px)")).length;
    if (overflowLogin > 0 || overflowMatters > 0) failures += 1;

    // --- admin page (password-reset + pending approvals UI) -----------------
    const admin = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await admin.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await admin.waitForSelector("input[type=email]", { timeout: 10000 });
    await admin.fill("input[type=email]", "admin@test.invalid");
    await admin.fill("input[type=password]", PASSWORD);
    await admin.click("button[type=submit]");
    await admin.waitForSelector("h1", { timeout: 10000 });
    await admin.click("text=Administration");
    await admin.waitForSelector("text=People and roles", { timeout: 10000 });
    failures += (await runAxe(admin, "admin users tab (1280px)")).length;

    console.log(failures === 0 ? "[a11y] PASS: no axe violations, keyboard + 360px checks clean" : `[a11y] FAIL: ${failures} issue(s) — see above`);
    writeFileSync(join(evidenceDir, "interface-ws5-a11y.log"), `a11y-check run: ${failures === 0 ? "PASS" : `FAIL (${failures} issues)`}\n`);
    process.exitCode = failures === 0 ? 0 : 1;
  } finally {
    await browser.close();
    await env.close();
  }
}

main().catch((e) => {
  console.error(`[a11y] FAILED to run: ${e.message}`);
  process.exit(1);
});
