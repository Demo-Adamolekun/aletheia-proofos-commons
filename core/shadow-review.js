// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS — RFC-016 Pre-Execution Shadow Review (record layer).
//
// Pure functions, no I/O, no clock reads, no mutation of their inputs:
// the same discipline as core/gate-decision.js, for the same reason — a
// shadow review is evidence about a drafted ResolutionPath (RFC-001),
// and evidence must be replayable and must never change release state.
//
// What this module does:
//   * validates a shadow review REQUEST, which may not open until the
//     pre-run definitions are recorded: risk budget, blast radius and
//     rollback condition (the canon section 12 framing, carried onto
//     RFC-016's review request by the package 5 reconciliation);
//   * validates ShadowReviewPass records (three signed advisory passes)
//     and ShadowEscalationResolution records (human only);
//   * evaluates whether a path version may progress to a human Commit
//     (RFC-012): an unresolved escalation blocks, an amended path
//     version invalidates earlier passes, and disagreement between
//     passes is reported as a divergence for RFC-003 — never averaged;
//   * carries RFC-050's advisory simulation-quality governance in its
//     presentation/reliance form only: named checks that pass, block,
//     or are not evaluable, with the weakest check and its repair
//     action named. RFC-050's score-like elements are NOT computed
//     here: a check carrying a numeric score is rejected outright
//     (M0 quarantine — no computed scores under any name).
//
// What this module does not do: it does not run the passes, sign
// records, persist anything, or authorise anything. A pass outcome is
// advice; the one hard effect is RFC-016's own — an open escalation
// blocks Commit, and that block is enforced by the gate (see the
// optional shadowReview snapshot field in core/gate-decision.js),
// not by any reviewer.

import { parseTimestamp } from "./canonical.js";

export const SHADOW_PASS_KINDS = Object.freeze(["legality_consistency", "adversarial_impact", "drift_model_failure"]);
export const SHADOW_OUTCOMES = Object.freeze(["clear", "findings", "escalate"]);
export const SHADOW_SEVERITIES = Object.freeze(["low", "medium", "high"]);
export const ESCALATION_DECISIONS = Object.freeze(["proceed", "amend_path", "abandon_path"]);

/** RFC-050's seven named simulation-quality checks, in the RFC's fixed order. Names only — no scores. */
export const SIMULATION_QUALITY_CHECKS = Object.freeze([
  "consistency",
  "stability",
  "convergence",
  "conservation",
  "boundedness",
  "realizability",
  "accuracy",
]);

/** RFC-050's fixed per-property repair table (presentation form). */
export const SIMULATION_REPAIR_ACTIONS = Object.freeze({
  consistency: "Attach authoritative source material and bind it to the claims the simulation covers.",
  stability: "Record a sensitivity record showing how the output moves when its inputs move, or narrow the simulation's inputs.",
  convergence: "Record the iteration record the convergence judgement rests on, or re-run until the record exists.",
  conservation: "Repair the event chain or replay references so the simulation can be replayed, then re-evaluate.",
  boundedness: "Route the open contradictions to human disposition, then re-evaluate.",
  realizability: "Reconfirm the output has not crossed a Proof Spine boundary; a boundary-disrespecting output stays blocked.",
  accuracy: "Collect the required human review records, then re-evaluate.",
});

const SCORE_FIELDS = Object.freeze(["score", "threshold", "minimumScore", "meanScore", "minScore"]);

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** @param {unknown} v */
function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

/** @param {unknown} v @param {string} label @param {string[]} errors */
function checkTimestamp(v, label, errors) {
  try {
    parseTimestamp(v, label);
  } catch {
    errors.push(`${label} must be an RFC 3339 timestamp with millisecond precision`);
  }
}

/**
 * Validate a shadow review request. A review may not open until the
 * pre-run definitions exist: risk budget, blast radius, rollback
 * condition. Returns a list of problems (empty = valid).
 * @param {unknown} req
 * @returns {string[]}
 */
export function validateShadowReviewRequest(req) {
  if (!isObject(req)) return ["request must be an object"];
  const errors = [];
  if (!isNonEmptyString(req["pathId"]) || !String(req["pathId"]).startsWith("rp_")) errors.push("pathId must be an rp_<uuid> ResolutionPath id");
  if (!Number.isSafeInteger(req["pathVersion"]) || /** @type {number} */ (req["pathVersion"]) < 1) errors.push("pathVersion must be a positive integer");
  if (!isNonEmptyString(req["riskBudget"])) errors.push("riskBudget is required: the risk budget must be defined before the review opens");
  if (!isNonEmptyString(req["blastRadius"])) errors.push("blastRadius is required: the blast radius must be defined before the review opens");
  if (!isNonEmptyString(req["rollbackCondition"])) errors.push("rollbackCondition is required: the rollback condition must be defined before the review opens");
  return errors;
}

