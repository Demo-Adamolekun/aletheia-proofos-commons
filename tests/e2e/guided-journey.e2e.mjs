// The five-minute guided demo (#/guide) — Slice A portion: Segments
// 1–3 driven end to end in a real browser against a real server, plus
// the shell's skip/summary honesty over the not-yet-built segments.
// (The complete-journey script the build spec §10 describes grows
// here as Slices B and C land their segments.)
//
//   Segment 1: the Problem panel, then the role hand-off — a real
//     sign-in as the caseworker through the guide's own screen, using
//     only the credentials the deployment's demo-hint publishes.
//   Segment 2: the retention worked example (seeded through the API,
//     in the console's recorded shapes) and the genuine AOCA detection
//     run: the retention finding, its rule and deadline, on screen.
//   Segment 3: a genuine RFC-073 deliberation on the licensing matter
//     — contributions with provenance, the template advisor labelled
//     "Template, not an AI model", the mandated provenance phrase.
//   Shell: Segments 4–7 are not built in this slice; their panels say
//     so, and skipping them produces a summary that names the skips
//     and refuses to call the tour complete.
//
// Run: npm run build && node tests/e2e/guided-journey.e2e.mjs
//   ALETHEIA_E2E_BROWSER=chromium|firefox|webkit (default chromium)
//   ALETHEIA_E2E_JS_COVERAGE=1 + ALETHEIA_E2E_JS_COVERAGE_OUT=<path>
//     collects V8 coverage for scripts/run-client-coverage.mjs.
// All data is synthetic; the demo password below is a test-only value,
// not the public demo's real shared password.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { openE2EServer } = await import("./e2e-server.mjs");
const { jsonLogger } = await import(join(root, "dist/src/server/context.js"));
const { createUserAsync } = await import(join(root, "dist/src/server/auth/users.js"));

const ADMIN_PASSWORD = ["e2e-admin", "pass", "not", "secret", "123"].join("-");
const DEMO_PASSWORD = ["e2e-demo", "pass", "not", "secret", "123"].join("-");
const CASEWORKER = "caseworker@demo.invalid";

const BROWSER_NAME = process.env.ALETHEIA_E2E_BROWSER ?? "chromium";
const BROWSERS = { chromium, firefox, webkit };
if (!BROWSERS[BROWSER_NAME]) throw new Error(`unknown ALETHEIA_E2E_BROWSER: ${BROWSER_NAME}`);
const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "guided-demo", "client-js-coverage-guide.json");

