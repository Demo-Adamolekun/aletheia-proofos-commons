// RFC-073 typed advisory roles — unit tests for the registry, the
// closed role-output contract, the orchestrator's determinism, and
// dissent preservation. The negative core: a role output has no field
// that can express approval, authorization, consent, or clearance,
// and an output that tries to carry one is refused whole.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ADVISORY_ROLES, getAdvisoryRole, type RoleAnalysisContext } from "../../src/server/advisor/roles.js";
import { runOrchestration } from "../../src/server/advisor/orchestrator.js";
import { checkAdvisorSource, checkRoleOutput, type AdvisorOutput, type AdvisorSource } from "../../src/server/advisor/types.js";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";
import { openRecord, sealRecord } from "../../src/server/crypto/hash.js";
import type { AdvisorMatter } from "../../src/server/advisor/types.js";

const MATTER: AdvisorMatter = {
  reference: "M-2026-000001",
  title: "Housing matter",
  category: "housing",
  clientName: "Jordan Example",
  description: "The landlord served a notice and the client asks what to do next.",
};

const TEMPLATE_SOURCE: AdvisorSource = { kind: "template", name: "deterministic-template-advisor", version: "17.0.0", isAiModel: false, model: null, providerRequestId: null };

async function templateContext(): Promise<RoleAnalysisContext> {
  const { output, source } = await new TemplateAdvisor().recommend(MATTER);
  return { matter: MATTER, substrateOutput: output, source, snapshotId: "snapshot_test", snapshotHash: "sha256:test-snapshot-hash", matterRecordRef: "mat_test" };
}

test("the registry carries the six RFC-073 roles under their public names, in orchestration order", () => {
  assert.deepEqual(
    ADVISORY_ROLES.map((r) => [r.key, r.name]),
    [
      ["sensor", "Signal Review"],
      ["simulator", "Impact Simulation"],
      ["rule_keeper", "Rules and Authority Mapping"],
      ["legibility", "Legibility Review"],
      ["adversarial_critic", "Adversarial Review"],
      ["consequence_checker", "Consequence Review"],
    ],
  );
  for (const role of ADVISORY_ROLES) {
    assert.equal(getAdvisoryRole(role.key), role);
    assert.ok(role.forbiddenOutputs.includes("release_recommendation"), `${role.key} forbids release recommendations`);
    assert.ok(role.inputView.length > 0, `${role.key} declares an input view`);
  }
  assert.throws(() => getAdvisoryRole("chamber" as never), /unknown advisory role/);
});

test("role output validation: a conforming output passes; anything unexpected is refused whole, never stripped", () => {
  const good = { roleKey: "sensor", stance: "neutral", findings: [{ kind: "observation", statement: "A recorded observation.", recordRefs: ["mat_test"] }] };
  assert.deepEqual(checkRoleOutput(good, "sensor"), good);
  // No field exists that can express authority: each of these is refused, not dropped.
  for (const field of ["approved", "authorization", "consent", "clearance", "externalReleaseAllowed", "releaseDecision", "decision"]) {
    assert.throws(() => checkRoleOutput({ ...good, [field]: true }), new RegExp(`unexpected field ${field}`), field);
  }
  assert.throws(() => checkRoleOutput({ ...good, roleKey: "oracle" }), /unknown advisory role key/);
  assert.throws(() => checkRoleOutput({ ...good, roleKey: "simulator" }, "sensor"), /expected sensor/);
  assert.throws(() => checkRoleOutput({ ...good, stance: "certain" }), /stance is invalid/);
  assert.throws(() => checkRoleOutput({ ...good, findings: [{ kind: "verdict", statement: "x", recordRefs: [] }] }), /kind is invalid/);
  assert.throws(() => checkRoleOutput({ ...good, findings: [{ kind: "observation", statement: "x", recordRefs: [], confidence: 0.99 }] }), /unexpected field confidence/);
  assert.throws(() => checkRoleOutput({ ...good, findings: [{ kind: "observation", statement: "", recordRefs: [] }] }), /statement is invalid/);
});

test("provenance validation: a contribution cannot be constructed from an incomplete advisor source", () => {
  assert.deepEqual(checkAdvisorSource(TEMPLATE_SOURCE), TEMPLATE_SOURCE);
  const { isAiModel: _dropped, ...noAiFlag } = TEMPLATE_SOURCE;
  assert.throws(() => checkAdvisorSource(noAiFlag), /isAiModel is invalid/);
  assert.throws(() => checkAdvisorSource({ ...TEMPLATE_SOURCE, name: "" }), /name is invalid/);
  assert.throws(() => checkAdvisorSource({ ...TEMPLATE_SOURCE, kind: "oracle" }), /kind is invalid/);
  assert.throws(() => checkAdvisorSource(null), /must be an object/);
});

