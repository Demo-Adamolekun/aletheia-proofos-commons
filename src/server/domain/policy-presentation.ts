// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Policy as Code PC3 — the seven-state runtime presentation layer
// (POLICY-AS-CODE-SPEC §8; build spec
// docs/build-specs/policy-as-code-pc3-build-spec.md).
//
// Demo's seven outcome states are an evaluation-and-presentation
// layer over the machinery that already decides: the release gate
// (PERMIT / DENY over the protected action types) and the
// Constitution Engine evaluator (PC2: PERMIT / DENY / INDETERMINATE
// / NOT_APPLICABLE over institution-defined classes). This module is
// a pure function from a recorded evaluation to its presentation:
// the seven-state vocabulary, a `permits` flag that is true for
// exactly one state, and the explanation contract rendered only
// from fields the underlying record contains — it invents nothing.
//
// Fail-closed is total across the seven states: Permitted is the
// only state that permits. Prohibited, Additional evidence
// required, Additional authorization required, Policy ambiguity,
// Independent review required, and Unable to evaluate all block the
// consequential action, and an engine NOT_APPLICABLE — which is not
// one of the seven states — blocks too and is presented as itself,
// never dressed as a state it is not. There is no override flag, no
// setting, and no parameter of this module that converts a blocking
// state to Permitted: a re-evaluation with more input is a new
// evaluation record (the PC2 rule, generalized to this layer).
//
// The gate remains the sole decider for the protected action types
// and its HARD_FLOORS cannot be configured away; the gate
// presentation below renders the gate record's own checks and
// reason codes and states the hard-floor exception position
// plainly. A missing rule for a gate-protected type remains the
// gate's DENY (ACTION_TYPE_NOT_PERMITTED); this layer never renders
// a gate-protected action as NOT_APPLICABLE.

import type { PolicyEvaluation, PolicyException } from "./constitution-engine.js";

/** The notice every surface this layer produces carries, verbatim
 * in substance (Policy as Code spec §0). */
export const POLICY_EVALUATION_NOTICE =
  "Policy enforcement by this system is an evaluation against the institution's encoded rules; it is not a definitive determination of legal compliance.";

export type PolicyRuntimeState =
  | "PERMITTED"
  | "PROHIBITED"
  | "ADDITIONAL_EVIDENCE_REQUIRED"
  | "ADDITIONAL_AUTHORIZATION_REQUIRED"
  | "POLICY_AMBIGUITY"
  | "INDEPENDENT_REVIEW_REQUIRED"
  | "UNABLE_TO_EVALUATE"
  /** The engine's own fourth outcome for institution-defined
   * classes. Not one of the seven states; presented as itself. */
  | "NOT_APPLICABLE";

export interface AppliedRuleExplanation {
  ruleId: string;
  action: string;
  /** The conditions that matched — why the rule applied. */
  conditionsMet: { attribute: string; expected: unknown; actual: unknown }[];
  provenance: { source: string; provision: string; reference: string }[];
  provenanceRecorded: boolean;
  exceptionsApplied: string[];
  delegationsApplied: string[];
  priorityApplied: boolean;
  supersededByPriorityOf: string | null;
}

export type UnresolvedKind = "evidence" | "authorization" | "review" | "context" | "conflict" | "prohibition";

export interface PolicyExplanation {
  appliedRules: AppliedRuleExplanation[];
  evidenceConsidered: { kind: string; present: boolean }[];
  satisfied: { ruleId: string | null; requirement: string; detail: string }[];
  unresolved: { kind: UnresolvedKind; name: string; detail: string }[];
  /** One entry per unresolved requirement: the recorded exception
   * that names it (with its recorded authorizer), or the plain
   * statement that no exception path exists for it. */
  exceptionPaths: { requirement: string; exceptionId: string | null; authorizedBy: string | null; note: string }[];
  reviewOptions: { kind: string; detail: string }[];
}

