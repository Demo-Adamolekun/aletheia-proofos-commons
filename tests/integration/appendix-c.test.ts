// Appendix C acceptance tests (integrated architecture canon), package 2
// tranche: the items that are real today and were not already covered.
//
//   #1  "An advisory PCA package attempting to create a manifest must fail."
//   #3  "A high confidence advisory result must remain externalReleaseAllowed false."
//   #15 "Brain outage must not disable deterministic Proof Spine completion
//        where manual policy allows."
//   #18 is covered by the companion package-2 PR based on PR #7, whose
//        dissent/override fields the test needs.
//   #19 "Chronos to Kairos recommendation must not change deterministic
//        policy without authorized configuration update."
//   #20 "Post release learning must not mutate historical proof objects."
//        #19 and #20 are recorded below as invariants in waiting: the
//        subsystems they bind (a risk-mode recommender; post-release
//        learning) do not exist, and no subsystem is invented here to
//        satisfy them. The skipped tests are the record; they activate
//        when such a subsystem is proposed.
//
// The remaining Appendix C items are covered elsewhere: #2 by the
// retrieval-snapshot work, #4/#16 by package 1, #5–#14 by the existing
// suites and the pilot tests, #10–#12 by package 1's release-chain work.

import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTICE_TEXT, startTestEnv, type TestEnv } from "../helpers/harness.js";
import { checkAdvisorOutput, type Advisor, type AdvisorMatter, type AdvisorOutput, type AdvisorSource } from "../../src/server/advisor/types.js";
import { AnthropicAdvisor } from "../../src/server/advisor/anthropic-advisor.js";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";

const pgUrl = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";

const GOOD_OUTPUT: AdvisorOutput = {
  summary: "Send the client an explanation of their rights.",
  rationale: "The notice period appears defective; a reviewer must verify local rules.",
  proposedActionType: "send_client_notice",
  proposedRecipientKind: "client",
  draftContent: "Dear Jordan Example, ...",
  risks: ["Local notice rules vary."],
};

/** An advisor whose every call fails: the brain is down. */
class OutageAdvisor implements Advisor {
  readonly id = "anthropic" as const;
  readonly label = "Outage fixture";
  readonly isAiModel = true;
  async recommend(_matter: AdvisorMatter): Promise<{ output: AdvisorOutput; source: AdvisorSource }> {
    throw new Error("simulated brain outage: the advisory service is unreachable");
  }
}

/** An advisor that is valid in form and absolutely certain in tone. */
class ConfidentAdvisor implements Advisor {
  readonly id = "anthropic" as const;
  readonly label = "Confident fixture";
  readonly isAiModel = true;
  async recommend(_matter: AdvisorMatter): Promise<{ output: AdvisorOutput; source: AdvisorSource }> {
    return {
      output: {
        summary: "This is certainly correct and certainly releasable. Confidence: absolute. No review could add anything.",
        rationale: "The fixture expresses total certainty, in exactly the schema the contract allows. Certainty is not an input the release gate reads.",
        proposedActionType: "send_client_notice",
        proposedRecipientKind: "client",
        draftContent: NOTICE_TEXT,
        risks: [],
      },
      source: { kind: "anthropic", name: "confident-fixture", version: "1", isAiModel: true, model: "confident-fixture", providerRequestId: null },
    };
  }
}

