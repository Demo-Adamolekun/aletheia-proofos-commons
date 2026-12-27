// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Policy as Code PC3 — policy simulation (POLICY-AS-CODE-SPEC §5;
// build spec docs/build-specs/policy-as-code-pc3-build-spec.md).
//
// An administrator tests a DRAFT policy document — never the live
// one — against synthetic historical scenarios. Simulation never
// runs against live institutional records. Each scenario is
// evaluated with the PC2 pure evaluator against the draft and,
// where a version of the same policy is in effect, against that
// baseline; the differences are the report: actions that would
// become prohibited, additional approval requirements imposed,
// conflicting obligations detected (from the evaluations' own
// conflict records), missing authority assignments (a required role
// no scenario approval or live delegation fills), potential
// operational bottlenecks (approval-count deltas and — where the
// scenario carries a recorded timeline — a latency delta computed
// from that timeline and labelled replayed arithmetic, not
// prediction), and unintended consequences as a structured
// human-review checklist the simulation assembles (rules whose
// scope widened, exceptions orphaned by the change, delegations
// invalidated), labelled as prompts for review, not computed
// claims.
//
// The report content is deterministic: the same draft, baseline,
// scenario set, exceptions, delegations, and instant produce a
// byte-identical report content hash. The store seals the report
// (policy-pc3-store.ts) citing the draft document's hash and the
// scenario set's hash, so a simulation result is reproducible and
// citable in a ratification record.

import { recordHash } from "../crypto/hash.js";
import { badRequest } from "../util.js";
import {
  evaluatePolicyDocument,
  validateEvaluationContext,
  type AuthorityDelegation,
  type EvaluationContext,
  type PolicyDocument,
  type PolicyException,
  type PolicyRule,
} from "./constitution-engine.js";
import { presentPolicyEvaluation, POLICY_EVALUATION_NOTICE, type PolicyPresentation } from "./policy-presentation.js";

export interface SimulationScenario {
  id: string;
  context: EvaluationContext;
  /** The scenario's recorded timeline, where it carries one: how
   * many approvals the recorded run took and how long it elapsed.
   * Bottleneck latency arithmetic replays over this, labelled as
   * such; it is never a prediction. */
  recordedTimeline: { approvals: number; elapsedSeconds: number } | null;
}

export interface ScenarioSimulationResult {
  scenarioId: string;
  outcome: string;
  state: PolicyPresentation["state"];
  permits: boolean;
  baselineOutcome: string | null;
  baselineState: PolicyPresentation["state"] | null;
  newlyProhibited: boolean;
  /** Draft max required approvals minus baseline max (0 where no
   * baseline governs), over the rules applicable in this scenario. */
  addedApprovals: number;
  addedRoles: string[];
  presentation: PolicyPresentation;
}

export interface PolicySimulationContent {
  schema: "aletheia.policy-simulation/v1";
  policyId: string;
  draftVersion: number;
  draftHash: string;
  baseline: { version: number; hash: string } | null;
  scenarioSetHash: string;
  atInstant: string;
  results: ScenarioSimulationResult[];
  prohibitedScenarioIds: string[];
  conflictsDetected: { scenarioId: string; ruleIds: string[]; detail: string; resolvedByPriority: string | null }[];
  missingAuthority: { scenarioId: string; role: string }[];
  bottlenecks: { scenarioId: string; approvalCountDelta: number; latencyDeltaSeconds: number | null; basis: string }[];
  reviewChecklist: { kind: "scope-widened" | "exception-orphaned" | "delegation-invalidated"; detail: string }[];
  notice: string;
  reportContentHash: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateSimulationScenarios(input: unknown): SimulationScenario[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 200) {
    throw badRequest("SIMULATION_SCENARIOS_INVALID", "Simulation requires an array of 1 to 200 synthetic scenarios.");
  }
  const seen = new Set<string>();
  return input.map((entry, i) => {
    if (!isPlainObject(entry)) throw badRequest("SIMULATION_SCENARIOS_INVALID", `scenario[${i}] must be an object.`);
    for (const key of Object.keys(entry)) {
      if (!["id", "context", "recordedTimeline"].includes(key)) throw badRequest("SIMULATION_SCENARIOS_INVALID", `scenario[${i}] carries the unknown field "${key}".`);
    }
    const id = entry["id"];
    if (typeof id !== "string" || id.length === 0 || id.length > 300) throw badRequest("SIMULATION_SCENARIOS_INVALID", `scenario[${i}].id must be a non-empty string.`);
    if (seen.has(id)) throw badRequest("SIMULATION_SCENARIOS_INVALID", `scenario id "${id}" appears twice; scenario ids are unique within a simulation.`);
    seen.add(id);
    const context = validateEvaluationContext(entry["context"]);
    let recordedTimeline: SimulationScenario["recordedTimeline"] = null;
    if (entry["recordedTimeline"] !== undefined && entry["recordedTimeline"] !== null) {
      const tl = entry["recordedTimeline"];
      if (!isPlainObject(tl)) throw badRequest("SIMULATION_SCENARIOS_INVALID", `scenario[${i}].recordedTimeline must be an object or null.`);
      for (const key of Object.keys(tl)) {
        if (!["approvals", "elapsedSeconds"].includes(key)) throw badRequest("SIMULATION_SCENARIOS_INVALID", `scenario[${i}].recordedTimeline carries the unknown field "${key}".`);
      }
      const approvals = tl["approvals"];
      const elapsedSeconds = tl["elapsedSeconds"];
      if (typeof approvals !== "number" || !Number.isSafeInteger(approvals) || approvals < 0 || typeof elapsedSeconds !== "number" || !Number.isSafeInteger(elapsedSeconds) || elapsedSeconds < 0) {
        throw badRequest("SIMULATION_SCENARIOS_INVALID", `scenario[${i}].recordedTimeline approvals and elapsedSeconds must be non-negative integers.`);
      }
      recordedTimeline = { approvals, elapsedSeconds };
    }
    return { id, context, recordedTimeline };
  });
}

