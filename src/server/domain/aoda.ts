// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// AODA — the Aletheia Organizational Decision Algorithm (directive
// §12, Slice 4 of the compliance-engine build directed 2026-12-15;
// built under the owner's Option A decision of 2026-12-17, recorded
// in docs/build-specs/aoda-build-spec.md).
//
// AODA evaluates candidate *interventions* — the corrective actions
// an institution might take about a finding — by the directive's
// interpretable baseline: mandatory constraint filtering first, then
// a multicriteria weighted utility over the recorded criterion
// values, a Pareto comparison over the same criteria, and a
// single-criterion sensitivity analysis of the recommendation. It
// abstains when the evidence behind the candidates is inadequate,
// and it records every candidate excluded by a constraint, with the
// constraint cited.
//
// The owner's guardrail is enforced in this module's validation, not
// in a comment: a candidate must declare subjectKind "intervention"
// and may carry no other fields — there is no shape in this record
// that scores a person or an organization, and any input that tries
// to introduce one is refused (AODA_SUBJECT_NOT_INTERVENTION /
// AODA_CANDIDATE_FIELD_UNKNOWN). Every criterion value and every
// weight is a human-supplied value recorded in the sealed record, so
// every computed number decomposes into the record's own inputs and
// is reproducible from the record alone. No learned models.
//
// The record idiom is the one Slices 1–3 established: one row per
// version, supersession with a lineage parent, a recordHash seal
// over the version's own fields (inputs and computed result alike),
// append-only enforced in the database (migrations 030 / pg 037),
// and the stored hash re-verified before any version is built on —
// a record that does not verify is refused, never trusted. An
// evaluation may be bound, at creation, to the AOCA finding it
// answers and to the Resolution Book record that carries its
// candidates, each by the version and hash they stand at.
//
// The evaluation recommends; it authorises nothing. Recording one
// does not release, execute, or alter anything; the release gate
// does not read these tables, and a recommendation takes effect only
// through a human decision recorded in the Resolution Book.

import type { Store } from "../db/store.js";
import { recordHash } from "../crypto/hash.js";
import { newId } from "../util.js";
import { getNode, type GraphNode } from "./integrity-graph.js";
import { getResolution, resolutionVersionHash, type ResolutionPath } from "./resolution-book.js";

export class AodaError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AodaError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// The criteria (directive §12) and the closed vocabularies
// ---------------------------------------------------------------------------

/**
 * The directive's eight criteria. Benefit, operational effectiveness,
 * procedural fairness, reversibility, and institutional learning are
 * goods (a higher recorded value is better); implementation cost,
 * risk, and uncertainty are burdens (a lower recorded value is
 * better) and enter the utility with a negative sign — the deep-dive
 * baseline's shape, extended to all eight §12 criteria.
 */
export const AODA_CRITERIA = [
  "benefit",
  "effectiveness",
  "fairness",
  "reversibility",
  "learning",
  "cost",
  "risk",
  "uncertainty",
] as const;
export type AodaCriterion = (typeof AODA_CRITERIA)[number];

export const AODA_POSITIVE_CRITERIA: readonly AodaCriterion[] = ["benefit", "effectiveness", "fairness", "reversibility", "learning"];
export const AODA_NEGATIVE_CRITERIA: readonly AodaCriterion[] = ["cost", "risk", "uncertainty"];

export type AodaWeights = Record<AodaCriterion, number>;
export type AodaCriterionValues = Record<AodaCriterion, number>;

export const AODA_STATES = ["recorded", "withdrawn"] as const;
export type AodaState = (typeof AODA_STATES)[number];

export const AODA_OUTCOMES = ["recommended", "abstained", "all_excluded"] as const;
export type AodaOutcome = (typeof AODA_OUTCOMES)[number];

export type AodaAction = "amend" | "withdraw";

export interface AodaCandidate {
  candidateKey: string;
  /** The guardrail, as data: the only subject an AODA candidate may have. */
  subjectKind: "intervention";
  title: string;
  summary: string | null;
  /** Mandatory constraint filtering: false excludes the candidate before any scoring. */
  permitted: boolean;
  /** The constraint cited for an exclusion; required when permitted is false. */
  constraint: string | null;
  /** Human-supplied criterion values: integers 0–100 (the recorded percentage of the criterion's full attainment); required for a permitted candidate. */
  values: AodaCriterionValues | null;
  /** References to the recorded evidence behind the values; a permitted candidate with none is evidence-inadequate. */
  evidenceRefs: string[];
}

export interface AodaCandidateResult {
  candidateKey: string;
  status: "scored" | "excluded_constraint" | "excluded_evidence";
  exclusionReason: string | null;
  /** The weighted utility, and its decomposition into signed per-criterion contributions. Null unless scored. */
  utility: number | null;
  contributions: AodaCriterionValues | null;
  paretoOptimal: boolean;
  dominatedBy: string[];
  rank: number | null;
}

export interface AodaSensitivityEntry {
  criterion: AodaCriterion;
  /** How that criterion's recorded weight was perturbed, all other weights unchanged. */
  direction: "halved" | "doubled";
  topCandidateKey: string | null;
  flipped: boolean;
}

export interface AodaResult {
  outcome: AodaOutcome;
  recommendedCandidateKey: string | null;
  /** A deterministic explanation generated from the recorded numbers — never free text from a model. */
  explanation: string;
  candidates: AodaCandidateResult[];
  paretoFrontier: string[];
  sensitivity: AodaSensitivityEntry[];
  sensitivityStable: boolean;
}

export interface AodaOperation {
  kind: "created" | "amended" | "withdrawn";
  /** The rationale for this version's own change; required for amend/withdraw. */
  note: string | null;
  decidedBy: string;
  decidedAt: string;
}

