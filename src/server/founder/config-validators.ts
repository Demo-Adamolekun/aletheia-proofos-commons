// SPDX-License-Identifier: MPL-2.0
// FI-2 — Institutional configuration environment: validators, preview,
// and version history.
//
// The configuration snapshot is a plain record over constructs the
// platform already stores (departments, role bundles, approval chains,
// policy requirements, workflow states and transitions). Every
// validator is a deterministic check over that record — no inference,
// no model output. A configuration with a blocking result cannot be
// activated (canActivate); warnings activate only with a recorded
// acknowledgment, which is the caller's recorded act, not this
// module's.

import type { RoleBundleId } from "./role-bundles.js";

export interface ApprovalChain {
  readonly actionClass: string;
  /** Ordered bundle ids; each step must be approved before the next. */
  readonly steps: readonly RoleBundleId[];
  /** Other action classes whose approval must complete before this
   *  chain can start (cross-class approval dependencies). */
  readonly requiresActionClasses?: readonly string[];
}

export interface PolicyRequirement {
  readonly policyId: string;
  readonly actionClass: string;
  /** Requirement kind, e.g. "minimum-approvers" or "evidence-required". */
  readonly kind: string;
  /** Requirement value in the kind's own units, as a string so that
   *  incompatibility is an exact comparison, never a guess. */
  readonly value: string;
}

export interface WorkflowTransition {
  readonly from: string;
  readonly to: string;
}

export interface ConfigurationSnapshot {
  readonly departments: readonly string[];
  readonly assignedBundles: readonly RoleBundleId[];
  readonly approvalChains: readonly ApprovalChain[];
  readonly policyRequirements: readonly PolicyRequirement[];
  readonly workflowStates: readonly string[];
  readonly workflowInitialState: string;
  readonly workflowTransitions: readonly WorkflowTransition[];
}

export type ValidationSeverity = "blocking" | "warning";

export interface ValidationResult {
  readonly code:
    | "missing-authority"
    | "circular-approval"
    | "contradictory-requirements"
    | "unreachable-state";
  readonly severity: ValidationSeverity;
  readonly message: string;
  /** Record path the result refers to, e.g. "approvalChains[2]". */
  readonly path: string;
}

/** Missing authority: an action class with an approval chain that has
 *  no steps, or whose steps name a bundle the institution has not
 *  assigned, has no one who can authorize it. Blocking. */
export function validateMissingAuthority(
  config: ConfigurationSnapshot,
): ValidationResult[] {
  const assigned = new Set(config.assignedBundles);
  const out: ValidationResult[] = [];
  config.approvalChains.forEach((chain, i) => {
    if (chain.steps.length === 0) {
      out.push({
        code: "missing-authority",
        severity: "blocking",
        message: `Action class "${chain.actionClass}" has an approval chain with no approving role bundle.`,
        path: `approvalChains[${i}]`,
      });
      return;
    }
    for (const step of chain.steps) {
      if (!assigned.has(step)) {
        out.push({
          code: "missing-authority",
          severity: "blocking",
          message: `Action class "${chain.actionClass}" requires bundle "${step}", which is not assigned in this configuration.`,
          path: `approvalChains[${i}]`,
        });
      }
    }
  });
  return out;
}

/** Circular approval: a cycle in the cross-class approval dependency
 *  graph — approving action class A requires B, which (transitively)
 *  requires A, so neither can ever be approved first. Edges are the
 *  chains' declared requiresActionClasses, restricted to classes that
 *  have a chain in this snapshot. Blocking. */
export function validateCircularApprovals(
  config: ConfigurationSnapshot,
): ValidationResult[] {
  const classes = new Set(config.approvalChains.map((c) => c.actionClass));
  const edges = new Map<string, string[]>();
  for (const chain of config.approvalChains) {
    edges.set(
      chain.actionClass,
      (chain.requiresActionClasses ?? []).filter((s) => classes.has(s)),
    );
  }
  const out: ValidationResult[] = [];
  const visited = new Set<string>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const dfs = (node: string): void => {
    visited.add(node);
    stack.push(node);
    onStack.add(node);
    for (const next of edges.get(node) ?? []) {
      if (onStack.has(next)) {
        const cycle = [...stack.slice(stack.indexOf(next)), next].join(" -> ");
        out.push({
          code: "circular-approval",
          severity: "blocking",
          message: `Circular approval dependency: ${cycle}.`,
          path: "approvalChains",
        });
      } else if (!visited.has(next)) {
        dfs(next);
      }
    }
    stack.pop();
    onStack.delete(node);
  };
  for (const node of edges.keys()) if (!visited.has(node)) dfs(node);
  return out;
}

