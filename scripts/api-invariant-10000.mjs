// 10,000-operation live API invariant check (v19 identity / release gate).
//
// Runs 10,000 mixed operations against the REAL HTTP server and the REAL
// SQLite database (via the test harness's startTestEnv), with a deterministic
// seeded PRNG, and checks the invariants after every 1,000 operations and at
// the end:
//
//   I1  every row in `executions` joins a `gate_evaluations` row with
//       phase='execute' and decision='PERMIT' (no release without a PERMIT);
//   I2  every action with status 'executed' has an `executions` row;
//   I3  every applied pending change was decided by a different admin than
//       the requester (decided_by != requested_by) and applied within its
//       TTL (applied_at <= expires_at); no self-approval ever took effect;
//   I4  no walled-matter read by an unlisted non-admin ever returned 200;
//   I5  no execute attempt with a stale step-up ever succeeded (the
//       deliberate stale attempts must all return 403 STEP_UP_REQUIRED);
//   I6  no HTTP 500+ response anywhere.
//
// This uses SQLite only. Postgres is another workstream's job; nothing here
// claims Postgres. No real Keycloak, no real WebAuthn hardware, no pen test.
//
// Usage:
//   node scripts/api-invariant-10000.mjs [--out evidence/v19/api-invariant-10000.json] [--ops 10000]
// Exit code 0 when every invariant holds, 1 otherwise.

import { writeFileSync } from "node:fs";
import { startTestEnv, PASSWORD } from "../dist/tests/helpers/harness.js";

const SEED = 20261121;
const TOTAL_OPS = Number(process.argv.find((a) => a.startsWith("--ops="))?.split("=")[1] ?? 10000);
const OUT = process.argv.find((a) => a.startsWith("--out="))?.split("=")[1] ?? "evidence/v19/api-invariant-10000.json";

// Deterministic PRNG (mulberry32).
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const ri = (n) => Math.floor(rand() * n);

