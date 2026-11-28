// Accessibility check (v21, V18-UI-001 / V20-UI-011): axe-core (WCAG 2.2 AA
// tags) via Playwright against the real app, on EVERY page at 1280px and
// 360px, plus a keyboard-only end-to-end walkthrough of every workflow and a
// 360px overflow check, plus a Spanish-language re-verification pass.
//
// This is an AUTOMATED check only — it does not replace a human
// screen-reader audit (see docs/ACCESSIBILITY_AUDIT_CHECKLIST.md; the audit
// itself is NOT RUN).
//
// Usage: npm run build && node scripts/a11y-check-v21.mjs
// Requires playwright-core 1.49.1 + axe-core 4.10.3 in /tmp/v21-tools and the
// cached browsers in ~/.cache/ms-playwright (chromium-1243).
// Exit code 0 only when every page has 0 axe violations, 0px overflow at
// 360px, the keyboard walkthrough reaches every workflow control with
// visible focus, and the Spanish pass finds no untranslated UI strings.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startTestEnv, preparedNotice, PASSWORD } from "../dist/tests/helpers/harness.js";

const home = process.env.HOME ?? "/home/hatch";
const toolsRequire = createRequire("/tmp/v21-tools/package.json");
const { chromium } = toolsRequire("playwright-core");
const axeSource = readFileSync("/tmp/v21-tools/node_modules/axe-core/axe.min.js", "utf8");
const evidenceDir = join(dirname(fileURLToPath(import.meta.url)), "..", "evidence", "v21");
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

// Describe the currently focused element for the keyboard walkthrough.
async function focusDesc(page) {
  return page.evaluate(() => {
    const a = document.activeElement;
    if (!a) return "none";
    const style = getComputedStyle(a);
    const label = a.getAttribute("aria-label") || a.textContent?.trim().slice(0, 40) || "";
    const href = a.getAttribute("href") || "";
    return `${a.tagName.toLowerCase()}${a.id ? `#${a.id}` : ""}${href ? `[href=${href}]` : ""}[${label}] role=${a.getAttribute("role") ?? "-"} outline=${style.outlineStyle} ${style.outlineWidth}`;
  });
}