/**
 * Validate one finding of a pass, applying the pass-specific validity
 * rules: legality findings must cite, drift findings must state the
 * effect on confidence.
 * @param {unknown} finding
 * @param {string} passKind
 * @param {number} index
 * @returns {string[]}
 */
export function validateShadowFinding(finding, passKind, index) {
  const at = `findings[${index}]`;
  if (!isObject(finding)) return [`${at} must be an object`];
  const errors = [];
  if (!isNonEmptyString(finding["findingId"])) errors.push(`${at}.findingId is required`);
  if (!SHADOW_SEVERITIES.includes(/** @type {string} */ (finding["severity"]))) errors.push(`${at}.severity must be low, medium or high`);
  if (!isNonEmptyString(finding["statement"])) errors.push(`${at}.statement is required: findings are concrete scenarios or defects, not general cautions`);
  if (passKind === "legality_consistency") {
    const cites = finding["cites"];
    if (!Array.isArray(cites) || cites.length === 0 || !cites.every(isNonEmptyString)) {
      errors.push(`${at}.cites is required for legality findings: cite the clause, packet or commitment in conflict`);
    }
  }
  if (passKind === "drift_model_failure") {
    if (!isNonEmptyString(finding["confidenceEffect"])) {
      errors.push(`${at}.confidenceEffect is required for drift findings: state the effect on evidence confidence`);
    }
  }
  return errors;
}

/**
 * Validate a ShadowReviewPass record (RFC-016 data model).
 * @param {unknown} pass
 * @returns {string[]}
 */
export function validateShadowReviewPass(pass) {
  if (!isObject(pass)) return ["pass must be an object"];
  const errors = [];
  if (pass["type"] !== "shadow_review_pass") errors.push('type must be "shadow_review_pass"');
  if (!isNonEmptyString(pass["reviewId"]) || !String(pass["reviewId"]).startsWith("sr_")) errors.push("reviewId must be an sr_<uuid> id");
  if (!isNonEmptyString(pass["pathId"]) || !String(pass["pathId"]).startsWith("rp_")) errors.push("pathId must be an rp_<uuid> ResolutionPath id");
  if (!Number.isSafeInteger(pass["pathVersion"]) || /** @type {number} */ (pass["pathVersion"]) < 1) errors.push("pathVersion must be a positive integer");
  const kind = pass["pass"];
  if (!SHADOW_PASS_KINDS.includes(/** @type {string} */ (kind))) errors.push(`pass must be one of ${SHADOW_PASS_KINDS.join(", ")}`);
  if (!isNonEmptyString(pass["reviewerIdentity"]) || !String(pass["reviewerIdentity"]).startsWith("stage_")) {
    errors.push("reviewerIdentity must be an RFC-004 stage identity (stage_<uuid>): passes run under stage identities, never human actors");
  }
  const outcome = pass["outcome"];
  if (!SHADOW_OUTCOMES.includes(/** @type {string} */ (outcome))) errors.push("outcome must be clear, findings or escalate");
  const findings = pass["findings"];
  if (!Array.isArray(findings)) errors.push("findings must be an array");
  else {
    findings.forEach((f, i) => errors.push(...validateShadowFinding(f, String(kind), i)));
    if (outcome === "clear" && findings.length > 0) errors.push("a clear pass records no findings");
    if (outcome === "findings" && findings.length === 0) errors.push("a findings outcome requires at least one finding");
    if (outcome === "escalate" && findings.length === 0) errors.push("an escalate outcome requires at least one finding meeting the validity rules");
  }
  checkTimestamp(pass["reviewedAt"], "reviewedAt", errors);
  if (!isNonEmptyString(pass["signature"]) || !String(pass["signature"]).startsWith("ed25519:")) errors.push("signature must be an Ed25519 signature (ed25519:<...>)");
  return errors;
}

/**
 * Validate a ShadowEscalationResolution against the pass it lifts.
 * The resolver must be a human actor — a stage identity resolution is
 * invalid (RFC-016 conformance).
 * @param {unknown} resolution
 * @param {unknown} pass  the ShadowReviewPass being resolved
 * @returns {string[]}
 */