export interface PolicyPresentation {
  schema: "aletheia.policy-presentation/v1";
  source: "engine" | "gate";
  /** The underlying record's own outcome: a PC2 outcome for the
   * engine, PERMIT / DENY for the gate. */
  outcome: string;
  state: PolicyRuntimeState;
  /** True for exactly one state: PERMITTED. */
  permits: boolean;
  notice: string;
  explanation: PolicyExplanation;
}

/** A required check is an independent-review requirement when the
 * policy document names it as one: a check named `independentReview`
 * or prefixed `independent-review:`. The name is rule data in the
 * versioned document, like any other required check. */
export function isIndependentReviewCheck(checkName: string): boolean {
  return checkName === "independentReview" || checkName.startsWith("independent-review:") || checkName.startsWith("independentReview:");
}

interface Deficits {
  evidence: { name: string; detail: string }[];
  authorization: { name: string; detail: string }[];
  prohibitions: { name: string; detail: string }[];
  unresolvedChecks: { name: string; detail: string }[];
  reviewChecks: { name: string; detail: string }[];
  absentAttributes: { name: string; detail: string }[];
  ambiguousConditions: { name: string; detail: string }[];
}

function emptyDeficits(): Deficits {
  return { evidence: [], authorization: [], prohibitions: [], unresolvedChecks: [], reviewChecks: [], absentAttributes: [], ambiguousConditions: [] };
}

function exceptionPathFor(
  requirement: string,
  ruleId: string,
  exceptions: readonly PolicyException[],
): PolicyExplanation["exceptionPaths"][number] {
  for (const exception of exceptions) {
    if (exception.scope.kind === "rule" && exception.scope.ruleId !== ruleId) continue;
    const matches = exception.exceptedRequirements.some((entry) => entry === requirement || entry === requirement.split(":")[0]);
    if (!matches) continue;
    return {
      requirement,
      exceptionId: exception.id,
      authorizedBy: exception.authorization?.authorizedBy ?? null,
      note:
        exception.authorization === null
          ? `exception ${exception.id} names this requirement but carries no recorded authorization, so the evaluator treats it as absent`
          : `exception ${exception.id} names this requirement; it was recorded under the authorization of ${exception.authorization.authorizedBy}`,
    };
  }
  return { requirement, exceptionId: null, authorizedBy: null, note: "no exception path exists for this requirement" };
}

/**
 * Present a recorded Constitution Engine evaluation in the
 * seven-state vocabulary with the full explanation contract. Pure:
 * the same evaluation (and the same recorded exceptions) always
 * present identically.
 */
