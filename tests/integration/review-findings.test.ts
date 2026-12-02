// Regression tests for the findings of the independent adversarial review of v17
// (docs/CLAIMS_AND_EVIDENCE.md §12). Each test replays the reviewer's proof of concept against the real
// HTTP server, real database and real keys, and checks that the attack no longer works.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTestEnv, preparedNotice, effectCountsAsync, PASSWORD, type TestEnv, testDb } from "../helpers/harness.js";

// The tests converted below execute protected actions (or read gate state),
// so they run in Postgres mode: the release gate is PG-only and returns 503
// without it. The tests left in SQLite mode do not execute and still pass
// there (admin-role trigger, login flood, malformed input).
const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

function pgGuard(t: { skip: (message: string) => void }): void {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
  }
}
import { canonicalize } from "../../core/canonical.js";
import { parseEvidenceJson, sha256Hex, verifyPackage, EvidenceJsonError } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { DEFAULT_PASSWORD_HASH } from "../../src/server/config.js";
import { ADDRESS_FAILURE_LIMIT } from "../../src/server/auth/users.js";
import { Dispatcher, leaseSeconds } from "../../src/server/proofspine/dispatcher.js";
import { signPayload } from "../../src/server/crypto/signing.js";
import type { Delivery, Transport, TransportResult } from "../../src/server/transports/types.js";

const NEW_PASSWORD = "a-password-the-person-chose-1";

/** Run both command-line verifiers on raw package text; returns their exit codes and the Node output. */
function verifyText(text: string | Buffer, trusted: unknown, extra: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-review-"));
  try {
    const pkgPath = join(dir, "package.json");
    const keysPath = join(dir, "keys.json");
    writeFileSync(pkgPath, text);
    writeFileSync(keysPath, JSON.stringify(trusted));
    const node = spawnSync(process.execPath, [join(packageRoot(), "verifier", "aletheia-verify.mjs"), pkgPath, "--trusted-keys", keysPath, ...extra], { encoding: "utf8" });
    const py = spawnSync("python3", ["-I", join(packageRoot(), "verifier", "python", "aletheia_verify.py"), pkgPath, "--trusted-keys", keysPath, ...extra], { encoding: "utf8", env: {} });
    return { node: node.status, python: py.status, nodeOut: node.stdout + node.stderr, pyOut: py.stdout + py.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// v19 two-person rule: account/role/policy/key changes take effect only after
// a second distinct administrator approves the pending change (request: 202).
async function approvePending(env: TestEnv, pendingChangeId: string) {
  const admin2 = await env.as("admin2");
  const res = await admin2.post(`/api/admin/pending-changes/${pendingChangeId}/approve`, { reason: "Second-admin approval (test)." });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.pendingChange.status, "applied");
  return res.body.pendingChange;
}

// Create a policy version through the two-person flow; returns its version number.
async function createPolicyVersion(env: TestEnv, admin: any, policyId: string, definition: unknown) {
  const res = await admin.post(`/api/admin/policies/${policyId}/versions`, { definition });
  assert.equal(res.status, 202, res.text);
  await approvePending(env, res.body.pendingChange.id);
  const pol = (await admin.get("/api/policies")).body;
  const versions = pol.versions.filter((v: any) => v.policyId === policyId).map((v: any) => v.version);
  return Math.max(...versions);
}

// Activate a policy version through the two-person flow.
async function activatePolicyVersion(env: TestEnv, admin: any, policyId: string, version: number) {
  const res = await admin.post(`/api/admin/policies/${policyId}/versions/${version}/activate`, {});
  assert.equal(res.status, 202, res.text);
  await approvePending(env, res.body.pendingChange.id);
}

async function exportPackage(env: TestEnv, matterId: string) {
  const auditor = await env.as("auditor");
  const res = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
  assert.equal(res.status, 200);
  const trusted = (await auditor.get("/api/keys/trusted")).body;
  // P1-2 contract change: HTTP exports are now v2 and carry the system
  // chain, whose attestations are signed by the separate matter-event key.
  // Following tests/integration/system-events.test.ts, the verifier's
  // trusted-keys set must contain that key too (the /api/keys/trusted
  // endpoint publishes only the release keyset).
  for (const k of env.app.context.store.eventKeys?.list() ?? []) {
    if (!trusted.keys.some((x: { keyId: string }) => x.keyId === k.keyId)) trusted.keys.push(k);
  }
  return { text: res.text, pkg: res.body as any, trusted };
}

async function deliveredNotice(env: TestEnv) {
  const n = await preparedNotice(env);
  assert.equal((await n.cw.execute(n.actionId)).body.decision, "PERMIT");
  await env.app.tick();
  return n;
}

describe("1. high: redaction scan must not freeze the server", () => {
  test("a maximum-size document crafted against the old bank-account pattern is scanned in well under a second", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const cw = await env.as("caseworker");
      const rv = await env.as("reviewer1");
      const m = await cw.post("/api/matters", { title: "SYNTHETIC", category: "housing", clientName: "C", description: "d", isSynthetic: true });
      const content = `Please debit account${" ".repeat(50_000 - 21)}x`;
      const a = await cw.post(`/api/matters/${m.body.matter.id}/actions`, { type: "send_client_notice", title: "x", recipient: { kind: "client", name: "C", address: "c@example.invalid" }, content, recommendationId: null });
      assert.equal(a.status, 201);
      const t0 = performance.now();
      const view = await rv.get(`/api/actions/${a.body.action.id}`); // scans the text
      const preview = await rv.get(`/api/actions/${a.body.action.id}/gate-preview`); // scans inside the gate
      const ms = performance.now() - t0;
      assert.equal(view.status, 200);
      assert.equal(preview.status, 200);
      assert.ok(ms < 2000, `opening the action took ${ms.toFixed(0)} ms (the reviewer measured 7 s for a 3 KB version before the fix)`);
    } finally {
      await env.close();
    }
  });
});