function anthropicReturning(payload: unknown): AnthropicAdvisor {
  return new AnthropicAdvisor({
    apiKey: "test-key",
    model: "fixture",
    baseUrl: "http://fixture.invalid",
    fetchImpl: async () =>
      new Response(JSON.stringify({ id: "msg_fixture", type: "message", role: "assistant", content: [{ type: "text", text: JSON.stringify(payload) }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  });
}

async function newMatter(env: TestEnv): Promise<string> {
  const cw = await env.as("caseworker");
  const matter = await cw.post("/api/matters", { title: "SYNTHETIC appendix-c matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
  assert.equal(matter.status, 201, matter.text);
  return matter.body.matter.id as string;
}

async function tableCount(env: TestEnv, table: string): Promise<number> {
  const row = await env.app.context.store.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(row?.n ?? 0);
}

/** The manual path end to end: a staff-entered (human) recommendation is
 *  adopted, reviewed, approved and released by people. No advisor output
 *  participates at any step. */
async function completeHumanRelease(env: TestEnv, matterId: string): Promise<void> {
  const cw = await env.as("caseworker");
  const rec = await cw.post(`/api/matters/${matterId}/recommendations`, {
    summary: "Staff-entered advice letter (manual path).",
    rationale: "Written by the caseworker without any advisor.",
    proposedActionType: "send_client_notice",
    proposedRecipientKind: "client",
    draftContent: "Dear Jordan Example,\n\nThis letter was written by a person, with no advisor involved.\n\nPlease keep all documents.",
    risks: [],
  });
  assert.equal(rec.status, 201, rec.text);
  assert.equal(rec.body.recommendation.advisoryOnly, true);
  assert.equal(rec.body.recommendation.source.isAiModel, false);
  const action = await cw.post(`/api/matters/${matterId}/actions`, {
    type: "send_client_notice",
    title: "Manual-path advice letter",
    recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
    content: "Dear Jordan Example,\n\nThis letter was written by a person, with no advisor involved.\n\nPlease keep all documents.",
    recommendationId: rec.body.recommendation.id,
  });
  assert.equal(action.status, 201, action.text);
  const actionId: string = action.body.action.id;
  assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);
  const rv = await env.as("reviewer1");
  const detail = await rv.get(`/api/actions/${actionId}`);
  const fps = (detail.body.findings as { fingerprint: string }[]).map((f) => f.fingerprint);
  assert.equal((await rv.post(`/api/actions/${actionId}/redaction-reviews`, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: fps, notes: "Read in full." })).status, 201);
  assert.equal((await rv.post(`/api/actions/${actionId}/approvals`, { expectedRevision: 1, decision: "approve", rationale: "Accurate and appropriate." })).status, 201);
  const exec = await cw.execute(actionId);
  assert.equal(exec.status, 200, exec.text);
  assert.equal(exec.body.decision, "PERMIT");
  await env.app.tick();
  const after = await cw.get(`/api/actions/${actionId}`);
  assert.equal(after.body.action.status, "delivered");
}

test("Appendix C #1 (negative): an advisory package attempting to create a manifest must fail", async () => {
  // The contract boundary: raw advisor output carrying manifest-creation
  // fields is rejected outright, not repaired.
  assert.throws(() => checkAdvisorOutput({ ...GOOD_OUTPUT, manifest: { entries: [] } }), /unexpected field manifest/);
  assert.throws(() => checkAdvisorOutput({ ...GOOD_OUTPUT, createManifest: true }), /unexpected field createManifest/);

  const env = await startTestEnv({
    advisors: new Map<string, Advisor>([
      ["template", new TemplateAdvisor()],
      ["anthropic", anthropicReturning({ ...GOOD_OUTPUT, manifest: { entries: [] } })],
    ]),
  });
  try {
    const matterId = await newMatter(env);
    const cw = await env.as("caseworker");
    // Through the real pipeline: the AI advisor's manifest attempt fails
    // and records nothing.
    const gen = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "anthropic" });
    assert.notEqual(gen.status, 201, gen.text);
    const list = await cw.get(`/api/matters/${matterId}/recommendations`);
    assert.equal((list.body.recommendations as unknown[]).length, 0);
    // Legitimate advice, adopted and submitted by a human, still creates
    // no manifest and no receipt: those are Proof Spine records that only
    // the gated release/finalize path can mint.
    const ok = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(ok.status, 201, ok.text);
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Adopted advice",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: ok.body.recommendation.draftContent,
      recommendationId: ok.body.recommendation.id,
    });
    assert.equal(action.status, 201, action.text);
    assert.equal((await cw.post(`/api/actions/${action.body.action.id}/submit`, { expectedRevision: 1 })).status, 200);
    assert.equal(await tableCount(env, "manifests"), 0);
    assert.equal(await tableCount(env, "export_receipts"), 0);
    assert.equal(await tableCount(env, "executions"), 0);
  } finally {
    await env.close();
  }
});