test("determinism (template substrate): the same matter and snapshot produce identical contributions and synthesis", async () => {
  const ctx = await templateContext();
  const first = runOrchestration(ctx);
  const second = runOrchestration(ctx);
  assert.deepEqual(second, first);
  assert.equal(first.contributions.length, 6);
  assert.deepEqual(
    first.contributions.map((c) => c.roleKey),
    ["sensor", "simulator", "rule_keeper", "legibility", "adversarial_critic", "consequence_checker"],
  );
  // Every contribution cites the run's snapshot — a contribution formed over any other input set is non-conformant on its face.
  for (const c of first.contributions) {
    assert.ok(c.findings.some((f) => f.recordRefs.includes("snapshot_test")), `${c.roleKey} cites the snapshot`);
    assert.deepEqual(Object.keys(c).sort(), ["findings", "roleKey", "stance"], `${c.roleKey} carries exactly the closed shape`);
  }
});

test("dissent preservation: the Adversarial Review objection is carried verbatim, flagged, and never averaged away", async () => {
  const ctx = await templateContext();
  const { contributions, synthesis } = runOrchestration(ctx);
  const critic = contributions.find((c) => c.roleKey === "adversarial_critic")!;
  const objection = critic.findings.find((f) => f.kind === "objection")!;
  assert.ok(objection, "the template substrate proposing an action draws an objection");
  assert.equal(critic.stance, "objects");
  assert.equal(synthesis.dissent.present, true);
  assert.deepEqual(synthesis.dissent.roleKeys, ["adversarial_critic"]);
  assert.ok(synthesis.dissent.statements.includes(objection.statement), "the objection survives verbatim in the synthesis");
  assert.match(synthesis.agreementSummary, /Adversarial Review/);
  assert.match(synthesis.agreementSummary, /Dissent is preserved/);
  // The register states every role's position, the dissenter's included, unresolved.
  assert.equal(synthesis.disagreementRegister.length, 1);
  const positions = synthesis.disagreementRegister[0]!.positions;
  assert.equal(positions.length, 6);
  assert.equal(positions.find((p) => p.roleKey === "adversarial_critic")!.statement, objection.statement);
  assert.equal(synthesis.provenanceNote, "Structured rationale and advisor provenance recorded.");
});

test("no dissent where no role objects: an empty candidate path draws analysis, not objection", () => {
  const output: AdvisorOutput = { summary: "No action is proposed on this record.", rationale: "The record is incomplete.", proposedActionType: null, proposedRecipientKind: null, draftContent: null, risks: [] };
  const source: AdvisorSource = { kind: "anthropic", name: "aletheia-ai", version: "17.0.0", isAiModel: true, model: "fixture-model", providerRequestId: "req_fixture" };
  const ctx: RoleAnalysisContext = { matter: MATTER, substrateOutput: output, source, snapshotId: "snapshot_test", snapshotHash: "sha256:test-snapshot-hash", matterRecordRef: "mat_test" };
  const { contributions, synthesis } = runOrchestration(ctx);
  assert.equal(synthesis.dissent.present, false);
  assert.deepEqual(synthesis.dissent.statements, []);
  assert.ok(contributions.every((c) => c.stance !== "objects"));
});

// ---------------------------------------------------------------------------
// Milestone 07 acceptance fixture: competing hypotheses. A synthetic
// institutional pattern — repeated releases executed with one approval
// where the policy requires two — and a candidate path whose record
// carries two explanations of it. The deliberation must preserve BOTH
// hypotheses, each on its own disjoint evidence, with the dissent
// recorded; it must not adopt either, and it must manufacture neither
// where the record carries none.
// ---------------------------------------------------------------------------

const PATTERN_MATTER: AdvisorMatter = {
  reference: "M-2026-000777",
  title: "SYNTHETIC: repeated single-approval releases",
  category: "consumer",
  clientName: "Alder Creek Example",
  description: "Releases were executed with a single approval where the institution's policy requires two.",
};

const PATTERN_OUTPUT: AdvisorOutput = {
  summary: "Adopt a training programme for payments staff and re-brief the two-approver rule.",
  rationale:
    "The release log shows repeated executions approved by one approver where the policy requires two. The initiators had never trained on the two-approver rule, " +
    "and the executions clustered at quarter-end under deadline pressure, where taking the shortcut saved hours. " +
    "Either a training gap or a shortcut incentive could explain the pattern; the record does not decide between them.",
  proposedActionType: "send_client_notice",
  proposedRecipientKind: "client",
  draftContent: null,
  risks: ["If the cause is the incentive and only training is delivered, the pattern will recur."],
};

const PATTERN_SOURCE: AdvisorSource = { kind: "anthropic", name: "aletheia-ai", version: "17.0.0", isAiModel: true, model: "fixture-model", providerRequestId: "req_pattern_fixture" };

function patternContext(overrides: Partial<RoleAnalysisContext> = {}): RoleAnalysisContext {
  return {
    matter: PATTERN_MATTER,
    substrateOutput: PATTERN_OUTPUT,
    source: PATTERN_SOURCE,
    snapshotId: "snapshot_pattern",
    snapshotHash: "sha256:pattern-snapshot-hash",
    matterRecordRef: "mat_pattern",
    explanationEvidence: { training: ["ev:training-register", "ev:onboarding-schedule"], incentive: ["ev:release-timing-log"] },
    ...overrides,
  };
}

