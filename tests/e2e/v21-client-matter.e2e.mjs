// v21 client-coverage follow-up, file 1: the Matter + Action workflows.
//
// Drives the built web client through the parts the main workflow and the
// Security/reset e2e do not reach: matter editing, blank + suggestion drafts
// (human recommendation), redaction request-changes/clear, approval
// reject/withdraw/approve, proposer note, withdraw-to-draft, admin execute
// (denied: admin holds no executor role), consent record/revoke with every
// status and method, evidence downloads + finalize, the ethical-wall ACL tab,
// matter load errors, and the Spanish locale. A second, third-party action
// is executed and then HALTED at dispatch by revoking its consent before
// dispatch runs: the app is opened with worker:false, so nothing dispatches
// until the test calls app.tick() — the revoke always lands first.
//
// Run (from the repo root, after `npm run build` with the non-minified
// coverage bundle swapped into dist/web/assets/app.js):
//   ALETHEIA_E2E_JS_COVERAGE=1 \
//   ALETHEIA_E2E_JS_COVERAGE_OUT=evidence/v21/client-js-coverage-matter.json \
//   node tests/e2e/v21-client-matter.e2e.mjs
//
// Chromium only (JS coverage is a CDP feature). Synthetic data only.
// Direct API calls below (page.context().request with the session CSRF
// token) are setup only: they record a human recommendation and two
// date-edge consents the UI cannot express; every covered UI state is
// reached through the browser.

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
const dir = mkdtempSync(join(tmpdir(), "aletheia-e2e-v21-matter-"));

const { app } = await openE2EServer({
  root,
  env: { ALETHEIA_DATA_DIR: dir, ALETHEIA_INSTITUTION_NAME: "Matter Coverage (synthetic)" },
  options: { passwordHash: { N: 1024, r: 8, p: 1 }, cookieSecure: false },
  admin: { email: "admin@demo.invalid", displayName: "Alex Admin", password: PASSWORD },
  worker: false,
  logger: jsonLogger(process.stdout, true),
});
const sys = { kind: "system", userId: null };
const users = {};
for (const [email, name, roles] of [
  ["dana@demo.invalid", "Dana Admin", ["admin"]],
  ["casey@demo.invalid", "Casey Caseworker", ["caseworker"]],
  ["riley@demo.invalid", "Riley Reviewer", ["reviewer"]],
  ["robin@demo.invalid", "Robin Reviewer", ["reviewer"]],
  ["avery@demo.invalid", "Avery Auditor", ["auditor"]],
  ["sam@demo.invalid", "Sam Dual", ["caseworker", "reviewer"]],
]) {
  users[email] = await createUserAsync(app.context, { email, displayName: name, roles, password: PASSWORD }, sys);
}
const { url } = await app.listen(0, "127.0.0.1");
console.log(`server ${url}`);

const JS_COVERAGE = process.env.ALETHEIA_E2E_JS_COVERAGE === "1";
const JS_COVERAGE_OUT =
  process.env.ALETHEIA_E2E_JS_COVERAGE_OUT ?? join(root, "evidence", "v21", "client-js-coverage-matter.json");
if (!JS_COVERAGE) throw new Error("this script only exists to collect JS coverage: set ALETHEIA_E2E_JS_COVERAGE=1");

