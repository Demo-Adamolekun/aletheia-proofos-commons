// Package 2 (A7 + A10): the cross-matter portfolio operations board and the
// per-matter proof-readiness checklist.
//
// Both are READ MODELS over existing records: states, counts and ages only.
// No composite scores, no per-matter "health index" (M0 quarantine). The
// checklist translates the release gate's record prerequisites into plain
// operator language — what is satisfied, what blocks release, who must act —
// while the gate itself remains the only decider at release time.

import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTICE_TEXT, startTestEnv, type TestEnv } from "../helpers/harness.js";

interface Item {
  id: string;
  status: "satisfied" | "blocking";
  actor: string | null;
  detail: Record<string, unknown>;
}
interface ActionReadiness {
  actionId: string;
  status: string;
  state: string;
  items: Item[];
}
interface Readiness {
  matter: { id: string; status: string };
  items: Item[];
  actions: ActionReadiness[];
  summary: { actionsTotal: number; actionsReady: number; blockingItems: number };
}

function item(items: Item[], id: string): Item {
  const found = items.find((i) => i.id === id);
  assert.ok(found, `checklist item ${id} present`);
  return found;
}

async function draftNotice(env: TestEnv, opts: { submit?: boolean } = {}) {
  const cw = await env.as("caseworker");
  const matter = await cw.post("/api/matters", { title: "SYNTHETIC readiness matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
  assert.equal(matter.status, 201, matter.text);
  const matterId: string = matter.body.matter.id;
  const action = await cw.post(`/api/matters/${matterId}/actions`, {
    type: "send_client_notice",
    title: "Advice letter",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content: NOTICE_TEXT,
    recommendationId: null,
  });
  assert.equal(action.status, 201, action.text);
  const actionId: string = action.body.action.id;
  if (opts.submit) {
    const submitted = await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 });
    assert.equal(submitted.status, 200, submitted.text);
  }
  return { cw, matterId, actionId };
}

async function readiness(env: TestEnv, matterId: string): Promise<Readiness> {
  const cw = await env.as("caseworker");
  const res = await cw.get(`/api/matters/${matterId}/readiness`);
  assert.equal(res.status, 200, res.text);
  return res.body as Readiness;
}

test("A10 readiness: a draft action lists what blocks release and who must act", async () => {
  const env = await startTestEnv();
  try {
    const { matterId, actionId } = await draftNotice(env);
    const r = await readiness(env, matterId);
    assert.equal(item(r.items, "matter.state").status, "satisfied");
    assert.equal(item(r.items, "policy.active").status, "satisfied");
    assert.equal(r.actions.length, 1);
    const a = r.actions[0]!;
    assert.equal(a.actionId, actionId);
    assert.equal(a.state, "in_progress");
    const submit = item(a.items, "action.state");
    assert.equal(submit.status, "blocking");
    assert.equal(submit.actor, "proposer");
    const approvals = item(a.items, "approvals");
    assert.equal(approvals.status, "blocking");
    assert.equal(approvals.actor, "reviewer");
    assert.deepEqual({ required: approvals.detail["required"], valid: approvals.detail["valid"] }, { required: 1, valid: 0 });
    // Client notices do not require consent under the default policy.
    assert.equal(item(a.items, "consent").status, "satisfied");
    const redaction = item(a.items, "redaction");
    assert.equal(redaction.status, "blocking");
    assert.equal(redaction.actor, "reviewer");
    assert.equal(item(a.items, "recipient").status, "satisfied");
    assert.equal(r.summary.actionsReady, 0);
    assert.ok(r.summary.blockingItems >= 3, `expected at least 3 blocking items, got ${r.summary.blockingItems}`);
  } finally {
    await env.close();
  }
});

test("A10 readiness: completing the records flips every item to satisfied", async () => {
  const env = await startTestEnv();
  try {
    const { matterId, actionId } = await draftNotice(env, { submit: true });
    const rv = await env.as("reviewer1");
    const detail = await rv.get(`/api/actions/${actionId}`);
    const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
    const review = await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Office phone number is intended." });
    assert.equal(review.status, 201, review.text);
    const approval = await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate and appropriate." });
    assert.equal(approval.status, 201, approval.text);
    const r = await readiness(env, matterId);
    const a = r.actions[0]!;
    for (const it of a.items) assert.equal(it.status, "satisfied", `${it.id} should be satisfied`);
    assert.equal(a.state, "records_complete");
    assert.equal(r.summary.actionsReady, 1);
    assert.equal(r.summary.blockingItems, 0);
  } finally {
    await env.close();
  }
});

test("A10 readiness: a consent-required action blocks on consent until it is recorded", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const matter = await cw.post("/api/matters", { title: "SYNTHETIC consent matter", category: "consumer", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
    assert.equal(matter.status, 201, matter.text);
    const matterId: string = matter.body.matter.id;
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "release_records_to_third_party",
      title: "Records release",
      recipient: { kind: "third_party", name: "Example Agency", address: "agency@example.invalid" },
      content: "Synthetic records for release.",
      recommendationId: null,
    });
    assert.equal(action.status, 201, action.text);
    let r = await readiness(env, matterId);
    const consent = item(r.actions[0]!.items, "consent");
    assert.equal(consent.status, "blocking");
    assert.equal(consent.actor, "caseworker");
    assert.deepEqual(
      { required: item(r.actions[0]!.items, "approvals").detail["required"] },
      { required: 2 },
      "third-party releases need two distinct approvers under the default policy",
    );
    // A fresh client: re-login rotates the earlier session for the same user.
    const recorder = await env.as("caseworker");
    const recorded = await recorder.post(`/api/matters/${matterId}/consents`, {
      subjectName: "Jordan Example",
      scope: ["release_records_to_third_party"],
      recipient: { kind: "third_party", name: "Example Agency", address: "agency@example.invalid" },
      method: "written",
      evidenceReference: "SYNTHETIC signed consent form, file 1",
    });
    assert.equal(recorded.status, 201, recorded.text);
    r = await readiness(env, matterId);
    assert.equal(item(r.actions[0]!.items, "consent").status, "satisfied");
  } finally {
    await env.close();
  }
});