export interface AodaEvaluation {
  schema: "aletheia.aoda-evaluation/v1";
  id: string;
  tenantId: string;
  evaluationKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  rationale: string;
  state: AodaState;
  contradictionNodeKey: string | null;
  contradictionVersion: number | null;
  contradictionRecordHash: string | null;
  resolutionKey: string | null;
  resolutionVersion: number | null;
  resolutionRecordHash: string | null;
  weights: AodaWeights;
  candidates: AodaCandidate[];
  result: AodaResult;
  operation: AodaOperation;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Validation (pure — the same checks run for every writer)
// ---------------------------------------------------------------------------

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:._-]*$/;
const MAX_KEY = 200;
const MAX_TITLE = 300;
const MAX_TEXT = 5000;
const MIN_RATIONALE = 3;
const MAX_CANDIDATES = 50;
const MAX_EVIDENCE_REFS = 20;
const MAX_WEIGHT = 1000;

function requireText(value: unknown, code: string, field: string, max: number, min = 1): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min) throw new AodaError(code, `${field} is required (at least ${min} characters).`);
  if (text.length > max) throw new AodaError(code, `${field} exceeds ${max} characters.`);
  return text;
}

function optionalText(value: unknown, code: string, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  return requireText(value, code, field, max);
}

function requireKey(value: unknown, code: string, field: string): string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value) || value.length > MAX_KEY) {
    throw new AodaError(code, `${field} must be at most ${MAX_KEY} characters of letters, digits and :._- and must not start with a separator.`);
  }
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Criterion values and weights are integers by design: the sealed
 * record's canonical form admits only safe integers, and an integer
 * scale (values 0–100, weights 0–1000) keeps every computed number
 * exact — the utility is an integer sum of integer products, with no
 * rounding anywhere between the recorded inputs and the result.
 */
function requireCriterionNumber(value: unknown, code: string, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new AodaError(code, `${field} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

/** Validate the recorded weights: the full criterion set, each a finite non-negative number, at least one positive. */
export function validateWeights(raw: unknown): AodaWeights {
  if (!isPlainObject(raw)) throw new AodaError("AODA_WEIGHTS_INVALID", "weights must be an object naming every criterion.");
  for (const key of Object.keys(raw)) {
    if (!(AODA_CRITERIA as readonly string[]).includes(key)) {
      throw new AodaError("AODA_CRITERION_UNKNOWN", `Unknown criterion "${key}"; the criteria are the directive's eight: ${AODA_CRITERIA.join(", ")}.`);
    }
  }
  const weights = {} as AodaWeights;
  let anyPositive = false;
  for (const criterion of AODA_CRITERIA) {
    if (!(criterion in raw)) throw new AodaError("AODA_WEIGHT_MISSING", `weights must record a weight for every criterion; "${criterion}" is missing.`);
    const value = requireCriterionNumber(raw[criterion], "AODA_WEIGHT_INVALID", `weights.${criterion}`, 0, MAX_WEIGHT);
    weights[criterion] = value;
    if (value > 0) anyPositive = true;
  }
  if (!anyPositive) throw new AodaError("AODA_WEIGHTS_EMPTY", "At least one criterion weight must be positive; an evaluation with all-zero weights ranks nothing and is not recorded.");
  return weights;
}

function validateCriterionValues(raw: unknown, candidateKey: string): AodaCriterionValues {
  if (!isPlainObject(raw)) {
    throw new AodaError("AODA_VALUES_REQUIRED", `Candidate "${candidateKey}" is permitted, so its criterion values must be recorded; an intervention is never scored on unrecorded values.`);
  }
  for (const key of Object.keys(raw)) {
    if (!(AODA_CRITERIA as readonly string[]).includes(key)) {
      throw new AodaError("AODA_CRITERION_UNKNOWN", `Candidate "${candidateKey}" records a value for unknown criterion "${key}".`);
    }
  }
  const values = {} as AodaCriterionValues;
  for (const criterion of AODA_CRITERIA) {
    if (!(criterion in raw)) {
      throw new AodaError("AODA_VALUE_MISSING", `Candidate "${candidateKey}" records no value for criterion "${criterion}"; a permitted candidate is scored on the full criterion set or not at all.`);
    }
    values[criterion] = requireCriterionNumber(raw[criterion], "AODA_VALUE_INVALID", `Candidate "${candidateKey}" values.${criterion}`, 0, 100);
  }
  return values;
}

const CANDIDATE_FIELDS = ["candidateKey", "subjectKind", "title", "summary", "permitted", "constraint", "values", "evidenceRefs"] as const;

/**
 * Validate one candidate. The guardrail lives here: the field set is
 * closed (a field naming a person or an organization — or anything
 * else the record does not define — is refused outright), and the
 * subject kind must be the literal "intervention".
 */
