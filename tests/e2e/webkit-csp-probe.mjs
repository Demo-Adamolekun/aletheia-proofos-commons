// WebKit CSP root-cause probe (diagnostic only, not part of the test suite).
//
// v19: WebKit e2e is functionally 14/14 but the console gate is red on 16
// "Refused to apply a stylesheet because its hash, its nonce, or
// 'unsafe-inline' does not appear in the style-src directive" errors, while
// Chromium/Firefox are green and a sign-in + hash-nav + reload probe saw 0.
// The app has NO inline <style> elements, NO inline style attributes and NO
// runtime style-element creation (React DOM's float/hoist code is dormant:
// no preinit/preload/precedence use in web/src), so the refused
// "stylesheet" must be identified empirically, not guessed.
//
// This probe captures, for every SecurityPolicyViolationEvent, the full
// event (blockedURI / violatedDirective / effectiveDirective / sourceFile /
// lineNumber / columnNumber / originalPolicy / disposition) plus, per phase:
// console errors, document.styleSheets (href, rules, disabled),
// <style>/<link rel=stylesheet> counts, and the styles.css resource timing
// (transferSize 0 => served from cache) and response headers.
//
// Usage (after `npm run build`, and only when no other workstream is
// rebuilding dist/):
//   node tests/e2e/webkit-csp-probe.mjs [log-file]
// Env:
//   PROBE_STRIP_CSS_CSP=1  strip the CSP header from /assets/styles.css
//                          responses (route interception; diagnostic only —
//                          tests whether WebKit enforces the CSP that the
//                          server sends WITH the stylesheet response).
//   PROBE_PHASES=A,B,C,D   comma list of phases to run (default: all).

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
const STRIP_CSS_CSP = process.env.PROBE_STRIP_CSS_CSP === "1";
const PHASES = (process.env.PROBE_PHASES ?? "A,B,C,D").split(",").map((s) => s.trim());

const dir = mkdtempSync(join(tmpdir(), "aletheia-webkit-probe-"));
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
for (const [email, name, roles] of [
  ["casey@demo.invalid", "Casey Caseworker", ["caseworker"]],
  ["riley@demo.invalid", "Riley Reviewer", ["reviewer"]],
]) {
  await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD, passwordChangeRequired: false }, sys);
}
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);
console.log(`probe config: STRIP_CSS_CSP=${STRIP_CSS_CSP} phases=${PHASES.join(",")}`);

// Raw response headers, straight from the server (no browser involved).
for (const p of ["/", "/assets/styles.css", "/assets/app.js"]) {
  const r = await fetch(url + p);
  console.log(`HEADERS ${p} status=${r.status} csp=${JSON.stringify(r.headers.get("content-security-policy"))} ct=${r.headers.get("content-type")} cc=${r.headers.get("cache-control")}`);
}

const browser = await webkit.launch();
console.log("browser webkit launched");

const violations = []; // {phase, atUrl, event}
const consoleErrors = []; // {phase, atUrl, text}
let phase = "?";

async function snapshot(page, label) {
  const info = await page.evaluate(() => {
    const sheets = [...document.styleSheets].map((s) => ({
      href: s.href,
      rules: (() => { try { return s.cssRules.length; } catch (e) { return `ERR:${e.message}`; } })(),
      disabled: s.disabled,
    }));
    const cssRes = performance.getEntriesByName(location.origin + "/assets/styles.css")
      .map((e) => ({ transferSize: e.transferSize, encodedBodySize: e.encodedBodySize, duration: Math.round(e.duration) }));
    return {
      url: location.href,
      styleElements: document.querySelectorAll("style").length,
      linkStylesheets: document.querySelectorAll('link[rel="stylesheet"]').length,
      sheets,
      cssRes,
      violations: window.__cspViolations ?? [],
    };
  });
  console.log(`SNAPSHOT ${label} ${JSON.stringify(info)}`);
  return info;
}