test("A10 readiness: a finalized (closed) matter reports the matter state as blocking", async (t) => {
  // Closing a matter is a sealed act (a ledger record is required), so this
  // scenario runs the real release + finalize flow on PostgreSQL.
  const url = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
  if (!url) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: url });
  try {
    const { matterId, actionId } = await draftNotice(env, { submit: true });
    const rv = await env.as("reviewer1");
    const detail = await rv.get(`/api/actions/${actionId}`);
    const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
    assert.equal((await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Intended." })).status, 201);
    assert.equal((await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate." })).status, 201);
    const cw = await env.as("caseworker");
    const exec = await cw.execute(actionId);
    assert.equal(exec.status, 200, exec.text);
    await env.app.tick();
    const fin = await rv.post(`/api/matters/${matterId}/finalize`, { closingNote: "Client notified." });
    assert.equal(fin.status, 201, fin.text);
    const r = await readiness(env, matterId);
    const state = item(r.items, "matter.state");
    assert.equal(state.status, "blocking");
    assert.equal(r.matter.status, "closed");
    assert.equal(r.actions[0]!.state, "delivered");
  } finally {
    await env.close();
  }
});

test("A7 portfolio: aggregates states, counts, ages and queues across matters", async () => {
  const env = await startTestEnv();
  try {
    // Matter A: a fully recorded, submitted client notice (ready to release).
    const { matterId: matterA, actionId: actionA } = await draftNotice(env, { submit: true });
    const rv = await env.as("reviewer1");
    const detail = await rv.get(`/api/actions/${actionA}`);
    const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
    assert.equal((await rv.post(`/api/actions/${actionA}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Intended." })).status, 201);
    assert.equal((await rv.post(`/api/actions/${actionA}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate." })).status, 201);
    // Matter B: a draft third-party release (awaiting submission + consent).
    const cw = await env.as("caseworker");
    const matterB = await cw.post("/api/matters", { title: "SYNTHETIC portfolio matter B", category: "consumer", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
    assert.equal(matterB.status, 201, matterB.text);
    const actionB = await cw.post(`/api/matters/${matterB.body.matter.id}/actions`, {
      type: "release_records_to_third_party",
      title: "Records release",
      recipient: { kind: "third_party", name: "Example Agency", address: "agency@example.invalid" },
      content: "Synthetic records for release.",
      recommendationId: null,
    });
    assert.equal(actionB.status, 201, actionB.text);

    const res = await cw.get("/api/portfolio");
    assert.equal(res.status, 200, res.text);
    const board = res.body as {
      totals: { mattersOpen: number; mattersClosed: number; actionsByStatus: Record<string, number> };
      counts: Record<string, number>;
      queues: Record<string, { actionId: string; matterId: string; ageDays: number }[]>;
      matters: { id: string; blockingItems: number; oldestOpenActionAgeDays: number | null }[];
    };
    assert.equal(board.totals.mattersOpen, 2);
    assert.equal(board.totals.mattersClosed, 0);
    assert.equal(board.totals.actionsByStatus["submitted"], 1);
    assert.equal(board.totals.actionsByStatus["draft"], 1);
    assert.equal(board.counts["readyToRelease"], 1);
    assert.equal(board.queues["readyToRelease"]![0]!.actionId, actionA);
    assert.equal(board.counts["awaitingSubmission"], 1);
    assert.equal(board.queues["awaitingSubmission"]![0]!.actionId, actionB.body.action.id);
    assert.equal(board.counts["awaitingConsent"], 1);
    assert.equal(board.counts["awaitingApproval"], 0, "the ready action has its approval; the draft is not yet awaiting approval");
    const rowA = board.matters.find((m) => m.id === matterA)!;
    assert.equal(rowA.blockingItems, 0);
    assert.equal(rowA.oldestOpenActionAgeDays, 0);
    const rowB = board.matters.find((m) => m.id === matterB.body.matter.id)!;
    assert.ok(rowB.blockingItems >= 2, `matter B should show blocking items, got ${rowB.blockingItems}`);
    // No composite score anywhere in the payload (M0 quarantine): scan keys.
    const keys: string[] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") for (const [k, val] of Object.entries(v)) { keys.push(k); walk(val); }
    };
    walk(board);
    assert.ok(!keys.some((k) => /score|health|index/i.test(k)), `portfolio payload must not carry score keys, got ${keys.join(",")}`);
  } finally {
    await env.close();
  }
});

test("A7 portfolio: matters behind an ethical wall are not listed for other users", async () => {
  const env = await startTestEnv();
  try {
    const { matterId } = await draftNotice(env);
    await env.app.context.store.run("UPDATE matters SET ethical_wall = 1 WHERE id = ?", matterId);
    const cw2 = await env.as("caseworker2");
    const res = await cw2.get("/api/portfolio");
    assert.equal(res.status, 200, res.text);
    const board = res.body as { totals: { mattersOpen: number }; matters: { id: string }[] };
    assert.equal(board.totals.mattersOpen, 0);
    assert.ok(!board.matters.some((m) => m.id === matterId));
    // The readiness endpoint enforces the same wall.
    const walled = await cw2.get(`/api/matters/${matterId}/readiness`);
    assert.equal(walled.status, 404, walled.text);
  } finally {
    await env.close();
  }
});
