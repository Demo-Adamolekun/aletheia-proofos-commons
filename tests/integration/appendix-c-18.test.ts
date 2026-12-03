// Appendix C acceptance test #18 (integrated architecture canon):
//
//   "A PCA dissent may be overridden only through an attributable human
//    record where policy permits."
//
// This test is based on PR #7 (feat/proof-object-completeness), whose
// dissent/override fields it exercises: the sealed DissentOverrideRecord
// (A3) and the contradiction disposition record. It proves, end to end:
//
//   - an override without a rationale is refused (route and domain);
//   - attribution cannot be forged: the record names the session user,
//     and a client-supplied overriddenBy is rejected as an unknown field;
//   - a user without the approve permission cannot record an override;
//   - the dissent text in the record is the stored subject's text,
//     verbatim, taken server-side — for a recommendation subject and for
//     a contradiction subject alike;
//   - no other path creates an override: generating advice, adopting it
//     and submitting actions creates none, and the subject record itself
//     is never mutated by being overridden;
//   - a contradiction disposed as "overridden" leaves the same kind of
//     attributable record (named decider, mandatory rationale, verbatim
//     dissent), and dispositions are append-only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv, type TestEnv } from "../helpers/harness.js";

async function setup(env: TestEnv) {
  const cw = await env.as("caseworker");
  const matter = await cw.post("/api/matters", { title: "SYNTHETIC dissent matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
  assert.equal(matter.status, 201, matter.text);
  const matterId: string = matter.body.matter.id;
  const gen = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
  assert.equal(gen.status, 201, gen.text);
  return { cw, matterId, recommendation: gen.body.recommendation };
}

async function overrideCount(env: TestEnv): Promise<number> {
  const row = await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM dissent_overrides");
  return Number(row?.n ?? 0);
}

test("Appendix C #18: a dissent is overridden only through an attributable human record", async () => {
  const env = await startTestEnv();
  try {
    const { cw, matterId, recommendation } = await setup(env);
    const rv = await env.as("reviewer1");
    const url = `/api/matters/${matterId}/dissent-overrides`;
    const subject = { subjectKind: "recommendation", subjectId: recommendation.id };

    // No rationale, no override — at the route (empty) and in the domain
    // (too short to state who accepts the risk and why).
    const empty = await rv.post(url, { ...subject, rationale: "" });
    assert.equal(empty.status, 400, empty.text);
    const short = await rv.post(url, { ...subject, rationale: "ab" });
    assert.equal(short.status, 400, short.text);
    assert.equal(short.body.error.code, "OVERRIDE_RATIONALE_REQUIRED");

    // Attribution is not the client's to state.
    const forged = await rv.post(url, { ...subject, rationale: "I accept the risk because the deadline is statutory.", overriddenBy: env.users.admin.id });
    assert.equal(forged.status, 400, forged.text);

    // Policy permits reviewers (actions.approve); a caseworker may not.
    const denied = await cw.post(url, { ...subject, rationale: "I accept the risk because the deadline is statutory." });
    assert.equal(denied.status, 403, denied.text);
    assert.equal(await overrideCount(env), 0, "refused attempts record nothing");

    // The one permitted path: an attributable, sealed human record.
    const ok = await rv.post(url, { ...subject, rationale: "I accept the risk because the deadline is statutory and the client instructed us in writing." });
    assert.equal(ok.status, 201, ok.text);
    const override = ok.body.override;
    assert.equal(override.overriddenBy, env.users.reviewer1.id, "the record names the session user");
    assert.equal(override.overriddenByName, "Riley Reviewer");
    assert.equal(override.subjectHash, recommendation.recordHash, "the record binds the exact subject record");
    const expectedDissent = [recommendation.summary, recommendation.rationale, ...(recommendation.risks.length > 0 ? [`Risks: ${recommendation.risks.join("; ")}`] : [])].join("\n");
    assert.equal(override.dissentText, expectedDissent, "the dissent text is the stored recommendation, verbatim");
    assert.equal(await overrideCount(env), 1);

    // No other path creates an override, and the subject is not mutated:
    // more advice, an adoption and a submission later, the count is still
    // one and the recommendation's hash is unchanged.
    const gen2 = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(gen2.status, 201, gen2.text);
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Adopted advice",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: gen2.body.recommendation.draftContent,
      recommendationId: gen2.body.recommendation.id,
    });
    assert.equal(action.status, 201, action.text);
    assert.equal((await cw.post(`/api/actions/${action.body.action.id}/submit`, { expectedRevision: 1 })).status, 200);
    assert.equal(await overrideCount(env), 1, "advice, adoption and submission create no overrides");
    const list = await cw.get(`/api/matters/${matterId}/recommendations`);
    const original = (list.body.recommendations as { id: string; recordHash: string }[]).find((r) => r.id === recommendation.id);
    assert.equal(original?.recordHash, recommendation.recordHash, "the overridden subject record is unchanged");
  } finally {
    await env.close();
  }
});

test("Appendix C #18: a contradiction disposed as overridden leaves the same attributable record", async () => {
  const env = await startTestEnv();
  try {
    const { cw, matterId } = await setup(env);
    const statement = "The draft asserts a deadline the source letter does not support.";
    const raised = await cw.post(`/api/matters/${matterId}/contradictions`, {
      actionId: null,
      kind: "rule_conflict",
      materiality: "material",
      statement,
      references: [{ kind: "document", id: "synthetic-source-1" }],
    });
    assert.equal(raised.status, 201, raised.text);
    const contradictionId: string = raised.body.contradiction.id;
    const rv = await env.as("reviewer1");
    const url = `/api/contradictions/${contradictionId}/dispose`;

    const short = await rv.post(url, { disposition: "overridden", rationale: "ab" });
    assert.equal(short.status, 400, short.text);
    assert.equal(short.body.error.code, "DISPOSITION_RATIONALE_REQUIRED");
    const denied = await cw.post(url, { disposition: "overridden", rationale: "The deadline governs; proceed and note the dissent." });
    assert.equal(denied.status, 403, denied.text);

    const ok = await rv.post(url, { disposition: "overridden", rationale: "The deadline governs; proceed and note the dissent." });
    assert.equal(ok.status, 201, ok.text);
    assert.equal(ok.body.disposition.decidedBy, env.users.reviewer1.id);
    assert.equal(ok.body.disposition.dissentText, statement, "the dissent is preserved verbatim from the stored contradiction");

    // Dispositions are append-only: a second one is refused.
    const again = await rv.post(url, { disposition: "resolved", rationale: "Changed my mind." });
    assert.equal(again.status, 409, again.text);
    assert.equal(again.body.error.code, "ALREADY_DISPOSED");
  } finally {
    await env.close();
  }
});
