// RFC-073 typed advisory roles — PostgreSQL parity. The happy path
// against a real database through the pg adapter, and the PG
// migration's append-only triggers: a deliberation seals six
// contributions and one deliberation record on PostgreSQL exactly as
// on SQLite, and both tables refuse UPDATE and DELETE in the
// database itself (forbid_change, pg migration 001).
//
// Gated on ALETHEIA_TEST_POSTGRES_URL like the other PG suites;
// skipped where no database is configured (CI provides one).

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";
import type { Advisor, AdvisorMatter, AdvisorOutput, AdvisorSource } from "../../src/server/advisor/types.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"];

test("deliberation on PostgreSQL: a run seals and reads back, and both tables are append-only in the database", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: PG_URL });
  try {
    const store = env.app.context.store;
    for (const trigger of ["advisory_contributions_no_change", "advisory_deliberations_no_change"]) {
      const guard = await store.get<{ blocked: string }>(
        "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = ? AND NOT tgisinternal) THEN 'yes' ELSE 'no' END AS blocked",
        trigger,
      );
      assert.equal(guard?.blocked, "yes", `the PG append-only trigger ${trigger} must be installed`);
    }

    const cw = await env.as("caseworker");
    const m = await cw.post("/api/matters", { title: "SYNTHETIC deliberation matter (PG)", category: "housing", clientName: "Jordan Example", description: "The landlord served a notice and the client asks what to do next.", isSynthetic: true });
    assert.equal(m.status, 201, m.text);
    const matterId = m.body.matter.id as string;

    const run = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "template" });
    assert.equal(run.status, 201, run.text);
    const d = run.body.deliberation;
    assert.equal(d.contributions.length, 6);
    assert.equal(d.integrityVerified, true);
    assert.equal(d.dissentPresent, true);

    const list = await cw.get(`/api/matters/${matterId}/deliberations`);
    assert.equal(list.body.deliberations.length, 1);
    assert.equal(list.body.deliberations[0].contributions.length, 6);

    await assert.rejects(() => store.run("UPDATE advisory_contributions SET record_json = 'tampered' WHERE deliberation_id = ?", d.id), "contribution rows refuse UPDATE on PostgreSQL");
    await assert.rejects(() => store.run("DELETE FROM advisory_deliberations WHERE id = ?", d.id), "deliberation rows refuse DELETE on PostgreSQL");
  } finally {
    await env.close();
  }
});

// Milestone 07 acceptance fixture, at the PostgreSQL layer: a fixture
// substrate whose record carries two competing explanations of a
// repeated-approval pattern — a training gap and a shortcut incentive.
// The sealed deliberation must preserve both hypotheses, each citing
// its own disjoint evidence anchors, with the dissent recorded.

const PATTERN_SOURCE: AdvisorSource = { kind: "anthropic", name: "aletheia-ai", version: "17.0.0", isAiModel: true, model: "fixture-model", providerRequestId: "req_pattern_fixture_pg" };

class PatternAdvisor implements Advisor {
  readonly id = "anthropic" as const;
  readonly label = "Fixture advisor (competing-hypotheses pattern)";
  readonly isAiModel = true;
  async recommend(_matter: AdvisorMatter): Promise<{ output: AdvisorOutput; source: AdvisorSource }> {
    return {
      source: PATTERN_SOURCE,
      output: {
        summary: "Adopt a training programme for payments staff and re-brief the two-approver rule.",
        rationale:
          "The release log shows repeated executions approved by one approver where the policy requires two. The initiators had never trained on the two-approver rule, " +
          "and the executions clustered at quarter-end under deadline pressure, where taking the shortcut saved hours. " +
          "Either a training gap or a shortcut incentive could explain the pattern; the record does not decide between them.",
        proposedActionType: "send_client_notice",
        proposedRecipientKind: "client",
        draftContent: null,
        risks: ["If the cause is the incentive and only training is delivered, the pattern will recur."],
      },
    };
  }
}

test("deliberation on PostgreSQL: competing hypotheses are sealed with disjoint evidence and the dissent recorded", async (t) => {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({
    postgresUrl: PG_URL,
    advisors: new Map<string, Advisor>([
      ["template", new TemplateAdvisor()],
      ["anthropic", new PatternAdvisor()],
    ]),
  });
  try {
    const cw = await env.as("caseworker");
    const m = await cw.post("/api/matters", { title: "SYNTHETIC pattern matter (PG)", category: "consumer", clientName: "Alder Creek Example", description: "Releases were executed with a single approval where the institution's policy requires two.", isSynthetic: true });
    assert.equal(m.status, 201, m.text);
    const matterId = m.body.matter.id as string;

    const run = await cw.post(`/api/matters/${matterId}/deliberations`, { advisor: "anthropic" });
    assert.equal(run.status, 201, run.text);
    const d = run.body.deliberation;
    assert.equal(d.integrityVerified, true);
    assert.equal(d.contributions.length, 6);

    const critic = d.contributions.find((c: { roleKey: string }) => c.roleKey === "adversarial_critic");
    assert.ok(critic, "the adversarial contribution is present");
    const hypotheses = critic.findings.filter((f: { kind: string }) => f.kind === "hypothesis");
    assert.equal(hypotheses.length, 2, "both competing explanations are preserved in the sealed record");
    const training = hypotheses.find((f: { statement: string }) => f.statement.includes("training gap"));
    const incentive = hypotheses.find((f: { statement: string }) => f.statement.includes("shortcut incentive"));
    assert.ok(training && incentive, "one hypothesis per explanation family");
    // No explanationEvidence was named for this run, so the hypotheses
    // cite the canonical anchors — the matter record and the run's
    // snapshot — which are disjoint by construction.
    assert.deepEqual(training.recordRefs, [matterId]);
    assert.deepEqual(incentive.recordRefs, [d.snapshotId]);
    assert.ok(training.recordRefs.every((r: string) => !incentive.recordRefs.includes(r)), "the two hypotheses share no evidence reference");

    assert.equal(critic.dissent, true);
    assert.equal(d.dissentPresent, true);
    const objection = critic.findings.find((f: { kind: string }) => f.kind === "objection");
    assert.ok(objection, "the adversarial contribution objects to acting on the unresolved premise");
    assert.ok(d.synthesis.dissent.statements.includes(objection.statement), "the objection survives verbatim in the synthesis");

    const list = await cw.get(`/api/matters/${matterId}/deliberations`);
    assert.equal(list.body.deliberations.length, 1);
    const readBack = list.body.deliberations[0].contributions.find((c: { roleKey: string }) => c.roleKey === "adversarial_critic");
    assert.equal(readBack.findings.filter((f: { kind: string }) => f.kind === "hypothesis").length, 2, "the hypotheses read back from PostgreSQL intact");
  } finally {
    await env.close();
  }
});