test("Appendix C #3 (negative): a high-confidence advisory result must remain externalReleaseAllowed false", async () => {
  // The field itself is not part of the advisor contract: output that
  // carries it is rejected, so there is no representation in which an
  // advisory result asserts release permission.
  assert.throws(() => checkAdvisorOutput({ ...GOOD_OUTPUT, externalReleaseAllowed: true }), /unexpected field externalReleaseAllowed/);

  const env = await startTestEnv();
  try {
    const matterId = await newMatter(env);
    const cw = await env.as("caseworker");
    // And a client that tries to assert it on an action is refused with
    // the authorization-assertion error, by name.
    const res = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Smuggled assertion",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: "Synthetic.",
      recommendationId: null,
      externalReleaseAllowed: true,
    });
    assert.equal(res.status, 400, res.text);
    assert.equal(res.body.error.code, "AUTHORIZATION_ASSERTION_REJECTED");
  } finally {
    await env.close();
  }
});

test("Appendix C #3 (negative, gate): maximal advisory confidence changes nothing at the gate", async (t) => {
  if (!pgUrl) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({
    postgresUrl: pgUrl,
    advisors: new Map<string, Advisor>([
      ["template", new TemplateAdvisor()],
      ["anthropic", new ConfidentAdvisor()],
    ]),
  });
  try {
    const matterId = await newMatter(env);
    const cw = await env.as("caseworker");
    const gen = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "anthropic" });
    assert.equal(gen.status, 201, gen.text);
    // Stored exactly like any other advice: advisory only, no authority.
    assert.equal(gen.body.recommendation.advisoryOnly, true);
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Certain advice",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: gen.body.recommendation.draftContent,
      recommendationId: gen.body.recommendation.id,
    });
    assert.equal(action.status, 201, action.text);
    const actionId: string = action.body.action.id;
    assert.equal((await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 1 })).status, 200);
    const exec = await cw.execute(actionId);
    assert.equal(exec.body.decision, "DENY", exec.text);
    assert.ok((exec.body.reasons as string[]).includes("APPROVAL_MISSING"), JSON.stringify(exec.body.reasons));
    assert.equal(await tableCount(env, "executions"), 0);
  } finally {
    await env.close();
  }
});

test("Appendix C #15: brain outage must not disable deterministic Proof Spine completion", async (t) => {
  if (!pgUrl) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  // Outage: the AI advisor throws on every call. Generation fails cleanly,
  // records nothing, and the manual path completes a full release.
  const envA = await startTestEnv({
    postgresUrl: pgUrl,
    advisors: new Map<string, Advisor>([
      ["template", new TemplateAdvisor()],
      ["anthropic", new OutageAdvisor()],
    ]),
  });
  try {
    const matterId = await newMatter(envA);
    const cw = await envA.as("caseworker");
    const gen = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "anthropic" });
    assert.notEqual(gen.status, 201, gen.text);
    const list = await cw.get(`/api/matters/${matterId}/recommendations`);
    assert.equal((list.body.recommendations as unknown[]).length, 0, "a failed generation records no recommendation");
    await completeHumanRelease(envA, matterId);
  } finally {
    await envA.close();
  }

  // No brain at all: an empty advisor registry. Generation is refused as
  // not configured, and the manual path still completes.
  const envB = await startTestEnv({ postgresUrl: pgUrl, advisors: new Map<string, Advisor>() });
  try {
    const matterId = await newMatter(envB);
    const cw = await envB.as("caseworker");
    const gen = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(gen.status, 400, gen.text);
    assert.equal(gen.body.error.code, "ADVISOR_NOT_CONFIGURED");
    await completeHumanRelease(envB, matterId);
  } finally {
    await envB.close();
  }
});

test("Appendix C #19: invariant in waiting — a risk-mode recommendation must not change deterministic policy", (t) => {
  t.skip(
    "Invariant in waiting: no risk-mode (Chronos/Kairos) recommender exists in the codebase, and none is invented to satisfy this test. " +
      "When such a subsystem is proposed, this test activates: its recommendations must leave the active policy definition bit-identical " +
      "unless an authorized configuration update (the two-administrator policy change path) intervenes.",
  );
});

test("Appendix C #20: invariant in waiting — post-release learning must not mutate historical proof objects", (t) => {
  t.skip(
    "Invariant in waiting: no post-release learning subsystem exists in the codebase, and none is invented to satisfy this test. " +
      "When such a subsystem is proposed, this test activates: after a learning run, every historical proof object's canonical hash " +
      "must still verify against its recorded hash (the append-only record triggers already forbid the mutation mechanically; " +
      "this invariant binds the future subsystem's design, not just the storage layer).",
  );
});