export function validateEscalationResolution(resolution, pass) {
  if (!isObject(resolution)) return ["resolution must be an object"];
  const errors = [];
  if (resolution["type"] !== "shadow_escalation_resolution") errors.push('type must be "shadow_escalation_resolution"');
  if (!isNonEmptyString(resolution["resolutionId"]) || !String(resolution["resolutionId"]).startsWith("ser_")) errors.push("resolutionId must be a ser_<uuid> id");
  if (isObject(pass)) {
    if (resolution["reviewId"] !== pass["reviewId"]) errors.push("reviewId must name the escalation it lifts");
    if (pass["outcome"] !== "escalate") errors.push("only an escalate outcome can be resolved");
  } else {
    errors.push("the pass being resolved is required");
  }
  const decidedBy = resolution["decidedBy"];
  if (!isNonEmptyString(decidedBy) || !String(decidedBy).startsWith("actor_")) {
    errors.push("decidedBy must be a human actor (actor_<uuid>): a stage identity cannot lift an escalation");
  }
  if (!ESCALATION_DECISIONS.includes(/** @type {string} */ (resolution["decision"]))) errors.push("decision must be proceed, amend_path or abandon_path");
  if (!isNonEmptyString(resolution["rationale"])) errors.push("rationale is required: the reason for the decision is part of the record");
  checkTimestamp(resolution["decidedAt"], "decidedAt", errors);
  if (isObject(pass) && isNonEmptyString(resolution["decidedAt"]) && isNonEmptyString(pass["reviewedAt"])) {
    try {
      if (parseTimestamp(resolution["decidedAt"], "decidedAt") <= parseTimestamp(pass["reviewedAt"], "reviewedAt")) {
        errors.push("decidedAt must post-date the escalation it lifts");
      }
    } catch {
      // Timestamp format errors are already recorded above.
    }
  }
  if (!isNonEmptyString(resolution["signature"]) || !String(resolution["signature"]).startsWith("ed25519:")) errors.push("signature must be an Ed25519 signature (ed25519:<...>)");
  return errors;
}

/**
 * @typedef {Object} ShadowEvaluation
 * @property {"clear" | "findings" | "open_escalation" | "incomplete"} status
 * @property {boolean} commitPermitted
 * @property {string[]} reasons
 * @property {string[]} openEscalations
 * @property {{ reviewId: unknown, errors: string[] }[]} invalidPasses
 * @property {null | { type: "shadow_review_divergence", route: "RFC-003", pathId: string, pathVersion: number, outcomes: Record<string, string> }} divergence
 */

/**
 * Evaluate the shadow review state of one exact path version.
 * Pure: reads only its arguments, mutates nothing.
 *
 * @param {{ passes?: unknown[], resolutions?: unknown[], pathId: string, pathVersion: number }} input
 * @returns {ShadowEvaluation}
 */
export function evaluateShadowReview(input) {
  const passes = Array.isArray(input?.passes) ? input.passes : [];
  const resolutions = Array.isArray(input?.resolutions) ? input.resolutions : [];
  const reasons = [];
  const invalidPasses = [];
  /** @type {Map<string, Record<string, unknown>>} */
  const byKind = new Map();
  for (const p of passes) {
    if (!isObject(p) || p["pathId"] !== input.pathId || p["pathVersion"] !== input.pathVersion) continue; // other versions never count for this one
    const errors = validateShadowReviewPass(p);
    if (errors.length > 0) {
      invalidPasses.push({ reviewId: p["reviewId"] ?? null, errors });
      continue;
    }
    byKind.set(String(p["pass"]), p);
  }
  if (invalidPasses.length > 0) reasons.push("INVALID_PASS_RECORD");
  const missing = SHADOW_PASS_KINDS.filter((k) => !byKind.has(k));
  if (missing.length > 0) reasons.push("SHADOW_REVIEW_INCOMPLETE");

  // Divergence: one pass clears what another escalates. Reported for
  // RFC-003 handling, never averaged into a merged outcome.
  const outcomes = [...byKind.values()].map((p) => String(p["outcome"]));
  let divergence = null;
  if (outcomes.includes("clear") && outcomes.includes("escalate")) {
    /** @type {Record<string, string>} */
    const byPass = {};
    for (const [k, p] of byKind) byPass[k] = String(p["outcome"]);
    divergence = { type: /** @type {const} */ ("shadow_review_divergence"), route: /** @type {const} */ ("RFC-003"), pathId: input.pathId, pathVersion: input.pathVersion, outcomes: byPass };
    reasons.push("SHADOW_REVIEW_DIVERGENCE");
  }

  const openEscalations = [];
  let terminalDecision = false;
  for (const p of byKind.values()) {
    if (p["outcome"] !== "escalate") continue;
    const lifts = resolutions.filter((r) => isObject(r) && r["reviewId"] === p["reviewId"] && validateEscalationResolution(r, p).length === 0);
    if (lifts.length === 0) {
      openEscalations.push(String(p["reviewId"]));
    } else if (lifts.some((r) => isObject(r) && r["decision"] !== "proceed")) {
      // amend_path / abandon_path resolve the escalation but end this
      // version's road to Commit: an amended path is a new version
      // needing a fresh review; an abandoned path is not committed.
      terminalDecision = true;
    }
  }
  if (openEscalations.length > 0) reasons.push("SHADOW_REVIEW_OPEN_ESCALATION");
  if (terminalDecision) reasons.push("SHADOW_REVIEW_PATH_ENDED_BY_RESOLUTION");

  const status =
    openEscalations.length > 0 ? "open_escalation" : missing.length > 0 || invalidPasses.length > 0 ? "incomplete" : outcomes.includes("findings") ? "findings" : "clear";
  const commitPermitted = missing.length === 0 && invalidPasses.length === 0 && openEscalations.length === 0 && !terminalDecision;
  return { status, commitPermitted, reasons, openEscalations, invalidPasses, divergence };
}