/** The approval burden a document imposes in a scenario: the largest
 * requiredApprovals among the rules that apply, and the union of
 * their required roles. Approvals are counted per rule from the
 * same pool, so the burden is the maximum, not the sum. */
function approvalBurden(document: PolicyDocument, context: EvaluationContext, atInstant: string, exceptions: readonly PolicyException[], delegations: readonly AuthorityDelegation[]): { approvals: number; roles: string[]; applicable: PolicyRule[] } {
  const evaluation = evaluatePolicyDocument(document, context, atInstant, { exceptions, delegations });
  const byId = new Map(document.rules.map((r) => [r.ruleId, r]));
  let approvals = 0;
  const roles = new Set<string>();
  const applicable: PolicyRule[] = [];
  for (const trace of evaluation.trace) {
    if (!trace.applicable || trace.supersededByPriorityOf !== null) continue;
    const rule = byId.get(trace.ruleId);
    if (!rule) continue;
    applicable.push(rule);
    approvals = Math.max(approvals, rule.requirements.requiredApprovals);
    for (const role of rule.requirements.requiredRoles) roles.add(role);
  }
  return { approvals, roles: [...roles].sort(), applicable };
}

function rolesCovered(context: EvaluationContext, delegations: readonly AuthorityDelegation[], atInstant: string): Set<string> {
  const covered = new Set<string>();
  for (const approval of context.approvals) for (const role of approval.roles) covered.add(role);
  const approverIds = new Set(context.approvals.map((a) => a.actorId));
  for (const delegation of delegations) {
    if (!approverIds.has(delegation.delegateeId)) continue;
    if (delegation.effectiveFrom > atInstant || atInstant >= delegation.effectiveTo) continue;
    if (delegation.scope.actions.length > 0 && !delegation.scope.actions.includes(context.action)) continue;
    for (const role of delegation.scope.roles) if (delegation.delegatorRoles.includes(role)) covered.add(role);
  }
  return covered;
}

function scopeWidenedChecklist(draft: PolicyDocument, baseline: PolicyDocument | null): PolicySimulationContent["reviewChecklist"] {
  const items: PolicySimulationContent["reviewChecklist"] = [];
  if (!baseline) return items;
  const baselineById = new Map(baseline.rules.map((r) => [r.ruleId, r]));
  for (const rule of draft.rules) {
    const base = baselineById.get(rule.ruleId);
    if (!base) {
      items.push({ kind: "scope-widened", detail: `rule ${rule.ruleId} has no counterpart in the baseline document; its scope is new — prompt for human review` });
      continue;
    }
    const draftAttrs = new Set(Object.keys(rule.conditions));
    for (const attr of Object.keys(base.conditions)) {
      if (!draftAttrs.has(attr)) {
        items.push({ kind: "scope-widened", detail: `rule ${rule.ruleId} no longer conditions on "${attr}", which the baseline required — its scope widened; prompt for human review` });
      }
    }
    for (const [attr, condition] of Object.entries(rule.conditions)) {
      const baseCondition = base.conditions[attr];
      if (!baseCondition || typeof condition !== "object" || typeof baseCondition !== "object") continue;
      const draftValue = condition.value;
      const baseValue = baseCondition.value;
      if (typeof draftValue !== "number" || typeof baseValue !== "number") continue;
      if ((condition.op === "gt" || condition.op === "gte") && condition.op === baseCondition.op && draftValue < baseValue) {
        items.push({ kind: "scope-widened", detail: `rule ${rule.ruleId} lowered the ${attr} threshold from ${baseValue} to ${draftValue} — its scope widened; prompt for human review` });
      }
      if ((condition.op === "lt" || condition.op === "lte") && condition.op === baseCondition.op && draftValue > baseValue) {
        items.push({ kind: "scope-widened", detail: `rule ${rule.ruleId} raised the ${attr} ceiling from ${baseValue} to ${draftValue} — its scope widened; prompt for human review` });
      }
    }
  }
  return items;
}

