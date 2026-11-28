// Accessibility check (v20 Workstream E, V18-UI-001): axe-core (WCAG 2.2 AA
// tags) via Playwright against the real app, on EVERY page at 1280px and
// 360px, plus a keyboard-only walkthrough and a 360px overflow check.
//
// This is an AUTOMATED check only — it does not replace a human
// screen-reader audit (see docs/ACCESSIBILITY_AUDIT_CHECKLIST.md; the audit
// itself is NOT RUN).
//
// Usage: npm run build && node scripts/a11y-check-v20.mjs
// Requires playwright-core 1.49.1 + axe-core 4.10.3 in /tmp/v20-tools and the
// cached browsers in ~/.cache/ms-playwright (chromium-1243).
// Exit code 0 only when every page has 0 axe violations, 0px overflow at
// 360px, and the keyboard walkthrough reaches every control with visible focus.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startTestEnv, preparedNotice, PASSWORD } from "../dist/tests/helpers/harness.js";

const home = process.env.HOME ?? "/home/hatch";
const toolsRequire = createRequire("/tmp/v20-tools/package.json");
const { chromium } = toolsRequire("playwright-core");
const axeSource = readFileSync("/tmp/v20-tools/node_modules/axe-core/axe.min.js", "utf8");
const evidenceDir = join(dirname(fileURLToPath(import.meta.url)), "..", "evidence", "v20");
mkdirSync(evidenceDir, { recursive: true });
const CHROMIUM = `${home}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;

const logLines = [];
function log(s) {
  console.log(s);
  logLines.push(s);
}

async function runAxe(page, label) {
  await page.evaluate(axeSource);
  const results = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag22aa"] } }));
  const violations = results.violations;
  log(`[axe] ${label}: ${violations.length} violation(s)`);
  for (const v of violations) {
    log(`  - [${v.impact ?? "n/a"}] ${v.id}: ${v.help} (${v.nodes.length} node(s))`);
    for (const n of v.nodes.slice(0, 3)) log(`      ${n.target.join(" ")} — ${n.failureSummary?.split("\n")[0] ?? ""}`);
  }
  return violations;
}

async function overflow(page) {
  return page.evaluate(() => document.scrollingElement.scrollWidth - document.documentElement.clientWidth);
}

async function signIn(page, url, email) {
  await page.goto(`${url}/`, { waitUntil: "networkidle" });
  await page.waitForSelector("input[type=email]", { timeout: 10000 });
  await page.fill("input[type=email]", email);
  await page.fill("input[type=password]", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForSelector("h1", { timeout: 10000 });
}

async function main() {
  const env = await startTestEnv();
  const { matterId, actionId } = await preparedNotice(env);
  const browser = await chromium.launch({ executablePath: CHROMIUM, args: ["--no-sandbox"] });
  let failures = 0;
  const pages = [];
  try {
    // --- keyboard walkthrough on the login form (1280px) -------------------
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await page.waitForSelector("input[type=email]", { timeout: 10000 });
    const tabOrder = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const el = await page.evaluate(() => {
        const a = document.activeElement;
        if (!a) return "none";
        const style = getComputedStyle(a);
        const label = a.getAttribute("aria-label") || a.textContent?.trim().slice(0, 30) || "";
        return `${a.tagName.toLowerCase()}${a.id ? `#${a.id}` : ""}[${label}] outline=${style.outlineStyle} ${style.outlineWidth}`;
      });
      tabOrder.push(el);
      if (el.startsWith("button") && /sign in/i.test(el)) break;
    }
    log(`[keyboard] login tab order: ${tabOrder.join(" | ")}`);
    const reachesSubmit = tabOrder.some((t) => /sign in/i.test(t));
    const focusVisible = tabOrder.every((t) => !t.includes("outline=none"));
    log(`[keyboard] reaches Sign in: ${reachesSubmit}; every stop has a visible outline: ${focusVisible}`);
    if (!reachesSubmit || !focusVisible) failures += 1;
    failures += (await runAxe(page, "login (1280px)")).length;
    await page.screenshot({ path: join(evidenceDir, "interface-a11y-1280-login.png") });
    pages.push("login");

    // --- caseworker: matters, matter detail (all tabs), action -------------
    await signIn(page, env.url, "caseworker@test.invalid");
    failures += (await runAxe(page, "matters list (1280px)")).length;
    await page.screenshot({ path: join(evidenceDir, "interface-a11y-1280-matters.png") });
    pages.push("matters");

    await page.goto(`${env.url}/#/matters/${matterId}`, { waitUntil: "networkidle" });
    await page.waitForSelector(".doc-title", { timeout: 10000 });
    failures += (await runAxe(page, "matter work tab (1280px)")).length;
    for (const [tab, label] of [["Client consent", "matter consent tab"], ["Evidence", "matter evidence tab"], ["Timeline", "matter timeline tab"], ["Access", "matter access tab"]]) {
      await page.getByRole("tab", { name: tab }).click();
      await page.waitForTimeout(300);
      failures += (await runAxe(page, `${label} (1280px)`)).length;
    }
    await page.screenshot({ path: join(evidenceDir, "interface-a11y-1280-matter.png") });
    pages.push("matter");

    await page.goto(`${env.url}/#/matters/${matterId}/actions/${actionId}`, { waitUntil: "networkidle" });
    await page.waitForSelector(".doc-title", { timeout: 10000 });
    failures += (await runAxe(page, "action (1280px)")).length;
    await page.screenshot({ path: join(evidenceDir, "interface-a11y-1280-action.png") });
    pages.push("action");

    for (const [hash, label, waitFor] of [
      ["/#/policy", "policy", "h1"],
      ["/#/verify", "verify", "h1"],
      ["/#/security", "security", "h1"],
      ["/#/account", "account (change password)", "h1"],
    ]) {
      await page.goto(`${env.url}${hash}`, { waitUntil: "networkidle" });
      await page.waitForSelector(waitFor, { timeout: 10000 });
      failures += (await runAxe(page, `${label} (1280px)`)).length;
      await page.screenshot({ path: join(evidenceDir, `interface-a11y-1280-${label.split(" ")[0]}.png`) });
      pages.push(label);
    }

    // --- admin: admin page (every tab) + audit page (every tab) ------------
    const admin = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await signIn(admin, env.url, "admin@test.invalid");
    await admin.goto(`${env.url}/#/admin`, { waitUntil: "networkidle" });
    await admin.waitForSelector("text=People and roles", { timeout: 10000 });
    failures += (await runAxe(admin, "admin users tab (1280px)")).length;
    for (const [tab, label] of [["Pending approvals", "admin pending tab"], ["Retention and holds", "admin retention tab"], ["Release policy", "admin policies tab"], ["Signing keys", "admin keys tab"]]) {
      await admin.getByRole("tab", { name: tab }).click();
      await admin.waitForTimeout(300);
      failures += (await runAxe(admin, `${label} (1280px)`)).length;
    }
    await admin.screenshot({ path: join(evidenceDir, "interface-a11y-1280-admin.png") });
    pages.push("admin");

    await admin.goto(`${env.url}/#/audit`, { waitUntil: "networkidle" });
    await admin.waitForSelector("text=Hash chains", { timeout: 10000 });
    failures += (await runAxe(admin, "audit chains tab (1280px)")).length;
    for (const [tab, label] of [["System events", "audit system tab"], ["Security log", "audit security tab"], ["Metrics", "audit metrics tab"], ["Jobs and outbox", "audit jobs tab"]]) {
      await admin.getByRole("tab", { name: tab }).click();
      await admin.waitForTimeout(300);
      failures += (await runAxe(admin, `${label} (1280px)`)).length;
    }
    await admin.screenshot({ path: join(evidenceDir, "interface-a11y-1280-audit.png") });
    pages.push("audit");

    // --- password-reset request page (unauthenticated) ----------------------
    const reset = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await reset.goto(`${env.url}/#/reset-password`, { waitUntil: "networkidle" });
    await reset.waitForSelector("input[type=email]", { timeout: 10000 });
    failures += (await runAxe(reset, "password reset request (1280px)")).length;
    pages.push("password-reset");

    // --- 360px mobile pass: every page, overflow + axe + screenshot --------
    const mobile = await browser.newPage({ viewport: { width: 360, height: 800 } });
    await mobile.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await mobile.waitForSelector("input[type=email]", { timeout: 10000 });
    let ov = await overflow(mobile);
    log(`[360px] login horizontal overflow: ${ov}px`);
    if (ov > 0) failures += 1;
    failures += (await runAxe(mobile, "login (360px)")).length;
    await mobile.screenshot({ path: join(evidenceDir, "interface-a11y-360-login.png") });

    await signIn(mobile, env.url, "caseworker@test.invalid");
    for (const [hash, label, waitFor] of [
      ["/#/matters", "matters list", "h1"],
      [`/#/matters/${matterId}`, "matter work tab", ".doc-title"],
      [`/#/matters/${matterId}/actions/${actionId}`, "action", ".doc-title"],
      ["/#/policy", "policy", "h1"],
      ["/#/verify", "verify", "h1"],
      ["/#/security", "security", "h1"],
      ["/#/account", "account", "h1"],
    ]) {
      await mobile.goto(`${env.url}${hash}`, { waitUntil: "networkidle" });
      await mobile.waitForSelector(waitFor, { timeout: 10000 });
      ov = await overflow(mobile);
      log(`[360px] ${label} horizontal overflow: ${ov}px`);
      if (ov > 0) failures += 1;
      failures += (await runAxe(mobile, `${label} (360px)`)).length;
      await mobile.screenshot({ path: join(evidenceDir, `interface-a11y-360-${label.split(" ")[0]}.png`) });
    }
    // matter detail tabs at 360px (consent/evidence/timeline/access)
    await mobile.goto(`${env.url}/#/matters/${matterId}`, { waitUntil: "networkidle" });
    await mobile.waitForSelector(".doc-title", { timeout: 10000 });
    for (const tab of ["Client consent", "Evidence", "Timeline", "Access"]) {
      await mobile.getByRole("tab", { name: tab }).click();
      await mobile.waitForTimeout(300);
      ov = await overflow(mobile);
      if (ov > 0) {
        log(`[360px] matter ${tab} tab horizontal overflow: ${ov}px`);
        failures += 1;
      }
      failures += (await runAxe(mobile, `matter ${tab} tab (360px)`)).length;
    }

    const mobileAdmin = await browser.newPage({ viewport: { width: 360, height: 800 } });
    await signIn(mobileAdmin, env.url, "admin@test.invalid");
    for (const [hash, label, waitFor] of [
      ["/#/admin", "admin users tab", "text=People and roles"],
      ["/#/audit", "audit chains tab", "text=Hash chains"],
    ]) {
      await mobileAdmin.goto(`${env.url}${hash}`, { waitUntil: "networkidle" });
      await mobileAdmin.waitForSelector(waitFor, { timeout: 10000 });
      ov = await overflow(mobileAdmin);
      log(`[360px] ${label} horizontal overflow: ${ov}px`);
      if (ov > 0) failures += 1;
      failures += (await runAxe(mobileAdmin, `${label} (360px)`)).length;
      await mobileAdmin.screenshot({ path: join(evidenceDir, `interface-a11y-360-${label.split(" ")[0]}.png`) });
    }
    for (const tab of ["Pending approvals", "Retention and holds", "Release policy", "Signing keys"]) {
      await mobileAdmin.goto(`${env.url}/#/admin`, { waitUntil: "networkidle" });
      await mobileAdmin.waitForSelector("text=People and roles", { timeout: 10000 });
      await mobileAdmin.getByRole("tab", { name: tab }).click();
      await mobileAdmin.waitForTimeout(300);
      ov = await overflow(mobileAdmin);
      if (ov > 0) {
        log(`[360px] admin ${tab} tab horizontal overflow: ${ov}px`);
        failures += 1;
      }
      failures += (await runAxe(mobileAdmin, `admin ${tab} tab (360px)`)).length;
    }
    for (const tab of ["System events", "Security log", "Metrics", "Jobs and outbox"]) {
      await mobileAdmin.goto(`${env.url}/#/audit`, { waitUntil: "networkidle" });
      await mobileAdmin.waitForSelector("text=Hash chains", { timeout: 10000 });
      await mobileAdmin.getByRole("tab", { name: tab }).click();
      await mobileAdmin.waitForTimeout(300);
      ov = await overflow(mobileAdmin);
      if (ov > 0) {
        log(`[360px] audit ${tab} tab horizontal overflow: ${ov}px`);
        failures += 1;
      }
      failures += (await runAxe(mobileAdmin, `audit ${tab} tab (360px)`)).length;
    }
    const mobileReset = await browser.newPage({ viewport: { width: 360, height: 800 } });
    await mobileReset.goto(`${env.url}/#/reset-password`, { waitUntil: "networkidle" });
    await mobileReset.waitForSelector("input[type=email]", { timeout: 10000 });
    ov = await overflow(mobileReset);
    log(`[360px] password reset request horizontal overflow: ${ov}px`);
    if (ov > 0) failures += 1;
    failures += (await runAxe(mobileReset, "password reset request (360px)")).length;
    await mobileReset.screenshot({ path: join(evidenceDir, "interface-a11y-360-reset.png") });

    log(failures === 0 ? "[a11y] PASS: 0 axe violations on every page at 1280px and 360px; keyboard + overflow clean" : `[a11y] FAIL: ${failures} issue(s) — see above`);
    writeFileSync(join(evidenceDir, "interface-a11y.log"), logLines.join("\n") + "\n");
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