const browser = await chromium.launch();
const consoleErrors = [];
const coveragePages = [];
async function newPage() {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  coveragePages.push(page);
  // Expected fail-closed responses: 404 (nonexistent matter, wall-denied
  // matter, bogus ACL grant), 400/401/403/503 as in v21-client-coverage.
  page.on("console", (m) => m.type() === "error" && !/status of (400|401|403|404|503)/.test(m.text()) && consoleErrors.push(m.text()));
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
// Fresh authentication (step-up) so protected calls (execute, schedule,
// TOTP, WebAuthn) are not refused as stale.
async function stepUp(page) {
  await page.goto(`${url}/#/security`);
  await page.getByRole("heading", { name: "Security" }).waitFor();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByText(/Confirmed until/).waitFor();
}
// Direct API call with the page's session (setup only: a human
// recommendation and date-edge consents the UI cannot express).
async function api(page, method, path, body) {
  const req = page.context().request;
  const sess = await req.get(`${url}/api/auth/session`);
  const { csrfToken } = await sess.json();
  const res = await req.fetch(`${url}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
    data: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok()) throw new Error(`${method} ${path} -> ${res.status()}: ${text}`);
  return text ? JSON.parse(text) : null;
}
// Hash-routed app: goto() to the URL the page is already on is a no-op
// (same-document navigation, no reload, no re-fetch). Reload instead.
async function nav(page, target) {
  if (page.url() === target) await page.reload();
  else await page.goto(target);
}
const step = (n) => console.log(`  ✓ ${n}`);

let exitCode = 0;
try {
  // 1. Auditor sees an empty Matters list with no create affordance.
  const au = await session("avery@demo.invalid");
  await au.locator(".empty").waitFor();
  assert.equal(await au.getByRole("button", { name: "Open a matter" }).count(), 0);
  step("auditor: empty matters list, no create button");

  // 2. Caseworker opens a matter; edits it; cancels an edit.
  const cw = await session("casey@demo.invalid");
  await cw.getByRole("button", { name: "Open a matter" }).first().click();
  await cw.getByLabel("Title").fill("SYNTHETIC: Notice to quit, no heat");
  await cw.locator("#m-category").selectOption("immigration");
  await cw.getByLabel("Client name").fill("Jordan Example");
  await cw.getByLabel("What happened").fill("Tenant reported no heat for three weeks and then received a 14-day notice to quit. Synthetic.");
  await cw.getByRole("button", { name: "Open matter" }).click();
  await cw.locator(".doc-title").waitFor();
  const matterUrl = cw.url();
  const matterId = matterUrl.split("/matters/")[1].split("/")[0];
  await cw.getByText("No actions yet.").waitFor();
  await cw.getByText("No suggestions recorded.").waitFor();
  step("caseworker opened a matter (work tab empty states)");
  await cw.getByRole("button", { name: "Edit", exact: true }).click();
  await cw.locator("#e-title").fill("SYNTHETIC: Notice to quit, no heat (edited)");
  await cw.getByRole("button", { name: "Save changes" }).click();
  // The save notice lives inside the edit form, which unmounts on success;
  // the changed title is the durable proof the save landed.
  await cw.locator(".doc-title", { hasText: "(edited)" }).waitFor();
  await cw.getByRole("button", { name: "Edit", exact: true }).click();
  await cw.getByRole("button", { name: "Cancel" }).click();
  step("matter edited and saved; edit cancelled");

  // 3. Dual-role Sam proposes an action: the proposer note shows for a
  // proposer who also holds the approve permission.
  const sam = await session("sam@demo.invalid");
  await nav(sam, matterUrl);
  await sam.getByRole("button", { name: "Draft an action" }).click();
  await sam.getByLabel("Title").fill("Sam draft — intake note");
  await sam.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await sam.getByLabel("Document to release").fill("Dear Jordan Example, intake note. Synthetic text.");
  await sam.getByRole("button", { name: "Save draft" }).click();
  await sam.getByRole("button", { name: "Submit for approval" }).click();
  await sam.getByText("You proposed this action, so another reviewer must decide.").waitFor();
  const samActionUrl = sam.url();
  step("dual-role proposer sees the proposer note");

  // 4. Blank draft: type switching re-derives the recipient kind; cancel;
  // re-draft and save. Document has a phone-number finding.
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.locator("#a-type").selectOption("release_records_to_third_party");
  assert.equal(await cw.locator("#a-rkind").inputValue(), "third_party");
  await cw.locator("#a-type").selectOption("send_client_notice");
  assert.equal(await cw.locator("#a-rkind").inputValue(), "client");
  await cw.getByLabel("Title").fill("Notice to quit — heat");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, please call us at 555-201-3344 about the heating. Synthetic text.");
  await cw.getByRole("button", { name: "Cancel" }).click();
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Notice to quit — heat");
  await cw.getByLabel("Address (email or URL)").fill("jordan@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jordan Example, please call us at 555-201-3344 about the heating. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).waitFor();
  const action1Url = cw.url();
  // Gate preview: consent is not required for a client notice.
  await cw.getByText("Not required by policy").waitFor();
  step("blank draft with type switching; gate preview shows consent not required");

  // 5. Reviewer asks for changes on the phone finding; caseworker redacts
  // it; reviewer clears; reject, withdraw, re-approve.
  const rv = await session("riley@demo.invalid");
  await nav(rv, action1Url);
  await rv.locator("label.check", { hasText: "555-201-3344" }).locator("input").check();
  await rv.getByLabel("Notes").fill("Please redact the phone number.");
  await rv.getByRole("button", { name: "Request changes" }).click();
  await rv.getByText("Changes requested.").waitFor();
  await rv.getByText("Changes required").waitFor();
  await nav(cw, action1Url);
  await cw.locator("mark.finding").first().click();
  await cw.getByRole("button", { name: /Redact selected/ }).click();
  await cw.getByText("Redacted.").waitFor();
  // Edit the text as a new revision, then submit again.
  await cw.locator("details summary", { hasText: "Edit the text" }).click();
  await cw.getByLabel("Document text").fill("Dear Jordan Example, please contact us about the heating. Synthetic text. Updated.");
  await cw.getByRole("button", { name: "Save changes" }).click();
  await cw.getByText("Saved as a new revision.").waitFor();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  step("redaction requested, applied, text revised and resubmitted");
  await nav(rv, action1Url);
  await rv.getByText("The automated scan found nothing to flag.").waitFor();
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  await rv.getByLabel("Your reasoning").fill("Wording is not right yet.");
  await rv.getByRole("button", { name: "Reject", exact: true }).click();
  await rv.getByText("Rejected.", { exact: true }).waitFor();
  await rv.getByText("Rejected", { exact: true }).first().waitFor();
  const rb = await session("robin@demo.invalid");
  await nav(rb, action1Url);
  await rb.getByLabel("Your reasoning").fill("Accurate statement of the client's options.");
  await rb.getByRole("button", { name: "Approve", exact: true }).click();
  await rb.getByText("Approved.", { exact: true }).waitFor();
  rb.once("dialog", (d) => d.accept("Withdrawing to re-check the wording."));
  await rb.getByRole("button", { name: "Withdraw" }).click();
  await rb.getByText("Decision withdrawn.").waitFor();
  await rb.getByText("Withdrawn", { exact: true }).first().waitFor();
  await rb.getByLabel("Your reasoning").fill("Confirmed after re-check.");
  await rb.getByRole("button", { name: "Approve", exact: true }).click();
  await rb.getByText("Approved.", { exact: true }).waitFor();
  step("reviewer reject, second reviewer approve, withdraw, re-approve");

  // 6. Proposer withdraws to draft and resubmits; admin execute is denied
  // (admin holds no executor role); caseworker executes and it delivers.
  await nav(cw, action1Url);
  await cw.getByRole("button", { name: "Withdraw to edit" }).click();
  await cw.getByText("Withdrawn to draft.").waitFor();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  // Withdrawing voided the earlier approvals and the redaction review
  // (both are per-revision), so Riley clears again and Robin approves again.
  await nav(rv, action1Url);
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  await nav(rb, action1Url);
  await rb.getByLabel("Your reasoning").fill("Re-approved after the withdraw and resubmit.");
  await rb.getByRole("button", { name: "Approve", exact: true }).click();
  await rb.getByText("Approved.", { exact: true }).waitFor();
  const ad = await session("admin@demo.invalid");
  await ad.goto(action1Url);
  await stepUp(ad);
  await ad.goto(action1Url);
  await ad.getByRole("button", { name: "Execute as administrator" }).click();
  await ad.getByText("Not released. The decision and its reasons were recorded.").waitFor();
  await ad.getByText("Your role cannot release this kind of action under the policy.").first().waitFor();
  step("admin execute denied (no executor role)");
  await stepUp(cw);
  await nav(cw, action1Url);
  await cw.getByText("Every condition is met.").waitFor();
  await cw.getByRole("button", { name: "Release to Jordan Example" }).click();
  await cw.getByText(/Released\. Authorization will be checked once more|Released and delivered/).first().waitFor();
  await app.tick();
  await cw.locator(".status", { hasText: "Delivered" }).first().waitFor({ timeout: 20000 });
  await cw.locator(".receipt").getByText("Signed receipt").waitFor();
  await cw.getByText("Released and delivered. The signed receipt is below.").waitFor();
  step("caseworker executed; action delivered");
  // Replay + evaluation details on the delivered action.
  await nav(rv, action1Url);
  await rv.getByRole("button", { name: "Replay" }).first().click();
  await rv.getByText("Replay matched the recorded decision.").waitFor();
  await rv.getByRole("button", { name: "Details" }).first().click();
  await rv.getByText(/Stored hash/).waitFor();
  await rv.getByText(/signature check: valid/).waitFor();
  step("reviewer replayed; evaluation details shown (signature valid)");

  // 7. Human recommendation -> third-party draft with a blocking SSN finding.
  await api(cw, "POST", `/api/matters/${matterId}/recommendations`, {
    summary: "Release the tenancy file to the housing authority",
    rationale: "The authority asked for the file to decide the benefit claim.",
    proposedActionType: "release_records_to_third_party",
    proposedRecipientKind: "third_party",
    draftContent: "Dear Housing Authority, the client's file follows. SSN 078-05-1120. Synthetic text.",
    risks: ["Contains the client's Social Security number", "Contains a phone number"],
  });
  await nav(cw, matterUrl);
  await cw.getByText("Entered by staff").waitFor();
  await cw.getByText("Contains the client's Social Security number").waitFor();
  await cw.getByRole("button", { name: "Use as a draft" }).click();
  await cw.getByText("Draft an action from this suggestion").waitFor();
  assert.equal(await cw.locator("#a-type").inputValue(), "release_records_to_third_party");
  assert.equal(await cw.locator("#a-rkind").inputValue(), "third_party");
  await cw.getByLabel("Recipient name").fill("Housing Authority");
  await cw.getByLabel("Address (email or URL)").fill("housing@example.invalid");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).waitFor();
  const action2Url = cw.url();
  step("human recommendation adopted as a third-party draft (blocking SSN)");
  await nav(rv, action2Url);
  const ssnBox = rv.locator("label.check", { hasText: "078-05-1120" }).locator("input");
  assert.equal(await ssnBox.isDisabled(), true, "blocking finding cannot be acknowledged");
  assert.equal(await rv.getByRole("button", { name: "Clear for release" }).isDisabled(), true);
  await rv.getByLabel("Notes").fill("The SSN must be redacted first.");
  await rv.getByRole("button", { name: "Request changes" }).click();
  await rv.getByText("Changes requested.").waitFor();
  await nav(cw, action2Url);
  await cw.locator("mark.finding").first().click();
  await cw.getByRole("button", { name: /Redact selected/ }).click();
  await cw.getByText("Redacted.").waitFor();
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  await nav(rv, action2Url);
  await rv.getByRole("button", { name: "Clear for release" }).click();
  await rv.getByText("Redaction review recorded.").waitFor();
  step("blocking SSN forced changes; redacted; cleared");

  // 8. Recipient-specific consent (electronic, expiring), two approvals,
  // execute as reviewer, then revoke the consent before the worker tick:
  // dispatch halts.
  await nav(cw, matterUrl);
  await cw.getByRole("tab", { name: /Client consent/ }).click();
  await cw.getByLabel("Person giving consent").fill("Jordan Example");
  await cw.getByLabel("Release records to a third party").check();
  await cw.getByLabel("Limited to one recipient").check();
  await cw.locator("#c-rkind").selectOption("third_party");
  await cw.locator("#c-rname").fill("Housing Authority");
  await cw.locator("#c-raddr").fill("housing@example.invalid");
  await cw.locator("#c-method").selectOption("electronic");
  await cw.getByLabel("Evidence reference").fill("Signed form C-12 (synthetic)");
  await cw.locator("#c-expires").fill("2027-06-01T00:00");
  await cw.getByRole("button", { name: "Record consent" }).click();
  await cw.getByText("Consent recorded.", { exact: true }).waitFor();
  await cw.locator("table").getByText("Housing Authority (housing@example.invalid)").waitFor();
  await nav(rv, action2Url);
  await rv.getByLabel("Your reasoning").fill("File is complete once the SSN is out.");
  await rv.getByRole("button", { name: "Approve", exact: true }).click();
  await rv.getByText("Approved.", { exact: true }).waitFor();
  await nav(rb, action2Url);
  await rb.getByLabel("Your reasoning").fill("Second approval: recipient and consent check out.");
  await rb.getByRole("button", { name: "Approve", exact: true }).click();
  await rb.getByText("Approved.", { exact: true }).waitFor();
  await stepUp(rb);
  await nav(rb, action2Url);
  await rb.getByText("Every condition is met.").waitFor();
  await rb.getByRole("button", { name: "Release to Housing Authority" }).click();
  await rb.getByText(/Released\. Authorization will be checked once more|Released and delivered/).first().waitFor();
  await rb.getByText(/waiting to send/).waitFor();
  step("third-party action executed; dispatch waiting (worker interval 30 s)");
  await nav(cw, matterUrl);
  await cw.getByRole("tab", { name: /Client consent/ }).click();
  cw.once("dialog", (d) => d.accept("Client withdrew consent."));
  await cw.getByRole("button", { name: "Record withdrawal" }).click();
  await cw.getByText("Consent withdrawn.").waitFor();
  await cw.getByText("Client withdrew consent.").waitFor();
  await app.tick();
  step("consent revoked before dispatch; dispatch driven explicitly");
  await nav(rb, action2Url);
  await rb.locator(".status", { hasText: "Halted" }).first().waitFor({ timeout: 30000 });
  await rb.getByText("Halted: authorization no longer held at the moment of sending.").waitFor();
  await rb.getByText("Halted", { exact: true }).first().waitFor();
  step("dispatch halted; HALTED receipt recorded");

  // 9. Consent tab: every status and method.
  // 9a. Revoke prompt dismissed: the consent stays.
  await api(cw, "POST", `/api/matters/${matterId}/consents`, {
    subjectName: "Jordan Example", scope: ["submit_agency_filing"], recipient: null,
    method: "verbal_recorded", evidenceReference: "Recorded call 2026-11-23 (synthetic)",
    grantedAt: null, expiresAt: null,
  });
  await nav(cw, matterUrl);
  await cw.getByRole("tab", { name: /Client consent/ }).click();
  await cw.getByText("Recorded call 2026-11-23 (synthetic)").waitFor();
  cw.once("dialog", (d) => d.dismiss());
  await cw.getByRole("button", { name: "Record withdrawal" }).first().click();
  await cw.locator("table").getByText("Recorded call 2026-11-23 (synthetic)").waitFor();
  // 9b. Not-yet-valid (granted 30 s in the future) and expired consents.
  const soon = new Date(Date.now() + 30000).toISOString();
  await api(cw, "POST", `/api/matters/${matterId}/consents`, {
    subjectName: "Jordan Example", scope: ["send_client_notice"], recipient: null,
    method: "written", evidenceReference: "Future consent (synthetic)",
    grantedAt: soon, expiresAt: null,
  });
  await api(cw, "POST", `/api/matters/${matterId}/consents`, {
    subjectName: "Jordan Example", scope: ["send_client_notice"], recipient: null,
    method: "written", evidenceReference: "Old consent (synthetic)",
    grantedAt: "2020-01-01T00:00:00.000Z", expiresAt: "2020-06-01T00:00:00.000Z",
  });
  await nav(cw, matterUrl);
  await cw.getByRole("tab", { name: /Client consent/ }).click();
  await cw.getByText("Not yet in effect").waitFor();
  await cw.getByText("Expired").waitFor();
  await cw.getByText("Withdrawn").waitFor();
  await cw.getByText("In effect").first().waitFor();
  step("consent tab: active / revoked / expired / not-yet-valid; all methods");

  // 10. Evidence tab: hashes-only download, evaluations (PERMIT with no
  // reasons, dispatch DENY with reasons), receipts DELIVERED + HALTED,
  // replays; the caseworker sees the export control but, holding no
  // evidence.export permission, is refused by name when they try it
  // (walkthrough fix, 2026-12-30 — the control is never silently
  // absent); reviewer closes the matter.
  await nav(cw, matterUrl);
  await cw.getByRole("tab", { name: "Evidence" }).click();
  await cw.getByText(/Exporting evidence is a permissioned act/).waitFor();
  assert.equal(await cw.getByRole("button", { name: "Download evidence package" }).count(), 1);
  await cw.getByRole("button", { name: "Download evidence package" }).click();
  await cw.getByText("Your role does not permit this action.").waitFor();
  await cw.getByText("Not yet closed.").waitFor();
  await nav(rv, matterUrl);
  await rv.getByRole("tab", { name: "Evidence" }).click();
  const [hashesDownload] = await Promise.all([
    rv.waitForEvent("download"),
    rv.getByRole("button", { name: "Download without document text" }).click(),
  ]);
  assert.ok(hashesDownload.suggestedFilename().includes("hashes-only"));
  await rv.getByText("Re-check before sending").first().waitFor();
  await rv.getByText("All conditions met").first().waitFor();
  await rv.getByText("halted").first().waitFor();
  await rv.getByText("Matched").waitFor();
  step("evidence tab: hashes-only download, DENY/PERMIT evaluations, receipts");

  // 11. Ethical-wall ACL tab: enable, grant until no candidates remain
  // (input fallback), revoke, wall-on denial for an unlisted auditor.
  await nav(ad, matterUrl);
  await ad.getByRole("tab", { name: "Access" }).click();
  await ad.getByRole("button", { name: "Enable ethical wall" }).click();
  await ad.getByText("Ethical wall is on.").waitFor();
  const allUsers = await api(ad, "GET", "/api/admin/users");
  const alexId = allUsers.users.find((u) => u.email === "admin@demo.invalid").id;
  for (const id of [users["riley@demo.invalid"].id, users["robin@demo.invalid"].id, users["avery@demo.invalid"].id, users["dana@demo.invalid"].id, users["sam@demo.invalid"].id, alexId]) {
    await ad.locator("#acl-user").selectOption(id);
    await ad.getByRole("button", { name: "Grant access" }).click();
    await ad.getByText("Access granted.").waitFor();
  }
  // No candidates left: the grant form falls back to a free-text input.
  await ad.locator("#acl-user").waitFor();
  assert.equal(await ad.locator("#acl-user").getAttribute("placeholder"), "usr_…");
  await ad.locator("#acl-user").fill("usr_does_not_exist");
  await ad.getByRole("button", { name: "Grant access" }).click();
  await ad.getByText(/was not found|does not exist|not found/i).waitFor();
  await ad.locator("li", { hasText: "Riley Reviewer" }).getByRole("button", { name: "Revoke" }).click();
  await ad.getByText("Access revoked.").waitFor();
  await ad.locator("li", { hasText: "Avery Auditor" }).getByRole("button", { name: "Revoke" }).click();
  await ad.getByText("Access revoked.").waitFor();
  await nav(au, matterUrl);
  await au.getByText(/was not found|cannot see|not found|access/i).waitFor();
  await au.getByRole("button", { name: "Try again" }).click();
  await nav(ad, matterUrl);
  await ad.getByRole("tab", { name: "Access" }).click();
  await ad.locator("#acl-user").selectOption(users["avery@demo.invalid"].id);
  await ad.getByRole("button", { name: "Grant access" }).click();
  await ad.getByText("Access granted.").waitFor();
  await nav(au, matterUrl);
  await au.locator(".doc-title").waitFor();
  await ad.getByRole("button", { name: "Disable ethical wall" }).click();
  await ad.getByText("Ethical wall is off").waitFor();
  step("ethical wall: enable, grant, fallback input, revoke, wall-on denial, re-grant, disable");
  // ACL as a caseworker: no manage controls, ids shown instead of names.
  await nav(cw, matterUrl);
  await cw.getByRole("tab", { name: "Access" }).click();
  assert.equal(await cw.getByRole("button", { name: "Enable ethical wall" }).count(), 0);
  assert.equal(await cw.getByRole("button", { name: "Grant access" }).count(), 0);
  step("ACL tab as caseworker: read-only");

  // Close the matter now (ACL work needed it open). Sam's draft is still
  // open, and finalize refuses with open actions: cancel it first.
  await nav(sam, samActionUrl);
  sam.once("dialog", (d) => d.accept("No longer needed."));
  await sam.getByRole("button", { name: "Cancel this action" }).click();
  await sam.locator(".status", { hasText: "Cancelled" }).first().waitFor();
  await nav(rv, matterUrl);
  await rv.getByRole("tab", { name: "Evidence" }).click();
  await rv.getByLabel("Closing note").fill("Client advised; notice delivered; third-party release halted after consent was withdrawn. Synthetic.");
  await rv.getByRole("button", { name: "Close and seal matter" }).click();
  await rv.getByText("Matter closed and sealed.").waitFor();
  await rv.getByText(/The chain is sealed at event/).waitFor();
  step("matter sealed after cancelling the open draft");

  // 12. Matter load error + retry; timeline tab.
  await au.goto(`${url}/#/matters/mtr_does_not_exist`);
  await au.getByRole("button", { name: "Try again" }).waitFor();
  await au.getByRole("button", { name: "Try again" }).click();
  await nav(au, matterUrl);
  await au.getByRole("tab", { name: "Timeline" }).click();
  await au.getByText(/Hash chain intact/).waitFor();
  step("matter load error + retry; timeline chain intact");

  // 13. Spanish locale, then back to English.
  await nav(cw, matterUrl);
  await cw.getByRole("button", { name: "ES", exact: true }).first().click();
  await cw.getByRole("heading", { name: "Casos" }).waitFor({ timeout: 10000 }).catch(() => {});
  await nav(cw, matterUrl);
  await cw.locator(".doc-title").waitFor();
  await nav(cw, action1Url);
  await cw.locator(".doc-title").waitFor();
  await cw.getByRole("button", { name: "EN", exact: true }).first().click();
  await cw.goto(`${url}/#/matters`);
  await cw.getByRole("heading", { name: "Matters" }).waitFor();
  step("Spanish locale visited (matter + action pages), back to English");

  // 14. Walkthrough fixes (2026-12-30): direct navigation between
  // matters (and between actions) never shows the previous record under
  // the new URL — while the addressed record loads, the page shows the
  // loading state; and the Audit view tells a role with no audit access
  // which roles may view it, instead of mounting a tab whose only
  // outcome is the server's bare refusal. The addressed record's GET is
  // held at the route so the intermediate state is observed, not raced.
  const matter2 = await api(cw, "POST", "/api/matters", {
    title: "SYNTHETIC: Second matter for navigation", category: "housing",
    clientName: "Jamie Example", description: "Synthetic navigation target.", isSynthetic: true,
  });
  const matter2Url = `${url}/#/matters/${matter2.matter.id}`;
  await nav(cw, matterUrl);
  await cw.locator(".doc-title").waitFor();
  let releaseMatter2;
  const matter2Held = new Promise((r) => { releaseMatter2 = r; });
  await cw.route(`**/api/matters/${matter2.matter.id}`, async (route) => {
    await matter2Held;
    await route.continue();
  });
  await cw.goto(matter2Url);
  await cw.getByText("Loading matter…").waitFor();
  assert.equal(await cw.locator(".doc-title").count(), 0);
  releaseMatter2();
  await cw.locator(".doc-title").waitFor();
  await cw.getByText("SYNTHETIC: Second matter for navigation").waitFor();
  await cw.unroute(`**/api/matters/${matter2.matter.id}`);
  const action2Id = action2Url.split("/actions/")[1];
  await nav(cw, action1Url);
  await cw.locator(".doc-title").waitFor();
  let releaseAction2;
  const action2Held = new Promise((r) => { releaseAction2 = r; });
  await cw.route(`**/api/actions/${action2Id}`, async (route) => {
    await action2Held;
    await route.continue();
  });
  await cw.goto(action2Url);
  await cw.getByText("Loading action…").waitFor();
  assert.equal(await cw.locator(".doc-title").count(), 0);
  releaseAction2();
  await cw.locator(".doc-title").waitFor();
  await cw.unroute(`**/api/actions/${action2Id}`);
  step("navigation: the displayed matter/action always matches the URL (loading state, never the previous record)");
  await cw.goto(`${url}/#/audit`);
  await cw.getByText(/The audit trail is available to administrators and auditors/).waitFor();
  step("audit view: a role with no audit access is told which roles may view it");
  // Admin page under restricted roles (round-2 coverage): the tab list is
  // built from the signed-in role's permissions, so a caseworker (no admin
  // permissions at all — the tab list is empty and the page falls back to
  // the keys panel, whose own load is refused) and a reviewer (a subset)
  // render different tab combinations from the administrator's full set.
  await cw.goto(`${url}/#/admin`);
  await cw.getByRole("heading", { name: "Administration" }).waitFor();
  assert.equal(await cw.getByRole("tab").count(), 0, "caseworker sees no admin tabs");
  step("admin view: a role with no admin permissions gets the fallback panel and no tabs");
  await rv.goto(`${url}/#/admin`);
  await rv.getByRole("heading", { name: "Administration" }).waitFor();
  step(`admin view: reviewer renders a permission-scoped tab set (${await rv.getByRole("tab").count()} tabs)`);
  await au.goto(`${url}/#/admin`);
  await au.getByRole("heading", { name: "Administration" }).waitFor();
  step(`admin view: auditor renders a permission-scoped tab set (${await au.getByRole("tab").count()} tabs)`);

  // 15. Walkthrough fixes (2026-12-30), the progress and failure paths:
  // the advisor and deliberation buttons show their in-progress label
  // while the request is in flight (requests held at the route so the
  // busy state is observed, not raced); the Work-tab sections whose
  // loading state the fix changed show their error state with a retry
  // when their request fails (503 fault injection — the same fail-closed
  // response class these scripts already expect); the preflight button
  // shows its running label and its history list has the same error
  // state; and a release attempt whose execution call fails refreshes
  // the gate checklist beside the error instead of leaving it stale.
  await nav(cw, matter2Url);
  await cw.locator(".doc-title").waitFor();
  let releaseGenerate;
  const generateHeld = new Promise((r) => { releaseGenerate = r; });
  await cw.route(`**/api/matters/${matter2.matter.id}/recommendations/generate`, async (route) => {
    await generateHeld;
    await route.continue();
  });
  await cw.getByRole("button", { name: "Get a template suggestion" }).click();
  await cw.getByRole("button", { name: "Generating a suggestion…" }).waitFor();
  releaseGenerate();
  await cw.getByText("Suggestion recorded.").waitFor();
  await cw.unroute(`**/api/matters/${matter2.matter.id}/recommendations/generate`);
  step("advisor generation shows its in-progress label while in flight");
  await cw.route(`**/api/matters/${matter2.matter.id}/recommendations/generate`, async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Suggestions unavailable (synthetic fault injection)." } }) });
  });
  await cw.getByRole("button", { name: "Get a template suggestion" }).click();
  await cw.getByText("Suggestions unavailable (synthetic fault injection).").waitFor();
  await cw.getByRole("button", { name: "Get a template suggestion" }).waitFor();
  await cw.unroute(`**/api/matters/${matter2.matter.id}/recommendations/generate`);
  step("advisor generation failure: the error is shown and the button is usable again");
  let releaseDelib;
  const delibHeld = new Promise((r) => { releaseDelib = r; });
  await cw.route(`**/api/matters/${matter2.matter.id}/deliberations`, async (route) => {
    if (route.request().method() === "POST") await delibHeld;
    await route.continue();
  });
  await cw.getByRole("button", { name: "Run a template deliberation" }).click();
  await cw.getByRole("button", { name: "Running the deliberation…" }).waitFor();
  releaseDelib();
  await cw.getByText("Deliberation recorded.").waitFor();
  await cw.unroute(`**/api/matters/${matter2.matter.id}/deliberations`);
  step("deliberation run shows its in-progress label while in flight");
  await cw.getByRole("button", { name: "View the six contributions" }).first().click();
  await cw.getByRole("button", { name: "Hide contributions" }).first().waitFor();
  step("deliberation entry expands to its six contributions");
  await cw.route(`**/api/matters/${matter2.matter.id}/deliberations`, async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Deliberations unavailable (synthetic fault injection)." } }) });
    } else await route.continue();
  });
  await cw.getByRole("button", { name: "Run a template deliberation" }).click();
  await cw.getByText("Deliberations unavailable (synthetic fault injection).").first().waitFor();
  await cw.unroute(`**/api/matters/${matter2.matter.id}/deliberations`);
  step("deliberation failure: the error is shown beside the recorded deliberation");
  await cw.route(`**/api/matters/${matter2.matter.id}/deliberations`, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Deliberations unavailable (synthetic fault injection)." } }) });
    } else await route.continue();
  });
  await cw.route(`**/api/matters/${matter2.matter.id}/control-coverage`, async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Control coverage unavailable (synthetic fault injection)." } }) });
  });
  await nav(cw, matter2Url);
  await cw.getByText("Deliberations unavailable (synthetic fault injection).").waitFor();
  await cw.getByText("Control coverage unavailable (synthetic fault injection).").waitFor();
  await cw.unroute(`**/api/matters/${matter2.matter.id}/deliberations`);
  await cw.unroute(`**/api/matters/${matter2.matter.id}/control-coverage`);
  await cw.locator(".notice-error", { hasText: "Deliberations unavailable" }).getByRole("button", { name: "Try again" }).click();
  await cw.getByText(/Input snapshot/).first().waitFor();
  await cw.locator(".notice-error", { hasText: "Control coverage unavailable" }).getByRole("button", { name: "Try again" }).click();
  await cw.locator(".notice-error", { hasText: "Control coverage unavailable" }).waitFor({ state: "detached" });
  step("work-tab sections: deliberation and control-coverage error states offer a retry that recovers");
  await au.route(`**/api/matters/${matter2.matter.id}/refusals`, async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Refusals unavailable (synthetic fault injection)." } }) });
  });
  await nav(au, matter2Url);
  await au.getByText("Refusals unavailable (synthetic fault injection).").waitFor();
  await au.unroute(`**/api/matters/${matter2.matter.id}/refusals`);
  await au.locator(".notice-error", { hasText: "Refusals unavailable" }).getByRole("button", { name: "Try again" }).click();
  await au.getByText("Nothing has been refused on this matter.").waitFor();
  step("refusals section: error state offers a retry that recovers");
  await nav(cw, matter2Url);
  await cw.locator(".doc-title").waitFor();
  await cw.getByRole("button", { name: "Draft an action" }).click();
  await cw.getByLabel("Title").fill("Heat notice — follow-up");
  await cw.getByLabel("Address (email or URL)").fill("jamie@example.invalid");
  await cw.getByLabel("Document to release").fill("Dear Jamie Example, we are following up on the heating report. Synthetic text.");
  await cw.getByRole("button", { name: "Save draft" }).click();
  await cw.getByRole("button", { name: "Submit for approval" }).waitFor();
  const action3Url = cw.url();
  const action3Id = action3Url.split("/actions/")[1];
  let releaseSubmit;
  const submitHeld = new Promise((r) => { releaseSubmit = r; });
  await cw.route(`**/api/actions/${action3Id}/submit`, async (route) => {
    await submitHeld;
    await route.continue();
  });
  await cw.getByRole("button", { name: "Submit for approval" }).click();
  await cw.getByRole("button", { name: "Submitting…" }).waitFor();
  releaseSubmit();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  await cw.unroute(`**/api/actions/${action3Id}/submit`);
  step("submit shows its in-progress label while in flight");
  let releasePreflight;
  const preflightHeld = new Promise((r) => { releasePreflight = r; });
  await cw.route(`**/api/actions/${action3Id}/preflights`, async (route) => {
    if (route.request().method() === "POST") await preflightHeld;
    await route.continue();
  });
  await cw.getByRole("button", { name: "Run preflight" }).click();
  await cw.getByRole("button", { name: "Running preflight…" }).waitFor();
  releasePreflight();
  await cw.getByText("Preflight recorded.").waitFor();
  await cw.unroute(`**/api/actions/${action3Id}/preflights`);
  // The recorded preflight lists as current, predicting the block the
  // missing approval causes.
  await cw.getByText("Would be blocked").waitFor();
  step("preflight run shows its in-progress label while in flight; the recorded preflight lists");
  await cw.route(`**/api/actions/${action3Id}/preflights`, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Preflight history unavailable (synthetic fault injection)." } }) });
    } else await route.continue();
  });
  await nav(cw, action3Url);
  await cw.getByText("Preflight history unavailable (synthetic fault injection).").waitFor();
  await cw.unroute(`**/api/actions/${action3Id}/preflights`);
  await cw.locator(".notice-error", { hasText: "Preflight history unavailable" }).getByRole("button", { name: "Try again" }).click();
  await cw.locator(".notice-error", { hasText: "Preflight history unavailable" }).waitFor({ state: "detached" });
  step("preflight history: error state offers a retry that recovers");
  await cw.route(`**/api/actions/${action3Id}/execute`, async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "EXECUTION_FAILED", message: "Execution failed (synthetic fault injection)." } }) });
  });
  await cw.getByRole("button", { name: "Release to Jamie Example" }).click();
  await cw.getByText("Execution failed (synthetic fault injection).").waitFor();
  await cw.locator(".status", { hasText: "Awaiting approval" }).first().waitFor();
  await cw.unroute(`**/api/actions/${action3Id}/execute`);
  step("failed release attempt: the error is shown and the action stays awaiting approval");

  // 16. Sign out; wrong password fails; sign in again.
  await cw.getByRole("button", { name: "Sign out" }).click();
  await cw.getByLabel("Email").waitFor();
  await cw.getByLabel("Email").fill("casey@demo.invalid");
  await cw.getByLabel("Password", { exact: true }).fill("wrong-password-123");
  await cw.getByRole("button", { name: "Sign in" }).click();
  await cw.getByText(/incorrect|not recognised|Invalid|failed/i).waitFor();
  await cw.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await cw.getByRole("button", { name: "Sign in" }).click();
  await cw.getByRole("heading", { name: "Matters" }).waitFor();
  step("sign out; wrong password rejected; signed in again");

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
        // Page already closed (e.g. after a mid-run failure); its ranges are lost.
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