async function newPage(email) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  if (STRIP_CSS_CSP) {
    await page.route("**/assets/styles.css", async (route) => {
      const res = await route.fetch();
      const headers = { ...res.headers() };
      delete headers["content-security-policy"];
      await route.fulfill({ response: res, headers });
    });
  }
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__cspViolations.push({
        blockedURI: e.blockedURI,
        violatedDirective: e.violatedDirective,
        effectiveDirective: e.effectiveDirective,
        sourceFile: e.sourceFile,
        lineNumber: e.lineNumber,
        columnNumber: e.columnNumber,
        disposition: e.disposition,
        originalPolicy: e.originalPolicy,
        statusCode: e.statusCode,
      });
    });
  });
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push({ phase, atUrl: page.url(), text: m.text() });
  });
  page.on("pageerror", (e) => consoleErrors.push({ phase, atUrl: page.url(), text: `pageerror: ${e.message}` }));
  page.on("response", (r) => {
    if (r.url().endsWith("/assets/styles.css")) {
      console.log(`RESPONSE styles.css phase=${phase} status=${r.status()} csp=${JSON.stringify(r.headers()["content-security-policy"] ?? null)}`);
    }
  });
  return { context, page };
}

async function signIn(page, email) {
  await page.goto(url);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Matters" }).waitFor();
}

function collectViolations(page, label) {
  return page.evaluate((lbl) => {
    const v = window.__cspViolations ?? [];
    window.__cspViolations = [];
    return v.map((e) => ({ ...e, label: lbl }));
  }, label);
}

async function drain(page, label) {
  const v = await collectViolations(page, label);
  for (const e of v) violations.push({ phase, atUrl: page.url(), event: e });
  if (v.length) console.log(`VIOLATIONS ${label} count=${v.length} ${JSON.stringify(v)}`);
  else console.log(`VIOLATIONS ${label} count=0`);
}

try {
  if (PHASES.includes("A")) {
    // A: cold context, sign in, stay on the landing page.
    phase = "A";
    const { context, page } = await newPage("casey@demo.invalid");
    await signIn(page, "casey@demo.invalid");
    await page.waitForTimeout(1000);
    await snapshot(page, "A-after-signin");
    await drain(page, "A");
    await context.close();
  }

  if (PHASES.includes("B")) {
    // B: same page, hash navigation + reload + hash navigation + reload.
    phase = "B";
    const { context, page } = await newPage("casey@demo.invalid");
    await signIn(page, "casey@demo.invalid");
    await drain(page, "B-signin");
    await page.goto(`${url}/#/verify`);
    await page.waitForTimeout(800);
    await drain(page, "B-hash-verify");
    await page.reload();
    await page.waitForTimeout(800);
    await snapshot(page, "B-after-reload-verify");
    await drain(page, "B-reload-verify");
    await page.goto(`${url}/#/admin`);
    await page.waitForTimeout(800);
    await drain(page, "B-hash-admin");
    await page.reload();
    await page.waitForTimeout(800);
    await snapshot(page, "B-after-reload-admin");
    await drain(page, "B-reload-admin");
    await context.close();
  }

  if (PHASES.includes("C")) {
    // C: fresh context (cold cache) for a second user, then reload.
    phase = "C";
    const { context, page } = await newPage("riley@demo.invalid");
    await signIn(page, "riley@demo.invalid");
    await page.waitForTimeout(1000);
    await snapshot(page, "C-after-signin-cold-cache");
    await drain(page, "C-signin");
    await page.reload();
    await page.waitForTimeout(800);
    await snapshot(page, "C-after-reload-warm-cache");
    await drain(page, "C-reload");
    await context.close();
  }

  if (PHASES.includes("D")) {
    // D: warm cache, three reloads in a row on the same page.
    phase = "D";
    const { context, page } = await newPage("casey@demo.invalid");
    await signIn(page, "casey@demo.invalid");
    await drain(page, "D-signin");
    for (let i = 1; i <= 3; i++) {
      await page.reload();
      await page.waitForTimeout(800);
      await snapshot(page, `D-reload-${i}`);
      await drain(page, `D-reload-${i}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  await app.close();
}

console.log(`PROBE DONE violations=${violations.length} consoleErrors=${consoleErrors.length}`);
console.log("ALL VIOLATIONS:", JSON.stringify(violations, null, 2));
console.log("ALL CONSOLE ERRORS:", JSON.stringify(consoleErrors, null, 2));
process.exit(0);