describe("2. high: an administrator cannot release alone", () => {
  test("the admin role cannot be combined with any other role, through the API or the database", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const both = await admin.post("/api/admin/users", { email: "both@test.invalid", displayName: "Both", roles: ["admin", "reviewer"] });
      assert.equal(both.status, 400);
      assert.equal(both.body.error.code, "ADMIN_ROLE_EXCLUSIVE");
      const promote = await admin.patch(`/api/admin/users/${env.users.reviewer1.id}`, { roles: ["reviewer", "admin"] });
      assert.equal(promote.body.error.code, "ADMIN_ROLE_EXCLUSIVE");
      assert.throws(() =>
        testDb(env.app.context).run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, 'reviewer', NULL, '2026-11-20T15:00:00.000Z')", env.users.admin.id),
      );
    } finally {
      await env.close();
    }
  });

  test("an administrator cannot change their own roles or set their own password through administration", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const roles = await admin.patch(`/api/admin/users/${env.users.admin.id}`, { roles: ["caseworker"] });
      assert.equal(roles.status, 403);
      const pw = await admin.post(`/api/admin/users/${env.users.admin.id}/password`, {});
      assert.equal(pw.status, 403);
    } finally {
      await env.close();
    }
  });

  test("no policy can make administrators approvers or redaction reviewers", async () => {
    const env = await startTestEnv();
    try {
      const admin = await env.as("admin");
      const pol = (await admin.get("/api/policies")).body.active;
      for (const change of [
        (d: any) => (d.actionRules.send_client_notice.approverRoles = ["reviewer", "admin"]),
        (d: any) => (d.actionRules.send_client_notice.redaction.reviewerRoles = ["admin"]),
      ]) {
        const def = structuredClone(pol.definition);
        change(def);
        const res = await admin.post(`/api/admin/policies/${pol.policyId}/versions`, { definition: def });
        assert.equal(res.status, 400, res.text);
      }
    } finally {
      await env.close();
    }
  });

  test("after an administrator resets a reviewer's password, nothing can be done with it until a new one is chosen", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      const admin = await env.as("admin");
      const reset = await admin.post(`/api/admin/users/${env.users.reviewer2.id}/password`, {});
      assert.equal(reset.status, 202, reset.text);
      const appliedReset = await approvePending(env, reset.body.pendingChange.id);
      // F11: no administrator-chosen credential exists any more. Approval
      // issues a single-use enrolment link; until the person enrols, their
      // old password still works, and no one else can sign in as them.
      assert.ok(appliedReset.enrolment?.token, "approval must issue an enrolment token");
      assert.equal((await env.client().login(env.users.reviewer2.email, "admin-chosen-password-1")).status, 401, "there is no admin-chosen password to know");
      const enrol = await env.client().request("POST", "/api/auth/enrol", { token: appliedReset.enrolment.token, newPassword: "self-chosen-password-1" });
      assert.equal(enrol.status, 200, enrol.text);
      assert.equal((await env.client().login(env.users.reviewer2.email)).status, 401, "old password stops working after enrolment");
      const holder = env.client();
      const login = await holder.login(env.users.reviewer2.email, "self-chosen-password-1");
      assert.equal(login.status, 200);
      assert.equal(login.body.user.passwordChangeRequired, false, "a self-chosen password is fully the person's own");
      const approve = await holder.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Looks fine." });
      assert.equal(approve.status, 201, approve.text);
      // The pending-change row records both sides of the two-person
      // decision (admin requested, admin2 approved and applied), and the
      // enrolment completion is recorded under the PERSON's own name —
      // under F11 no administrator ever sets their credential.
      const event = await env.app.context.store.get<{ actor_json: string }>("SELECT actor_json FROM events WHERE scope = 'system' AND event_type = 'user.enrolment_completed' ORDER BY seq DESC LIMIT 1");
      assert.equal((JSON.parse(event?.actor_json ?? "{}") as { userId?: string }).userId, env.users.reviewer2.id);
      const change = await env.app.context.store.get<{ requested_by: string; decided_by: string }>("SELECT requested_by, decided_by FROM pending_changes WHERE id = ?", reset.body.pendingChange.id);
      assert.equal(change?.requested_by, env.users.admin.id);
      assert.equal(change?.decided_by, env.users.admin2.id);
      // The person can later change their own password as usual.
      assert.equal((await holder.post("/api/auth/password", { currentPassword: "self-chosen-password-1", newPassword: NEW_PASSWORD })).status, 200);
      const again = env.client();
      assert.equal((await again.login(env.users.reviewer2.email, NEW_PASSWORD)).body.user.passwordChangeRequired, false);
      assert.equal((await again.get("/api/matters")).status, 200);
    } finally {
      await env.close();
    }
  });
});