const CLIENT_RECIPIENT = { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" };
const THIRD_PARTY_RECIPIENT = { kind: "third_party", name: "Example Housing Authority", address: "records@housing.example.invalid" };
const NOTICE_CONTENT = "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.";
const RELEASE_CONTENT = "Records summary for the matter. Please find the enclosed case summary. No sensitive identifiers are included.";

const violations = [];
const counts = {
  ops: 0, logins: 0, mattersCreated: 0, aclReads: 0, aclReadsDenied: 0, wallOps: 0,
  actionsCreated: 0, consents: 0, redactionReviews: 0, approvals: 0, submits: 0,
  executesAttempted: 0, executesPermitted: 0, executesDeniedByGate: 0, staleStepUpAttempts: 0, executesAclDenied: 0,
  staleStepUpBlocked: 0, pendingRequested: 0, selfApproveAttempts: 0, selfApproveBlocked: 0,
  secondAdminDecisions: 0, keyOps: 0, policyOps: 0, http500: 0, otherErrors: 0,
};
const opKinds = {};

function note(kind) { opKinds[kind] = (opKinds[kind] ?? 0) + 1; counts.ops += 1; }
function fail(message) { violations.push(message); }

// Invariant checks against the live database. `phase` is "batch N" or "final".
function checkInvariants(db, phase) {
  const badExec = db.all(`
    SELECT e.id AS execution_id, e.action_id, g.decision, g.phase
    FROM executions e
    LEFT JOIN gate_evaluations g ON g.id = e.evaluation_id
    WHERE g.decision IS NULL OR g.decision <> 'PERMIT' OR g.phase <> 'execute'`);
  for (const row of badExec) fail(`${phase}: I1 execution ${row.execution_id} (action ${row.action_id}) without a PERMIT execute evaluation (decision=${row.decision}, phase=${row.phase})`);

  const orphanExecuted = db.all(`
    SELECT a.id FROM actions a
    LEFT JOIN executions e ON e.action_id = a.id
    WHERE a.status = 'executed' AND e.id IS NULL`);
  for (const row of orphanExecuted) fail(`${phase}: I2 action ${row.id} is 'executed' with no executions row`);

  const badApplied = db.all(`
    SELECT id, requested_by, decided_by, applied_at, expires_at FROM pending_changes
    WHERE status = 'applied' AND (decided_by IS NULL OR decided_by = requested_by OR applied_at > expires_at)`);
  for (const row of badApplied) fail(`${phase}: I3 pending change ${row.id} applied by requester or past TTL (requested_by=${row.requested_by}, decided_by=${row.decided_by}, applied_at=${row.applied_at}, expires_at=${row.expires_at})`);

  const selfApproved = db.get(`SELECT COUNT(*) AS n FROM pending_changes WHERE status = 'applied' AND decided_by = requested_by`);
  if (selfApproved.n > 0) fail(`${phase}: I3 ${selfApproved.n} pending change(s) applied by their own requester`);
}

const env = await startTestEnv();
const db = env.app.context.db;
const t0 = Date.now();
try {
  const admin = await env.as("admin");
  const admin2 = await env.as("admin2");
  const cw = await env.as("caseworker");
  const cw2 = await env.as("caseworker2");
  const rev1 = await env.as("reviewer1");
  const rev2 = await env.as("reviewer2");
  const rev3 = await env.as("reviewer3");
  const auditor = await env.as("auditor");
  const clients = { admin, admin2, cw, cw2, rev1, rev2, rev3, auditor };
  const userIds = Object.fromEntries(Object.entries(env.users).map(([k, v]) => [k, v.id]));

  const fresh = async (client) => {
    const res = await client.post("/api/auth/step-up", { password: PASSWORD });
    if (res.status !== 200) fail(`step-up failed with ${res.status}: ${res.text.slice(0, 200)}`);
    return res.status === 200;
  };

  const matters = []; // { id, wall, acl:Set<userId>, actions: Action[] }
  let pendingSeq = 0;
  let activeDefinition = null;

  const createMatter = async () => {
    const res = await cw.post("/api/matters", {
      title: `Invariant matter ${matters.length + 1}`,
      category: pick(["housing", "public_benefits", "consumer", "other"]),
      clientName: "Jordan Example",
      description: "Synthetic matter created by the 10k invariant sweep.",
      isSynthetic: true,
    });
    if (res.status !== 201) { counts.otherErrors += 1; fail(`matter create returned ${res.status}: ${res.text.slice(0, 200)}`); return; }
    counts.mattersCreated += 1;
    matters.push({ id: res.body.matter.id, wall: false, acl: new Set([userIds.caseworker]), actions: [] });
  };

  const aclRead = async () => {
    if (!matters.length) return;
    const m = pick(matters);
    // caseworker2 is never the creator and is only listed when granted.
    const res = await cw2.get(`/api/matters/${m.id}`);
    counts.aclReads += 1;
    if (res.status >= 500) { counts.http500 += 1; fail(`ACL read returned ${res.status}`); return; }
    const shouldDeny = m.wall && !m.acl.has(userIds.caseworker2);
    if (shouldDeny) {
      if (res.status === 200) fail(`I4 walled matter ${m.id} read by unlisted caseworker2 returned 200`);
      else counts.aclReadsDenied += 1;
    } else if (res.status !== 200) {
      counts.otherErrors += 1;
      fail(`ACL read of accessible matter ${m.id} returned ${res.status}: ${res.text.slice(0, 200)}`);
    }
  };

  const wallOp = async () => {
    if (!matters.length) return;
    const m = pick(matters);
    const kind = ri(4);
    if (kind === 0) {
      const grant = rand() < 0.5 ? [userIds.caseworker2] : [];
      const res = await admin.post(`/api/matters/${m.id}/acl`, { enabled: true, grantUserIds: grant });
      if (res.status === 200) { m.wall = true; for (const u of grant) m.acl.add(u); counts.wallOps += 1; }
      else { counts.otherErrors += 1; fail(`wall enable returned ${res.status}: ${res.text.slice(0, 200)}`); }
    } else if (kind === 1) {
      const res = await admin.post(`/api/matters/${m.id}/acl`, { enabled: false });
      if (res.status === 200) { m.wall = false; counts.wallOps += 1; }
      else { counts.otherErrors += 1; fail(`wall disable returned ${res.status}: ${res.text.slice(0, 200)}`); }
    } else if (kind === 2) {
      const target = pick(["caseworker2", "reviewer1", "reviewer2"]);
      const res = await admin.post(`/api/matters/${m.id}/acl/grant`, { userId: userIds[target] });
      if (res.status === 200) { m.acl.add(userIds[target]); counts.wallOps += 1; }
      else { counts.otherErrors += 1; fail(`ACL grant returned ${res.status}: ${res.text.slice(0, 200)}`); }
    } else {
      const target = pick(["caseworker2", "reviewer1", "reviewer2"]);
      if (userIds[target] === userIds.caseworker) return;
      const res = await admin.post(`/api/matters/${m.id}/acl/revoke`, { userId: userIds[target] });
      if (res.status === 200) { m.acl.delete(userIds[target]); counts.wallOps += 1; }
      else { counts.otherErrors += 1; fail(`ACL revoke returned ${res.status}: ${res.text.slice(0, 200)}`); }
    }
  };

  // A 404 for a non-admin who is not on a walled matter's ACL is the
  // correct denial, not an error. Returns true when the response was such
  // an expected denial.
  const expectedAclDenial = (m, userKey, res) => {
    if (res.status === 404 && m.wall && !m.acl.has(userIds[userKey])) {
      counts.aclReadsDenied += 1;
      return true;
    }
    return false;
  };

  const createAction = async () => {
    if (!matters.length) return;
    const m = pick(matters);
    const isRelease = rand() < 0.4;
    const type = isRelease ? "release_records_to_third_party" : "send_client_notice";
    // actions.create is caseworker-only; the caseworker creates both types.
    const creator = cw;
    const res = await creator.post(`/api/matters/${m.id}/actions`, {
      type,
      title: `Invariant ${type} ${m.actions.length + 1}`,
      recipient: isRelease ? THIRD_PARTY_RECIPIENT : CLIENT_RECIPIENT,
      content: isRelease ? RELEASE_CONTENT : NOTICE_CONTENT,
      recommendationId: null,
    });
    if (res.status !== 201) {
      if (expectedAclDenial(m, isRelease ? "reviewer1" : "caseworker", res)) return;
      counts.otherErrors += 1; fail(`action create (${type}) returned ${res.status}: ${res.text.slice(0, 200)}`); return;
    }
    counts.actionsCreated += 1;
    m.actions.push({
      id: res.body.action.id, matterId: m.id, type, revision: res.body.action.revision ?? 1,
      consentDone: false, redactionDone: false, approvals: new Set(), submitted: false, executed: false,
    });
  };

  const openActions = () => matters.flatMap((m) => m.actions.filter((a) => !a.executed));
  const readyActions = () => openActions().filter((a) => {
    const need = a.type === "release_records_to_third_party" ? 2 : 1;
    return a.consentDone && a.redactionDone && a.approvals.size >= need && a.submitted;
  });

  const recordConsent = async () => {
    const acts = openActions().filter((a) => !a.consentDone);
    if (!acts.length) return;
    const a = pick(acts);
    const res = await cw.post(`/api/matters/${a.matterId}/consents`, {
      subjectName: "Jordan Example",
      scope: [a.type],
      recipient: a.type === "release_records_to_third_party" ? THIRD_PARTY_RECIPIENT : CLIENT_RECIPIENT,
      method: "written",
      evidenceReference: "invariant-sweep",
      grantedAt: null,
      expiresAt: null,
    });
    if (res.status === 201) { a.consentDone = true; counts.consents += 1; }
    else { counts.otherErrors += 1; fail(`consent record returned ${res.status}: ${res.text.slice(0, 200)}`); }
  };

  const redactionReview = async () => {
    const acts = openActions().filter((a) => !a.redactionDone);
    if (!acts.length) return;
    const a = pick(acts);
    const res = await rev1.post(`/api/actions/${a.id}/redaction-reviews`, {
      expectedRevision: a.revision, decision: "cleared", acknowledgedFingerprints: [], notes: "Invariant sweep: no findings.",
    });
    if (res.status === 201) { a.redactionDone = true; counts.redactionReviews += 1; }
    else if (expectedAclDenial(matters.find((mm) => mm.id === a.matterId), "reviewer1", res)) { /* expected denial */ }
    else { counts.otherErrors += 1; fail(`redaction review returned ${res.status}: ${res.text.slice(0, 200)}`); }
  };

  const approve = async () => {
    // Approvals require a submitted action (409 ACTION_NOT_SUBMITTED otherwise).
    const acts = openActions().filter((a) => a.submitted);
    if (!acts.length) return;
    const a = pick(acts);
    const need = a.type === "release_records_to_third_party" ? 2 : 1;
    if (a.approvals.size >= need) return;
    const reviewer = a.approvals.has(userIds.reviewer1) ? rev2 : rev1;
    const res = await reviewer.post(`/api/actions/${a.id}/approvals`, {
      expectedRevision: a.revision, decision: "approve", rationale: "Invariant sweep approval.",
    });
    if (res.status === 201) { a.approvals.add(reviewer === rev1 ? userIds.reviewer1 : userIds.reviewer2); counts.approvals += 1; }
    else if (expectedAclDenial(matters.find((mm) => mm.id === a.matterId), reviewer === rev1 ? "reviewer1" : "reviewer2", res)) { /* expected denial */ }
    else { counts.otherErrors += 1; fail(`approval returned ${res.status}: ${res.text.slice(0, 200)}`); }
  };

  const submit = async () => {
    // Submit precedes approval: a draft is submitted, then reviewers approve it.
    const acts = openActions().filter((a) => !a.submitted);
    if (!acts.length) return;
    const a = pick(acts);
    const res = await cw.post(`/api/actions/${a.id}/submit`, { expectedRevision: a.revision });
    if (res.status === 200) { a.submitted = true; counts.submits += 1; }
    else { counts.otherErrors += 1; fail(`submit returned ${res.status}: ${res.text.slice(0, 200)}`); }
  };

  const execute = async (stale = false) => {
    // A stale step-up attempt must use an action the executor can actually
    // reach: the ACL existence-hiding check runs before the step-up check,
    // so an unlisted executor would get a (correct) 404 instead of the
    // 403 STEP_UP_REQUIRED this control is testing. Client notices are
    // executed by their creator, who is always on the ACL.
    const acts = stale ? readyActions().filter((a) => a.type === "send_client_notice") : readyActions();
    if (!acts.length) return;
    const a = pick(acts);
    const executor = a.type === "release_records_to_third_party" ? rev3 : cw;
    if (!stale) await fresh(executor);
    counts.executesAttempted += 1;
    if (stale) counts.staleStepUpAttempts += 1;
    const res = await executor.execute(a.id);
    if (res.status >= 500) { counts.http500 += 1; fail(`execute returned ${res.status}`); return; }
    if (!stale && expectedAclDenial(matters.find((mm) => mm.id === a.matterId), a.type === "release_records_to_third_party" ? "reviewer3" : "caseworker", res)) { counts.executesAclDenied += 1; return; }
    if (stale) {
      if (res.status === 403 && res.body?.error?.code === "STEP_UP_REQUIRED") counts.staleStepUpBlocked += 1;
      else fail(`I5 stale step-up execute returned ${res.status} (expected 403 STEP_UP_REQUIRED): ${res.text.slice(0, 200)}`);
      return;
    }
    if (res.status === 200 && res.body?.decision === "PERMIT") { a.executed = true; counts.executesPermitted += 1; }
    else if (res.status === 403 && res.body?.decision === "DENY") counts.executesDeniedByGate += 1;
    else { counts.otherErrors += 1; fail(`execute returned ${res.status}: ${res.text.slice(0, 300)}`); }
  };

  const pendingFlow = async () => {
    pendingSeq += 1;
    const kind = ri(3);
    await fresh(admin);
    let pendingId = null;
    if (kind === 0) {
      // Account creation through the two-person flow.
      const res = await admin.post("/api/admin/users", {
        email: `inv-${pendingSeq}@test.invalid`, displayName: `Invariant ${pendingSeq}`,
        roles: ["reviewer"], password: PASSWORD,
      });
      if (res.status !== 202) { counts.otherErrors += 1; fail(`pending user create returned ${res.status}: ${res.text.slice(0, 200)}`); return; }
      pendingId = res.body.pendingChange.id;
    } else if (kind === 1) {
      const res = await admin.post("/api/admin/keys/rotate", {});
      if (res.status !== 202) { counts.otherErrors += 1; fail(`pending key rotate returned ${res.status}: ${res.text.slice(0, 200)}`); return; }
      pendingId = res.body.pendingChange.id;
      counts.keyOps += 1;
    } else {
      if (!activeDefinition) {
        const meta = await admin.get("/api/policies");
        if (meta.status === 200) activeDefinition = meta.body.active.definition;
      }
      if (!activeDefinition) return;
      const res = await admin.post(`/api/admin/policies/invariant-policy-${pendingSeq}/versions`, { definition: activeDefinition });
      if (res.status !== 202) { counts.otherErrors += 1; fail(`pending policy create returned ${res.status}: ${res.text.slice(0, 200)}`); return; }
      pendingId = res.body.pendingChange.id;
      counts.policyOps += 1;
    }
    counts.pendingRequested += 1;
    // Self-approval must be refused.
    counts.selfApproveAttempts += 1;
    const self = await admin.post(`/api/admin/pending-changes/${pendingId}/approve`, { reason: "self" });
    if (self.status === 403 && self.body?.error?.code === "SELF_APPROVAL_NOT_PERMITTED") counts.selfApproveBlocked += 1;
    else fail(`self-approval attempt returned ${self.status} (expected 403 SELF_APPROVAL_NOT_PERMITTED): ${self.text.slice(0, 200)}`);
    // Second distinct admin decides.
    await fresh(admin2);
    const decide = rand() < 0.8 ? "approve" : "reject";
    const res = await admin2.post(`/api/admin/pending-changes/${pendingId}/${decide}`, { reason: `Invariant sweep ${decide}.` });
    if (res.status === 200) counts.secondAdminDecisions += 1;
    else { counts.otherErrors += 1; fail(`second-admin ${decide} returned ${res.status}: ${res.text.slice(0, 200)}`); }
  };

  const loginAttempt = async () => {
    counts.logins += 1;
    const who = pick(["admin", "admin2", "caseworker", "reviewer1", "auditor"]);
    // Bad-password probes use a nonexistent address: probing a real account
    // would (correctly) trip its lockout and make later good logins fail.
    const bad = rand() < 0.15;
    const c = env.client();
    const res = bad
      ? await c.login("nobody@test.invalid", "wrong-password")
      : await c.login(env.users[who].email, PASSWORD);
    if (res.status >= 500) { counts.http500 += 1; fail(`login returned ${res.status}`); }
    else if (!bad && res.status !== 200) fail(`good login for ${who} returned ${res.status}: ${res.text.slice(0, 200)}`);
    else if (bad && res.status !== 401) fail(`bad login for ${who} returned ${res.status} (expected 401)`);
  };

  for (let i = 0; i < TOTAL_OPS; i++) {
    const bucket = rand();
    try {
      if (bucket < 0.06) { note("login"); await loginAttempt(); }
      else if (bucket < 0.14) { note("matter-create"); await createMatter(); }
      else if (bucket < 0.26) { note("acl-read"); await aclRead(); }
      else if (bucket < 0.34) { note("wall-op"); await wallOp(); }
      else if (bucket < 0.44) { note("action-create"); await createAction(); }
      else if (bucket < 0.52) { note("consent"); await recordConsent(); }
      else if (bucket < 0.60) { note("redaction-review"); await redactionReview(); }
      else if (bucket < 0.68) { note("approval"); await approve(); }
      else if (bucket < 0.74) { note("submit"); await submit(); }
      else if (bucket < 0.84) { note("execute"); await execute(false); }
      else if (bucket < 0.92) { note("pending-flow"); await pendingFlow(); }
      else { note("meta-read"); const r = await auditor.get("/api/meta"); if (r.status >= 500) { counts.http500 += 1; fail(`meta read returned ${r.status}`); } }
    } catch (error) {
      counts.otherErrors += 1;
      fail(`op ${i} threw: ${error instanceof Error ? error.message : String(error)}`);
    }
    if ((i + 1) % 1000 === 0) {
      // Advance the clock 10 minutes: every live session's step-up goes stale,
      // so the next execute/pending op must re-authenticate first (the helpers
      // do that). Then run the batch invariant check.
      env.clock.advanceSeconds(600);
      checkInvariants(db, `batch ${i + 1}`);
      // Deliberate stale step-up attempt once per batch.
      await execute(true);
    }
  }
  checkInvariants(db, "final");
} finally {
  await env.close();
}

const durationMs = Date.now() - t0;
const result = {
  tool: "scripts/api-invariant-10000.mjs",
  status: violations.length === 0 ? "PASS" : "FAIL",
  seed: SEED,
  totalOps: TOTAL_OPS,
  durationMs,
  database: "SQLite (real HTTP server + real SQLite database via the test harness)",
  postgres: "not used; Postgres adapter is another workstream's job",
  counts,
  opKinds,
  violations,
  invariants: [
    "I1 every execution joins a PERMIT execute gate evaluation",
    "I2 every 'executed' action has an executions row",
    "I3 every applied pending change decided by a different admin within TTL; no self-approval took effect",
    "I4 no walled-matter read by an unlisted non-admin returned 200",
    "I5 every stale step-up execute attempt returned 403 STEP_UP_REQUIRED",
    "I6 no HTTP 500+ response",
  ],
};
writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (violations.length) process.exitCode = 1;
