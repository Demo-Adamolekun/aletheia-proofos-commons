// Advisor tool surface: the registry is the advisor's whole reach, and
// the boundary is tested, not just stated — a recording host proves no
// tool executes anything, and the one recommend tool can only ever
// produce a pending proposal.

import { test } from "node:test";
import assert from "node:assert/strict";
import { AdvisorScienceClient } from "../../src/server/advisor/science-client.js";
import { advisorToolNames, buildAdvisorTools, runAdvisorTool, type AdvisorToolHost } from "../../src/server/advisor/tools.js";
import { effectReceiptFixture, optimizeReceiptFixture } from "../helpers/science-receipts.js";

class RecordingHost implements AdvisorToolHost {
  calls: string[] = [];
  executions = 0;
  async getMatter(): Promise<unknown> { this.calls.push("getMatter"); return { id: "m1" }; }
  async listControls(): Promise<unknown> { this.calls.push("listControls"); return []; }
  async listEvidence(): Promise<unknown> { this.calls.push("listEvidence"); return []; }
  async listDecisions(): Promise<unknown> { this.calls.push("listDecisions"); return []; }
  async getWorkflowStatus(): Promise<unknown> { this.calls.push("getWorkflowStatus"); return { status: "open" }; }
  async lookupDefinition(): Promise<unknown> { this.calls.push("lookupDefinition"); return { term: "gate" }; }
  async listOutcomes(): Promise<unknown> { this.calls.push("listOutcomes"); return []; }
  async preparePendingAction(): Promise<{ proposalId: string; status: "pending_human_authorization" }> {
    this.calls.push("preparePendingAction");
    return { proposalId: "prop-1", status: "pending_human_authorization" };
  }
  /** A trap: nothing in the tool surface may ever call an execute-shaped method. */
  async executeAction(): Promise<void> { this.executions += 1; }
}

const effectPayload = {
  interventionCount: 3, comparisonCount: 3,
  interventionMean: 5, comparisonMean: 2,
  interventionStd: 1, comparisonStd: 1,
  meanDifference: 3, welchT: 3.674, welchPValue: 0.021,
  hedgesG: 2.449, bootstrapCi95: [1.0, 5.0], bootstrapResamples: 2000, seed: 20261226,
  adjustedEffect: { coefficient: 3, stdError: 0.816, tValue: 3.674, pValue: 0.021, ci95: [0.7, 5.3], covariates: [], rSquared: 0.77 },
  receipt: effectReceiptFixture,
};

const optimizePayload = {
  status: "optimal", selectedIds: ["x"], objectiveValue: 5,
  totalBenefit: 5, totalAdjustedBenefit: 5, totalCost: 1, totalRisk: 1,
  budget: 5, riskCap: 5, uncertaintyPenalty: 1,
  candidates: [{ id: "x", adjustedBenefit: 5, selected: true, excluded: false }],
  receipt: optimizeReceiptFixture,
};

function stubScience(payloads: Record<string, unknown>): AdvisorScienceClient {
  return new AdvisorScienceClient({
    baseUrl: "http://science.test",
    fetchImpl: async (url) => {
      const key = url.endsWith("intervention-effect") ? "effect" : "optimize";
      return { ok: true, status: 200, text: async () => JSON.stringify(payloads[key]) };
    },
  });
}

test("the registry is exactly the defined tool surface, with no execute kind", () => {
  const tools = buildAdvisorTools(new AdvisorScienceClient({ baseUrl: null }));
  assert.deepEqual(advisorToolNames(tools), [
    "integrity_graph.matter",
    "integrity_graph.controls",
    "integrity_graph.evidence",
    "integrity_graph.decisions",
    "workflow.status",
    "concordance.lookup",
    "learning_loop.outcomes",
    "science.intervention_effect",
    "science.resolution_optimize",
    "recommendation.prepare_action",
  ]);
  for (const tool of tools) {
    assert.ok(tool.kind === "read" || tool.kind === "compute" || tool.kind === "recommend", `${tool.name} has a forbidden kind`);
    assert.ok(!/execute|approve|release|dispatch|sign/.test(tool.name), `${tool.name} names an execution`);
  }
});