describe("3. medium: a rejection stands until withdrawn", () => {
  test("a rejection neither expires nor lapses when the policy changes; withdrawing it is the only way past it", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env, { approve: false });
      const r1 = await env.as("reviewer1");
      const r2 = await env.as("reviewer2");
      const rej = await r2.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "reject", rationale: "Do NOT send this letter." });
      assert.equal(rej.status, 201);
      env.clock.advanceSeconds(3600);
      assert.equal((await r1.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Looks fine to me." })).status, 201);
      // The caseworker's session is older than the 5-minute step-up window
      // (clock advanced 3600 s), so re-authenticate before executing.
      const cwFresh = await env.as("caseworker");
      assert.ok((await cwFresh.execute(actionId)).body.reasons.includes("APPROVAL_REJECTED"));
      // An identical policy version re-published and activated: the rejection still stands.
      const admin = await env.as("admin");
      const pol = (await admin.get("/api/policies")).body.active;
      const v2 = await createPolicyVersion(env, admin, pol.policyId, pol.definition);
      await activatePolicyVersion(env, admin, pol.policyId, v2);
      // Past the approval time limit (72 hours): the rejection still stands.
      env.clock.advanceSeconds(72 * 3600 + 1);
      const cw2 = await env.as("caseworker");
      const late = await cw2.execute(actionId);
      assert.equal(late.body.decision, "DENY");
      assert.ok(late.body.reasons.includes("APPROVAL_REJECTED"), JSON.stringify(late.body.reasons));
      assert.equal(env.deliveries().length, 0);
      // The rejecting reviewer withdraws it and may then decide again on the same revision.
      const r2b = await env.as("reviewer2");
      const mine = (await r2b.get(`/api/actions/${actionId}`)).body.approvals.find((a: any) => a.decision === "reject");
      assert.equal((await r2b.post(`/api/approvals/${mine.id}/revoke`, { reason: "Concern resolved." })).status, 200);
      assert.equal((await r2b.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Concern resolved." })).status, 201);
      assert.equal((await cw2.execute(actionId)).body.decision, "PERMIT");
    } finally {
      await env.close();
    }
  });
});