const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-guide-"));
const { app } = await openE2EServer({
  root,
  env: {
    ALETHEIA_DATA_DIR: dir,
    NODE_ENV: "test",
    ALETHEIA_ALLOW_DEMO_SEED: "1",
    ALETHEIA_DEMO_PASSWORD: DEMO_PASSWORD,
    ALETHEIA_INSTITUTION_NAME: "Guided Demo E2E (synthetic)",
  },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false, runWorkerInProcess: false },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: ADMIN_PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const sys = { kind: "system", userId: null };
await createUserAsync(
  app.context,
  { email: CASEWORKER, displayName: "Casey Caseworker (demo)", roles: ["caseworker"], password: DEMO_PASSWORD },
  sys,
);
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

// --- API setup (not the thing under test): seed the worked example
// and the licensing matter through the genuine API, as the caseworker.
function apiClient() {
  let cookie = "";
  let csrf = "";
  const req = async (method, path, body) => {
    const res = await fetch(`${url}${path}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { "content-type": "application/json", "x-csrf-token": csrf } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* leave null */
    }
    return { status: res.status, body: json, text, headers: res.headers };
  };
  return {
    req,
    async login(email, password) {
      const res = await req("POST", "/api/auth/login", { email, password });
      assert.equal(res.status, 200, res.text);
      const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
      cookie = setCookies.map((c) => c.split(";")[0]).join("; ");
      csrf = res.body.csrfToken;
      assert.ok(cookie.includes("aletheia"), "session cookie set");
    },
  };
}

const cw = apiClient();
await cw.login(CASEWORKER, DEMO_PASSWORD);

const PROOF = "proof:retention-pkt";
const POLICY = "policy:retention";
const ROLE = "records-administrator";
const PURGE = "execution:purge-at-year-3";
async function mustNode(nodeKey, kind, title, extra = {}) {
  const created = await cw.req("POST", "/api/v1/graph/nodes", { nodeKey, kind, title, ...extra });
  assert.equal(created.status, 201, created.text);
}
async function mustEdge(edgeType, fromNodeKey, toNodeKey) {
  const created = await cw.req("POST", "/api/v1/graph/edges", { edgeType, fromNodeKey, toNodeKey, evidence: [PROOF] });
  assert.equal(created.status, 201, created.text);
}
await mustNode(PROOF, "proof", "Proof packet (synthetic)");
await mustNode(POLICY, "policy", "Case records are retained for seven years", {
  attributes: { requiredApprovals: 1, requiredRoles: [ROLE], retentionYears: 7 },
});
await mustNode(ROLE, "role", "Records Administrator");
await mustNode("actor:records-admin", "actor", "Riley Records (synthetic)");
await mustEdge("assigned_to", "actor:records-admin", ROLE);
await mustNode(PURGE, "execution", "Records purge executed at year 3 (synthetic)", {
  attributes: { disposal: true, recordCreatedAt: "2020-01-01", executedAt: "2023-01-01" },
});
await mustEdge("governs", POLICY, PURGE);
await mustEdge("approved_by", PURGE, "actor:records-admin");

const matterRes = await cw.req("POST", "/api/matters", {
  title: "SYNTHETIC: Professional licensing — accommodation decision",
  category: "licensing",
  clientName: "Alexandra Fictional",
  description:
    "SYNTHETIC DEMONSTRATION RECORD. Fictional applicant Alexandra Fictional asked the fictional Meridian State Board of Professional Licensing for extra time on its licensing examination. The board's staff must send her a written decision letter.",
  isSynthetic: true,
});
assert.equal(matterRes.status, 201, matterRes.text);
const matterReference = matterRes.body.matter.reference;
console.log(`seeded licensing matter ${matterReference}`);

// --- The journey itself, in the browser.
const browser = await BROWSERS[BROWSER_NAME].launch();
const coveragePages = [];
let exitCode = 0;
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  coveragePages.push(page);
  if (JS_COVERAGE && BROWSER_NAME === "chromium") {
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
  }
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));

  const step = (name) => console.log(`  ok - ${name}`);
  const bodyText = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");

  await page.goto(`${url}/#/guide`, { waitUntil: "networkidle" });

  // Segment 1 — The Problem, signed out.
  await page.getByRole("heading", { name: "The Problem" }).waitFor();
  let text = await bodyText();
  assert.ok(text.includes("kept for seven years"), "the problem story is on the first screen");
  assert.ok(
    text.includes("Intelligence may recommend. Human authority must authorize. Proof must survive."),
    "the principle line runs in the progress header",
  );
  step("segment 1 renders the problem and the principle line, signed out");

  // The hand-off: a real sign-in as the caseworker, through the guide.
  await page.getByRole("button", { name: "Begin — sign in as the caseworker" }).click();
  await page.getByRole("heading", { name: "Changing who you are in the demo" }).waitFor();
  text = await bodyText();
  assert.ok(text.includes("nothing is impersonated"), "the hand-off explains itself honestly");
  await page.waitForFunction(() => document.querySelector("#handoff-password")?.value.length > 0);
  assert.equal(await page.locator("#handoff-email").inputValue(), CASEWORKER);
  await page.getByRole("button", { name: "Sign in as the caseworker" }).click();
  await page.getByRole("button", { name: "Continue" }).waitFor();
  step("hand-off signed in as the caseworker with the demo-hint credentials");

  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Next" }).click();

  // Segment 2 — Organizational Intelligence on the worked example.
  await page.getByRole("heading", { name: "Organizational Intelligence" }).waitFor();
  await page.getByText("Case records are retained for seven years").waitFor();
  text = await bodyText();
  assert.ok(text.includes("An approval was properly recorded for this execution"), "the recorded approval is shown");
  await page.getByRole("button", { name: "Run detection" }).click();
  await page.getByText("The detection recorded this finding just now.").waitFor();
  text = await bodyText();
  assert.ok(text.includes("retention_period"), "the finding names its rule");
  assert.ok(text.includes("2027-01-01"), "the finding names the retention deadline");
  assert.ok(text.includes("What you just ran is called the Integrity Graph"), "the names arrive after the function");
  await page.locator("details.guide-depth summary").click();
  text = await bodyText();
  assert.ok(
    text.includes("aoca:retention:policy:retention:execution:purge-at-year-3"),
    "technical depth carries the finding key",
  );
  step("segment 2 ran genuine detection and rendered the retention finding");

  await page.getByRole("button", { name: "Next" }).click();

  // Segment 3 — Computational Deliberation on the licensing matter.
  await page.getByRole("heading", { name: "Computational Deliberation" }).waitFor();
  await page.getByText(matterReference).waitFor();
  await page.getByRole("button", { name: "Run a deliberation" }).click();
  await page.getByText("Structured rationale and advisor provenance recorded.").waitFor();
  text = await bodyText();
  assert.ok(text.includes("Template, not an AI model"), "the template advisor is labelled as not an AI model");
  assert.ok(text.includes("Advice is now on record. Advice cannot authorize anything."), "the segment closes on the bridge line");
  const contributions = await page.locator("article.suggestion article.suggestion").count();
  assert.ok(contributions >= 1, `at least one typed contribution rendered (saw ${contributions})`);
  step("segment 3 ran a genuine deliberation with provenance and honest labelling");

  await page.getByRole("button", { name: "Next" }).click();

  // Shell honesty over the unbuilt segments: their panels say so, and
  // skipping them produces a summary that names the skips.
  await page.getByRole("heading", { name: "Decision Authorization" }).waitFor();
  text = await bodyText();
  assert.ok(text.includes("is still being built"), "segment 4's panel states plainly that it is not built yet");
  const futureSegments = ["Decision Authorization", "Governed Execution", "Independent Verification", "Institutional Value"];
  for (const [i, name] of futureSegments.entries()) {
    await page.getByRole("heading", { name }).waitFor();
    await page.getByRole("button", { name: "Skip this step" }).click();
    if (i < futureSegments.length - 1) await page.getByRole("button", { name: "Next" }).click();
  }
  await page.getByRole("heading", { name: "Tour summary" }).waitFor();
  text = await bodyText();
  assert.ok(text.includes("A tour with skipped steps is not a completed tour."), "the summary refuses to call a skipped tour complete");
  assert.ok(text.includes("Institutional Value"), "the summary names the skipped segments");
  step("segments 4-7 are honestly unbuilt, and the summary names the skips");

  assert.deepEqual(consoleErrors, [], `browser console errors:\n${consoleErrors.join("\n")}`);
  step("no browser console errors");
  console.log("GUIDED JOURNEY E2E (SLICE A) PASSED");
} catch (error) {
  exitCode = 1;
  console.error("GUIDED JOURNEY E2E (SLICE A) FAILED:", error);
} finally {
  if (JS_COVERAGE) {
    const all = [];
    for (const pg of coveragePages) {
      try {
        all.push(...(await pg.coverage.stopJSCoverage()));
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