export function validateCandidate(raw: unknown, index: number): AodaCandidate {
  if (!isPlainObject(raw)) throw new AodaError("AODA_CANDIDATE_INVALID", `candidates[${index}] must be an object.`);
  for (const key of Object.keys(raw)) {
    if (!(CANDIDATE_FIELDS as readonly string[]).includes(key)) {
      throw new AodaError(
        "AODA_CANDIDATE_FIELD_UNKNOWN",
        `Candidate field "${key}" is not part of the AODA record. AODA evaluates interventions only: a candidate carries its key, title, constraint outcome, criterion values, and evidence references — never a person or an organization as a subject.`,
      );
    }
  }
  const candidateKey = requireKey(raw["candidateKey"], "AODA_CANDIDATE_KEY_INVALID", `candidates[${index}].candidateKey`);
  if (raw["subjectKind"] !== "intervention") {
    throw new AodaError(
      "AODA_SUBJECT_NOT_INTERVENTION",
      `Candidate "${candidateKey}" declares subjectKind ${JSON.stringify(raw["subjectKind"] ?? null)}; AODA evaluates interventions only — it never scores a person or an organization.`,
    );
  }
  const title = requireText(raw["title"], "AODA_CANDIDATE_TITLE_REQUIRED", `Candidate "${candidateKey}" title`, MAX_TITLE);
  const summary = optionalText(raw["summary"], "AODA_CANDIDATE_SUMMARY_INVALID", `Candidate "${candidateKey}" summary`, MAX_TEXT);
  if (typeof raw["permitted"] !== "boolean") {
    throw new AodaError("AODA_CANDIDATE_PERMITTED_INVALID", `Candidate "${candidateKey}" must record the constraint filter's outcome as permitted: true or false.`);
  }
  const permitted = raw["permitted"];
  const constraint = optionalText(raw["constraint"], "AODA_CONSTRAINT_INVALID", `Candidate "${candidateKey}" constraint`, MAX_TEXT);
  if (!permitted && constraint === null) {
    throw new AodaError("AODA_CONSTRAINT_REQUIRED", `Candidate "${candidateKey}" is excluded by the constraint filter, so the constraint that excludes it must be cited in the record.`);
  }
  const values = permitted ? validateCriterionValues(raw["values"], candidateKey) : raw["values"] === undefined || raw["values"] === null ? null : validateCriterionValues(raw["values"], candidateKey);
  let evidenceRefs: string[] = [];
  if (raw["evidenceRefs"] !== undefined && raw["evidenceRefs"] !== null) {
    if (!Array.isArray(raw["evidenceRefs"]) || raw["evidenceRefs"].some((ref) => typeof ref !== "string")) {
      throw new AodaError("AODA_EVIDENCE_INVALID", `Candidate "${candidateKey}" evidenceRefs must be an array of reference strings.`);
    }
    if (raw["evidenceRefs"].length > MAX_EVIDENCE_REFS) {
      throw new AodaError("AODA_EVIDENCE_TOO_MANY", `Candidate "${candidateKey}" cites at most ${MAX_EVIDENCE_REFS} evidence references.`);
    }
    evidenceRefs = [...new Set(raw["evidenceRefs"] as string[])].map((ref) => requireText(ref, "AODA_EVIDENCE_INVALID", `Candidate "${candidateKey}" evidence reference`, MAX_KEY));
  }
  return { candidateKey, subjectKind: "intervention", title, summary, permitted, constraint, values, evidenceRefs };
}

/** Validate the candidate set: at least one candidate, keys unique within the evaluation. */
export function validateCandidates(raw: unknown): AodaCandidate[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new AodaError("AODA_CANDIDATES_REQUIRED", "An evaluation records at least one candidate intervention; evaluating nothing is not an evaluation.");
  }
  if (raw.length > MAX_CANDIDATES) throw new AodaError("AODA_CANDIDATES_TOO_MANY", `An evaluation compares at most ${MAX_CANDIDATES} candidates.`);
  const candidates = raw.map((entry, index) => validateCandidate(entry, index));
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate.candidateKey)) {
      throw new AodaError("AODA_CANDIDATE_DUPLICATE", `Candidate key "${candidate.candidateKey}" appears twice in this evaluation; keys are unique within an evaluation.`);
    }
    seen.add(candidate.candidateKey);
  }
  return candidates;
}

export interface CreateEvaluationInput {
  tenantId: string;
  evaluationKey: string;
  matterId?: string | null;
  title: string;
  rationale: string;
  contradictionNodeKey?: string | null;
  resolutionKey?: string | null;
  weights: unknown;
  candidates: unknown;
  createdBy: string;
  nowIso: string;
}

export interface ValidatedInputs {
  title: string;
  rationale: string;
  weights: AodaWeights;
  candidates: AodaCandidate[];
}

export function validateEvaluationInputs(input: { title: unknown; rationale: unknown; weights: unknown; candidates: unknown }): ValidatedInputs {
  return {
    title: requireText(input.title, "AODA_TITLE_REQUIRED", "title", MAX_TITLE),
    rationale: requireText(input.rationale, "AODA_RATIONALE_REQUIRED", "rationale", MAX_TEXT, MIN_RATIONALE),
    weights: validateWeights(input.weights),
    candidates: validateCandidates(input.candidates),
  };
}

/**
 * The state machine, as one pure check every operation passes
 * through: amendment and withdrawal are acts on a recorded
 * evaluation. A withdrawn evaluation is terminal: its history
 * stands, and a fresh look is a new evaluation.
 */
export function assertAodaTransition(state: string, action: AodaAction): void {
  if (!(AODA_STATES as readonly string[]).includes(state)) {
    throw new AodaError("AODA_STATE_INVALID", `Unknown evaluation state "${state}".`);
  }
  if (state !== "recorded") {
    throw new AodaError(
      "AODA_NOT_RECORDED",
      `This evaluation is ${state}; ${action} is only possible while an evaluation stands recorded. Its history stands — a fresh look is a new evaluation.`,
    );
  }
}

// ---------------------------------------------------------------------------
// The computation (pure — the directive's interpretable baseline)
// ---------------------------------------------------------------------------

/** Round a computed number for the record: six decimal places, so the stored result is stable and reproducible. */
function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function signedContribution(criterion: AodaCriterion, weight: number, value: number): number {
  return (AODA_NEGATIVE_CRITERIA as readonly AodaCriterion[]).includes(criterion) ? -weight * value : weight * value;
}

function utilityOf(weights: AodaWeights, values: AodaCriterionValues): number {
  let total = 0;
  for (const criterion of AODA_CRITERIA) total += signedContribution(criterion, weights[criterion], values[criterion]);
  return total;
}