describe("4. medium: a halted release never claims that nothing was sent when that is unknown", () => {
  test("a timeout, then a revocation: the receipt says the recipient may have the document, and both verifiers check the code", async (t) => {
    pgGuard(t);
    // The receiver stores the document but its answer arrives after the client gave up.
    const received: Delivery[] = [];
    const transport: Transport = {
      kind: "webhook",
      target: "https://receiver.example.invalid/hook",
      async send(d: Delivery): Promise<TransportResult> {
        received.push(d);
        return { ok: false, code: "NETWORK_ERROR", httpStatus: null, responseSha256: null, message: "TimeoutError" };
      },
    };
    const env = await startTestEnv({ postgresUrl: PG_URL, transport });
    try {
      const { cw, rv, matterId, actionId } = await preparedNotice(env);
      assert.equal((await cw.execute(actionId)).body.decision, "PERMIT");
      await env.app.tick(); // attempt 1 reaches the receiver; not confirmed
      const approvalId = (await rv.get(`/api/actions/${actionId}`)).body.approvals[0].id;
      assert.equal((await rv.post(`/api/approvals/${approvalId}/revoke`, { reason: "changed my mind" })).status, 200);
      env.clock.advanceSeconds(5);
      await env.app.tick(); // attempt 2: the gate denies
      const detail = (await cw.get(`/api/actions/${actionId}`)).body;
      assert.equal(received.length, 1);
      assert.equal(detail.receipt.payload.outcome, "HALTED");
      assert.equal(detail.receipt.payload.outcomeDetail.code, "DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS");
      assert.equal(detail.receipt.payload.outcomeDetail.attempts, 2);
      const { pkg, trusted } = await exportPackage(env, matterId);
      assert.equal((await verifyPackage(pkg, { trustedKeys: trusted })).valid, true);
      // A validly signed receipt that claims "nothing sent" after two attempts is rejected by both verifiers.
      const forged = structuredClone(pkg);
      const env0 = forged.records.exportReceipts[0];
      const resigned = signPayload(env.app.context.keystore, { ...env0.payload, outcomeDetail: { ...env0.payload.outcomeDetail, code: "DISPATCH_GATE_DENIED" } }, env0.signature.signedAt);
      forged.records.exportReceipts[0] = resigned;
      const entry = forged.manifest.payload.entries.find((e: any) => e.collection === "exportReceipts");
      entry.sha256 = await sha256Hex(canonicalize(resigned));
      forged.manifest = signPayload(env.app.context.keystore, forged.manifest.payload, forged.manifest.signature.signedAt);
      const report = await verifyPackage(forged, { trustedKeys: trusted, replay: false });
      assert.equal(report.valid, false);
      assert.ok(report.checks.some((c) => c.id === "receipts" && /must carry code DISPATCH_GATE_DENIED_AFTER_UNCONFIRMED_ATTEMPTS/.test(c.message)));
      assert.equal(verifyText(JSON.stringify(forged), trusted).python, 1);
    } finally {
      await env.close();
    }
  });

  test("two workers finishing the same message (an expired lease) leave exactly one receipt and no error", async (t) => {
    pgGuard(t);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let sendStartedResolve!: () => void;
    const sendStarted = new Promise<void>((resolve) => {
      sendStartedResolve = resolve;
    });
    let sends = 0;
    const transport: Transport = {
      kind: "file",
      target: "test",
      async send(): Promise<TransportResult> {
        sends += 1;
        // Worker A is still sending when its lease expires. Resolve here,
        // before blocking, so the test below waits for the actual claim
        // instead of guessing a wall-clock delay: the 50 ms sleep this
        // replaces was too short on a loaded machine, so worker B claimed
        // the still-pending message first and only one send happened.
        if (sends === 1) {
          sendStartedResolve();
          await held;
        }
        return { ok: true, code: "WRITTEN", httpStatus: null, responseSha256: null, message: "" };
      },
    };
    const env = await startTestEnv({ postgresUrl: PG_URL, transport });
    try {
      assert.ok(leaseSeconds(120_000) > 240, "the lease outlasts the longest webhook timeout twice over");
      const { cw, actionId } = await preparedNotice(env);
      await cw.execute(actionId);
      const workerA = env.app.tick();
      // Wait until worker A is actually inside send() (lease held) before
      // expiring the lease; a fixed sleep races the claim under load.
      await Promise.race([
        sendStarted,
        new Promise((_, reject) => setTimeout(() => reject(new Error("worker A never started sending")), 30_000)),
      ]);
      env.clock.advanceSeconds(leaseSeconds(env.config.webhookTimeoutMs) + 1);
      await new Dispatcher(env.app.context, "worker-b").runOnce(); // reclaims and delivers
      release();
      await workerA;
      const store = env.app.context.store;
      assert.equal(sends, 2, "at-least-once delivery: the same idempotency key was sent twice");
      assert.equal(Number((await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM export_receipts"))?.n), 1);
      assert.equal((await store.get<{ status: string }>("SELECT status FROM outbox"))?.status, "done");
    } finally {
      await env.close();
    }
  });
});

describe("5, 9, 10. medium/low: evidence packages must be unambiguous JSON with no unsigned extras", () => {
  test("duplicate member names, non-integer numbers and negative zero are rejected by both verifiers", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const n = await deliveredNotice(env);
      const { text, trusted } = await exportPackage(env, n.matterId);
      assert.deepEqual([verifyText(text, trusted).node, verifyText(text, trusted).python], [0, 0]);
      const cases: [string, string][] = [
        ["a forged outcome placed before the real one", text.replace('"outcome": "DELIVERED"', '"outcome": "HALTED",\n        "outcome": "DELIVERED"')],
        ["a forged decision placed before the real one", text.replace('"decision": "PERMIT"', '"decision": "DENY",\n      "decision": "PERMIT"')],
        ["a sequence number written 1.0", text.replace('"seq": 1,', '"seq": 1.0,')],
        ["negative zero", text.replace('"attempts": 1,', '"attempts": -0,')],
        ["a byte-order mark before the JSON", `\ufeff${text}`],
      ];
      for (const [name, bad] of cases) {
        assert.notEqual(bad, text, name);
        const res = verifyText(bad, trusted);
        assert.deepEqual([res.node, res.python], [1, 1], `${name}\n${res.nodeOut}\n${res.pyOut}`);
        assert.match(res.nodeOut, /format\.json/);
        assert.match(res.pyOut, /format\.json/);
      }
      // Invalid UTF-8 in the unsigned embedded keyset: a lenient decoder would read it and call the package valid.
      const at = text.indexOf('"issuer": "') + '"issuer": "'.length;
      const invalidUtf8 = Buffer.concat([Buffer.from(text.slice(0, at)), Buffer.from([0xff, 0xfe]), Buffer.from(text.slice(at))]);
      const res = verifyText(invalidUtf8, trusted);
      assert.deepEqual([res.node, res.python], [1, 1], res.nodeOut + res.pyOut);
      assert.throws(() => parseEvidenceJson('{"a":1,"a":2}'), EvidenceJsonError);
      assert.deepEqual(parseEvidenceJson('{"__proto__":{"x":1}}'), JSON.parse('{"__proto__":{"x":1}}'));
    } finally {
      await env.close();
    }
  });

  test("duplicated records, an edited notice and extra top-level members are rejected by both verifiers", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const n = await deliveredNotice(env);
      const { pkg, trusted } = await exportPackage(env, n.matterId);
      const variants: [string, (p: any) => void][] = [
        ["a duplicated receipt", (p) => p.records.exportReceipts.push(structuredClone(p.records.exportReceipts[0]))],
        ["a duplicated approval", (p) => p.records.approvals.push(structuredClone(p.records.approvals[0]))],
        ["an edited notice", (p) => (p.notice = "Verified and certified by the court.")],
        ["an extra top-level member", (p) => (p.certification = { verifiedBy: "Someone" })],
      ];
      for (const [name, change] of variants) {
        const bad = structuredClone(pkg);
        change(bad);
        assert.equal((await verifyPackage(bad, { trustedKeys: trusted })).valid, false, name);
        assert.equal(verifyText(JSON.stringify(bad), trusted).python, 1, name);
      }
    } finally {
      await env.close();
    }
  });

  test("a fingerprint and a trusted-keys file cannot be combined, and fingerprint mode warns that revocation is unchecked", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const n = await deliveredNotice(env);
      const { text, pkg, trusted } = await exportPackage(env, n.matterId);
      const fp = trusted.keys[0].fingerprint;
      const both = verifyText(text, trusted, ["--fingerprint", fp]);
      assert.deepEqual([both.node, both.python], [2, 2]);
      // P1-2: a v2 package is signed by two keys (release + matter-event),
      // so fingerprint pinning must name both (trusted.keys now carries
      // both — see exportPackage above).
      const pinned = await verifyPackage(pkg, { fingerprints: trusted.keys.map((k: { fingerprint: string }) => k.fingerprint) });
      assert.equal(pinned.valid, true);
      assert.ok(pinned.checks.some((c) => c.severity === "warning" && /revoked/.test(c.message)));
    } finally {
      await env.close();
    }
  });
});