/**
 * Build the StressTestRecord — the umbrella output record of a
 * Pre-Execution Stress Testing run (the feature's product name;
 * RFC-016's Pre-Execution Shadow Review is its governing
 * specification). Its constituents are the run's ShadowReviewPass
 * records and any ShadowEscalationResolution records; the record
 * carries the pre-run definitions and the evaluated outcome. It is
 * advisory evidence attached to the path — never authority, and
 * building one mutates no release state.
 *
 * @param {{ recordId: string, request: unknown, passes?: unknown[], resolutions?: unknown[], recordedAt: string }} input
 * @returns {Record<string, unknown>}
 */
export function buildStressTestRecord(input) {
  const requestErrors = validateShadowReviewRequest(input?.request);
  if (requestErrors.length > 0) throw new Error(`invalid shadow review request: ${requestErrors.join("; ")}`);
  const req = /** @type {Record<string, unknown>} */ (input.request);
  const passes = Array.isArray(input.passes) ? input.passes : [];
  const resolutions = Array.isArray(input.resolutions) ? input.resolutions : [];
  const evaluation = evaluateShadowReview({ passes, resolutions, pathId: String(req["pathId"]), pathVersion: Number(req["pathVersion"]) });
  return {
    type: "stress_test_record",
    recordId: input.recordId,
    pathId: req["pathId"],
    pathVersion: req["pathVersion"],
    riskBudget: req["riskBudget"],
    blastRadius: req["blastRadius"],
    rollbackCondition: req["rollbackCondition"],
    passes,
    resolutions,
    status: evaluation.status,
    commitPermitted: evaluation.commitPermitted,
    openEscalations: evaluation.openEscalations,
    divergence: evaluation.divergence,
    advisoryOnly: true,
    recordedAt: input.recordedAt,
  };
}

/**
 * Validate a StressTestRecord: constituents must each be valid and
 * the carried outcome must recompute from them exactly.
 * @param {unknown} record
 * @returns {string[]}
 */
export function validateStressTestRecord(record) {
  if (!isObject(record)) return ["record must be an object"];
  const errors = [];
  if (record["type"] !== "stress_test_record") errors.push('type must be "stress_test_record"');
  if (!isNonEmptyString(record["recordId"]) || !String(record["recordId"]).startsWith("str_")) errors.push("recordId must be a str_<uuid> id");
  const requestErrors = validateShadowReviewRequest({
    pathId: record["pathId"],
    pathVersion: record["pathVersion"],
    riskBudget: record["riskBudget"],
    blastRadius: record["blastRadius"],
    rollbackCondition: record["rollbackCondition"],
  });
  errors.push(...requestErrors);
  if (record["advisoryOnly"] !== true) errors.push("advisoryOnly must be true: a StressTestRecord is evidence, never authority");
  const passes = record["passes"];
  const resolutions = record["resolutions"];
  if (!Array.isArray(passes)) errors.push("passes must be an array of ShadowReviewPass records");
  if (!Array.isArray(resolutions)) errors.push("resolutions must be an array of ShadowEscalationResolution records");
  checkTimestamp(record["recordedAt"], "recordedAt", errors);
  if (errors.length === 0 && Array.isArray(passes) && Array.isArray(resolutions)) {
    const evaluation = evaluateShadowReview({ passes, resolutions, pathId: String(record["pathId"]), pathVersion: Number(record["pathVersion"]) });
    if (record["status"] !== evaluation.status) errors.push("status does not recompute from the constituent passes");
    if (record["commitPermitted"] !== evaluation.commitPermitted) errors.push("commitPermitted does not recompute from the constituent passes");
    if (JSON.stringify(record["openEscalations"] ?? null) !== JSON.stringify(evaluation.openEscalations)) errors.push("openEscalations does not recompute from the constituent passes");
  }
  return errors;
}