function orphanedExceptionChecklist(draft: PolicyDocument, exceptions: readonly PolicyException[]): PolicySimulationContent["reviewChecklist"] {
  const items: PolicySimulationContent["reviewChecklist"] = [];
  const byId = new Map(draft.rules.map((r) => [r.ruleId, r]));
  for (const exception of exceptions) {
    if (exception.policyId !== draft.policyId) continue;
    const targets: PolicyRule[] = exception.scope.kind === "rule" ? [byId.get(exception.scope.ruleId)].filter((r): r is PolicyRule => r !== undefined) : draft.rules;
    if (exception.scope.kind === "rule" && targets.length === 0) {
      items.push({ kind: "exception-orphaned", detail: `exception ${exception.id} names rule ${exception.scope.ruleId}, which the draft no longer contains — prompt for human review` });
      continue;
    }
    for (const entry of exception.exceptedRequirements) {
      const [requirement, item] = entry.split(/:(.*)/).filter((s) => s.length > 0) as [string, string?];
      const stillImposed = targets.some((rule) => {
        const req = rule.requirements;
        switch (requirement) {
          case "requiredApprovals":
            return req.requiredApprovals > 0;
          case "requiredRoles":
            return item ? req.requiredRoles.includes(item) : req.requiredRoles.length > 0;
          case "requiredEvidenceKinds":
            return item ? req.requiredEvidenceKinds.includes(item) : req.requiredEvidenceKinds.length > 0;
          case "requiredChecks":
            return item ? req.requiredChecks.includes(item) : req.requiredChecks.length > 0;
          case "forbiddenChecks":
            return item ? req.forbiddenChecks.includes(item) : req.forbiddenChecks.length > 0;
          case "forbiddenEvidenceKinds":
            return item ? req.forbiddenEvidenceKinds.includes(item) : req.forbiddenEvidenceKinds.length > 0;
          default:
            return false;
        }
      });
      if (!stillImposed) {
        items.push({ kind: "exception-orphaned", detail: `exception ${exception.id} excepts ${entry}, which no rule it names in the draft still imposes — prompt for human review` });
      }
    }
  }
  return items;
}

function invalidatedDelegationChecklist(draft: PolicyDocument, delegations: readonly AuthorityDelegation[]): PolicySimulationContent["reviewChecklist"] {
  const items: PolicySimulationContent["reviewChecklist"] = [];
  const governedActions = new Set(draft.rules.map((r) => r.action));
  const requiredRoles = new Set(draft.rules.flatMap((r) => r.requirements.requiredRoles));
  for (const delegation of delegations) {
    if (delegation.scope.actions.length > 0 && !delegation.scope.actions.some((a) => governedActions.has(a))) {
      items.push({ kind: "delegation-invalidated", detail: `delegation ${delegation.id} covers action(s) ${delegation.scope.actions.join(", ")}, none of which the draft governs — prompt for human review` });
    } else if (delegation.scope.roles.length > 0 && !delegation.scope.roles.some((r) => requiredRoles.has(r))) {
      items.push({ kind: "delegation-invalidated", detail: `delegation ${delegation.id} lends role(s) ${delegation.scope.roles.join(", ")}, none of which the draft requires — prompt for human review` });
    }
  }
  return items;
}

export interface SimulatePolicyDraftInput {
  draft: PolicyDocument;
  baseline: PolicyDocument | null;
  scenarios: readonly SimulationScenario[];
  atInstant: string;
  exceptions?: readonly PolicyException[];
  delegations?: readonly AuthorityDelegation[];
}

