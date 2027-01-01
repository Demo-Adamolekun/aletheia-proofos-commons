// v22 client-coverage gap4 script: a surgical follow-up to gap3. The
// 8-input merge (75.1% -> 76.8%) flipped 46 arms; the 317 that remain are
// almost all V8 artifacts (the behavior provably rendered yet the arm
// stayed 0) or unreachable by construction. This script targets the
// small residue whose flip status is still genuinely untested:
//
//   G1  messages.ts checkLabel EN fallback (155:138) — unknown check id
//       on an ENGLISH gate preview (the ES version rendered but did not
//       record; the EN arm was never exercised).
//   G2  messages.ts originLabel EN fallback (211:162) — unknown origin
//       in an ENGLISH evaluations list.
//   G3  messages.ts findingLabel EN fallback (261:176) — unknown finding
//       category on an ENGLISH draft action page.
//   G4  Matters.tsx meta fallback (38:18) — the matters list with
//       /api/meta returning no matterCategories, so the default list
//       renders (gap3's meta patch only covered the draft form).
//   G5  Admin.tsx decide guard (276:25) — Approve with an empty prompt
//       reason returns early.
//   G6  Matter.tsx admin users loader (554:51) — an admin (users.manage)
//       opening a matter's Access tab loads /api/admin/users; plus
//       Security.tsx lastUsedAt (197:17) — a credential WITH a last-used
//       date renders the second date.
//   G7  Audit.tsx denied-job tone arm (125:75) — a scheduled release
//       for a bare draft is DENIED at tick time, so the Jobs tab shows
//       a denied row (gap3 only ever showed a completed job).
//   G8  Admin.tsx policy integrityFailed (220:127) — a policy detail
//       with integrityVerified false renders "Did not match".
//
// Same harness style as gap3: one fresh page per section, each page ends
// on the exercised state, real assertions, intercepts mutate a real
// server response. One server (capturingMailer) on disposable PG DB
// aletheia_cov4. Synthetic data only.
//
// Run (from the repo root, with the non-minified coverage bundle in
// dist/web/assets/app.js):
//   ALETHEIA_E2E_POSTGRES_URL=postgresql://postgres@127.0.0.1:5432/aletheia_cov4 \
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=evidence/v22/coverage/client-js-coverage-gap4.json \
//   node tests/e2e/v22-client-gap4.e2e.mjs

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
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v22-gap4-"));
const downloads = join(dir, "downloads");
mkdirSync(downloads);

const capturedMail = [];
const capturingMailer = {
  kind: "capture",
  async send(mail) {
    capturedMail.push(mail);
    return { messageId: "<capture@aletheia.invalid>", accepted: true, transport: "capture", detail: "captured for the e2e test" };
  },
};

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v22", "coverage", "client-js-coverage-gap4.json");

const browser = await chromium.launch();
const consoleErrors = [];
const coveragePages = [];
// Live-page cap (2026-11-29): every newPage() opens a fresh browser
// context + page and pushes it here, and pages were never closed — gap3
// accumulated ~66 live pages (each holding JS coverage over the ~980 KB
// non-minified bundle) and Chromium died with "Target crashed" /
// ERR_INSUFFICIENT_RESOURCES at step 72, twice, on an 8 GB host. Cap
// live pages at 6: when a seventh is created, the oldest page's coverage
// is harvested first (stopJSCoverage) and only then is its context
// closed, so NO coverage is lost and no step, assertion, or navigation
// changes. The cap is safe here: in these five scripts no page is used
// after more than 1 newer page was created (verified by scanning every
// session/newPage assignment against its last use). The other coverage
// scripts are untouched: admin/matter reuse a page across many newer
// pages, and they pass as-is.
const harvestedCoverage = [];
const MAX_LIVE_COVERAGE_PAGES = 6;
let url = "";
let appB = null;
async function newPage(options = {}, initScript = null) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 }, ...options });
  const page = await context.newPage();
  if (initScript) await page.addInitScript(initScript);
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  coveragePages.push(page);
  // Bound live Chromium pages (see the cap note above): harvest the
  // oldest page's coverage, then close its context.
  while (coveragePages.length > MAX_LIVE_COVERAGE_PAGES) {
    const old = coveragePages.shift();
    try {
      harvestedCoverage.push(...(await old.coverage.stopJSCoverage()));
    } catch {
      // Page already closed (e.g. after a mid-run failure); its ranges are lost.
    }
    try {
      await old.context().close();
    } catch {
      // Already closed; nothing to free.
    }
  }
  page.on("console", (m) => m.type() === "error" && !/status of (400|401|403|404|409|500|503)|net::ERR_FAILED/.test(m.text()) && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(e.message));
  return page;
}
async function session(email, password = PASSWORD) {
  const page = await newPage();
  await page.goto(url);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Matters" }).waitFor();
  return page;
}
async function stepUp(page, password = PASSWORD) {
  await page.goto(`${url}/#/security`);
  await page.getByRole("heading", { name: "Security", exact: true }).waitFor();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByText(/Confirmed until/).waitFor();
}
async function nav(page, target) {
  if (page.url() === target) await page.reload();
  else await page.goto(target);
}
const step = (n) => console.log(`  ✓ ${n}`);
async function patchJson(page, pattern, patch) {
  await page.route(pattern, async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    patch(body);
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(body) });
  });
}