/** Contradictory requirements: two active policy requirements on the
 *  same action class and kind with different values. Surfaced for
 *  human review, never auto-resolved. Warning (activation requires a
 *  recorded acknowledgment). */
export function validateContradictoryRequirements(
  config: ConfigurationSnapshot,
): ValidationResult[] {
  const out: ValidationResult[] = [];
  const seen = new Map<string, PolicyRequirement>();
  config.policyRequirements.forEach((req, i) => {
    const key = `${req.actionClass}\u0000${req.kind}`;
    const prior = seen.get(key);
    if (prior && prior.value !== req.value) {
      out.push({
        code: "contradictory-requirements",
        severity: "warning",
        message: `Policies "${prior.policyId}" and "${req.policyId}" impose incompatible "${req.kind}" requirements on "${req.actionClass}" ("${prior.value}" vs "${req.value}"). A person must resolve this; it is not resolved automatically.`,
        path: `policyRequirements[${i}]`,
      });
    } else if (!prior) {
      seen.set(key, req);
    }
  });
  return out;
}

/** Unreachable state: a workflow state no permitted transition reaches
 *  from the initial state. Blocking for non-initial states. */
export function validateUnreachableStates(
  config: ConfigurationSnapshot,
): ValidationResult[] {
  const reachable = new Set<string>([config.workflowInitialState]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of config.workflowTransitions) {
      if (reachable.has(t.from) && !reachable.has(t.to)) {
        reachable.add(t.to);
        changed = true;
      }
    }
  }
  return config.workflowStates
    .filter((s) => !reachable.has(s))
    .map((s) => ({
      code: "unreachable-state" as const,
      severity: "blocking" as const,
      message: `Workflow state "${s}" cannot be reached from the initial state "${config.workflowInitialState}" by any permitted transition.`,
      path: "workflowStates",
    }));
}

export function validateConfiguration(
  config: ConfigurationSnapshot,
): ValidationResult[] {
  return [
    ...validateMissingAuthority(config),
    ...validateCircularApprovals(config),
    ...validateContradictoryRequirements(config),
    ...validateUnreachableStates(config),
  ];
}

/** Activation gate: fail closed. Any blocking result stops activation;
 *  warnings require the caller's recorded acknowledgment flag. */
export function canActivate(
  results: readonly ValidationResult[],
  warningsAcknowledged: boolean,
): boolean {
  if (results.some((r) => r.severity === "blocking")) return false;
  if (results.some((r) => r.severity === "warning") && !warningsAcknowledged)
    return false;
  return true;
}

export interface ConfigurationPreview {
  readonly results: ValidationResult[];
  readonly activatable: boolean;
  /** Effective approval chain per action class, for human review. */
  readonly effectiveChains: readonly {
    actionClass: string;
    steps: readonly RoleBundleId[];
  }[];
}

export function previewConfiguration(
  config: ConfigurationSnapshot,
  warningsAcknowledged: boolean,
): ConfigurationPreview {
  const results = validateConfiguration(config);
  return {
    results,
    activatable: canActivate(results, warningsAcknowledged),
    effectiveChains: config.approvalChains.map((c) => ({
      actionClass: c.actionClass,
      steps: c.steps,
    })),
  };
}

export interface ConfigurationVersion {
  readonly version: number;
  readonly activatedAt: string;
  readonly activatedByBundle: RoleBundleId;
  readonly snapshot: ConfigurationSnapshot;
  readonly validationResults: ValidationResult[];
}

/** Structural diff between two snapshots: added/removed entries per
 *  section, by stable string form. Deterministic; no semantic claims. */
export function diffConfigurations(
  a: ConfigurationSnapshot,
  b: ConfigurationSnapshot,
): { section: string; added: string[]; removed: string[] }[] {
  const sections: { section: string; a: string[]; b: string[] }[] = [
    { section: "departments", a: [...a.departments], b: [...b.departments] },
    {
      section: "assignedBundles",
      a: [...a.assignedBundles],
      b: [...b.assignedBundles],
    },
    {
      section: "approvalChains",
      a: a.approvalChains.map((c) => `${c.actionClass}:${c.steps.join(">")}`),
      b: b.approvalChains.map((c) => `${c.actionClass}:${c.steps.join(">")}`),
    },
    {
      section: "workflowStates",
      a: [...a.workflowStates],
      b: [...b.workflowStates],
    },
  ];
  return sections.map(({ section, a: av, b: bv }) => ({
    section,
    added: bv.filter((x) => !av.includes(x)),
    removed: av.filter((x) => !bv.includes(x)),
  }));
}