export function presentPolicyEvaluation(evaluation: PolicyEvaluation, options: { exceptions?: readonly PolicyException[] } = {}): PolicyPresentation {
  const exceptions = options.exceptions ?? [];
  const deficits = emptyDeficits();
  const appliedRules: AppliedRuleExplanation[] = [];
  const evidenceConsidered: { kind: string; present: boolean }[] = [];
  const satisfied: PolicyExplanation["satisfied"] = [];
  const unsatisfiedByRule: { ruleId: string; requirement: string }[] = [];

  for (const trace of evaluation.trace) {
    for (const condition of trace.conditions) {
      if (condition.result === "absent") {
        deficits.absentAttributes.push({ name: condition.attribute, detail: `the context attribute "${condition.attribute}" required by ${trace.ruleId} is absent` });
      } else if (condition.result === "ambiguous") {
        deficits.ambiguousConditions.push({ name: condition.attribute, detail: `the condition on "${condition.attribute}" in ${trace.ruleId} cannot be interpreted unambiguously` });
      }
    }
    if (!trace.applicable) continue;
    appliedRules.push({
      ruleId: trace.ruleId,
      action: trace.action,
      conditionsMet: trace.conditions.filter((c) => c.result === "met").map((c) => ({ attribute: c.attribute, expected: c.expected, actual: c.actual })),
      provenance: trace.provenance.map((p) => ({ ...p })),
      provenanceRecorded: trace.provenanceRecorded,
      exceptionsApplied: [...trace.exceptionsApplied],
      delegationsApplied: [...trace.delegationsApplied],
      priorityApplied: trace.priorityApplied,
      supersededByPriorityOf: trace.supersededByPriorityOf,
    });
    if (trace.supersededByPriorityOf !== null) continue;
    for (const req of trace.requirements) {
      if (req.requirement.startsWith("requiredEvidenceKinds:") || req.requirement.startsWith("forbiddenEvidenceKinds:")) {
        evidenceConsidered.push({ kind: req.requirement.split(":").slice(1).join(":"), present: req.detail.includes("is present") });
      }
      if (req.satisfied) {
        satisfied.push({ ruleId: trace.ruleId, requirement: req.requirement, detail: req.detail });
        continue;
      }
      unsatisfiedByRule.push({ ruleId: trace.ruleId, requirement: req.requirement });
      if (req.requirement.startsWith("requiredEvidenceKinds:")) {
        deficits.evidence.push({ name: req.requirement, detail: req.detail });
      } else if (req.requirement === "requiredApprovals" || req.requirement.startsWith("requiredRoles:")) {
        deficits.authorization.push({ name: req.requirement, detail: req.detail });
      } else if (req.requirement.startsWith("requiredChecks:") || req.requirement.startsWith("forbiddenChecks:")) {
        const checkName = req.requirement.split(":").slice(1).join(":");
        if (req.detail.includes("absent from the context")) {
          if (req.requirement.startsWith("requiredChecks:") && isIndependentReviewCheck(checkName)) deficits.reviewChecks.push({ name: req.requirement, detail: req.detail });
          else deficits.unresolvedChecks.push({ name: req.requirement, detail: req.detail });
        } else {
          deficits.prohibitions.push({ name: req.requirement, detail: req.detail });
        }
      } else if (req.requirement.startsWith("forbiddenEvidenceKinds:")) {
        deficits.prohibitions.push({ name: req.requirement, detail: req.detail });
      }
    }
  }

  const unresolvedConflicts = evaluation.conflicts.filter((c) => c.resolvedByPriority === null);

  let state: PolicyRuntimeState;
  if (evaluation.outcome === "PERMIT") {
    state = "PERMITTED";
  } else if (evaluation.outcome === "NOT_APPLICABLE") {
    state = "NOT_APPLICABLE";
  } else if (evaluation.outcome === "DENY") {
    if (deficits.prohibitions.length > 0) state = "PROHIBITED";
    else if (deficits.evidence.length > 0) state = "ADDITIONAL_EVIDENCE_REQUIRED";
    else if (deficits.authorization.length > 0) state = "ADDITIONAL_AUTHORIZATION_REQUIRED";
    else state = "PROHIBITED";
  } else {
    // INDETERMINATE.
    if (unresolvedConflicts.length > 0 || deficits.ambiguousConditions.length > 0) state = "POLICY_AMBIGUITY";
    else if (deficits.reviewChecks.length > 0 && deficits.absentAttributes.length === 0 && deficits.unresolvedChecks.length === 0) state = "INDEPENDENT_REVIEW_REQUIRED";
    else state = "UNABLE_TO_EVALUATE";
  }

  const unresolved: PolicyExplanation["unresolved"] = [
    ...deficits.prohibitions.map((d) => ({ kind: "prohibition" as const, name: d.name, detail: d.detail })),
    ...deficits.evidence.map((d) => ({ kind: "evidence" as const, name: d.name, detail: d.detail })),
    ...deficits.authorization.map((d) => ({ kind: "authorization" as const, name: d.name, detail: d.detail })),
    ...deficits.reviewChecks.map((d) => ({ kind: "review" as const, name: d.name, detail: d.detail })),
    ...deficits.unresolvedChecks.map((d) => ({ kind: "context" as const, name: d.name, detail: d.detail })),
    ...deficits.absentAttributes.map((d) => ({ kind: "context" as const, name: d.name, detail: d.detail })),
    ...deficits.ambiguousConditions.map((d) => ({ kind: "conflict" as const, name: d.name, detail: d.detail })),
    ...unresolvedConflicts.map((c) => ({ kind: "conflict" as const, name: c.ruleIds.join(", ") || evaluation.policyId, detail: c.detail })),
  ];

  const seenRequirements = new Set<string>();
  const exceptionPaths: PolicyExplanation["exceptionPaths"] = [];
  for (const entry of unsatisfiedByRule) {
    if (seenRequirements.has(entry.requirement)) continue;
    seenRequirements.add(entry.requirement);
    exceptionPaths.push(exceptionPathFor(entry.requirement, entry.ruleId, exceptions));
  }

  const reviewOptions: PolicyExplanation["reviewOptions"] = [];
  if (unresolvedConflicts.length > 0) {
    reviewOptions.push({ kind: "policy-conflict-queue", detail: "the unresolved conflict is routed to the policy conflict queue for authorized human review; the system does not resolve a material conflict itself" });
  }
  if (state !== "PERMITTED" && state !== "NOT_APPLICABLE") {
    reviewOptions.push({ kind: "new-evaluation", detail: "a re-evaluation with more input is a new evaluation record; no state in this presentation can be converted into Permitted" });
  }
  if (reviewOptions.length === 0) {
    reviewOptions.push({ kind: "none", detail: "none" });
  }

  return {
    schema: "aletheia.policy-presentation/v1",
    source: "engine",
    outcome: evaluation.outcome,
    state,
    permits: state === "PERMITTED",
    notice: POLICY_EVALUATION_NOTICE,
    explanation: { appliedRules, evidenceConsidered, satisfied, unresolved, exceptionPaths, reviewOptions },
  };
}