function contributionsOf(weights: AodaWeights, values: AodaCriterionValues): AodaCriterionValues {
  const contributions = {} as AodaCriterionValues;
  for (const criterion of AODA_CRITERIA) contributions[criterion] = round6(signedContribution(criterion, weights[criterion], values[criterion]));
  return contributions;
}

/** Pareto dominance over the full criterion set: at least as good on every criterion, strictly better on one. */
function dominates(a: AodaCriterionValues, b: AodaCriterionValues): boolean {
  let strict = false;
  for (const criterion of AODA_CRITERIA) {
    const negative = (AODA_NEGATIVE_CRITERIA as readonly AodaCriterion[]).includes(criterion);
    if (negative ? a[criterion] > b[criterion] : a[criterion] < b[criterion]) return false;
    if (a[criterion] !== b[criterion]) strict = true;
  }
  return strict;
}

function topByUtility(scored: { candidateKey: string; utility: number }[]): string | null {
  let top: { candidateKey: string; utility: number } | null = null;
  for (const entry of scored) {
    if (top === null || entry.utility > top.utility || (entry.utility === top.utility && entry.candidateKey < top.candidateKey)) top = entry;
  }
  return top?.candidateKey ?? null;
}

function formatNumber(value: number): string {
  return String(round6(value));
}

/**
 * Compute an evaluation's result from its recorded inputs — the
 * whole of AODA's mathematics, in one deterministic function:
 *
 * 1. Mandatory constraint filtering: a candidate recorded as not
 *    permitted is excluded, with its cited constraint as the reason.
 * 2. Evidence adequacy: a permitted candidate with no recorded
 *    evidence references is excluded as evidence-inadequate; if no
 *    candidate can be scored, the evaluation abstains (or, when
 *    every candidate fell to the constraint filter, records
 *    all_excluded).
 * 3. Weighted utility: for each scored candidate, the sum of the
 *    signed per-criterion contributions — every number in the result
 *    decomposes into the recorded weights and values.
 * 4. Pareto comparison over the scored candidates' criterion
 *    vectors.
 * 5. Sensitivity: each positive weight is halved and doubled in
 *    turn (all others unchanged) and the leading candidate
 *    recomputed; a change of leader is recorded as a flip.
 */