test("competing hypotheses: the training and incentive hypotheses are preserved side by side, on disjoint evidence, with dissent recorded", () => {
  const { contributions, synthesis } = runOrchestration(patternContext());
  assert.equal(contributions.length, 6);
  const critic = contributions.find((c) => c.roleKey === "adversarial_critic")!;
  const hypotheses = critic.findings.filter((f) => f.kind === "hypothesis");
  assert.equal(hypotheses.length, 2, "both explanations the record carries are preserved as hypotheses");
  const training = hypotheses.find((f) => f.statement.includes("training gap"))!;
  const incentive = hypotheses.find((f) => f.statement.includes("shortcut incentive"))!;
  assert.ok(training && incentive, "one hypothesis per explanation family");
  // Each hypothesis rests on its own records, and the sets are disjoint.
  assert.deepEqual([...training.recordRefs].sort(), ["ev:onboarding-schedule", "ev:training-register"]);
  assert.deepEqual(incentive.recordRefs, ["ev:release-timing-log"]);
  assert.ok(training.recordRefs.every((r) => !incentive.recordRefs.includes(r)), "no record evidences both hypotheses");
  // Neither is adopted: both are labelled unresolved, in the record's own words.
  for (const h of hypotheses) assert.match(h.statement, /Hypothesis, unresolved/);
  // The dissent: the critic objects to acting on an unresolved premise,
  // and the objection survives verbatim in the synthesis.
  const objection = critic.findings.find((f) => f.kind === "objection")!;
  assert.ok(objection, "the adversarial contribution objects");
  assert.match(objection.statement, /competing one/);
  assert.equal(critic.stance, "objects");
  assert.equal(synthesis.dissent.present, true);
  assert.ok(synthesis.dissent.roleKeys.includes("adversarial_critic"));
  assert.ok(synthesis.dissent.statements.includes(objection.statement), "the objection survives verbatim in the synthesis");
});

test("competing hypotheses: without named explanation evidence, the hypotheses cite the canonical anchors — disjoint by construction", () => {
  const ctx = patternContext();
  delete ctx.explanationEvidence;
  const { contributions } = runOrchestration(ctx);
  const critic = contributions.find((c) => c.roleKey === "adversarial_critic")!;
  const hypotheses = critic.findings.filter((f) => f.kind === "hypothesis");
  assert.equal(hypotheses.length, 2);
  const training = hypotheses.find((f) => f.statement.includes("training gap"))!;
  const incentive = hypotheses.find((f) => f.statement.includes("shortcut incentive"))!;
  assert.deepEqual(training.recordRefs, ["mat_pattern"], "the training account cites the matter record");
  assert.deepEqual(incentive.recordRefs, ["snapshot_pattern"], "the incentive account cites the run's recorded inputs");
});

test("competing hypotheses: a single carried explanation is preserved as one hypothesis — and a record carrying none manufactures none", () => {
  const single: AdvisorOutput = {
    ...PATTERN_OUTPUT,
    rationale: "The release log shows repeated executions approved by one approver where the policy requires two. The initiators had never trained on the two-approver rule.",
    risks: ["The remedy may not fit every case."],
  };
  const oneRun = runOrchestration(patternContext({ substrateOutput: single }));
  const oneCritic = oneRun.contributions.find((c) => c.roleKey === "adversarial_critic")!;
  const oneHypotheses = oneCritic.findings.filter((f) => f.kind === "hypothesis");
  assert.equal(oneHypotheses.length, 1, "only the explanation the record carries is preserved");
  assert.ok(oneHypotheses[0]!.statement.includes("training gap"));
  const singleObjection = oneCritic.findings.find((f) => f.kind === "objection");
  assert.ok(singleObjection, "acting on the single untested explanation still draws the objection");
  assert.match(singleObjection.statement, /No competing explanation appears in this record/);

  const plain: AdvisorOutput = { summary: "Send the client a routine update.", rationale: "The record is complete and the next step is a status letter.", proposedActionType: "send_client_notice", proposedRecipientKind: "client", draftContent: null, risks: [] };
  const plainRun = runOrchestration(patternContext({ substrateOutput: plain }));
  for (const c of plainRun.contributions) {
    assert.equal(c.findings.filter((f) => f.kind === "hypothesis").length, 0, `${c.roleKey} manufactures no hypothesis from a record carrying none`);
  }
});

test("sealing integrity: editing a stored contribution breaks its hash and fails verification", async () => {
  const ctx = await templateContext();
  const { contributions } = runOrchestration(ctx);
  const record = { schema: "aletheia.advisory-contribution/v1", id: "contrib_test", roleKey: contributions[0]!.roleKey, stance: contributions[0]!.stance, findings: contributions[0]!.findings };
  const sealed = sealRecord(record);
  assert.equal(openRecord(sealed.json, sealed.hash).valid, true);
  const tampered = sealed.json.replace("observation", "clearance");
  assert.notEqual(tampered, sealed.json);
  assert.equal(openRecord(tampered, sealed.hash).valid, false, "a tampered contribution no longer verifies");
});
