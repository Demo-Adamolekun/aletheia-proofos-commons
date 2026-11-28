// WebKit CSP hook probe (diagnostic only): catch whoever creates an inline
// <style> element (or touches style) at runtime.
//
// The SecurityPolicyViolationEvent data says: blockedURI "inline",
// violatedDirective/effectiveDirective "style-src-elem", sourceFile "",
// line 5 col 30 — but the DOM never contains a <style> element and the
// external stylesheet stays applied (146 rules). So either something creates
// a <style> element transiently (added and removed in one task) or WebKit
// itself reports the linked stylesheet this way. This probe hooks
// document.createElement, setAttribute('style', ...), insertRule/replace,
// and a MutationObserver, logging stacks, then replays e2e steps 1-2
// (sign in, open a matter, template suggestion, use as draft, save draft),
// which reliably produce the violations in the full workflow.
//
// Usage: node tests/e2e/webkit-csp-hook-probe.mjs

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
const dir = mkdtempSync(join(tmpdir(), "aletheia-webkit-hook-"));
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
await createUserAsync(app.context, { email: "casey@demo.invalid", displayName: "Casey Caseworker", roles: ["caseworker"], password: PASSWORD, passwordChangeRequired: false }, sys);
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const browser = await webkit.launch();
const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const page = await context.newPage();

await page.addInitScript(() => {
  window.__hooks = [];
  window.__cspViolations = [];
  const note = (kind, detail) => {
    window.__hooks.push({ at: new Date().toISOString(), url: location.href, kind, detail, stack: new Error().stack });
  };
  document.addEventListener("securitypolicyviolation", (e) => {
    window.__cspViolations.push({ at: new Date().toISOString(), url: location.href, blockedURI: e.blockedURI, violatedDirective: e.violatedDirective, sourceFile: e.sourceFile, lineNumber: e.lineNumber, columnNumber: e.columnNumber });
  });
  const origCreate = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, ...rest) {
    const el = origCreate.call(this, tag, ...rest);
    if (String(tag).toLowerCase() === "style" || String(tag).toLowerCase() === "link") {
      note("createElement:" + tag, { outerHTML: el.outerHTML });
    }
    return el;
  };
  const origSetAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (String(name).toLowerCase() === "style") note("setAttribute:style", { tag: this.tagName, value: String(value).slice(0, 200) });
    return origSetAttr.call(this, name, value);
  };
  const origInsertRule = CSSStyleSheet.prototype.insertRule;
  CSSStyleSheet.prototype.insertRule = function (...args) {
    note("insertRule", { rule: String(args[0]).slice(0, 200), href: this.href ?? null, ownerNode: this.ownerNode?.tagName ?? null });
    return origInsertRule.apply(this, args);
  };
  if (CSSStyleSheet.prototype.replace) {
    const origReplace = CSSStyleSheet.prototype.replace;
    CSSStyleSheet.prototype.replace = function (...args) {
      note("stylesheet.replace", { text: String(args[0]).slice(0, 200) });
      return origReplace.apply(this, args);
    };
  }
  if (CSSStyleSheet.prototype.replaceSync) {
    const origReplaceSync = CSSStyleSheet.prototype.replaceSync;
    CSSStyleSheet.prototype.replaceSync = function (...args) {
      note("stylesheet.replaceSync", { text: String(args[0]).slice(0, 200) });
      return origReplaceSync.apply(this, args);
    };
  }
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n.nodeType === 1 && (n.tagName === "STYLE" || n.tagName === "LINK")) {
          note("mutation-add:" + n.tagName, { html: n.outerHTML.slice(0, 300), parent: r.target.tagName });
        }
      }
      for (const n of r.removedNodes) {
        if (n.nodeType === 1 && (n.tagName === "STYLE" || n.tagName === "LINK")) {
          note("mutation-remove:" + n.tagName, { html: n.outerHTML.slice(0, 300) });
        }
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
});

page.on("console", (m) => {
  if (m.type() === "error") console.log(`CONSOLE-ERR ${new Date().toISOString()} page=${page.url()} :: ${m.text()}`);
});
page.on("pageerror", (e) => console.log(`PAGEERROR ${e.message}`));

async function dump(label) {
  const data = await page.evaluate(() => ({
    url: location.href,
    hooks: window.__hooks ?? [],
    violations: window.__cspViolations ?? [],
    styleElements: document.querySelectorAll("style").length,
  }));
  console.log(`DUMP ${label} url=${data.url} styleElements=${data.styleElements} hooks=${data.hooks.length} violations=${data.violations.length}`);
  for (const h of data.hooks) console.log(`  HOOK ${h.at} ${h.kind} ${JSON.stringify(h.detail)} stack=${String(h.stack).split("\n").slice(1, 6).join(" | ")}`);
  for (const v of data.violations) console.log(`  VIOLATION ${JSON.stringify(v)}`);
  await page.evaluate(() => { window.__hooks = []; window.__cspViolations = []; });
}

try {
  await page.goto(url);
  await page.getByLabel("Email").fill("casey@demo.invalid");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Matters" }).waitFor();
  await page.waitForTimeout(1000);
  await dump("after-signin");

  await page.getByRole("button", { name: "Open a matter" }).first().click();
  await page.getByLabel("Title").fill("SYNTHETIC: Notice to quit, no heat for three weeks");
  await page.getByLabel("Client name").fill("Jordan Example");
  await page.getByLabel("What happened").fill("Tenant reported no heat for three weeks and then received a 14-day notice to quit. Client can be reached at 555-201-3344.");
  await page.getByLabel("Mark as synthetic demonstration data").check();
  await page.getByRole("button", { name: "Open matter" }).click();
  await page.locator(".doc-title").waitFor();
  await page.waitForTimeout(1000);
  await dump("after-open-matter");

  await page.getByRole("button", { name: "Get a template suggestion" }).click();
  await page.getByText("Template, not an AI model").waitFor();
  await page.waitForTimeout(500);
  await dump("after-suggestion");
  await page.getByRole("button", { name: "Use as a draft" }).click();
  await page.waitForTimeout(1000);
  await dump("after-use-as-draft");

  await page.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await page.screenshot({ path: join(root, "evidence", "v20", "hook-probe-02.png") });
  await page.waitForTimeout(500);
  await dump("after-screenshot-02");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("button", { name: "Submit for approval" }).waitFor();
  await page.waitForTimeout(1000);
  await dump("after-save-draft");

  // Also exercise a plain reload + a fullPage screenshot, the two other
  // suspects, on the action page.
  await page.reload();
  await page.waitForTimeout(1000);
  await dump("after-reload");
  await page.screenshot({ path: join(root, "evidence", "v20", "hook-probe-full.png"), fullPage: true });
  await page.waitForTimeout(500);
  await dump("after-fullpage-screenshot");
} finally {
  await browser.close();
  await app.close();
}
console.log("HOOK PROBE DONE");
process.exit(0);
