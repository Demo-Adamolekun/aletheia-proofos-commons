// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-016 Pre-Execution Shadow Review — server-side domain wrapper.
//
// The record layer itself is the pure core module (core/shadow-review.js),
// shared with the offline verifiers' gate simulations. This wrapper is
// the server's typed entry point to it: it applies the deployment's
// feature flag (AppConfig.shadowReviewMode, RFC-016's Tier 2 rollout)
// to the core evaluation.
//
// Honest scope: RFC-001 ResolutionPath and RFC-012 Commit objects are
// not built in this codebase, so there is no path store or Commit
// endpoint for this wrapper to persist into yet. What exists — and is
// tested — is the full record layer, the validation invariants, the
// escalation-resolution rules, the divergence routing, and the gate
// enforcement point (the optional shadowReview snapshot field in
// core/gate-decision.js and its Python mirror). Wiring this wrapper
// into HTTP routes lands with the ResolutionPath machinery.

import {
  evaluateShadowReview,
  shadowGateSnapshot,
  validateEscalationResolution,
  validateShadowReviewPass,
  validateShadowReviewRequest,
  type ShadowEvaluation,
} from "../../../core/shadow-review.js";
import type { AppConfig } from "../config.js";

export {
  buildStressTestRecord,
  evaluateSimulationPresentation,
  validateStressTestRecord,
  ESCALATION_DECISIONS,
  SHADOW_OUTCOMES,
  SHADOW_PASS_KINDS,
  SIMULATION_QUALITY_CHECKS,
} from "../../../core/shadow-review.js";
export { validateEscalationResolution, validateShadowReviewPass, validateShadowReviewRequest };

export interface ShadowReviewGateState {
  /** Whether the deployment runs shadow review at all (flag not "off"). */
  readonly enabled: boolean;
  /** Whether an open escalation blocks Commit in this deployment ("block" mode). */
  readonly blocking: boolean;
  readonly evaluation: ShadowEvaluation;
  /** The gate snapshot field for this evaluation, or null when the flag is off. */
  readonly gateSnapshot: { status: string; pathVersion: number; reviewedVersion: number | null } | null;
}

/**
 * Evaluate a path version's shadow review under this deployment's flag.
 * Flag off: no gate field is produced and Commit is untouched (the
 * evaluation is still returned for inspection). Warn: the evaluation is
 * surfaced but does not feed the gate, so gateSnapshot stays null.
 * Block: the gate snapshot field is produced and the gate enforces it.
 */
export function evaluateForDeployment(
  config: Pick<AppConfig, "shadowReviewMode">,
  input: { passes?: unknown[]; resolutions?: unknown[]; pathId: string; pathVersion: number },
): ShadowReviewGateState {
  const evaluation = evaluateShadowReview(input);
  const enabled = config.shadowReviewMode !== "off";
  const blocking = config.shadowReviewMode === "block";
  return {
    enabled,
    blocking,
    evaluation,
    gateSnapshot: blocking ? shadowGateSnapshot(evaluation, input.pathVersion) : null,
  };
}