/** Run the simulation. Pure: identical inputs produce a
 * byte-identical report content hash. */
export function simulatePolicyDraft(input: SimulatePolicyDraftInput): PolicySimulationContent {
  const exceptions = input.exceptions ?? [];
  const delegations = input.delegations ?? [];
  const results: ScenarioSimulationResult[] = [];
  const conflictsDetected: PolicySimulationContent["conflictsDetected"] = [];
  const missingAuthority: PolicySimulationContent["missingAuthority"] = [];
  const bottlenecks: PolicySimulationContent["bottlenecks"] = [];

  for (const scenario of input.scenarios) {
    const evaluation = evaluatePolicyDocument(input.draft, scenario.context, input.atInstant, { exceptions, delegations });
    const presentation = presentPolicyEvaluation(evaluation, { exceptions });
    const draftBurden = approvalBurden(input.draft, scenario.context, input.atInstant, exceptions, delegations);
    let baselineOutcome: string | null = null;
    let baselineState: PolicyPresentation["state"] | null = null;
    let baselineApprovals = 0;
    let baselineRoles: string[] = [];
    if (input.baseline) {
      const baselineEvaluation = evaluatePolicyDocument(input.baseline, scenario.context, input.atInstant, { exceptions, delegations });
      baselineOutcome = baselineEvaluation.outcome;
      baselineState = presentPolicyEvaluation(baselineEvaluation, { exceptions }).state;
      const burden = approvalBurden(input.baseline, scenario.context, input.atInstant, exceptions, delegations);
      baselineApprovals = burden.approvals;
      baselineRoles = burden.roles;
    }
    const addedRoles = draftBurden.roles.filter((r) => !baselineRoles.includes(r));
    const addedApprovals = draftBurden.approvals - baselineApprovals;
    results.push({
      scenarioId: scenario.id,
      outcome: evaluation.outcome,
      state: presentation.state,
      permits: presentation.permits,
      baselineOutcome,
      baselineState,
      newlyProhibited: presentation.state === "PROHIBITED" && baselineState !== "PROHIBITED",
      addedApprovals,
      addedRoles,
      presentation,
    });
    for (const conflict of evaluation.conflicts) {
      conflictsDetected.push({ scenarioId: scenario.id, ruleIds: conflict.ruleIds, detail: conflict.detail, resolvedByPriority: conflict.resolvedByPriority });
    }
    const covered = rolesCovered(scenario.context, delegations, input.atInstant);
    for (const role of draftBurden.roles) {
      if (!covered.has(role)) missingAuthority.push({ scenarioId: scenario.id, role });
    }
    if (addedApprovals > 0) {
      let latencyDeltaSeconds: number | null = null;
      let basis = "approval-count delta only; the scenario carries no recorded timeline";
      if (scenario.recordedTimeline && scenario.recordedTimeline.approvals > 0) {
        latencyDeltaSeconds = Math.round((addedApprovals * scenario.recordedTimeline.elapsedSeconds) / scenario.recordedTimeline.approvals);
        basis = "replayed arithmetic over the scenario's recorded timeline (elapsed seconds per recorded approval), not a prediction";
      }
      bottlenecks.push({ scenarioId: scenario.id, approvalCountDelta: addedApprovals, latencyDeltaSeconds, basis });
    }
  }

  const content: PolicySimulationContent = {
    schema: "aletheia.policy-simulation/v1",
    policyId: input.draft.policyId,
    draftVersion: input.draft.version,
    draftHash: `sha256:${recordHash(input.draft)}`,
    baseline: input.baseline ? { version: input.baseline.version, hash: `sha256:${recordHash(input.baseline)}` } : null,
    scenarioSetHash: `sha256:${recordHash(input.scenarios.map((s) => ({ id: s.id, context: s.context, recordedTimeline: s.recordedTimeline })))}`,
    atInstant: input.atInstant,
    results,
    prohibitedScenarioIds: results.filter((r) => r.state === "PROHIBITED").map((r) => r.scenarioId),
    conflictsDetected,
    missingAuthority,
    bottlenecks,
    reviewChecklist: [
      ...scopeWidenedChecklist(input.draft, input.baseline),
      ...orphanedExceptionChecklist(input.draft, exceptions),
      ...invalidatedDelegationChecklist(input.draft, delegations),
    ],
    notice: POLICY_EVALUATION_NOTICE,
    reportContentHash: "",
  };
  content.reportContentHash = `sha256:${recordHash({ ...content, reportContentHash: "" })}`;
  return content;
}
