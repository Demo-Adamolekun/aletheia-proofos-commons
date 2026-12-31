// The five-minute guided demo (#/guide) — the complete journey
// (build spec §10): Segments 1–7 driven end to end in a real browser
// against a real server. Assertions are on the genuine responses at
// each beat — statuses, decision values, refusal codes, verdicts —
// never on guide-internal state alone.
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
//   Segment 4: the guide drafts and submits the decision letter on
//     the licensing matter; the gate answers DENY; the reviewer
//     hand-off clears the scanner's phone-number finding and
//     approves; the gate answers PERMIT; the release executes.
//   Segment 5: the Governed Execution arc. A refused dispatch ends
//     the order it was tried on (the domain's own rule), so the arc
//     runs on two orders carrying the same intent: the first is
//     refused — self-authorization refused, then dispatch refused
//     with EXECUTION_NOT_AUTHORIZED, the five questions answered
//     from its records — and the second, authorized by the reviewer
//     before anyone runs it, executes.
//   Segment 6: the Segment-4 matter's live evidence package is
//     exported and verified in the browser (the test environment's
//     own chains are sound); a one-character tamper copy fails.
//   Segment 7: the closing comparison and the evidence-generated
//     summary, closing with the pilot call to action (Slice C).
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
const REVIEWER1 = "reviewer1@demo.invalid";
await createUserAsync(
  app.context,
  { email: REVIEWER1, displayName: "Riley Reviewer (demo)", roles: ["reviewer"], password: DEMO_PASSWORD },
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
    if (msg.type() !== "error") return;
    // "Failed to load resource" entries are the browser's network log
    // for responses the journey deliberately receives: the panels
    // discover their own progress by reading records that may not
    // exist yet (404), and the journey's central beats ARE refusals
    // (403/409). Those are asserted on screen, where they belong;
    // script errors and every other console error still fail the run.
    if (/^Failed to load resource: the server responded with a status of \d+/.test(msg.text())) return;
    consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));

  const step = (name) => console.log(`  ok - ${name}`);
  const bodyText = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
  // A mid-journey role hand-off: the panel's button opens the guide's
  // hand-off screen, which — while someone else is signed in — first
  // asks for a real sign-out, then shows the sign-in form with the
  // target's email filled and the demo-hint password arriving on its
  // own. Nothing is impersonated at any point.
  const handoffTo = async (buttonName, signInName) => {
    await page.getByRole("button", { name: buttonName }).click();
    // Two "Sign out" buttons exist on this screen: the app header's
    // and the hand-off screen's own (later in the document).
    await page.getByRole("button", { name: "Sign out" }).last().click();
    // Signing out routes the app to its sign-in page (wait for that
    // navigation to settle before going back); the tour's state
    // (including the open hand-off) lives in sessionStorage, so
    // returning to the guide resumes exactly at the hand-off form.
    await page.waitForURL(/#\/matters/, { timeout: 15000 });
    await page.goto(`${url}/#/guide`, { waitUntil: "networkidle" });
    await page.waitForFunction(
      () => (document.querySelector("#handoff-password")?.value.length ?? 0) > 0,
      null,
      { timeout: 15000 },
    );
    await page.getByRole("button", { name: signInName }).click();
  };

  // Stored-journey handling (round-2 coverage): the journey state parser
  // fails closed on every malformed shape — each variant below is placed
  // in sessionStorage before the guide loads, and each must start a fresh
  // journey at Segment 1 rather than resume a state it cannot trust. A
  // well-formed stored journey with progress resumes where it left off,
  // shows the resume banner, and the two-click restart clears it.
  // (The remounts below navigate by hash only — #/matters and back — so
  //  the guide page remounts and re-reads storage without a document
  //  reload; a reload would also orphan the V8 coverage ranges this
  //  script exists to collect.)
  await page.goto(url, { waitUntil: "networkidle" });
  const remountGuideWithStored = async (raw) => {
    await page.goto(`${url}/#/matters`, { waitUntil: "networkidle" });
    await page.evaluate((stored) => window.sessionStorage.setItem("aletheia-guide-journey", stored), raw);
    await page.goto(`${url}/#/guide`, { waitUntil: "networkidle" });
  };
  const validStored = () => ({
    version: 1,
    startedAt: new Date().toISOString(),
    currentSegment: 1,
    furthestSegment: 1,
    statuses: ["not-started", "active", "not-started", "not-started", "not-started", "not-started", "not-started", "not-started"],
    evidence: [{}, {}, {}, {}, {}, {}, {}, {}],
    segmentStartedAt: [null, new Date().toISOString(), null, null, null, null, null, null],
    handoff: null,
  });
  const malformed = [
    ["not JSON at all", "{not json"],
    ["a JSON scalar", "42"],
    ["the wrong version", JSON.stringify({ ...validStored(), version: 2 })],
    ["a non-string start time", JSON.stringify({ ...validStored(), startedAt: 42 })],
    ["a current segment out of range", JSON.stringify({ ...validStored(), currentSegment: 99 })],
    ["a furthest segment behind the current one", JSON.stringify({ ...validStored(), currentSegment: 3, furthestSegment: 2 })],
    ["a statuses array of the wrong length", JSON.stringify({ ...validStored(), statuses: [] })],
    ["an unknown status value", JSON.stringify({ ...validStored(), statuses: ["not-started", "active", "bogus", "not-started", "not-started", "not-started", "not-started", "not-started"] })],
    ["an evidence array of the wrong length", JSON.stringify({ ...validStored(), evidence: [] })],
    ["a non-object evidence entry", JSON.stringify({ ...validStored(), evidence: [{}, {}, {}, {}, {}, {}, {}, "x"] })],
    ["a segment-start array of the wrong length", JSON.stringify({ ...validStored(), segmentStartedAt: [] })],
    ["a non-string segment start", JSON.stringify({ ...validStored(), segmentStartedAt: [null, 42, null, null, null, null, null, null] })],
    ["a non-object hand-off", JSON.stringify({ ...validStored(), handoff: "x" })],
    ["a hand-off with an out-of-range segment", JSON.stringify({ ...validStored(), handoff: { returnSegment: 99, targetEmail: "a@b.invalid", targetRole: "caseworker" } })],
    ["a hand-off with a non-string target", JSON.stringify({ ...validStored(), handoff: { returnSegment: 1, targetEmail: 42, targetRole: "caseworker" } })],
  ];
  for (const [name, raw] of malformed) {
    await remountGuideWithStored(raw);
    await page.getByRole("heading", { name: "The Problem" }).waitFor();
    await page.getByRole("button", { name: "Begin — sign in as the caseworker" }).waitFor();
    step(`stored journey rejected (${name}): a fresh journey starts`);
  }
  await remountGuideWithStored(JSON.stringify(validStored()));
  await page.getByRole("heading", { name: "The Problem" }).waitFor();
  step("a well-formed stored journey at its current segment resumes as stored");
  const resumedStored = validStored();
  resumedStored.statuses[1] = "complete";
  resumedStored.statuses[2] = "skipped";
  resumedStored.currentSegment = 1;
  resumedStored.furthestSegment = 3;
  resumedStored.evidence[1] = { email: CASEWORKER };
  resumedStored.segmentStartedAt[3] = new Date().toISOString();
  await remountGuideWithStored(JSON.stringify(resumedStored));
  await page.getByRole("heading", { name: "Computational Deliberation" }).waitFor();
  await page.getByText(/Welcome back — you left off at/).waitFor();
  await page.getByRole("button", { name: "Dismiss" }).click();
  step("stored journey resumed at the first incomplete segment; resume banner dismissed");
  await page.getByRole("button", { name: "Restart the tour" }).click();
  await page.getByRole("button", { name: "Restart — clear my progress?" }).click();
  await page.getByRole("heading", { name: "The Problem" }).waitFor();
  step("two-click restart cleared the resumed journey back to Segment 1");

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

  // Segment 2, the failure and absence paths first (round-2 coverage):
  // the worked-example load failing (503 fault injection, retried to a
  // recovery), the example absent from the graph (the segment marks
  // itself incomplete and says why), the example present without its
  // recorded approval or date attributes, a detection request that
  // fails, and a detection run that returns no retention finding. Each
  // is a state the panel genuinely renders; the happy path below then
  // runs on the same segment and completes it.
  const remountGuide = async () => {
    await page.goto(`${url}/#/matters`, { waitUntil: "networkidle" });
    await page.goto(`${url}/#/guide`, { waitUntil: "networkidle" });
  };
  await page.route("**/api/v1/graph/nodes", async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Graph unavailable (synthetic fault injection)." } }) });
  });
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Organizational Intelligence" }).waitFor();
  await page.getByRole("button", { name: "Try again" }).waitFor();
  await page.unroute("**/api/v1/graph/nodes");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByText("Case records are retained for seven years").waitFor();
  step("segment 2: worked-example load failure shows a retry that recovers");
  await page.route("**/api/v1/graph/nodes", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ nodes: [] }) });
  });
  await remountGuide();
  await page.getByText(/is not present in this deployment's records/).waitFor();
  await page.getByText(/This step stopped:/).waitFor();
  await page.unroute("**/api/v1/graph/nodes");
  step("segment 2: absent worked example marks the step incomplete and says why");
  await page.route("**/api/v1/graph/nodes", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    for (const n of body.nodes ?? []) {
      if (n.attributes) {
        delete n.attributes.retentionYears;
        delete n.attributes.recordCreatedAt;
        delete n.attributes.executedAt;
      }
    }
    await route.fulfill({ response: res, json: body });
  });
  await page.route("**/api/v1/graph/nodes/*/edges", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ edges: [] }) });
  });
  await remountGuide();
  await page.getByText("No approval is recorded for this execution.").waitFor();
  await page.unroute("**/api/v1/graph/nodes");
  await page.unroute("**/api/v1/graph/nodes/*/edges");
  step("segment 2: example without recorded approval or date attributes renders its fallbacks");
  await remountGuide();
  await page.getByText("Case records are retained for seven years").waitFor();
  await page.route("**/api/v1/graph/detections", async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Detection unavailable (synthetic fault injection)." } }) });
  });
  await page.getByRole("button", { name: "Run detection" }).click();
  await page.getByText(/This step stopped:/).waitFor();
  await page.unroute("**/api/v1/graph/detections");
  step("segment 2: a failed detection request stops the step, recorded as incomplete");
  await page.route("**/api/v1/graph/detections", async (route) => {
    // A fabricated run response (no server run is executed): a completed
    // run whose detections do not include the retention finding.
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ run: { id: "run_synthetic_empty", detectedAt: new Date().toISOString(), detections: [] } }) });
  });
  await page.getByRole("button", { name: "Run detection" }).click();
  await page.getByText(/did not return the retention finding/).waitFor();
  await page.unroute("**/api/v1/graph/detections");
  step("segment 2: a detection run without the retention finding stops the step honestly");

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

  // Segment 4 — Decision Authorization. The guide drafts the decision
  // letter on the licensing matter and submits it; the gate answers
  // DENY (no approval yet, the scanner's finding uncleared).
  await page.getByRole("heading", { name: "Decision Authorization" }).waitFor();
  await page.getByRole("button", { name: "Draft and submit the decision letter" }).click();
  await page.getByText("The gate's decision: DENY").waitFor();
  text = await bodyText();
  assert.ok(text.includes("The gate denied the release"), "the denial is narrated as a record, not a dead end");
  step("segment 4 drafted and submitted the letter; the gate denied the release");

  // The reviewer hand-off: clear the scanner's phone-number finding
  // (acknowledged on the record), approve, and the gate's answer
  // changes to PERMIT because the record changed.
  await handoffTo("Continue as the reviewer", "Sign in as the reviewer");
  await page.getByRole("heading", { name: "Decision Authorization" }).waitFor();
  await page
    .locator("label.check")
    .filter({ hasText: "555-014-2287" })
    .locator("input[type=checkbox]")
    .check();
  await page.getByRole("button", { name: "Clear for release" }).click();
  await page.getByText("Redaction review recorded: cleared for release.").waitFor();
  await page
    .getByLabel("Your reasoning")
    .fill("The letter matches the recorded decision; the flagged number is the applicant's own contact number, printed on purpose.");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByText("The gate's decision: PERMIT").waitFor();
  step("segment 4's reviewer cleared the finding and approved; the gate permits");

  // Release. The reviewer signed in seconds ago, so no step-up is due.
  await page.getByRole("button", { name: "Release the decision letter" }).click();
  await page.getByRole("heading", { name: "Released" }).waitFor();
  text = await bodyText();
  assert.ok(/The action stands (executed|delivered)/.test(text), "the release settled");
  assert.ok(text.includes("What you just used is called the Proof Spine"), "the name arrives after the function");
  step("segment 4 released the decision letter");

  await page.getByRole("button", { name: "Next" }).click();

  // Segment 5 — Governed Execution. Back to the caseworker to prepare
  // the demonstration change and request the first order.
  await page.getByRole("heading", { name: "Governed Execution" }).waitFor();
  await handoffTo("Continue as the caseworker", "Sign in as the caseworker");
  await page.getByRole("heading", { name: "Governed Execution" }).waitFor();
  await page.getByRole("button", { name: "Prepare the demonstration change" }).click();
  await page.getByText(/Recorded decision: resolution:guide-demo-\d+ — closed/).waitFor();
  text = await bodyText();
  assert.ok(text.includes("State: requested"), "the first order stands requested");
  assert.ok(text.includes("Records are kept for seven years."), "the order's intent is shown");
  step("segment 5 prepared the demonstration change and requested the first order");

  // Self-authorization is refused and recorded; the order survives it
  // (a refused authorization writes no version).
  await page.getByRole("button", { name: "Try to authorize your own order" }).click();
  await page.getByRole("heading", { name: "Refused — and recorded" }).waitFor();
  text = await bodyText();
  assert.ok(text.includes("cannot authorize it"), "the self-authorization refusal is shown in the system's words");
  assert.ok(text.includes("no role bypasses the two-person rule"), "the refusal names the two-person rule");
  step("segment 5 refused self-authorization and kept the refusal on record");

  // Running the order without authorization is refused terminally,
  // and the five questions are answered from the order's own records.
  await page.getByRole("button", { name: "Try to run it anyway" }).click();
  await page.getByRole("heading", { name: "Stopped: no authorization" }).waitFor();
  text = await bodyText();
  assert.ok(text.includes("EXECUTION_NOT_AUTHORIZED"), "the dispatch refusal code is on screen");
  for (const question of ["What was prevented?", "Which requirement is unmet?", "What risk was avoided?", "Who can resolve it?", "What must happen?"]) {
    assert.ok(text.includes(question), `the blocked panel answers: ${question}`);
  }
  assert.ok(text.includes("This order is finished: a refused run ends an order"), "the panel states plainly that the refused order stands refused");
  step("segment 5 blocked the unauthorized run and answered the five questions");

  // The same change as a new order; the reviewer authorizes it before
  // anyone runs it; it executes and the record's lineage shows it.
  await page.getByRole("button", { name: "Request the same change as a new order" }).click();
  await page.getByText("State: requested").first().waitFor();
  await handoffTo("Continue as the reviewer, who can authorize", "Sign in as the reviewer");
  await page.getByRole("heading", { name: "Governed Execution" }).waitFor();
  await page.getByRole("button", { name: "Authorize this order" }).click();
  await page.getByText("State: authorized").first().waitFor();
  text = await bodyText();
  assert.ok(text.includes("Authorized. You watched the order's state change"), "the authorization beat is narrated");
  await page.getByRole("button", { name: "Run it" }).click();
  await page.getByRole("heading", { name: "Executed" }).waitFor();
  text = await bodyText();
  assert.ok(text.includes("receipt is marked"), "the receipt's confirmation strength is shown");
  assert.ok(text.includes("confirmed"), "the connector confirmed the run");
  assert.ok(text.includes("now stands at version 2"), "the record's lineage shows the executed change");
  step("segment 5 authorized the second order first, then executed it");

  await page.getByRole("button", { name: "Next" }).click();

  // Segment 6 — Independent Verification. The reviewer holds the
  // export permission; the Segment-4 matter's live package verifies
  // in the browser, and a one-character tamper copy fails.
  await page.getByRole("heading", { name: "Independent Verification" }).waitFor();
  await page.getByRole("button", { name: "Export the evidence package" }).click();
  await page.getByText(new RegExp(`Package .* · matter ${matterReference}`)).waitFor();
  await page.getByRole("button", { name: "Check it" }).click();
  await page.getByText(/Valid: 0 problems/).waitFor();
  text = await bodyText();
  assert.ok(text.includes("a live export from this deployment"), "the live export is distinguished from the laboratory's pinned sample");
  step("segment 6 exported the live package and verified it");

  await page.getByRole("button", { name: "Change one character and check again" }).click();
  await page.getByRole("heading", { name: "The tampered copy" }).waitFor();
  text = await bodyText();
  assert.ok(/Not valid: [1-9]/.test(text), "the tampered copy fails verification");
  assert.ok(text.includes("The tampered copy fails"), "the tamper beat is narrated");
  step("segment 6's one-character tamper copy failed verification");

  await page.getByRole("button", { name: "Next" }).click();

  // Segment 7 — Institutional Value. The summary is generated from
  // the journey's evidence; the comparison is structural; and the
  // closing carries the pilot call to action (Slice C: enabled once
  // the verification segment's genuine claim went live).
  await page.getByRole("heading", { name: "Institutional Value" }).waitFor();
  await page.getByRole("heading", { name: "What you did, in the tour's own evidence" }).waitFor();
  text = await bodyText();
  assert.ok(text.includes("Detection found the retention contradiction"), "the summary recaps the journey's own evidence");
  assert.ok(text.includes("Two ways to keep a record"), "the structural comparison is present");
  assert.ok(text.includes("stopped by the record itself, in front of you"), "the comparison stays structural");
  const cta = page.locator('a[href*="pilot.html"]');
  assert.equal(await cta.count(), 1, "the closing carries the pilot call to action (Slice C)");
  assert.ok((await cta.getAttribute("href")).includes("demo-adamolekun.github.io/aletheia-proofos-commons/pilot.html"), "the call to action points at the pilot program page");
  await page.getByRole("button", { name: "Finish the tour" }).click();
  await page.getByRole("heading", { name: "Tour summary" }).waitFor();
  text = await bodyText();
  assert.ok(text.includes("You completed every step of the tour."), "the summary reports the completed tour");
  step("segment 7 closed the tour from its own evidence, with the pilot call to action");

  assert.deepEqual(consoleErrors, [], `browser console errors:\n${consoleErrors.join("\n")}`);
  step("no browser console errors");
  console.log("GUIDED JOURNEY E2E (FULL JOURNEY) PASSED");
} catch (error) {
  exitCode = 1;
  console.error("GUIDED JOURNEY E2E (FULL JOURNEY) FAILED:", error);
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