let exitCode = 0;
let matterUrl;
let matterId;
let action1Url;
let action1Id;
let draft2Url;
let users = {};
try {
  const serverB = await openE2EServer({
    root,
    env: {
      ALETHEIA_DATA_DIR: dir,
      ALETHEIA_INSTITUTION_NAME: "Gap4 Coverage (synthetic)",
      ALETHEIA_OIDC_ISSUER: "https://idp.example.invalid",
      ALETHEIA_OIDC_CLIENT_ID: "aletheia-test",
      ALETHEIA_OIDC_CLIENT_SECRET: "e2e-test-secret-not-real",
      ALETHEIA_OIDC_REDIRECT_URI: "http://127.0.0.1/callback",
    },
    options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
    admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
    worker: false,
    logger: jsonLogger(process.stdout, true),
    mailer: capturingMailer,
  });
  appB = serverB.app;
  const app = appB;
  const sys = { kind: "system", userId: null };
  for (const [email, name, roles] of [
    ["dana@demo.invalid", "Dana Admin", ["admin"]],
    ["casey@demo.invalid", "Casey Caseworker", ["caseworker"]],
    ["riley@demo.invalid", "Riley Reviewer", ["reviewer"]],
    ["avery@demo.invalid", "Avery Auditor", ["auditor"]],
    ["quinn@demo.invalid", "Quinn Caseworker", ["caseworker"]],
    ["uma@demo.invalid", "Uma Caseworker", ["caseworker"]],
  ]) {
    users[email] = await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD }, sys);
  }
  url = (await app.listen(0, "localhost")).url;
  console.log(`server B ${url}`);

  // ── Setup: matter + submitted action (G1–G3) + bare draft (G7). ────
  const cw = await session("casey@demo.invalid");
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Gap4 coverage matter");
  await cw.locator("#m-category").selectOption("immigration");
  await cw.getByLabel("Client name").fill("Jordan Example");
  await cw.getByLabel("What happened").fill("Gap4 coverage synthetic matter. Synthetic.");
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  matterUrl = cw.url();
  matterId = matterUrl.split("/matters/")[1].split("/")[0];
  step("caseworker opened the gap4 matter");
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Notice to quit — heat");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, please call us at 555-201-3344 about the heating. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  action1Url = cw.url();
  action1Id = action1Url.split("/actions/")[1];
  step("submitted action 1 (gate preview, evaluations and findings all render on it)");
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Schedule probe draft");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, a bare draft for the denied-job probe. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByText("Draft saved.").waitFor().catch(() => {});
  draft2Url = cw.url();
  step("bare draft 2 saved (never submitted)");

  // ── G1. EN gate preview with an unknown check id. ──────────────────
  const pCheck = await session("riley@demo.invalid");
  await pCheck.route(`**/api/actions/${action1Id}/gate-preview`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ decision: "DENY", checks: [
      { id: "mystery_check", passed: false, code: "mystery_code", detail: {} },
    ] }) }));
  await nav(pCheck, action1Url);
  await pCheck.getByText("mystery_check").waitFor();
  step("ENGLISH gate preview shows an unknown check id (page ends there)");

  // ── G2. EN evaluations list with an unknown origin. ────────────────
  const pOrigin = await session("riley@demo.invalid");
  await patchJson(pOrigin, `**/api/actions/${action1Id}`, (body) => {
    body.evaluations = [{
      evaluationId: "ev_gap4", decision: "PERMIT", phase: "release",
      origin: "carrier_pigeon", evaluatedAt: new Date().toISOString(), reasons: [],
    }];
  });
  await nav(pOrigin, action1Url);
  await pOrigin.getByText("carrier_pigeon").waitFor();
  step("ENGLISH evaluations list shows an unknown origin (page ends there)");

  // ── G3. EN draft action with an unknown finding category. ──────────
  const pFinding = await session("riley@demo.invalid");
  await patchJson(pFinding, `**/api/actions/${action1Id}`, (body) => {
    if (body.findings) body.findings = [{ fingerprint: "fp_gap4", category: "weird_finding", start: 0, end: 5, blocking: false }];
  });
  await nav(pFinding, action1Url);
  await pFinding.getByText("weird_finding").waitFor();
  step("ENGLISH action page shows an unknown finding category (page ends there)");

  // ── G4. Matters list with /api/meta returning no categories. ───────
  // NOTE: the matterCategories fallback (Matters.tsx:38) lives in the
  // new-matter form's category <select>, not in filter chips — its
  // <option>s are hidden, so assert on the option elements (attached),
  // not on visible text.
  const pMeta = await session("casey@demo.invalid");
  await pMeta.getByRole("button", { name: "Open a matter" }).first().click();
  await pMeta.locator("#m-category option[value='licensing']").waitFor({ state: "attached" });
  await pMeta.getByRole("button", { name: "Cancel" }).click().catch(() => {});
  await patchJson(pMeta, "**/api/meta", (body) => { delete body.matterCategories; });
  // NOTE: /api/meta is fetched at login, before the patch. Reload so the
  // patched meta is used (same caching point as gap3 B8).
  await pMeta.reload();
  await pMeta.getByRole("button", { name: "Open a matter" }).first().click();
  await pMeta.locator("#m-category option[value='housing']").waitFor({ state: "attached" });
  assert.equal(await pMeta.locator("#m-category option[value='licensing']").count(), 0, "Licensing option is gone: the default category list rendered");
  step("new-matter form renders the default categories when meta omits them (page ends on the form)");

  // ── G5. Pending decide with an empty prompt reason. ────────────────
  const pFile = await session("dana@demo.invalid");
  await stepUp(pFile);
  await nav(pFile, `${url}/#/admin`);
  await pFile.getByRole("tab", { name: "People and roles" }).click();
  await pFile.locator("tr", { hasText: "Quinn Caseworker" }).locator("label", { hasText: "Auditor" }).locator("input").click();
  await pFile.getByText("Roles updated for Quinn Caseworker.").waitFor();
  step("admin filed a role change for Quinn");
  const quinnPrefix = users["quinn@demo.invalid"].id.slice(0, 12);
  const pDecide = await session("admin@demo.invalid");
  await stepUp(pDecide);
  await nav(pDecide, `${url}/#/admin`);
  await pDecide.getByRole("tab", { name: "Pending approvals" }).click();
  const quinnItem = pDecide.locator("li", { hasText: quinnPrefix }).first();
  await quinnItem.waitFor();
  pDecide.once("dialog", (d) => d.accept(""));
  await quinnItem.getByRole("button", { name: "Approve", exact: true }).click();
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(await pDecide.getByText("Request approved and applied.").count(), 0, "empty reason must not approve");
  assert.ok((await quinnItem.count()) >= 1, "pending change is still listed after the empty reason");
  step("approve with an empty prompt reason returns early (page ends on the still-listed change)");

  // ── G6. Admin on a matter's Access tab + credential with lastUsedAt.
  const pAcl = await session("dana@demo.invalid");
  await nav(pAcl, matterUrl);
  await pAcl.getByRole("tab", { name: "Access" }).click();
  // AclTab renders the grant <select> only once BOTH its loads resolve:
  // while /api/admin/users is still in flight candidates is empty and
  // #acl-user is a fallback <input> with no <option>s at all, so reading
  // allTextContents() immediately after the tab click races that fetch.
  // Wait for the expected option to be attached first (same pattern as
  // the #m-category waits in G4 above); the assertion below is unchanged.
  await pAcl.locator("#acl-user option", { hasText: "Dana Admin" }).waitFor({ state: "attached" });
  const aclOptions = await pAcl.locator("#acl-user option").allTextContents();
  assert.ok(aclOptions.some((t) => t.includes("Dana Admin")), `grant select lists admins as candidates: ${aclOptions.join(" | ")}`);
  step("admin opening the Access tab loads the user list for grants (page ends on Access)");
  const pCreds = await session("uma@demo.invalid");
  const nowIso = new Date().toISOString();
  await patchJson(pCreds, "**/api/auth/webauthn/credentials", (body) => {
    body.credentials = [{ credentialId: "cred_gap4", createdAt: nowIso, lastUsedAt: nowIso }];
  });
  await nav(pCreds, `${url}/#/security`);
  const credRow = pCreds.locator("li", { hasText: "cred_gap4" });
  await credRow.waitFor();
  const credText = (await credRow.textContent()) ?? "";
  // Both mocked timestamps are "now", so the row must render the current
  // year twice (created + last-used). The year is derived from nowIso, not
  // written as a literal: a literal year fails every run after it rolls
  // over (the /2026/ form of this assertion failed all runs from
  // 2027-01-01 until this fix).
  const expectedYear = String(new Date(nowIso).getFullYear());
  assert.ok(((credText.match(new RegExp(expectedYear, "g")) ?? []).length) >= 2, `credential row shows created + last-used dates: ${credText}`);
  step("WebAuthn credential with a last-used date renders both dates (page ends on Security)");

  // ── G7. A scheduled release for a bare draft is DENIED at tick. ────
  const pDeny = await session("casey@demo.invalid");
  await nav(pDeny, draft2Url);
  await pDeny.getByText("Schedule the release instead").click();
  const runAtDate = new Date(Date.now() + 90000);
  const pad = (n) => String(n).padStart(2, "0");
  const runAtStr = `${runAtDate.getFullYear()}-${pad(runAtDate.getMonth() + 1)}-${pad(runAtDate.getDate())}T${pad(runAtDate.getHours())}:${pad(runAtDate.getMinutes())}`;
  await pDeny.locator("input[type='datetime-local']").fill(runAtStr);
  await pDeny.getByRole("button", { name: "Schedule release" }).click();
  await pDeny.getByText("Release scheduled.").waitFor();
  const dueMs = new Date(`${runAtStr}:00`).getTime() + 5000;
  await new Promise((r) => setTimeout(r, Math.max(0, dueMs - Date.now())));
  await app.tick();
  const pJobsDenied = await session("avery@demo.invalid");
  await nav(pJobsDenied, `${url}/#/audit`);
  await pJobsDenied.getByRole("tab", { name: "Jobs and outbox" }).click();
  await pJobsDenied.getByText("denied").first().waitFor();
  step("a scheduled job for a bare draft shows denied (page ends on Jobs)");

  // ── G8. Policy detail with integrityVerified false. ────────────────
  const pPolBad = await session("dana@demo.invalid");
  await stepUp(pPolBad);
  await patchJson(pPolBad, "**/api/policies/release-policy/versions/1", (body) => { body.integrityVerified = false; });
  await nav(pPolBad, `${url}/#/admin`);
  await pPolBad.getByRole("tab", { name: "Release policy" }).click();
  await pPolBad.getByRole("button", { name: "Details", exact: true }).first().click();
  await pPolBad.getByText("Integrity check FAILED.").waitFor();
  step("policy detail with a failed integrity check (page ends on the details)");

  assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join(" | ")}`);
} catch (e) {
  console.error(e);
  exitCode = 1;
} finally {
  if (JS_COVERAGE) {
    const all = [...harvestedCoverage];
    for (const page of coveragePages) {
      try {
        all.push(...(await page.coverage.stopJSCoverage()));
      } catch {
        // Page already closed (e.g. after a mid-run failure); its ranges are lost.
      }
    }
    mkdirSync(dirname(JS_COVERAGE_OUT), { recursive: true });
    writeFileSync(JS_COVERAGE_OUT, `${JSON.stringify(all, null, 2)}\n`);
    console.log(`js coverage: ${all.length} entries -> ${JS_COVERAGE_OUT}`);
  }
  await browser.close();
  if (typeof appB !== "undefined" && appB) await appB.close();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(exitCode);