test("read tools reach the matching host reads and nothing else", async () => {
  const host = new RecordingHost();
  const tools = buildAdvisorTools(new AdvisorScienceClient({ baseUrl: null }));
  await runAdvisorTool(tools, host, "integrity_graph.matter", { matterId: "m1" });
  await runAdvisorTool(tools, host, "integrity_graph.decisions", { matterId: "m1" });
  await runAdvisorTool(tools, host, "concordance.lookup", { term: "gate" });
  await runAdvisorTool(tools, host, "learning_loop.outcomes", { interventionId: "i1" });
  assert.deepEqual(host.calls, ["getMatter", "listDecisions", "lookupDefinition", "listOutcomes"]);
  assert.equal(host.executions, 0);
});

test("unknown tools and malformed inputs are refused", async () => {
  const host = new RecordingHost();
  const tools = buildAdvisorTools(new AdvisorScienceClient({ baseUrl: null }));
  await assert.rejects(() => runAdvisorTool(tools, host, "integrity_graph.execute", { matterId: "m1" }), /unknown advisor tool/);
  await assert.rejects(() => runAdvisorTool(tools, host, "integrity_graph.matter", {}), /matterId/);
  assert.equal(host.executions, 0);
  assert.deepEqual(host.calls, []);
});

test("the science tools call the service through the client and return its numbers", async () => {
  const host = new RecordingHost();
  const tools = buildAdvisorTools(stubScience({ effect: effectPayload, optimize: optimizePayload }));
  const effect = (await runAdvisorTool(tools, host, "science.intervention_effect", {
    observations: [
      { group: "comparison", outcome: 1 }, { group: "comparison", outcome: 2 },
      { group: "intervention", outcome: 4 }, { group: "intervention", outcome: 5 },
    ],
  })) as { meanDifference: number; adjustedEffect: { coefficient: number } };
  assert.equal(effect.meanDifference, 3);
  assert.equal(effect.adjustedEffect.coefficient, 3);
  const portfolio = (await runAdvisorTool(tools, host, "science.resolution_optimize", {
    candidates: [{ id: "x", benefit: 5, cost: 1, risk: 1, uncertainty: 0 }],
    budget: 5, riskCap: 5,
  })) as { selectedIds: string[] };
  assert.deepEqual(portfolio.selectedIds, ["x"]);
  assert.equal(host.executions, 0);
});

test("an unconfigured science service fails the compute tools closed, never with invented numbers", async () => {
  const host = new RecordingHost();
  const tools = buildAdvisorTools(new AdvisorScienceClient({ baseUrl: null }));
  await assert.rejects(
    () => runAdvisorTool(tools, host, "science.intervention_effect", { observations: [{ group: "intervention", outcome: 1 }] }),
    /SCIENCE_UNAVAILABLE|unavailable/,
  );
});

test("prepare_action validates the proposal and can only produce a pending record", async () => {
  const host = new RecordingHost();
  const tools = buildAdvisorTools(new AdvisorScienceClient({ baseUrl: null }));
  const out = (await runAdvisorTool(tools, host, "recommendation.prepare_action", {
    matterId: "m1",
    proposal: {
      summary: "Send the client a notice.",
      rationale: "The deadline is recorded on the matter.",
      proposedActionType: "send_client_notice",
      proposedRecipientKind: "client",
      draftContent: "Dear client…",
      risks: ["Address on file may be stale."],
    },
  })) as { status: string; proposalId: string };
  assert.equal(out.status, "pending_human_authorization");
  assert.equal(out.proposalId, "prop-1");
  assert.deepEqual(host.calls, ["preparePendingAction"]);
  assert.equal(host.executions, 0);
  // A proposal carrying an approval-shaped field is refused whole by the contract check.
  await assert.rejects(
    () => runAdvisorTool(tools, host, "recommendation.prepare_action", {
      matterId: "m1",
      proposal: { summary: "x", rationale: "y", proposedActionType: null, proposedRecipientKind: null, draftContent: null, risks: [], approved: true },
    }),
    /INVALID_TOOL_INPUT|unexpected field/,
  );
  assert.equal(host.executions, 0);
});

test("the science client validates response shapes field by field", async () => {
  const bad = new AdvisorScienceClient({
    baseUrl: "http://science.test",
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ meanDifference: "three" }) }),
  });
  const result = await bad.interventionEffect({ observations: [{ group: "intervention", outcome: 1, covariates: {} }] });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "invalid_response");
});