// Press Tab until `match(desc)` is true (or maxTabs), recording every stop.
// Returns { found, stops, allVisible } — allVisible is false if any stop had
// outline=none (no visible focus indicator at that stop).
async function tabUntil(page, label, match, maxTabs = 60) {
  const stops = [];
  let allVisible = true;
  let wrapPending = false;
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    const desc = await focusDesc(page);
    stops.push(desc);
    if (desc.startsWith("body")) {
      // Tab-order wrap: Chromium reports activeElement=body for one Tab
      // press when wrapping from the last focusable element back to the
      // first (in headed Chrome this stop is the omnibox, not the page).
      // This is standard browser behaviour, not an app defect — but the
      // Tab AFTER the wrap must land on a real element with visible focus,
      // or focus really is lost and this search fails.
      log(`[keyboard] ${label}: tab-order wrap (body) at stop ${i + 1} — continuing`);
      wrapPending = true;
      continue;
    }
    if (desc.includes("outline=none")) {
      allVisible = false;
      log(`[keyboard] ${label}: stop with NO visible outline — ${desc}`);
    }
    if (wrapPending && desc.includes("outline=none")) allVisible = false;
    wrapPending = false;
    if (match(desc)) {
      log(`[keyboard] ${label}: reached in ${i + 1} Tab(s) — ${desc}`);
      return { found: true, stops, allVisible };
    }
  }
  if (wrapPending) {
    log(`[keyboard] ${label}: focus ended on body after wrap — focus lost`);
    allVisible = false;
  }
  log(`[keyboard] ${label}: NOT REACHED after ${maxTabs} Tabs (last: ${stops[stops.length - 1]})`);
  return { found: false, stops, allVisible };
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
      const el = await focusDesc(page);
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

    // --- keyboard-only end-to-end walkthrough (1280px, Tab/Enter only) -----
    // Fresh caseworker session; every navigation below uses Tab + Enter/Space
    // only — no mouse clicks, no direct goto/hash navigation.
    const kb = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await kb.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await kb.waitForSelector("input[type=email]", { timeout: 10000 });
    await kb.fill("input[type=email]", "caseworker@test.invalid");
    await kb.fill("input[type=password]", PASSWORD);
    // Tab from the password field to Sign in and activate it by keyboard.
    const toSubmit = await tabUntil(kb, "keyboard: login form -> Sign in button", (d) => d.startsWith("button") && /sign in/i.test(d), 12);
    if (!toSubmit.found || !toSubmit.allVisible) failures += 1;
    await kb.keyboard.press("Enter");
    await kb.waitForSelector("h1", { timeout: 10000 });
    log(`[keyboard] signed in by keyboard only; landed on: ${await kb.textContent("h1")}`);
    // Tab to the first matter link in the list and open it with Enter.
    const toMatter = await tabUntil(kb, "keyboard: matters list -> first matter link", (d) => d.includes("href=#/matters/"), 60);
    if (!toMatter.found || !toMatter.allVisible) failures += 1;
    await kb.keyboard.press("Enter");
    await kb.waitForSelector(".doc-title", { timeout: 10000 });
    log(`[keyboard] opened matter by keyboard only: ${await kb.textContent(".doc-title")}`);
    // Cycle every matter tab by keyboard: Tab to the tab, Space to activate.
    for (const tab of ["Client consent", "Evidence", "Timeline", "Access"]) {
      const r = await tabUntil(kb, `keyboard: matter detail -> "${tab}" tab`, (d) => d.includes("role=tab") && d.includes(tab), 40);
      if (!r.found || !r.allVisible) failures += 1;
      await kb.keyboard.press("Space");
      await kb.waitForTimeout(400);
      const selected = await kb.evaluate((name) => {
        const el = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.includes(name));
        return el?.getAttribute("aria-selected");
      }, tab);
      log(`[keyboard] tab "${tab}" aria-selected after Space: ${selected}`);
      if (selected !== "true") failures += 1;
    }
    // Back to Work tab, then keyboard-navigate the top nav to Policy.
    const toWork = await tabUntil(kb, 'keyboard: matter detail -> "Work" tab', (d) => d.includes("role=tab") && /work/i.test(d), 40);
    if (!toWork.found || !toWork.allVisible) failures += 1;
    await kb.keyboard.press("Space");
    await kb.waitForTimeout(400);
    const toPolicy = await tabUntil(kb, "keyboard: top nav -> Release policy link", (d) => d.includes("href=#/policy"), 60);
    if (!toPolicy.found || !toPolicy.allVisible) failures += 1;
    await kb.keyboard.press("Enter");
    await kb.waitForSelector("h1", { timeout: 10000 });
    log(`[keyboard] nav by keyboard only; landed on: ${await kb.textContent("h1")}`);
    // Continue through Verify, Security and Account by keyboard nav.
    for (const [href, name] of [["#/verify", "Verify"], ["#/security", "Security"], ["#/account", "Account"]]) {
      const r = await tabUntil(kb, `keyboard: top nav -> ${name} link`, (d) => d.includes(`href=${href}`), 60);
      if (!r.found || !r.allVisible) failures += 1;
      await kb.keyboard.press("Enter");
      await kb.waitForSelector("h1", { timeout: 10000 });
      log(`[keyboard] nav by keyboard only; landed on: ${await kb.textContent("h1")}`);
    }
    // Admin keyboard pass: sign in as admin, Tab to the Pending approvals
    // tab and activate it, then to the Audit nav link.
    const kbAdmin = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await kbAdmin.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await kbAdmin.waitForSelector("input[type=email]", { timeout: 10000 });
    await kbAdmin.fill("input[type=email]", "admin@test.invalid");
    await kbAdmin.fill("input[type=password]", PASSWORD);
    const aSubmit = await tabUntil(kbAdmin, "keyboard(admin): login form -> Sign in button", (d) => d.startsWith("button") && /sign in/i.test(d), 12);
    if (!aSubmit.found || !aSubmit.allVisible) failures += 1;
    await kbAdmin.keyboard.press("Enter");
    await kbAdmin.waitForSelector("h1", { timeout: 10000 });
    const toAdminNav = await tabUntil(kbAdmin, "keyboard(admin): top nav -> Administration link", (d) => d.includes("href=#/admin"), 60);
    if (!toAdminNav.found || !toAdminNav.allVisible) failures += 1;
    await kbAdmin.keyboard.press("Enter");
    await kbAdmin.waitForSelector("text=People and roles", { timeout: 10000 });
    const toPending = await tabUntil(kbAdmin, 'keyboard(admin): admin tabs -> "Pending approvals" tab', (d) => d.includes("role=tab") && d.includes("Pending approvals"), 40);
    if (!toPending.found || !toPending.allVisible) failures += 1;
    await kbAdmin.keyboard.press("Space");
    await kbAdmin.waitForTimeout(400);
    const pendingSelected = await kbAdmin.evaluate(() => {
      const el = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.includes("Pending approvals"));
      return el?.getAttribute("aria-selected");
    });
    log(`[keyboard] admin tab "Pending approvals" aria-selected after Space: ${pendingSelected}`);
    if (pendingSelected !== "true") failures += 1;
    const toAuditNav = await tabUntil(kbAdmin, "keyboard(admin): top nav -> Audit link", (d) => d.includes("href=#/audit"), 60);
    if (!toAuditNav.found || !toAuditNav.allVisible) failures += 1;
    await kbAdmin.keyboard.press("Enter");
    await kbAdmin.waitForSelector("text=Hash chains", { timeout: 10000 });
    log(`[keyboard] admin reached Audit by keyboard only`);
    const toJobs = await tabUntil(kbAdmin, 'keyboard(admin): audit tabs -> "Jobs and outbox" tab', (d) => d.includes("role=tab") && d.includes("Jobs and outbox"), 40);
    if (!toJobs.found || !toJobs.allVisible) failures += 1;
    await kbAdmin.keyboard.press("Space");
    await kbAdmin.waitForTimeout(400);
    const jobsSelected = await kbAdmin.evaluate(() => {
      const el = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.includes("Jobs and outbox"));
      return el?.getAttribute("aria-selected");
    });
    log(`[keyboard] audit tab "Jobs and outbox" aria-selected after Space: ${jobsSelected}`);
    if (jobsSelected !== "true") failures += 1;
    log(failures === 0 ? "[keyboard] PASS: every workflow reachable by Tab/Enter/Space with visible focus" : "[keyboard] FAIL: see above");

    // --- Spanish pass (1280px + 360px) -------------------------------------
    // Switch language with the EN/ES switcher, then verify Spanish strings
    // render (no English headings/buttons) and the client-facing notice
    // template label renders in Spanish ("Carta al cliente").
    const es = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await es.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await es.waitForSelector("input[type=email]", { timeout: 10000 });
    await es.getByRole("button", { name: "ES", exact: true }).click();
    await es.waitForTimeout(300);
    const esLogin = await es.textContent("body");
    const esLoginOk = (esLogin ?? "").includes("Iniciar sesión") && !(esLogin ?? "").includes("Sign in");
    log(`[spanish] login page in Spanish (Iniciar sesión, no "Sign in"): ${esLoginOk}`);
    if (!esLoginOk) failures += 1;
    failures += (await runAxe(es, "login ES (1280px)")).length;
    await es.fill("input[type=email]", "caseworker@test.invalid");
    await es.fill("input[type=password]", PASSWORD);
    await es.click("button[type=submit]");
    // The login page also has an h1 (the wordmark), so wait until the
    // matters page's own h1 has replaced it before reading it — reading
    // the first h1 immediately after submit is a race against the
    // navigation and flakily returns the login wordmark "AgentCounselor".
    // (No waitForFunction here: it evaluates its predicate with eval,
    // which the app's CSP (script-src 'self', no unsafe-eval) blocks.
    // Poll with textContent instead — that goes through CDP, not eval.)
    for (let i = 0; i < 50; i++) {
      const h1Now = await es.textContent("main h1").catch(() => null);
      if (h1Now === "Casos") break;
      await es.waitForTimeout(200);
    }
    const esH1 = await es.textContent("main h1");
    const esNav = await es.textContent("nav");
    log(`[spanish] matters h1: ${esH1}; nav: ${(esNav ?? "").trim().slice(0, 120)}`);
    if (esH1 !== "Casos" || !(esNav ?? "").includes("Casos")) failures += 1;
    failures += (await runAxe(es, "matters list ES (1280px)")).length;
    await es.screenshot({ path: join(evidenceDir, "interface-a11y-1280-spanish-matters.png") });
    // Action page in Spanish: the notice template label must be Spanish.
    await es.goto(`${env.url}/#/matters/${matterId}/actions/${actionId}`, { waitUntil: "networkidle" });
    await es.waitForSelector(".doc-title", { timeout: 10000 });
    const esAction = await es.textContent("body");
    const noticeEs = (esAction ?? "").includes("Carta al cliente");
    const noticeEnLeak = (esAction ?? "").includes("Letter to client");
    log(`[spanish] action page notice template in Spanish ("Carta al cliente"): ${noticeEs}; English leak ("Letter to client"): ${noticeEnLeak}`);
    if (!noticeEs || noticeEnLeak) failures += 1;
    failures += (await runAxe(es, "action ES (1280px)")).length;
    await es.screenshot({ path: join(evidenceDir, "interface-a11y-1280-spanish-action.png") });
    // 360px Spanish matters pass: overflow + axe.
    const esMobile = await browser.newPage({ viewport: { width: 360, height: 800 } });
    await esMobile.goto(`${env.url}/`, { waitUntil: "networkidle" });
    await esMobile.waitForSelector("input[type=email]", { timeout: 10000 });
    await esMobile.getByRole("button", { name: "ES", exact: true }).click();
    await esMobile.waitForTimeout(300);
    await esMobile.fill("input[type=email]", "caseworker@test.invalid");
    await esMobile.fill("input[type=password]", PASSWORD);
    await esMobile.click("button[type=submit]");
    await esMobile.waitForSelector("h1", { timeout: 10000 });
    const ovEs = await overflow(esMobile);
    log(`[360px] matters ES horizontal overflow: ${ovEs}px`);
    if (ovEs > 0) failures += 1;
    failures += (await runAxe(esMobile, "matters list ES (360px)")).length;
    await esMobile.screenshot({ path: join(evidenceDir, "interface-a11y-360-spanish-matters.png") });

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

    log(failures === 0 ? "[a11y] PASS: 0 axe violations on every page at 1280px and 360px; keyboard + overflow + Spanish clean" : `[a11y] FAIL: ${failures} issue(s) — see above`);
    log(`[a11y] pages covered (1280px + 360px): ${pages.join(", ")}`);
    writeFileSync(join(evidenceDir, "interface-a11y-v21.log"), logLines.join("\n") + "\n");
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