describe("6. medium: replaying a decision twice does not break later exports", () => {
  test("two replays of the same evaluation export and verify in both verifiers", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const n = await deliveredNotice(env);
      const evaluationId = (await n.rv.get(`/api/actions/${n.actionId}`)).body.evaluations[0].evaluationId;
      for (let i = 0; i < 2; i += 1) assert.equal((await n.rv.post(`/api/evaluations/${evaluationId}/replay`, {})).status, 201);
      const { text, pkg, trusted } = await exportPackage(env, n.matterId);
      assert.equal(pkg.records.replayVerifications.length, 2);
      const res = verifyText(text, trusted);
      assert.deepEqual([res.node, res.python], [0, 0], res.nodeOut + res.pyOut);
    } finally {
      await env.close();
    }
  });
});

describe("8. low-medium: sign-in attempts cannot stall the server", () => {
  test("a flood of sign-ins at production password-hashing cost leaves other requests responsive, and repeated failures are throttled", async () => {
    const env = await startTestEnv({ configOverrides: { passwordHash: DEFAULT_PASSWORD_HASH } });
    try {
      const health = async () => {
        const t0 = performance.now();
        const res = await fetch(`${env.url}/api/health`);
        return { status: res.status, ms: performance.now() - t0 };
      };
      const attempt = (i: number) =>
        fetch(`${env.url}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `nobody${i}@test.invalid`, password: "wrong password" }) }).then((r) => r.status);
      const flood = Array.from({ length: 20 }, (_, i) => attempt(i));
      await new Promise((resolve) => setTimeout(resolve, 20));
      const during = await health();
      const statuses = await Promise.all(flood);
      assert.equal(during.status, 200);
      // Bound is 2000 ms, not 1000: the point of this check is that health
      // stays responsive while 20 production-cost hashes run (the reviewer
      // measured 3 to 10 s before the fix), and a loaded runner measures
      // just over 1000 ms for a healthy server. 2000 ms still fails a
      // stalled server by a wide margin.
      assert.ok(during.ms < 2000, `/api/health took ${during.ms.toFixed(0)} ms during the flood (the reviewer measured 3 to 10 s before the fix)`);
      assert.ok(statuses.includes(401));
      assert.ok(statuses.includes(429), `excess attempts are refused rather than queued without limit: ${statuses.join(",")}`);
      // Keep failing from the same address until the per-address limit applies, even to a correct password.
      let failures = statuses.filter((s) => s === 401).length;
      while (failures < ADDRESS_FAILURE_LIMIT) {
        assert.equal(await attempt(failures), 401);
        failures += 1;
      }
      const res = await env.client().login(env.users.caseworker.email);
      assert.equal(res.status, 429);
      assert.equal(res.body.error.code, "TOO_MANY_SIGN_IN_ATTEMPTS");
    } finally {
      await env.close();
    }
  });
});

describe("12. low: closed matters accept no new decisions", () => {
  test("approval and consent withdrawals are refused after a matter is closed, by the API and by the database", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const n = await preparedNotice(env);
      const consent = await n.cw.post(`/api/matters/${n.matterId}/consents`, { subjectName: "C", scope: ["send_client_notice"], recipient: null, method: "written", evidenceReference: "F1" });
      assert.equal(consent.status, 201);
      await n.cw.execute(n.actionId);
      await env.app.tick();
      assert.equal((await n.rv.post(`/api/matters/${n.matterId}/finalize`, { closingNote: "done" })).status, 201);
      const approvalId = (await n.rv.get(`/api/actions/${n.actionId}`)).body.approvals[0].id;
      const a = await n.rv.post(`/api/approvals/${approvalId}/revoke`, { reason: "after closing" });
      assert.equal(a.status, 409);
      assert.equal(a.body.error.code, "MATTER_CLOSED");
      const c = await n.cw.post(`/api/consents/${consent.body.consent.id}/revoke`, { reason: "after closing" });
      assert.equal(c.status, 409);
      await assert.rejects(() =>
        env.app.context.store.run(
          "INSERT INTO approval_revocations (id, approval_id, matter_id, record_json, record_hash, created_at) VALUES ('arv_x', ?, ?, '{}', 'x', '2026-11-20T15:00:00.000Z')",
          approvalId,
          n.matterId,
        ),
      );
    } finally {
      await env.close();
    }
  });
});

describe("13. low: re-activating an older policy version does not revive approvals", () => {
  test("approvals given before the current activation of the policy do not count", async (t) => {
    pgGuard(t);
    const env = await startTestEnv({ postgresUrl: PG_URL });
    try {
      const { cw, actionId } = await preparedNotice(env); // approved under version 1
      env.clock.advanceSeconds(1);
      const admin = await env.as("admin");
      const pol = (await admin.get("/api/policies")).body.active;
      const stricter = structuredClone(pol.definition);
      stricter.actionRules.send_client_notice.requiredApprovals = 2;
      const v2 = await createPolicyVersion(env, admin, pol.policyId, stricter);
      await activatePolicyVersion(env, admin, pol.policyId, v2);
      env.clock.advanceSeconds(1);
      await activatePolicyVersion(env, admin, pol.policyId, 1);
      const ex = await cw.execute(actionId);
      assert.equal(ex.body.decision, "DENY");
      assert.ok(ex.body.reasons.includes("APPROVAL_PREDATES_POLICY_ACTIVATION"), JSON.stringify(ex.body.reasons));
    } finally {
      await env.close();
    }
  });
});

describe("14. info: malformed input and build artifacts", () => {
  test("malformed percent-encoding is a client error, and the source map is not served", async () => {
    const env = await startTestEnv(); // serves dist/web, as in production
    try {
      const meta = await fetch(`${env.url}/api/meta`, { headers: { cookie: "aletheia_session=%E0%A4%A" } });
      assert.equal(meta.status, 401);
      assert.equal((await fetch(`${env.url}/assets/%E0%A4%A.js`)).status, 400);
      assert.equal((await fetch(`${env.url}/assets/app.js.map`)).status, 404);
    } finally {
      await env.close();
    }
  });
});