/**
 * Map an evaluation onto the optional gate snapshot field consumed by
 * core/gate-decision.js (and its Python mirror). The gate — not any
 * reviewer — enforces the block.
 * @param {ReturnType<typeof evaluateShadowReview>} evaluation
 * @param {number} pathVersion
 * @returns {{ status: string, pathVersion: number, reviewedVersion: number | null }}
 */
export function shadowGateSnapshot(evaluation, pathVersion) {
  return {
    status: evaluation.status === "open_escalation" ? "open_escalation" : evaluation.status === "incomplete" ? "incomplete" : "clear",
    pathVersion,
    reviewedVersion: evaluation.status === "incomplete" ? null : pathVersion,
  };
}

/**
 * RFC-050 advisory simulation-quality governance, presentation and
 * reliance form only. Input checks carry a qualitative status —
 * passed, blocked, or not_evaluable — never a numeric score. A check
 * carrying any score-like field makes the whole input invalid: those
 * elements are under M0 quarantine and are not computed, stored, or
 * displayed under any name.
 *
 * @param {unknown} checks  array of { property, status, rationale }
 * @returns {{ valid: boolean, errors: string[], blocked: boolean, presentableAsReady: boolean, weakestCheck: string | null, nextRepairAction: string | null, advisoryOnly: true, humanReviewRequired: true }}
 */
export function evaluateSimulationPresentation(checks) {
  const base = { blocked: true, presentableAsReady: false, weakestCheck: null, nextRepairAction: null, advisoryOnly: /** @type {const} */ (true), humanReviewRequired: /** @type {const} */ (true) };
  if (!Array.isArray(checks)) return { valid: false, errors: ["checks must be an array"], ...base };
  const errors = [];
  /** @type {Map<string, Record<string, unknown>>} */
  const byProperty = new Map();
  checks.forEach((c, i) => {
    if (!isObject(c)) {
      errors.push(`checks[${i}] must be an object`);
      return;
    }
    for (const field of SCORE_FIELDS) {
      if (field in c) errors.push(`checks[${i}].${field} is not permitted: simulation quality is governed without computed scores`);
    }
    const property = c["property"];
    if (!SIMULATION_QUALITY_CHECKS.includes(/** @type {string} */ (property))) errors.push(`checks[${i}].property must be one of ${SIMULATION_QUALITY_CHECKS.join(", ")}`);
    else if (byProperty.has(String(property))) errors.push(`checks[${i}].property duplicates ${String(property)}`);
    else byProperty.set(String(property), c);
    if (!["passed", "blocked", "not_evaluable"].includes(/** @type {string} */ (c["status"]))) errors.push(`checks[${i}].status must be passed, blocked or not_evaluable`);
    if (!isNonEmptyString(c["rationale"])) errors.push(`checks[${i}].rationale is required`);
  });
  for (const property of SIMULATION_QUALITY_CHECKS) {
    if (!byProperty.has(property)) errors.push(`missing check: ${property} (a check that cannot be run is recorded not_evaluable, never omitted)`);
  }
  if (errors.length > 0) return { valid: false, errors, ...base };
  // Weakest check: the first non-passing check in RFC-050's fixed
  // property order (the RFC's own tie-break), named with its repair.
  const weakest = SIMULATION_QUALITY_CHECKS.find((p) => byProperty.get(p)?.["status"] !== "passed") ?? null;
  const blocked = weakest !== null;
  return {
    valid: true,
    errors: [],
    blocked,
    presentableAsReady: !blocked,
    weakestCheck: weakest,
    nextRepairAction: weakest ? SIMULATION_REPAIR_ACTIONS[/** @type {keyof typeof SIMULATION_REPAIR_ACTIONS} */ (weakest)] : null,
    advisoryOnly: true,
    humanReviewRequired: true,
  };
}