/** The gate record's structural shape (core/gate-decision.js): the
 * decision, its checks in evaluation order, and its reason codes. */
export interface GateEvaluationRecord {
  decision: "PERMIT" | "DENY";
  checks: { id: string; passed: boolean; code: string }[];
  reasons: string[];
}

/**
 * Present a release-gate evaluation in the same vocabulary. The
 * gate returns PERMIT / DENY only: PERMIT presents as Permitted and
 * DENY as Prohibited, with the gate's own checks and reason codes
 * carried into the explanation and no field invented that the gate
 * record does not contain.
 */
export function presentGateEvaluation(record: GateEvaluationRecord): PolicyPresentation {
  const state: PolicyRuntimeState = record.decision === "PERMIT" ? "PERMITTED" : "PROHIBITED";
  const satisfied = record.checks.filter((c) => c.passed).map((c) => ({ ruleId: null, requirement: c.id, detail: c.code }));
  const unresolved = record.checks
    .filter((c) => !c.passed)
    .map((c) => ({ kind: "prohibition" as const, name: c.id, detail: `${c.id} failed with reason ${c.code}` }));
  return {
    schema: "aletheia.policy-presentation/v1",
    source: "gate",
    outcome: record.decision,
    state,
    permits: state === "PERMITTED",
    notice: POLICY_EVALUATION_NOTICE,
    explanation: {
      appliedRules: [],
      evidenceConsidered: [],
      satisfied,
      unresolved,
      exceptionPaths:
        record.decision === "DENY"
          ? [
              {
                requirement: "(gate requirements)",
                exceptionId: null,
                authorizedBy: null,
                note: "no exception is available: the release gate's hard floors cannot be configured away by a policy document, an exception, or a delegation",
              },
            ]
          : [],
      reviewOptions: record.decision === "DENY" ? [{ kind: "none", detail: "none" }] : [{ kind: "none", detail: "none" }],
    },
  };
}