export function computeAodaResult(weights: AodaWeights, candidates: AodaCandidate[]): AodaResult {
  const results: AodaCandidateResult[] = candidates.map((candidate) => {
    if (!candidate.permitted) {
      return {
        candidateKey: candidate.candidateKey,
        status: "excluded_constraint" as const,
        exclusionReason: candidate.constraint,
        utility: null,
        contributions: null,
        paretoOptimal: false,
        dominatedBy: [],
        rank: null,
      };
    }
    if (candidate.evidenceRefs.length === 0) {
      return {
        candidateKey: candidate.candidateKey,
        status: "excluded_evidence" as const,
        exclusionReason: "No evidence references were recorded for this candidate; the evaluation does not score an intervention whose values rest on nothing in the record.",
        utility: null,
        contributions: null,
        paretoOptimal: false,
        dominatedBy: [],
        rank: null,
      };
    }
    const values = candidate.values as AodaCriterionValues;
    return {
      candidateKey: candidate.candidateKey,
      status: "scored" as const,
      exclusionReason: null,
      utility: round6(utilityOf(weights, values)),
      contributions: contributionsOf(weights, values),
      paretoOptimal: false,
      dominatedBy: [],
      rank: null,
    };
  });

  const scoredCandidates = candidates.filter((candidate) => candidate.permitted && candidate.evidenceRefs.length > 0);
  const scoredResults = results.filter((result) => result.status === "scored");

  // Pareto comparison among the scored candidates.
  const paretoFrontier: string[] = [];
  for (const candidate of scoredCandidates) {
    const result = results.find((entry) => entry.candidateKey === candidate.candidateKey) as AodaCandidateResult;
    const dominators = scoredCandidates
      .filter((other) => other.candidateKey !== candidate.candidateKey && dominates(other.values as AodaCriterionValues, candidate.values as AodaCriterionValues))
      .map((other) => other.candidateKey)
      .sort();
    result.dominatedBy = dominators;
    result.paretoOptimal = dominators.length === 0;
    if (result.paretoOptimal) paretoFrontier.push(candidate.candidateKey);
  }
  paretoFrontier.sort();

  // Ranking by utility, ties broken by candidate key so the order is reproducible.
  const ranked = [...scoredResults].sort((a, b) => (b.utility as number) - (a.utility as number) || a.candidateKey.localeCompare(b.candidateKey));
  ranked.forEach((result, index) => {
    result.rank = index + 1;
  });
  const recommendedCandidateKey = ranked.length > 0 ? ranked[0]!.candidateKey : null;

  const anyPermitted = candidates.some((candidate) => candidate.permitted);
  const outcome: AodaOutcome = recommendedCandidateKey !== null ? "recommended" : anyPermitted ? "abstained" : "all_excluded";

  // Sensitivity of the recommendation to each recorded weight. The
  // perturbed weights are a hypothetical recomputation only — what
  // is recorded is which candidate would lead, never a fractional
  // weight — so the sealed record stays in exact integers.
  const sensitivity: AodaSensitivityEntry[] = [];
  if (recommendedCandidateKey !== null) {
    for (const criterion of AODA_CRITERIA) {
      if (weights[criterion] <= 0) continue;
      for (const direction of ["halved", "doubled"] as const) {
        const perturbed: AodaWeights = { ...weights, [criterion]: direction === "halved" ? weights[criterion] / 2 : weights[criterion] * 2 };
        const top = topByUtility(
          scoredCandidates.map((candidate) => ({ candidateKey: candidate.candidateKey, utility: utilityOf(perturbed, candidate.values as AodaCriterionValues) })),
        );
        sensitivity.push({ criterion, direction, topCandidateKey: top, flipped: top !== recommendedCandidateKey });
      }
    }
  }
  const sensitivityStable = sensitivity.every((entry) => !entry.flipped);

  let explanation: string;
  if (outcome === "all_excluded") {
    explanation = "Every candidate was excluded by the mandatory constraint filter, each with its constraint cited in the record; no intervention is recommended.";
  } else if (outcome === "abstained") {
    explanation =
      "The evaluation abstains: every permitted candidate lacks recorded evidence references, so no candidate was scored and no recommendation is made. Record the evidence behind a candidate's values and amend the evaluation to proceed.";
  } else {
    const top = ranked[0]!;
    const contributions = top.contributions as AodaCriterionValues;
    const parts = AODA_CRITERIA.map((criterion) => ({ criterion, value: contributions[criterion] })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const strongest = parts.slice(0, 3).map((part) => `${part.criterion} (${part.value >= 0 ? "+" : ""}${formatNumber(part.value)})`).join(", ");
    const flips = sensitivity.filter((entry) => entry.flipped);
    explanation =
      `Candidate "${top.candidateKey}" is recommended with utility ${formatNumber(top.utility as number)} under the recorded weights; its largest contributions are ${strongest}. ` +
      (top.paretoOptimal
        ? "It stands on the Pareto frontier: no scored candidate is at least as good on every criterion and better on one. "
        : `It is not Pareto-optimal — ${top.dominatedBy.join(", ")} dominate it on the recorded criteria — and it leads only under the recorded weights. `) +
      (sensitivity.length === 0
        ? "No sensitivity analysis applies."
        : sensitivityStable
          ? "The recommendation is stable: halving or doubling any single criterion weight in turn does not change the leading candidate."
          : `The recommendation is sensitive: ${flips.map((entry) => `the ${entry.criterion} weight ${entry.direction} would put "${entry.topCandidateKey}" first`).join("; ")}.`);
  }

  return { outcome, recommendedCandidateKey, explanation, candidates: results, paretoFrontier, sensitivity, sensitivityStable };
}

/**
 * The feasible-set entry point (RL-9, backlog 18A): AODA's weighted
 * evaluation applied over a named subset of the recorded candidates
 * — the candidates a resource-allocation exercise found feasible
 * under its hard constraints. The evaluation itself is unchanged:
 * the same constraint filter, evidence adequacy, weighted utility,
 * Pareto comparison, and sensitivity, computed by computeAodaResult
 * over exactly the named candidates, in their recorded order. A key
 * that names no recorded candidate is refused, so a feasible set can
 * never silently widen or narrow the evaluation.
 */
export function computeAodaResultForCandidates(weights: AodaWeights, candidates: AodaCandidate[], candidateKeys: readonly string[]): AodaResult {
  const known = new Set(candidates.map((candidate) => candidate.candidateKey));
  for (const key of candidateKeys) {
    if (!known.has(key)) {
      throw new AodaError("AODA_FEASIBLE_KEY_UNKNOWN", `Feasible-set key "${key}" names no candidate in this evaluation; the feasible set is computed from the recorded candidates, never extended by the caller.`);
    }
  }
  const selected = new Set(candidateKeys);
  return computeAodaResult(weights, candidates.filter((candidate) => selected.has(candidate.candidateKey)));
}

// ---------------------------------------------------------------------------
// Hash seal (the graph idiom: recordHash over the version's own fields)
// ---------------------------------------------------------------------------

export interface AodaHashFields {
  tenantId: string;
  evaluationKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  rationale: string;
  state: string;
  contradictionNodeKey: string | null;
  contradictionVersion: number | null;
  contradictionRecordHash: string | null;
  resolutionKey: string | null;
  resolutionVersion: number | null;
  resolutionRecordHash: string | null;
  weights: AodaWeights;
  candidates: AodaCandidate[];
  result: AodaResult;
  operation: AodaOperation;
}

/** The seal over one version's fields — deterministic, and sensitive to every field, inputs and computed result alike. */
export function aodaVersionHash(fields: AodaHashFields): string {
  return recordHash({
    tenantId: fields.tenantId,
    evaluationKey: fields.evaluationKey,
    version: fields.version,
    lineageParentId: fields.lineageParentId,
    matterId: fields.matterId,
    title: fields.title,
    rationale: fields.rationale,
    state: fields.state,
    contradictionNodeKey: fields.contradictionNodeKey,
    contradictionVersion: fields.contradictionVersion,
    contradictionRecordHash: fields.contradictionRecordHash,
    resolutionKey: fields.resolutionKey,
    resolutionVersion: fields.resolutionVersion,
    resolutionRecordHash: fields.resolutionRecordHash,
    weights: fields.weights,
    candidates: fields.candidates,
    result: fields.result,
    operation: fields.operation,
  });
}

function verifyVersionHash(record: AodaEvaluation): void {
  let recomputed: string;
  try {
    recomputed = aodaVersionHash(record);
  } catch {
    throw new AodaError("AODA_INTEGRITY_FAILURE", `Evaluation "${record.evaluationKey}" (version ${record.version}) cannot be re-hashed from its stored fields; AODA refuses to build on an unverifiable record.`);
  }
  if (recomputed !== record.recordHash) {
    throw new AodaError("AODA_INTEGRITY_FAILURE", `Evaluation "${record.evaluationKey}" (version ${record.version}) does not verify against its stored record hash; AODA refuses to build on an unverifiable record.`);
  }
}

/** Recompute a graph node's seal (the exact hash inputs of createNode in the graph module). */
function verifyGraphNodeHash(node: GraphNode): void {
  let recomputed: string;
  try {
    recomputed = recordHash({
      tenantId: node.tenantId,
      nodeKey: node.nodeKey,
      kind: node.kind,
      version: node.version,
      lineageParentId: node.lineageParentId,
      matterId: node.matterId,
      title: node.title,
      summary: node.summary,
      attributes: node.attributes,
      sensitivity: node.sensitivity,
      sourceRef: node.sourceRef,
    });
  } catch {
    throw new AodaError("AODA_INTEGRITY_FAILURE", `Graph node "${node.nodeKey}" (version ${node.version}) cannot be re-hashed from its stored fields; AODA refuses to rely on an unverifiable record.`);
  }
  if (recomputed !== node.recordHash) {
    throw new AodaError("AODA_INTEGRITY_FAILURE", `Graph node "${node.nodeKey}" (version ${node.version}) does not verify against its stored record hash; AODA refuses to rely on an unverifiable record.`);
  }
}

/** Re-verify a Resolution Book record's seal before binding to it. */
function verifyResolutionHash(resolution: ResolutionPath): void {
  let recomputed: string;
  try {
    recomputed = resolutionVersionHash(resolution);
  } catch {
    throw new AodaError("AODA_INTEGRITY_FAILURE", `Resolution "${resolution.resolutionKey}" (version ${resolution.version}) cannot be re-hashed from its stored fields; AODA refuses to rely on an unverifiable record.`);
  }
  if (recomputed !== resolution.recordHash) {
    throw new AodaError("AODA_INTEGRITY_FAILURE", `Resolution "${resolution.resolutionKey}" (version ${resolution.version}) does not verify against its stored record hash; AODA refuses to rely on an unverifiable record.`);
  }
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const AODA_COLUMNS =
  "id, tenant_id AS \"tenantId\", evaluation_key AS \"evaluationKey\", version, lineage_parent_id AS \"lineageParentId\", matter_id AS \"matterId\", title, rationale, state, contradiction_node_key AS \"contradictionNodeKey\", contradiction_version AS \"contradictionVersion\", contradiction_record_hash AS \"contradictionRecordHash\", resolution_key AS \"resolutionKey\", resolution_version AS \"resolutionVersion\", resolution_record_hash AS \"resolutionRecordHash\", weights, candidates, result, operation, record_hash AS \"recordHash\", created_by AS \"createdBy\", created_at AS \"createdAt\"";

interface AodaRow {
  id: string;
  tenantId: string;
  evaluationKey: string;
  version: number | string;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  rationale: string;
  state: string;
  contradictionNodeKey: string | null;
  contradictionVersion: number | string | null;
  contradictionRecordHash: string | null;
  resolutionKey: string | null;
  resolutionVersion: number | string | null;
  resolutionRecordHash: string | null;
  weights: string;
  candidates: string;
  result: string;
  operation: string;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

function parseJsonColumn<T>(raw: string, rowId: string, column: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new AodaError("AODA_RECORD_CORRUPT", `Stored evaluation ${rowId} has unparseable ${column}.`);
  }
}

function parseEvaluation(row: AodaRow): AodaEvaluation {
  const weights = parseJsonColumn<unknown>(row.weights, row.id, "weights");
  const candidates = parseJsonColumn<unknown>(row.candidates, row.id, "candidates");
  const result = parseJsonColumn<unknown>(row.result, row.id, "result");
  const operation = parseJsonColumn<unknown>(row.operation, row.id, "operation");
  if (!isPlainObject(weights) || !Array.isArray(candidates)) {
    throw new AodaError("AODA_RECORD_CORRUPT", `Stored evaluation ${row.id} has malformed weights/candidates.`);
  }
  if (!isPlainObject(result) || !isPlainObject(operation)) {
    throw new AodaError("AODA_RECORD_CORRUPT", `Stored evaluation ${row.id} has a malformed result/operation.`);
  }
  return {
    schema: "aletheia.aoda-evaluation/v1",
    id: row.id,
    tenantId: row.tenantId,
    evaluationKey: row.evaluationKey,
    version: Number(row.version),
    lineageParentId: row.lineageParentId,
    matterId: row.matterId,
    title: row.title,
    rationale: row.rationale,
    state: row.state as AodaState,
    contradictionNodeKey: row.contradictionNodeKey,
    contradictionVersion: row.contradictionVersion === null ? null : Number(row.contradictionVersion),
    contradictionRecordHash: row.contradictionRecordHash,
    resolutionKey: row.resolutionKey,
    resolutionVersion: row.resolutionVersion === null ? null : Number(row.resolutionVersion),
    resolutionRecordHash: row.resolutionRecordHash,
    weights: weights as AodaWeights,
    candidates: candidates as AodaCandidate[],
    result: result as unknown as AodaResult,
    operation: operation as unknown as AodaOperation,
    recordHash: row.recordHash,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

async function latestRow(store: Store, tenantId: string, evaluationKey: string): Promise<AodaRow | undefined> {
  return store.get<AodaRow>(
    `SELECT ${AODA_COLUMNS} FROM aoda_evaluations WHERE tenant_id = ? AND evaluation_key = ? ORDER BY version DESC LIMIT 1`,
    tenantId,
    evaluationKey,
  );
}

async function writeVersion(store: Store, fields: AodaHashFields & { createdBy: string; nowIso: string }): Promise<AodaEvaluation> {
  const id = newId("aod");
  const hash = aodaVersionHash(fields);
  await store.run(
    "INSERT INTO aoda_evaluations (id, tenant_id, evaluation_key, version, lineage_parent_id, matter_id, title, rationale, state, outcome, contradiction_node_key, contradiction_version, contradiction_record_hash, resolution_key, resolution_version, resolution_record_hash, weights, candidates, result, operation, record_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    fields.tenantId,
    fields.evaluationKey,
    fields.version,
    fields.lineageParentId,
    fields.matterId,
    fields.title,
    fields.rationale,
    fields.state,
    fields.result.outcome,
    fields.contradictionNodeKey,
    fields.contradictionVersion,
    fields.contradictionRecordHash,
    fields.resolutionKey,
    fields.resolutionVersion,
    fields.resolutionRecordHash,
    JSON.stringify(fields.weights),
    JSON.stringify(fields.candidates),
    JSON.stringify(fields.result),
    JSON.stringify(fields.operation),
    hash,
    fields.createdBy,
    fields.nowIso,
  );
  const row = await store.get<AodaRow>(`SELECT ${AODA_COLUMNS} FROM aoda_evaluations WHERE id = ?`, id);
  if (!row) throw new AodaError("AODA_RECORD_CORRUPT", "The evaluation version was written but could not be read back.");
  return parseEvaluation(row);
}

/** Load the current version of an evaluation and verify its seal before anything builds on it. */
async function loadCurrentVerified(store: Store, tenantId: string, evaluationKey: string): Promise<AodaEvaluation> {
  requireKey(evaluationKey, "AODA_KEY_INVALID", "evaluationKey");
  const row = await latestRow(store, tenantId, evaluationKey);
  if (!row) throw new AodaError("AODA_NOT_FOUND", `No evaluation "${evaluationKey}" exists in this institution.`);
  const record = parseEvaluation(row);
  verifyVersionHash(record);
  return record;
}

/** The fields every successor version carries forward from the current one. */
function carriedFields(current: AodaEvaluation): AodaHashFields {
  return {
    tenantId: current.tenantId,
    evaluationKey: current.evaluationKey,
    version: current.version + 1,
    lineageParentId: current.id,
    matterId: current.matterId,
    title: current.title,
    rationale: current.rationale,
    state: current.state,
    contradictionNodeKey: current.contradictionNodeKey,
    contradictionVersion: current.contradictionVersion,
    contradictionRecordHash: current.contradictionRecordHash,
    resolutionKey: current.resolutionKey,
    resolutionVersion: current.resolutionVersion,
    resolutionRecordHash: current.resolutionRecordHash,
    weights: current.weights,
    candidates: current.candidates,
    result: current.result,
    operation: current.operation,
  };
}

// ---------------------------------------------------------------------------
// Creating an evaluation
// ---------------------------------------------------------------------------

/**
 * Record an evaluation: version 1 of a new key. The inputs are
 * validated (the interventions-only guardrail included), the result
 * is computed from them by computeAodaResult, and both are sealed
 * into the record together. When the evaluation answers a finding,
 * the finding is bound by the version and hash it stands at now and
 * the evaluation inherits its matter unless one is named; when it
 * belongs to a Resolution Book record, that record is bound the
 * same way. Every record relied on is hash-verified first.
 */
export async function createEvaluation(store: Store, input: CreateEvaluationInput): Promise<AodaEvaluation> {
  const tenantId = requireText(input.tenantId, "AODA_TENANT_REQUIRED", "tenantId", 200);
  const evaluationKey = requireKey(input.evaluationKey, "AODA_KEY_INVALID", "evaluationKey");
  const validated = validateEvaluationInputs(input);
  const createdBy = requireText(input.createdBy, "AODA_ACTOR_REQUIRED", "createdBy", 200);

  const existing = await latestRow(store, tenantId, evaluationKey);
  if (existing) {
    throw new AodaError(
      "AODA_KEY_EXISTS",
      `Evaluation "${evaluationKey}" already exists in this institution (version ${Number(existing.version)}). Creating is once per key; later change goes through the evaluation's own operations, never a fresh create.`,
    );
  }

  let contradictionVersion: number | null = null;
  let contradictionRecordHash: string | null = null;
  let resolutionVersion: number | null = null;
  let resolutionRecordHash: string | null = null;
  let matterId = input.matterId === undefined ? null : optionalText(input.matterId, "AODA_MATTER_INVALID", "matterId", 200);
  const contradictionNodeKey =
    input.contradictionNodeKey === null || input.contradictionNodeKey === undefined
      ? null
      : requireKey(input.contradictionNodeKey, "AODA_CONTRADICTION_KEY_INVALID", "contradictionNodeKey");
  const resolutionKey =
    input.resolutionKey === null || input.resolutionKey === undefined ? null : requireKey(input.resolutionKey, "AODA_RESOLUTION_KEY_INVALID", "resolutionKey");

  if (contradictionNodeKey !== null) {
    const finding = await getNode(store, tenantId, contradictionNodeKey);
    if (!finding) {
      throw new AodaError("AODA_FINDING_NOT_FOUND", `No graph node "${contradictionNodeKey}" exists in this institution; an evaluation can only answer a recorded contradiction.`);
    }
    if (finding.kind !== "contradiction") {
      throw new AodaError("AODA_NOT_A_CONTRADICTION", `Node "${contradictionNodeKey}" is a ${finding.kind} node; an evaluation's finding link must name a contradiction.`);
    }
    verifyGraphNodeHash(finding);
    contradictionVersion = finding.version;
    contradictionRecordHash = finding.recordHash;
    if (matterId === null) matterId = finding.matterId;
  }

  if (resolutionKey !== null) {
    const resolution = await getResolution(store, tenantId, resolutionKey);
    if (!resolution) {
      throw new AodaError("AODA_RESOLUTION_NOT_FOUND", `No resolution "${resolutionKey}" exists in this institution; an evaluation can only be recorded against a Resolution Book record that is there.`);
    }
    verifyResolutionHash(resolution);
    resolutionVersion = resolution.version;
    resolutionRecordHash = resolution.recordHash;
    if (matterId === null) matterId = resolution.matterId;
  }

  const result = computeAodaResult(validated.weights, validated.candidates);
  return writeVersion(store, {
    tenantId,
    evaluationKey,
    version: 1,
    lineageParentId: null,
    matterId,
    title: validated.title,
    rationale: validated.rationale,
    state: "recorded",
    contradictionNodeKey,
    contradictionVersion,
    contradictionRecordHash,
    resolutionKey,
    resolutionVersion,
    resolutionRecordHash,
    weights: validated.weights,
    candidates: validated.candidates,
    result,
    operation: { kind: "created", note: null, decidedBy: createdBy, decidedAt: input.nowIso },
    createdBy,
    nowIso: input.nowIso,
  });
}

// ---------------------------------------------------------------------------
// Operations on a recorded evaluation (each writes the next version)
// ---------------------------------------------------------------------------

/**
 * Correct a recorded evaluation by supersession: the new version
 * carries a complete replacement input set (title, rationale,
 * weights, candidates), its result recomputed from those inputs;
 * the bindings fixed at creation carry forward untouched. The
 * amendment's own reason is recorded in the version's operation
 * note.
 */
export async function amendEvaluation(
  store: Store,
  input: { tenantId: string; evaluationKey: string; title: unknown; rationale: unknown; weights: unknown; candidates: unknown; note: string; decidedBy: string; nowIso: string },
): Promise<AodaEvaluation> {
  const note = requireText(input.note, "AODA_NOTE_REQUIRED", "note", MAX_TEXT, MIN_RATIONALE);
  const validated = validateEvaluationInputs(input);
  const current = await loadCurrentVerified(store, input.tenantId, input.evaluationKey);
  assertAodaTransition(current.state, "amend");
  const fields = carriedFields(current);
  fields.title = validated.title;
  fields.rationale = validated.rationale;
  fields.weights = validated.weights;
  fields.candidates = validated.candidates;
  fields.result = computeAodaResult(validated.weights, validated.candidates);
  fields.operation = { kind: "amended", note, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

/**
 * Withdraw a recorded evaluation, with the reason recorded. The
 * evaluation's versions stand as history; the withdrawal records
 * that the institution no longer stands behind the recommendation.
 */
export async function withdrawEvaluation(
  store: Store,
  input: { tenantId: string; evaluationKey: string; rationale: string; decidedBy: string; nowIso: string },
): Promise<AodaEvaluation> {
  const note = requireText(input.rationale, "AODA_RATIONALE_REQUIRED", "rationale", MAX_TEXT, MIN_RATIONALE);
  const current = await loadCurrentVerified(store, input.tenantId, input.evaluationKey);
  assertAodaTransition(current.state, "withdraw");
  const fields = carriedFields(current);
  fields.state = "withdrawn";
  fields.operation = { kind: "withdrawn", note, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The latest version of an evaluation, or null when the tenant holds no such key. */
export async function getEvaluation(store: Store, tenantId: string, evaluationKey: string): Promise<AodaEvaluation | null> {
  const row = await latestRow(store, tenantId, evaluationKey);
  return row ? parseEvaluation(row) : null;
}

/** Every recorded version of an evaluation, oldest first — the full lineage. */
export async function listEvaluationVersions(store: Store, tenantId: string, evaluationKey: string): Promise<AodaEvaluation[]> {
  const rows = await store.all<AodaRow>(
    `SELECT ${AODA_COLUMNS} FROM aoda_evaluations WHERE tenant_id = ? AND evaluation_key = ? ORDER BY version`,
    tenantId,
    evaluationKey,
  );
  return rows.map(parseEvaluation);
}

/** Latest version of every evaluation in the tenant, optionally filtered by state, outcome, matter, or binding. */
export async function listEvaluations(
  store: Store,
  tenantId: string,
  filters: { state?: string; outcome?: string; matterId?: string; contradictionNodeKey?: string; resolutionKey?: string } = {},
): Promise<AodaEvaluation[]> {
  if (filters.state !== undefined && !(AODA_STATES as readonly string[]).includes(filters.state)) {
    throw new AodaError("AODA_STATE_INVALID", `state must be one of: ${AODA_STATES.join(", ")}.`);
  }
  if (filters.outcome !== undefined && !(AODA_OUTCOMES as readonly string[]).includes(filters.outcome)) {
    throw new AodaError("AODA_OUTCOME_INVALID", `outcome must be one of: ${AODA_OUTCOMES.join(", ")}.`);
  }
  let sql = `SELECT ${AODA_COLUMNS} FROM aoda_evaluations AS e WHERE e.tenant_id = ? AND e.version = (SELECT MAX(version) FROM aoda_evaluations WHERE tenant_id = e.tenant_id AND evaluation_key = e.evaluation_key)`;
  const params: string[] = [tenantId];
  if (filters.state !== undefined) {
    sql += " AND e.state = ?";
    params.push(filters.state);
  }
  if (filters.outcome !== undefined) {
    sql += " AND e.outcome = ?";
    params.push(filters.outcome);
  }
  if (filters.matterId !== undefined) {
    sql += " AND e.matter_id = ?";
    params.push(filters.matterId);
  }
  if (filters.contradictionNodeKey !== undefined) {
    sql += " AND e.contradiction_node_key = ?";
    params.push(filters.contradictionNodeKey);
  }
  if (filters.resolutionKey !== undefined) {
    sql += " AND e.resolution_key = ?";
    params.push(filters.resolutionKey);
  }
  sql += " ORDER BY e.evaluation_key";
  const rows = await store.all<AodaRow>(sql, ...params);
  return rows.map(parseEvaluation);
}
