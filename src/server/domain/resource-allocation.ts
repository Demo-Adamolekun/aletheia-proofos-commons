// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Resource allocation (RL-9, backlog 18A) — the resource layer over
// AODA, built as an extension of AODA's evaluation core, not a
// second optimizer (RESOURCE-ALLOCATION-SPEC §§1–3, §7, §8). An
// allocation exercise records, as human-supplied inputs: a versioned
// resource model (budget, staff capacity by department and role in
// hours, administrative hours, departmental responsibilities,
// operational deadlines, mandatory obligations, project
// dependencies, institutional priorities); per-intervention
// requirements (cost, personnel by role and hours — never named
// individuals — completion time, dependencies, expected benefit,
// uncertainty, a human-supplied reversibility class, and the AODA
// criterion values the feasible-set evaluation runs on); and the
// constraint classes, each declared hard or soft.
//
// Mandatory obligations are subtracted first and shown as committed
// in every output; nothing downstream ever sees them as available
// capacity. Hard-constraint violations are surfaced, never silently
// relaxed: when no feasible allocation exists the exercise returns
// the infeasibility with the binding constraints named (AODA's
// all_excluded / abstained posture at allocation level). Soft
// trades are named with their cost. AODA's weighted evaluation then
// runs over the feasible candidates only, through AODA's own
// feasible-set entry point, with the weights recorded on the
// exercise's face. Opportunity cost is computed against the feasible
// set — the best excluded alternative under the same constraints —
// or reports "no feasible alternative in this exercise".
//
// The guardrails are AODA's, unchanged, and enforced in validation:
// interventions are the only subject (a requirement record naming a
// person or an organization, or a personnel entry naming an
// individual, is refused by the closed field sets); no per-person
// or per-organization score is computed anywhere in this module.
//
// §7, the no-execution-path rule, is structural: this module exposes
// record, read, amend, and withdraw operations only. It registers
// no route, connector, or Governed Execution registration capable of
// effecting a transfer, purchase, employment action, or financial
// commitment, and tests/unit/resource-allocation-no-execution.test.ts
// asserts that absence. An allocation recommends; it authorises and
// executes nothing. Acting on one enters the ordinary governed path
// as its own proposal, exactly as any other consequential action.
//
// Records follow the AODA idiom: one row per version, supersession
// with a lineage parent, a recordHash seal over the version's own
// fields, append-only in the database (migrations 038 / pg 045),
// and the stored hash re-verified before any version is built on.

import type { Store } from "../db/store.js";
import { recordHash } from "../crypto/hash.js";
import { newId } from "../util.js";
import {
  AodaError,
  computeAodaResultForCandidates,
  validateWeights,
  type AodaCandidate,
  type AodaCriterionValues,
  type AodaResult,
  type AodaWeights,
} from "./aoda.js";

export class ResourceAllocationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ResourceAllocationError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Closed vocabularies
// ---------------------------------------------------------------------------

export const ALLOCATION_STATES = ["recorded", "withdrawn"] as const;
export type AllocationState = (typeof ALLOCATION_STATES)[number];

export const ALLOCATION_OUTCOMES = ["feasible", "infeasible", "abstained"] as const;
export type AllocationOutcome = (typeof ALLOCATION_OUTCOMES)[number];

/** The constraint classes of the spec (§3), each declared hard or soft per exercise. */
export const CONSTRAINT_KINDS = [
  "budget_limit",
  "department_capacity",
  "required_obligation",
  "approval_requirement",
  "minimum_service_level",
  "policy_restriction",
  "implementation_sequencing",
] as const;
export type ConstraintKind = (typeof CONSTRAINT_KINDS)[number];

export const CONSTRAINT_HARDNESS = ["hard", "soft"] as const;
export type ConstraintHardness = (typeof CONSTRAINT_HARDNESS)[number];

/** Reversibility is a human-supplied recorded class (II-11's field is optional and not on main; the class is recorded as supplied, never derived). */
export const REVERSIBILITY_CLASSES = ["reversible", "partially_reversible", "irreversible"] as const;
export type ReversibilityClass = (typeof REVERSIBILITY_CLASSES)[number];

export type AllocationAction = "amend" | "withdraw";

// ---------------------------------------------------------------------------
// Record shapes
// ---------------------------------------------------------------------------

export interface StaffHours {
  department: string;
  role: string;
  hours: number;
}

export interface MandatoryObligation {
  obligationKey: string;
  title: string;
  cost: number;
  staffHours: StaffHours[];
  administrativeHours: number;
}

export interface Responsibility {
  department: string;
  description: string;
}

export interface Deadline {
  deadlineKey: string;
  description: string;
  dueDate: string;
}

export interface ProjectDependency {
  fromKey: string;
  toKey: string;
  description: string | null;
}

export interface Priority {
  priorityKey: string;
  description: string;
  rank: number;
}

export interface ResourceModel {
  /** Total budget for the exercise, in whole currency units (integers keep the sealed arithmetic exact). */
  budget: number;
  staffCapacity: StaffHours[];
  administrativeHours: number;
  responsibilities: Responsibility[];
  deadlines: Deadline[];
  mandatoryObligations: MandatoryObligation[];
  projectDependencies: ProjectDependency[];
  priorities: Priority[];
}

export interface InterventionRequirement {
  interventionKey: string;
  /** The guardrail, as data: the only subject a requirement may have. */
  subjectKind: "intervention";
  title: string;
  summary: string | null;
  cost: number;
  /** Personnel by department, role, and hours — the closed field set admits no named individual. */
  personnel: StaffHours[];
  administrativeHours: number;
  completionDays: number;
  dependencies: string[];
  servesDepartments: string[];
  expectedBenefit: number;
  uncertainty: number;
  reversibilityClass: ReversibilityClass;
  /** The AODA criterion values the feasible-set evaluation runs on; required, as in AODA, for a scored candidate. */
  values: AodaCriterionValues;
  evidenceRefs: string[];
}

export interface AllocationConstraint {
  constraintKey: string;
  kind: ConstraintKind;
  hardness: ConstraintHardness;
  description: string;
  /** budget_limit: the spending ceiling the constraint imposes. */
  maxCost: number | null;
  /** department_capacity / minimum_service_level: the department (and role, for capacity) the constraint governs. */
  department: string | null;
  role: string | null;
  maxHours: number | null;
  /** minimum_service_level: the minimum number of feasible interventions serving the department. */
  minInterventions: number | null;
  /** policy_restriction / approval_requirement: the intervention the constraint governs, when it governs one. */
  interventionKey: string | null;
  /** required_obligation: the mandatory obligation the constraint requires to stand committed. */
  obligationKey: string | null;
}

export interface CommittedResources {
  cost: number;
  staffHours: StaffHours[];
  administrativeHours: number;
}

export interface RemainingResources {
  budget: number;
  staffCapacity: StaffHours[];
  administrativeHours: number;
}

export interface InterventionFeasibility {
  interventionKey: string;
  status: "feasible" | "excluded_constraint" | "excluded_evidence";
  /** The constraints (by key) and capacity facts that excluded this intervention; empty when feasible. */
  exclusionReasons: string[];
  /** The AODA weighted utility over the feasible set; null unless the intervention is feasible and was evaluated. */
  utility: number | null;
  rank: number | null;
}

export interface SoftTrade {
  constraintKey: string;
  description: string;
  /** The named cost of the trade, in the constraint's own unit (currency units, hours, or interventions short). */
  cost: number;
  unit: "currency" | "hours" | "interventions";
}

export interface ApprovalFlag {
  constraintKey: string;
  interventionKey: string | null;
  note: string;
}

export interface AllocationResult {
  outcome: AllocationOutcome;
  /** Mandatory obligations, subtracted first — shown as committed in every output, never as available capacity. */
  committed: CommittedResources;
  remaining: RemainingResources;
  interventions: InterventionFeasibility[];
  feasibleInterventionKeys: string[];
  /** Hard constraints that bind the exercise into infeasibility, named; empty unless the outcome is infeasible. */
  bindingConstraints: string[];
  softTrades: SoftTrade[];
  /** Feasible-as-analysis flags: approvals a recommendation's path would require before anything could be acted on. */
  approvalFlags: ApprovalFlag[];
  opportunityCost: { alternativeKey: string | null; utility: number | null; statement: string };
  /** AODA's weighted evaluation over the feasible candidates only; null when nothing was feasible to evaluate. */
  aodaEvaluation: AodaResult | null;
  explanation: string;
}

export interface AllocationOperation {
  kind: "created" | "amended" | "withdrawn";
  note: string | null;
  decidedBy: string;
  decidedAt: string;
}

export interface AllocationExercise {
  schema: "aletheia.resource-allocation/v1";
  id: string;
  tenantId: string;
  exerciseKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  rationale: string;
  state: AllocationState;
  model: ResourceModel;
  interventions: InterventionRequirement[];
  constraints: AllocationConstraint[];
  weights: AodaWeights;
  result: AllocationResult;
  operation: AllocationOperation;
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
const MAX_INTERVENTIONS = 50;
const MAX_CONSTRAINTS = 100;
const MAX_OBLIGATIONS = 100;
const MAX_STAFF_ENTRIES = 100;
const MAX_EVIDENCE_REFS = 20;
const MAX_MONEY = 1_000_000_000_000;
const MAX_HOURS = 1_000_000;

function requireText(value: unknown, code: string, field: string, max: number, min = 1): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min) throw new ResourceAllocationError(code, `${field} is required (at least ${min} characters).`);
  if (text.length > max) throw new ResourceAllocationError(code, `${field} exceeds ${max} characters.`);
  return text;
}

function optionalText(value: unknown, code: string, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  return requireText(value, code, field, max);
}

function requireKey(value: unknown, code: string, field: string): string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value) || value.length > MAX_KEY) {
    throw new ResourceAllocationError(code, `${field} must be at most ${MAX_KEY} characters of letters, digits and :._- and must not start with a separator.`);
  }
  return value;
}

function optionalKey(value: unknown, code: string, field: string): string | null {
  if (value === null || value === undefined) return null;
  return requireKey(value, code, field);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireInt(value: unknown, code: string, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new ResourceAllocationError(code, `${field} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function optionalInt(value: unknown, code: string, field: string, min: number, max: number): number | null {
  if (value === null || value === undefined) return null;
  return requireInt(value, code, field, min, max);
}

/** Closed field sets are the guardrail: a field the record does not define — a person, an organization, a named individual — is refused outright. */
function assertClosedFields(raw: Record<string, unknown>, fields: readonly string[], code: string, what: string): void {
  for (const key of Object.keys(raw)) {
    if (!fields.includes(key)) {
      throw new ResourceAllocationError(
        code,
        `${what} field "${key}" is not part of the resource-allocation record. Allocation records interventions, departments, roles, and recorded figures — never a person or an organization as a subject, and never a named individual.`,
      );
    }
  }
}

const STAFF_HOURS_FIELDS = ["department", "role", "hours"] as const;

function validateStaffHours(raw: unknown, code: string, field: string): StaffHours[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ResourceAllocationError(code, `${field} must be an array of {department, role, hours} entries.`);
  if (raw.length > MAX_STAFF_ENTRIES) throw new ResourceAllocationError(code, `${field} records at most ${MAX_STAFF_ENTRIES} entries.`);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    if (!isPlainObject(entry)) throw new ResourceAllocationError(code, `${field}[${index}] must be an object.`);
    assertClosedFields(entry, STAFF_HOURS_FIELDS, "RA_FIELD_UNKNOWN", `${field}[${index}]`);
    const department = requireText(entry["department"], code, `${field}[${index}].department`, 200);
    const role = requireText(entry["role"], code, `${field}[${index}].role`, 200);
    const hours = requireInt(entry["hours"], code, `${field}[${index}].hours`, 0, MAX_HOURS);
    const pair = `${department}|${role}`;
    if (seen.has(pair)) throw new ResourceAllocationError("RA_STAFF_DUPLICATE", `${field} records department "${department}" / role "${role}" twice; one entry per department and role.`);
    seen.add(pair);
    return { department, role, hours };
  });
}

const OBLIGATION_FIELDS = ["obligationKey", "title", "cost", "staffHours", "administrativeHours"] as const;

function validateObligations(raw: unknown): MandatoryObligation[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ResourceAllocationError("RA_OBLIGATIONS_INVALID", "mandatoryObligations must be an array.");
  if (raw.length > MAX_OBLIGATIONS) throw new ResourceAllocationError("RA_OBLIGATIONS_INVALID", `At most ${MAX_OBLIGATIONS} mandatory obligations per exercise.`);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    if (!isPlainObject(entry)) throw new ResourceAllocationError("RA_OBLIGATIONS_INVALID", `mandatoryObligations[${index}] must be an object.`);
    assertClosedFields(entry, OBLIGATION_FIELDS, "RA_FIELD_UNKNOWN", `mandatoryObligations[${index}]`);
    const obligationKey = requireKey(entry["obligationKey"], "RA_OBLIGATION_KEY_INVALID", `mandatoryObligations[${index}].obligationKey`);
    if (seen.has(obligationKey)) throw new ResourceAllocationError("RA_OBLIGATION_DUPLICATE", `Obligation key "${obligationKey}" appears twice in this exercise.`);
    seen.add(obligationKey);
    return {
      obligationKey,
      title: requireText(entry["title"], "RA_OBLIGATION_TITLE_REQUIRED", `Obligation "${obligationKey}" title`, MAX_TITLE),
      cost: requireInt(entry["cost"], "RA_OBLIGATION_COST_INVALID", `Obligation "${obligationKey}" cost`, 0, MAX_MONEY),
      staffHours: validateStaffHours(entry["staffHours"], "RA_OBLIGATION_STAFF_INVALID", `Obligation "${obligationKey}" staffHours`),
      administrativeHours: requireInt(entry["administrativeHours"] ?? 0, "RA_OBLIGATION_ADMIN_INVALID", `Obligation "${obligationKey}" administrativeHours`, 0, MAX_HOURS),
    };
  });
}

const MODEL_FIELDS = ["budget", "staffCapacity", "administrativeHours", "responsibilities", "deadlines", "mandatoryObligations", "projectDependencies", "priorities"] as const;

export function validateResourceModel(raw: unknown): ResourceModel {
  if (!isPlainObject(raw)) throw new ResourceAllocationError("RA_MODEL_INVALID", "model must be an object recording the exercise's resources.");
  assertClosedFields(raw, MODEL_FIELDS, "RA_FIELD_UNKNOWN", "model");
  const responsibilities: Responsibility[] = [];
  if (raw["responsibilities"] !== undefined && raw["responsibilities"] !== null) {
    if (!Array.isArray(raw["responsibilities"])) throw new ResourceAllocationError("RA_MODEL_INVALID", "responsibilities must be an array.");
    for (const [index, entry] of raw["responsibilities"].entries()) {
      if (!isPlainObject(entry)) throw new ResourceAllocationError("RA_MODEL_INVALID", `responsibilities[${index}] must be an object.`);
      assertClosedFields(entry, ["department", "description"], "RA_FIELD_UNKNOWN", `responsibilities[${index}]`);
      responsibilities.push({
        department: requireText(entry["department"], "RA_MODEL_INVALID", `responsibilities[${index}].department`, 200),
        description: requireText(entry["description"], "RA_MODEL_INVALID", `responsibilities[${index}].description`, MAX_TEXT),
      });
    }
  }
  const deadlines: Deadline[] = [];
  if (raw["deadlines"] !== undefined && raw["deadlines"] !== null) {
    if (!Array.isArray(raw["deadlines"])) throw new ResourceAllocationError("RA_MODEL_INVALID", "deadlines must be an array.");
    for (const [index, entry] of raw["deadlines"].entries()) {
      if (!isPlainObject(entry)) throw new ResourceAllocationError("RA_MODEL_INVALID", `deadlines[${index}] must be an object.`);
      assertClosedFields(entry, ["deadlineKey", "description", "dueDate"], "RA_FIELD_UNKNOWN", `deadlines[${index}]`);
      deadlines.push({
        deadlineKey: requireKey(entry["deadlineKey"], "RA_MODEL_INVALID", `deadlines[${index}].deadlineKey`),
        description: requireText(entry["description"], "RA_MODEL_INVALID", `deadlines[${index}].description`, MAX_TEXT),
        dueDate: requireText(entry["dueDate"], "RA_MODEL_INVALID", `deadlines[${index}].dueDate`, 40),
      });
    }
  }
  const projectDependencies: ProjectDependency[] = [];
  if (raw["projectDependencies"] !== undefined && raw["projectDependencies"] !== null) {
    if (!Array.isArray(raw["projectDependencies"])) throw new ResourceAllocationError("RA_MODEL_INVALID", "projectDependencies must be an array.");
    for (const [index, entry] of raw["projectDependencies"].entries()) {
      if (!isPlainObject(entry)) throw new ResourceAllocationError("RA_MODEL_INVALID", `projectDependencies[${index}] must be an object.`);
      assertClosedFields(entry, ["fromKey", "toKey", "description"], "RA_FIELD_UNKNOWN", `projectDependencies[${index}]`);
      projectDependencies.push({
        fromKey: requireKey(entry["fromKey"], "RA_MODEL_INVALID", `projectDependencies[${index}].fromKey`),
        toKey: requireKey(entry["toKey"], "RA_MODEL_INVALID", `projectDependencies[${index}].toKey`),
        description: optionalText(entry["description"], "RA_MODEL_INVALID", `projectDependencies[${index}].description`, MAX_TEXT),
      });
    }
  }
  const priorities: Priority[] = [];
  if (raw["priorities"] !== undefined && raw["priorities"] !== null) {
    if (!Array.isArray(raw["priorities"])) throw new ResourceAllocationError("RA_MODEL_INVALID", "priorities must be an array.");
    for (const [index, entry] of raw["priorities"].entries()) {
      if (!isPlainObject(entry)) throw new ResourceAllocationError("RA_MODEL_INVALID", `priorities[${index}] must be an object.`);
      assertClosedFields(entry, ["priorityKey", "description", "rank"], "RA_FIELD_UNKNOWN", `priorities[${index}]`);
      priorities.push({
        priorityKey: requireKey(entry["priorityKey"], "RA_MODEL_INVALID", `priorities[${index}].priorityKey`),
        description: requireText(entry["description"], "RA_MODEL_INVALID", `priorities[${index}].description`, MAX_TEXT),
        rank: requireInt(entry["rank"], "RA_MODEL_INVALID", `priorities[${index}].rank`, 1, 10000),
      });
    }
  }
  return {
    budget: requireInt(raw["budget"], "RA_BUDGET_INVALID", "model.budget", 0, MAX_MONEY),
    staffCapacity: validateStaffHours(raw["staffCapacity"], "RA_CAPACITY_INVALID", "model.staffCapacity"),
    administrativeHours: requireInt(raw["administrativeHours"] ?? 0, "RA_ADMIN_INVALID", "model.administrativeHours", 0, MAX_HOURS),
    responsibilities,
    deadlines,
    mandatoryObligations: validateObligations(raw["mandatoryObligations"]),
    projectDependencies,
    priorities,
  };
}

const INTERVENTION_FIELDS = [
  "interventionKey",
  "subjectKind",
  "title",
  "summary",
  "cost",
  "personnel",
  "administrativeHours",
  "completionDays",
  "dependencies",
  "servesDepartments",
  "expectedBenefit",
  "uncertainty",
  "reversibilityClass",
  "values",
  "evidenceRefs",
] as const;

function validateCriterionValues(raw: unknown, interventionKey: string): AodaCriterionValues {
  if (!isPlainObject(raw)) {
    throw new ResourceAllocationError("RA_VALUES_REQUIRED", `Intervention "${interventionKey}" must record its AODA criterion values; an intervention is never evaluated on unrecorded values.`);
  }
  const criteria = ["benefit", "effectiveness", "fairness", "reversibility", "learning", "cost", "risk", "uncertainty"] as const;
  for (const key of Object.keys(raw)) {
    if (!(criteria as readonly string[]).includes(key)) {
      throw new ResourceAllocationError("RA_CRITERION_UNKNOWN", `Intervention "${interventionKey}" records a value for unknown criterion "${key}".`);
    }
  }
  const values = {} as AodaCriterionValues;
  for (const criterion of criteria) {
    if (!(criterion in raw)) {
      throw new ResourceAllocationError("RA_VALUE_MISSING", `Intervention "${interventionKey}" records no value for criterion "${criterion}"; the feasible-set evaluation runs on the full criterion set or not at all.`);
    }
    values[criterion] = requireInt(raw[criterion], "RA_VALUE_INVALID", `Intervention "${interventionKey}" values.${criterion}`, 0, 100);
  }
  return values;
}

export function validateIntervention(raw: unknown, index: number): InterventionRequirement {
  if (!isPlainObject(raw)) throw new ResourceAllocationError("RA_INTERVENTION_INVALID", `interventions[${index}] must be an object.`);
  assertClosedFields(raw, INTERVENTION_FIELDS, "RA_FIELD_UNKNOWN", `interventions[${index}]`);
  const interventionKey = requireKey(raw["interventionKey"], "RA_INTERVENTION_KEY_INVALID", `interventions[${index}].interventionKey`);
  if (raw["subjectKind"] !== "intervention") {
    throw new ResourceAllocationError(
      "RA_SUBJECT_NOT_INTERVENTION",
      `Intervention "${interventionKey}" declares subjectKind ${JSON.stringify(raw["subjectKind"] ?? null)}; resource allocation records interventions only — it never scores a person or an organization.`,
    );
  }
  let evidenceRefs: string[] = [];
  if (raw["evidenceRefs"] !== undefined && raw["evidenceRefs"] !== null) {
    if (!Array.isArray(raw["evidenceRefs"]) || raw["evidenceRefs"].some((ref) => typeof ref !== "string")) {
      throw new ResourceAllocationError("RA_EVIDENCE_INVALID", `Intervention "${interventionKey}" evidenceRefs must be an array of reference strings.`);
    }
    if (raw["evidenceRefs"].length > MAX_EVIDENCE_REFS) {
      throw new ResourceAllocationError("RA_EVIDENCE_INVALID", `Intervention "${interventionKey}" cites at most ${MAX_EVIDENCE_REFS} evidence references.`);
    }
    evidenceRefs = [...new Set(raw["evidenceRefs"] as string[])].map((ref) => requireText(ref, "RA_EVIDENCE_INVALID", `Intervention "${interventionKey}" evidence reference`, MAX_KEY));
  }
  const dependencies: string[] = [];
  if (raw["dependencies"] !== undefined && raw["dependencies"] !== null) {
    if (!Array.isArray(raw["dependencies"])) throw new ResourceAllocationError("RA_DEPENDENCIES_INVALID", `Intervention "${interventionKey}" dependencies must be an array of intervention keys.`);
    for (const dep of raw["dependencies"]) dependencies.push(requireKey(dep, "RA_DEPENDENCIES_INVALID", `Intervention "${interventionKey}" dependency`));
  }
  const servesDepartments: string[] = [];
  if (raw["servesDepartments"] !== undefined && raw["servesDepartments"] !== null) {
    if (!Array.isArray(raw["servesDepartments"])) throw new ResourceAllocationError("RA_SERVES_INVALID", `Intervention "${interventionKey}" servesDepartments must be an array of department names.`);
    for (const dept of raw["servesDepartments"]) servesDepartments.push(requireText(dept, "RA_SERVES_INVALID", `Intervention "${interventionKey}" servesDepartments entry`, 200));
  }
  if (!(REVERSIBILITY_CLASSES as readonly string[]).includes(raw["reversibilityClass"] as string)) {
    throw new ResourceAllocationError("RA_REVERSIBILITY_INVALID", `Intervention "${interventionKey}" reversibilityClass must be one of: ${REVERSIBILITY_CLASSES.join(", ")} (a human-supplied class, recorded as supplied).`);
  }
  return {
    interventionKey,
    subjectKind: "intervention",
    title: requireText(raw["title"], "RA_INTERVENTION_TITLE_REQUIRED", `Intervention "${interventionKey}" title`, MAX_TITLE),
    summary: optionalText(raw["summary"], "RA_INTERVENTION_SUMMARY_INVALID", `Intervention "${interventionKey}" summary`, MAX_TEXT),
    cost: requireInt(raw["cost"], "RA_COST_INVALID", `Intervention "${interventionKey}" cost`, 0, MAX_MONEY),
    personnel: validateStaffHours(raw["personnel"], "RA_PERSONNEL_INVALID", `Intervention "${interventionKey}" personnel`),
    administrativeHours: requireInt(raw["administrativeHours"] ?? 0, "RA_ADMIN_INVALID", `Intervention "${interventionKey}" administrativeHours`, 0, MAX_HOURS),
    completionDays: requireInt(raw["completionDays"], "RA_COMPLETION_INVALID", `Intervention "${interventionKey}" completionDays`, 0, 100000),
    dependencies: [...new Set(dependencies)],
    servesDepartments: [...new Set(servesDepartments)],
    expectedBenefit: requireInt(raw["expectedBenefit"], "RA_BENEFIT_INVALID", `Intervention "${interventionKey}" expectedBenefit`, 0, 100),
    uncertainty: requireInt(raw["uncertainty"], "RA_UNCERTAINTY_INVALID", `Intervention "${interventionKey}" uncertainty`, 0, 100),
    reversibilityClass: raw["reversibilityClass"] as ReversibilityClass,
    values: validateCriterionValues(raw["values"], interventionKey),
    evidenceRefs,
  };
}

export function validateInterventions(raw: unknown): InterventionRequirement[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ResourceAllocationError("RA_INTERVENTIONS_REQUIRED", "An allocation exercise records at least one candidate intervention; allocating among nothing is not an exercise.");
  }
  if (raw.length > MAX_INTERVENTIONS) throw new ResourceAllocationError("RA_INTERVENTIONS_TOO_MANY", `An exercise compares at most ${MAX_INTERVENTIONS} interventions.`);
  const interventions = raw.map((entry, index) => validateIntervention(entry, index));
  const seen = new Set<string>();
  for (const intervention of interventions) {
    if (seen.has(intervention.interventionKey)) {
      throw new ResourceAllocationError("RA_INTERVENTION_DUPLICATE", `Intervention key "${intervention.interventionKey}" appears twice in this exercise; keys are unique within an exercise.`);
    }
    seen.add(intervention.interventionKey);
  }
  return interventions;
}

const CONSTRAINT_FIELDS = ["constraintKey", "kind", "hardness", "description", "maxCost", "department", "role", "maxHours", "minInterventions", "interventionKey", "obligationKey"] as const;

export function validateConstraints(raw: unknown): AllocationConstraint[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ResourceAllocationError("RA_CONSTRAINTS_INVALID", "constraints must be an array.");
  if (raw.length > MAX_CONSTRAINTS) throw new ResourceAllocationError("RA_CONSTRAINTS_INVALID", `At most ${MAX_CONSTRAINTS} constraints per exercise.`);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    if (!isPlainObject(entry)) throw new ResourceAllocationError("RA_CONSTRAINTS_INVALID", `constraints[${index}] must be an object.`);
    assertClosedFields(entry, CONSTRAINT_FIELDS, "RA_FIELD_UNKNOWN", `constraints[${index}]`);
    const constraintKey = requireKey(entry["constraintKey"], "RA_CONSTRAINT_KEY_INVALID", `constraints[${index}].constraintKey`);
    if (seen.has(constraintKey)) throw new ResourceAllocationError("RA_CONSTRAINT_DUPLICATE", `Constraint key "${constraintKey}" appears twice in this exercise.`);
    seen.add(constraintKey);
    if (!(CONSTRAINT_KINDS as readonly string[]).includes(entry["kind"] as string)) {
      throw new ResourceAllocationError("RA_CONSTRAINT_KIND_INVALID", `Constraint "${constraintKey}" kind must be one of: ${CONSTRAINT_KINDS.join(", ")}.`);
    }
    if (!(CONSTRAINT_HARDNESS as readonly string[]).includes(entry["hardness"] as string)) {
      throw new ResourceAllocationError("RA_CONSTRAINT_HARDNESS_INVALID", `Constraint "${constraintKey}" hardness must be "hard" or "soft"; every constraint is declared, none is implicit.`);
    }
    return {
      constraintKey,
      kind: entry["kind"] as ConstraintKind,
      hardness: entry["hardness"] as ConstraintHardness,
      description: requireText(entry["description"], "RA_CONSTRAINT_DESCRIPTION_REQUIRED", `Constraint "${constraintKey}" description`, MAX_TEXT),
      maxCost: optionalInt(entry["maxCost"], "RA_CONSTRAINT_PARAM_INVALID", `Constraint "${constraintKey}" maxCost`, 0, MAX_MONEY),
      department: optionalText(entry["department"], "RA_CONSTRAINT_PARAM_INVALID", `Constraint "${constraintKey}" department`, 200),
      role: optionalText(entry["role"], "RA_CONSTRAINT_PARAM_INVALID", `Constraint "${constraintKey}" role`, 200),
      maxHours: optionalInt(entry["maxHours"], "RA_CONSTRAINT_PARAM_INVALID", `Constraint "${constraintKey}" maxHours`, 0, MAX_HOURS),
      minInterventions: optionalInt(entry["minInterventions"], "RA_CONSTRAINT_PARAM_INVALID", `Constraint "${constraintKey}" minInterventions`, 0, MAX_INTERVENTIONS),
      interventionKey: optionalKey(entry["interventionKey"], "RA_CONSTRAINT_PARAM_INVALID", `Constraint "${constraintKey}" interventionKey`),
      obligationKey: optionalKey(entry["obligationKey"], "RA_CONSTRAINT_PARAM_INVALID", `Constraint "${constraintKey}" obligationKey`),
    };
  });
}

export interface ValidatedAllocationInputs {
  title: string;
  rationale: string;
  model: ResourceModel;
  interventions: InterventionRequirement[];
  constraints: AllocationConstraint[];
  weights: AodaWeights;
}

export function validateAllocationInputs(input: { title: unknown; rationale: unknown; model: unknown; interventions: unknown; constraints: unknown; weights: unknown }): ValidatedAllocationInputs {
  let weights: AodaWeights;
  try {
    weights = validateWeights(input.weights);
  } catch (error) {
    if (error instanceof AodaError) throw new ResourceAllocationError(error.code, error.message);
    throw error;
  }
  return {
    title: requireText(input.title, "RA_TITLE_REQUIRED", "title", MAX_TITLE),
    rationale: requireText(input.rationale, "RA_RATIONALE_REQUIRED", "rationale", MAX_TEXT, MIN_RATIONALE),
    model: validateResourceModel(input.model),
    interventions: validateInterventions(input.interventions),
    constraints: validateConstraints(input.constraints),
    weights,
  };
}

export function assertAllocationTransition(state: string, action: AllocationAction): void {
  if (!(ALLOCATION_STATES as readonly string[]).includes(state)) {
    throw new ResourceAllocationError("RA_STATE_INVALID", `Unknown exercise state "${state}".`);
  }
  if (state !== "recorded") {
    throw new ResourceAllocationError(
      "RA_NOT_RECORDED",
      `This exercise is ${state}; ${action} is only possible while an exercise stands recorded. Its history stands — a fresh look is a new exercise.`,
    );
  }
}

// ---------------------------------------------------------------------------
// The computation (pure — deterministic from the recorded inputs)
// ---------------------------------------------------------------------------

function staffKey(entry: StaffHours): string {
  return `${entry.department}|${entry.role}`;
}

function sumStaff(entries: StaffHours[]): StaffHours[] {
  const totals = new Map<string, StaffHours>();
  for (const entry of entries) {
    const key = staffKey(entry);
    const existing = totals.get(key);
    if (existing) existing.hours += entry.hours;
    else totals.set(key, { department: entry.department, role: entry.role, hours: entry.hours });
  }
  return [...totals.values()].sort((a, b) => staffKey(a).localeCompare(staffKey(b)));
}

function utilityOf(weights: AodaWeights, values: AodaCriterionValues): number {
  const negative = ["cost", "risk", "uncertainty"] as const;
  let total = 0;
  for (const criterion of Object.keys(weights) as (keyof AodaWeights)[]) {
    total += (negative as readonly string[]).includes(criterion) ? -weights[criterion] * values[criterion] : weights[criterion] * values[criterion];
  }
  return total;
}

/**
 * Compute an exercise's result from its recorded inputs:
 *
 * 1. Mandatory obligations are subtracted first. Their cost, staff
 *    hours, and administrative hours are the exercise's committed
 *    resources; the remaining budget, capacity, and administrative
 *    hours are all any later step may see. Committed resources that
 *    already exceed the model make the exercise infeasible, with
 *    the required-obligation and budget facts named as binding.
 * 2. Each intervention is tested against the remaining resources
 *    and the hard constraints: cost against the effective budget
 *    (the model's budget, tightened by any hard budget_limit),
 *    personnel against the remaining department/role capacity
 *    (tightened by any hard department_capacity ceiling), a hard
 *    policy_restriction naming it, and hard implementation
 *    sequencing (its dependencies must be recorded in the exercise).
 *    An intervention with no recorded evidence references is
 *    excluded as evidence-inadequate, AODA's posture. Exclusions
 *    name their reasons; nothing is silently relaxed.
 * 3. Set-level hard constraints are checked over the feasible set:
 *    a hard minimum_service_level the feasible interventions cannot
 *    meet, or a hard required_obligation naming an obligation the
 *    model does not record, binds the exercise into infeasibility.
 * 4. Soft constraints that the feasible set trades against are
 *    named with their cost. Hard approval_requirement constraints
 *    flag the recommendation's path — feasible as analysis, never
 *    as action.
 * 5. Opportunity cost is the best excluded alternative: the
 *    excluded intervention with recorded values and evidence whose
 *    AODA utility is highest. Where none exists, the result reports
 *    "no feasible alternative in this exercise".
 * 6. AODA's weighted evaluation runs over the feasible candidates
 *    only, through AODA's feasible-set entry point, with the
 *    exercise's recorded weights; its recommendation, Pareto
 *    frontier, and sensitivity are carried into the result, and the
 *    per-intervention utility and rank are read back from it.
 */
export function computeAllocation(model: ResourceModel, interventions: InterventionRequirement[], constraints: AllocationConstraint[], weights: AodaWeights): AllocationResult {
  // 1. Mandatory obligations first.
  const committed: CommittedResources = {
    cost: model.mandatoryObligations.reduce((sum, obligation) => sum + obligation.cost, 0),
    staffHours: sumStaff(model.mandatoryObligations.flatMap((obligation) => obligation.staffHours)),
    administrativeHours: model.mandatoryObligations.reduce((sum, obligation) => sum + obligation.administrativeHours, 0),
  };
  const committedByKey = new Map(committed.staffHours.map((entry) => [staffKey(entry), entry.hours]));
  const remainingStaff: StaffHours[] = model.staffCapacity.map((entry) => ({
    department: entry.department,
    role: entry.role,
    hours: entry.hours - (committedByKey.get(staffKey(entry)) ?? 0),
  }));
  const remaining: RemainingResources = {
    budget: model.budget - committed.cost,
    staffCapacity: remainingStaff,
    administrativeHours: model.administrativeHours - committed.administrativeHours,
  };
  const remainingByKey = new Map(remainingStaff.map((entry) => [staffKey(entry), entry.hours]));

  const bindingConstraints: string[] = [];
  if (committed.cost > model.budget) {
    bindingConstraints.push(`mandatory obligations commit ${committed.cost} of a budget of ${model.budget}; the obligations are committed, not reclaimable, and no feasible allocation exists inside the recorded budget`);
  }
  for (const entry of remainingStaff) {
    if (entry.hours < 0) {
      bindingConstraints.push(`mandatory obligations commit ${committedByKey.get(staffKey(entry))} hours of ${entry.department} / ${entry.role} against a recorded capacity of ${entry.hours + (committedByKey.get(staffKey(entry)) ?? 0)} hours`);
    }
  }
  if (remaining.administrativeHours < 0) {
    bindingConstraints.push(`mandatory obligations commit ${committed.administrativeHours} administrative hours against a recorded administrative capacity of ${model.administrativeHours} hours`);
  }
  for (const constraint of constraints) {
    if (constraint.kind === "required_obligation" && constraint.hardness === "hard" && constraint.obligationKey !== null) {
      if (!model.mandatoryObligations.some((obligation) => obligation.obligationKey === constraint.obligationKey)) {
        bindingConstraints.push(`${constraint.constraintKey}: required obligation "${constraint.obligationKey}" is not recorded among the model's mandatory obligations`);
      }
    }
  }

  // Effective ceilings from hard constraints.
  let effectiveBudget = remaining.budget;
  for (const constraint of constraints) {
    if (constraint.kind === "budget_limit" && constraint.hardness === "hard" && constraint.maxCost !== null) {
      effectiveBudget = Math.min(effectiveBudget, constraint.maxCost - committed.cost);
    }
  }
  const hardCapacityCeilings = new Map<string, number>();
  for (const constraint of constraints) {
    if (constraint.kind === "department_capacity" && constraint.hardness === "hard" && constraint.department !== null && constraint.maxHours !== null) {
      const key = constraint.role !== null ? `${constraint.department}|${constraint.role}` : null;
      if (key !== null) hardCapacityCeilings.set(key, Math.min(hardCapacityCeilings.get(key) ?? Number.POSITIVE_INFINITY, constraint.maxHours));
    }
  }
  const hardRestrictions = constraints.filter((constraint) => constraint.kind === "policy_restriction" && constraint.hardness === "hard" && constraint.interventionKey !== null);
  const hardSequencing = constraints.some((constraint) => constraint.kind === "implementation_sequencing" && constraint.hardness === "hard");
  const recordedKeys = new Set(interventions.map((intervention) => intervention.interventionKey));

  // 2. Per-intervention feasibility.
  const feasibility: InterventionFeasibility[] = interventions.map((intervention) => {
    const reasons: string[] = [];
    if (intervention.cost > effectiveBudget) {
      reasons.push(`cost ${intervention.cost} exceeds the remaining budget ${effectiveBudget} after mandatory obligations are committed`);
    }
    for (const need of intervention.personnel) {
      const available = Math.min(remainingByKey.get(staffKey(need)) ?? 0, hardCapacityCeilings.get(staffKey(need)) ?? Number.POSITIVE_INFINITY);
      if (need.hours > available) {
        reasons.push(`requires ${need.hours} hours of ${need.department} / ${need.role}; ${available} remain after mandatory obligations are committed`);
      }
    }
    if (intervention.administrativeHours > remaining.administrativeHours) {
      reasons.push(`requires ${intervention.administrativeHours} administrative hours; ${remaining.administrativeHours} remain after mandatory obligations are committed`);
    }
    for (const restriction of hardRestrictions) {
      if (restriction.interventionKey === intervention.interventionKey) {
        reasons.push(`${restriction.constraintKey}: ${restriction.description}`);
      }
    }
    if (hardSequencing) {
      for (const dependency of intervention.dependencies) {
        if (!recordedKeys.has(dependency)) {
          reasons.push(`dependency "${dependency}" is not recorded in this exercise; implementation sequencing is a hard constraint`);
        }
      }
    }
    if (reasons.length > 0) return { interventionKey: intervention.interventionKey, status: "excluded_constraint" as const, exclusionReasons: reasons, utility: null, rank: null };
    if (intervention.evidenceRefs.length === 0) {
      return {
        interventionKey: intervention.interventionKey,
        status: "excluded_evidence" as const,
        exclusionReasons: ["No evidence references were recorded for this intervention; the exercise does not evaluate an intervention whose values rest on nothing in the record."],
        utility: null,
        rank: null,
      };
    }
    return { interventionKey: intervention.interventionKey, status: "feasible" as const, exclusionReasons: [], utility: null, rank: null };
  });
  const feasible = interventions.filter((intervention) => feasibility.find((entry) => entry.interventionKey === intervention.interventionKey)?.status === "feasible");
  const feasibleInterventionKeys = feasible.map((intervention) => intervention.interventionKey);

  // 3. Set-level hard constraints over the feasible set.
  for (const constraint of constraints) {
    if (constraint.kind === "minimum_service_level" && constraint.hardness === "hard" && constraint.department !== null && constraint.minInterventions !== null) {
      const serving = feasible.filter((intervention) => intervention.servesDepartments.includes(constraint.department as string)).length;
      if (serving < constraint.minInterventions) {
        bindingConstraints.push(`${constraint.constraintKey}: minimum service level for ${constraint.department} requires ${constraint.minInterventions} feasible interventions; ${serving} are feasible`);
      }
    }
  }

  // 4. Soft trades and approval flags.
  const softTrades: SoftTrade[] = [];
  const feasibleCost = feasible.reduce((sum, intervention) => sum + intervention.cost, 0);
  for (const constraint of constraints) {
    if (constraint.hardness !== "soft") continue;
    if (constraint.kind === "budget_limit" && constraint.maxCost !== null) {
      const total = committed.cost + feasibleCost;
      if (total > constraint.maxCost) {
        softTrades.push({ constraintKey: constraint.constraintKey, description: constraint.description, cost: total - constraint.maxCost, unit: "currency" });
      }
    }
    if (constraint.kind === "minimum_service_level" && constraint.department !== null && constraint.minInterventions !== null) {
      const serving = feasible.filter((intervention) => intervention.servesDepartments.includes(constraint.department as string)).length;
      if (serving < constraint.minInterventions) {
        softTrades.push({ constraintKey: constraint.constraintKey, description: constraint.description, cost: constraint.minInterventions - serving, unit: "interventions" });
      }
    }
    if (constraint.kind === "policy_restriction" && constraint.interventionKey !== null && feasibleInterventionKeys.includes(constraint.interventionKey)) {
      softTrades.push({ constraintKey: constraint.constraintKey, description: constraint.description, cost: 0, unit: "interventions" });
    }
  }
  const approvalFlags: ApprovalFlag[] = [];
  for (const constraint of constraints) {
    if (constraint.kind !== "approval_requirement") continue;
    if (constraint.interventionKey !== null && !feasibleInterventionKeys.includes(constraint.interventionKey)) continue;
    approvalFlags.push({
      constraintKey: constraint.constraintKey,
      interventionKey: constraint.interventionKey,
      note: `Feasible as analysis only: ${constraint.description} Approval is a separate governed act; this exercise grants none.`,
    });
  }

  // 5. Opportunity cost against the feasible set.
  const excludedWithEvidence = interventions.filter((intervention) => {
    const entry = feasibility.find((candidate) => candidate.interventionKey === intervention.interventionKey);
    return entry !== undefined && entry.status !== "feasible" && intervention.evidenceRefs.length > 0;
  });
  let opportunityCost: AllocationResult["opportunityCost"];
  if (excludedWithEvidence.length === 0) {
    opportunityCost = { alternativeKey: null, utility: null, statement: "no feasible alternative in this exercise" };
  } else {
    const ranked = excludedWithEvidence
      .map((intervention) => ({ interventionKey: intervention.interventionKey, utility: utilityOf(weights, intervention.values) }))
      .sort((a, b) => b.utility - a.utility || a.interventionKey.localeCompare(b.interventionKey));
    const best = ranked[0]!;
    opportunityCost = {
      alternativeKey: best.interventionKey,
      utility: best.utility,
      statement: `The best excluded alternative under the same constraints is "${best.interventionKey}" (weighted utility ${best.utility} under the recorded weights); it stands excluded for the reasons recorded against it.`,
    };
  }

  // 6. AODA's weighted evaluation over the feasible candidates only.
  let aodaEvaluation: AodaResult | null = null;
  if (feasible.length > 0) {
    const allCandidates: AodaCandidate[] = interventions.map((intervention) => ({
      candidateKey: intervention.interventionKey,
      subjectKind: "intervention",
      title: intervention.title,
      summary: intervention.summary,
      permitted: true,
      constraint: null,
      values: intervention.values,
      evidenceRefs: intervention.evidenceRefs,
    }));
    aodaEvaluation = computeAodaResultForCandidates(weights, allCandidates, feasibleInterventionKeys);
    for (const entry of feasibility) {
      const evaluated = aodaEvaluation.candidates.find((candidate) => candidate.candidateKey === entry.interventionKey);
      if (evaluated) {
        entry.utility = evaluated.utility;
        entry.rank = evaluated.rank;
      }
    }
  }

  const outcome: AllocationOutcome = bindingConstraints.length > 0 ? "infeasible" : feasible.length > 0 ? "feasible" : "abstained";
  let explanation: string;
  if (outcome === "infeasible") {
    explanation =
      `The exercise is infeasible and no allocation is recommended: ${bindingConstraints.join("; ")}. ` +
      "Hard constraints are surfaced, never silently relaxed; the recorded inputs or the constraints themselves must change before a feasible exercise can be recorded.";
  } else if (outcome === "abstained") {
    explanation =
      "The exercise abstains: no intervention is feasible under the recorded constraints and resources, and none could be evaluated. The exclusions are recorded per intervention; nothing is recommended.";
  } else {
    explanation =
      `Mandatory obligations commit ${committed.cost} of the budget of ${model.budget} and are excluded from available capacity in every figure that follows. ` +
      `${feasible.length} of ${interventions.length} interventions are feasible under the hard constraints; AODA's weighted evaluation over the feasible candidates only ` +
      (aodaEvaluation?.recommendedCandidateKey
        ? `recommends "${aodaEvaluation.recommendedCandidateKey}" under the recorded weights (weights on the exercise's face; sensitivity in the AODA result). `
        : "makes no recommendation over the feasible set. ") +
      (softTrades.length > 0 ? `Soft trades taken: ${softTrades.map((trade) => `${trade.constraintKey} at a cost of ${trade.cost} ${trade.unit}`).join("; ")}. ` : "No soft constraint is traded against. ") +
      `Opportunity cost: ${opportunityCost.statement}. ` +
      "The result is advisory: it authorises and executes nothing.";
  }

  return {
    outcome,
    committed,
    remaining,
    interventions: feasibility,
    feasibleInterventionKeys,
    bindingConstraints,
    softTrades,
    approvalFlags,
    opportunityCost,
    aodaEvaluation,
    explanation,
  };
}

// ---------------------------------------------------------------------------
// Hash seal (the AODA idiom: recordHash over the version's own fields)
// ---------------------------------------------------------------------------

export interface AllocationHashFields {
  tenantId: string;
  exerciseKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  rationale: string;
  state: string;
  model: ResourceModel;
  interventions: InterventionRequirement[];
  constraints: AllocationConstraint[];
  weights: AodaWeights;
  result: AllocationResult;
  operation: AllocationOperation;
}

export function allocationVersionHash(fields: AllocationHashFields): string {
  return recordHash({
    tenantId: fields.tenantId,
    exerciseKey: fields.exerciseKey,
    version: fields.version,
    lineageParentId: fields.lineageParentId,
    matterId: fields.matterId,
    title: fields.title,
    rationale: fields.rationale,
    state: fields.state,
    model: fields.model,
    interventions: fields.interventions,
    constraints: fields.constraints,
    weights: fields.weights,
    result: fields.result,
    operation: fields.operation,
  });
}

function verifyVersionHash(record: AllocationExercise): void {
  let recomputed: string;
  try {
    recomputed = allocationVersionHash(record);
  } catch {
    throw new ResourceAllocationError("RA_INTEGRITY_FAILURE", `Exercise "${record.exerciseKey}" (version ${record.version}) cannot be re-hashed from its stored fields; the exercise refuses to build on an unverifiable record.`);
  }
  if (recomputed !== record.recordHash) {
    throw new ResourceAllocationError("RA_INTEGRITY_FAILURE", `Exercise "${record.exerciseKey}" (version ${record.version}) does not verify against its stored record hash; the exercise refuses to build on an unverifiable record.`);
  }
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const ALLOCATION_COLUMNS =
  "id, tenant_id AS \"tenantId\", exercise_key AS \"exerciseKey\", version, lineage_parent_id AS \"lineageParentId\", matter_id AS \"matterId\", title, rationale, state, outcome, model, interventions, constraints_json AS \"constraintsJson\", weights, result, operation, record_hash AS \"recordHash\", created_by AS \"createdBy\", created_at AS \"createdAt\"";

interface AllocationRow {
  id: string;
  tenantId: string;
  exerciseKey: string;
  version: number | string;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  rationale: string;
  state: string;
  outcome: string;
  model: string;
  interventions: string;
  constraintsJson: string;
  weights: string;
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
    throw new ResourceAllocationError("RA_RECORD_CORRUPT", `Stored exercise ${rowId} has unparseable ${column}.`);
  }
}

function parseExercise(row: AllocationRow): AllocationExercise {
  const model = parseJsonColumn<unknown>(row.model, row.id, "model");
  const interventions = parseJsonColumn<unknown>(row.interventions, row.id, "interventions");
  const constraints = parseJsonColumn<unknown>(row.constraintsJson, row.id, "constraints");
  const weights = parseJsonColumn<unknown>(row.weights, row.id, "weights");
  const result = parseJsonColumn<unknown>(row.result, row.id, "result");
  const operation = parseJsonColumn<unknown>(row.operation, row.id, "operation");
  if (!isPlainObject(model) || !Array.isArray(interventions) || !Array.isArray(constraints) || !isPlainObject(weights)) {
    throw new ResourceAllocationError("RA_RECORD_CORRUPT", `Stored exercise ${row.id} has malformed model/interventions/constraints/weights.`);
  }
  if (!isPlainObject(result) || !isPlainObject(operation)) {
    throw new ResourceAllocationError("RA_RECORD_CORRUPT", `Stored exercise ${row.id} has a malformed result/operation.`);
  }
  return {
    schema: "aletheia.resource-allocation/v1",
    id: row.id,
    tenantId: row.tenantId,
    exerciseKey: row.exerciseKey,
    version: Number(row.version),
    lineageParentId: row.lineageParentId,
    matterId: row.matterId,
    title: row.title,
    rationale: row.rationale,
    state: row.state as AllocationState,
    model: model as unknown as ResourceModel,
    interventions: interventions as InterventionRequirement[],
    constraints: constraints as AllocationConstraint[],
    weights: weights as AodaWeights,
    result: result as unknown as AllocationResult,
    operation: operation as unknown as AllocationOperation,
    recordHash: row.recordHash,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

async function latestRow(store: Store, tenantId: string, exerciseKey: string): Promise<AllocationRow | undefined> {
  return store.get<AllocationRow>(
    `SELECT ${ALLOCATION_COLUMNS} FROM resource_allocation_exercises WHERE tenant_id = ? AND exercise_key = ? ORDER BY version DESC LIMIT 1`,
    tenantId,
    exerciseKey,
  );
}

async function writeVersion(store: Store, fields: AllocationHashFields & { createdBy: string; nowIso: string }): Promise<AllocationExercise> {
  const id = newId("ral");
  const hash = allocationVersionHash(fields);
  await store.run(
    "INSERT INTO resource_allocation_exercises (id, tenant_id, exercise_key, version, lineage_parent_id, matter_id, title, rationale, state, outcome, model, interventions, constraints_json, weights, result, operation, record_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    fields.tenantId,
    fields.exerciseKey,
    fields.version,
    fields.lineageParentId,
    fields.matterId,
    fields.title,
    fields.rationale,
    fields.state,
    fields.result.outcome,
    JSON.stringify(fields.model),
    JSON.stringify(fields.interventions),
    JSON.stringify(fields.constraints),
    JSON.stringify(fields.weights),
    JSON.stringify(fields.result),
    JSON.stringify(fields.operation),
    hash,
    fields.createdBy,
    fields.nowIso,
  );
  const row = await store.get<AllocationRow>(`SELECT ${ALLOCATION_COLUMNS} FROM resource_allocation_exercises WHERE id = ?`, id);
  if (!row) throw new ResourceAllocationError("RA_RECORD_CORRUPT", "The exercise version was written but could not be read back.");
  return parseExercise(row);
}

async function loadCurrentVerified(store: Store, tenantId: string, exerciseKey: string): Promise<AllocationExercise> {
  requireKey(exerciseKey, "RA_KEY_INVALID", "exerciseKey");
  const row = await latestRow(store, tenantId, exerciseKey);
  if (!row) throw new ResourceAllocationError("RA_NOT_FOUND", `No allocation exercise "${exerciseKey}" exists in this institution.`);
  const record = parseExercise(row);
  verifyVersionHash(record);
  return record;
}

function carriedFields(current: AllocationExercise): AllocationHashFields {
  return {
    tenantId: current.tenantId,
    exerciseKey: current.exerciseKey,
    version: current.version + 1,
    lineageParentId: current.id,
    matterId: current.matterId,
    title: current.title,
    rationale: current.rationale,
    state: current.state,
    model: current.model,
    interventions: current.interventions,
    constraints: current.constraints,
    weights: current.weights,
    result: current.result,
    operation: current.operation,
  };
}

// ---------------------------------------------------------------------------
// Creating and amending an exercise
// ---------------------------------------------------------------------------

export interface CreateExerciseInput {
  tenantId: string;
  exerciseKey: string;
  matterId?: string | null;
  title: string;
  rationale: string;
  model: unknown;
  interventions: unknown;
  constraints: unknown;
  weights: unknown;
  createdBy: string;
  nowIso: string;
}

export async function createExercise(store: Store, input: CreateExerciseInput): Promise<AllocationExercise> {
  const tenantId = requireText(input.tenantId, "RA_TENANT_REQUIRED", "tenantId", 200);
  const exerciseKey = requireKey(input.exerciseKey, "RA_KEY_INVALID", "exerciseKey");
  const validated = validateAllocationInputs(input);
  const createdBy = requireText(input.createdBy, "RA_ACTOR_REQUIRED", "createdBy", 200);
  const existing = await latestRow(store, tenantId, exerciseKey);
  if (existing) {
    throw new ResourceAllocationError(
      "RA_KEY_EXISTS",
      `Exercise "${exerciseKey}" already exists in this institution (version ${Number(existing.version)}). Creating is once per key; later change goes through the exercise's own operations, never a fresh create.`,
    );
  }
  const matterId = input.matterId === undefined ? null : optionalText(input.matterId, "RA_MATTER_INVALID", "matterId", 200);
  const result = computeAllocation(validated.model, validated.interventions, validated.constraints, validated.weights);
  return writeVersion(store, {
    tenantId,
    exerciseKey,
    version: 1,
    lineageParentId: null,
    matterId,
    title: validated.title,
    rationale: validated.rationale,
    state: "recorded",
    model: validated.model,
    interventions: validated.interventions,
    constraints: validated.constraints,
    weights: validated.weights,
    result,
    operation: { kind: "created", note: null, decidedBy: createdBy, decidedAt: input.nowIso },
    createdBy,
    nowIso: input.nowIso,
  });
}

export async function amendExercise(
  store: Store,
  input: { tenantId: string; exerciseKey: string; title: unknown; rationale: unknown; model: unknown; interventions: unknown; constraints: unknown; weights: unknown; note: string; decidedBy: string; nowIso: string },
): Promise<AllocationExercise> {
  const note = requireText(input.note, "RA_NOTE_REQUIRED", "note", MAX_TEXT, MIN_RATIONALE);
  const validated = validateAllocationInputs(input);
  const current = await loadCurrentVerified(store, input.tenantId, input.exerciseKey);
  assertAllocationTransition(current.state, "amend");
  const fields = carriedFields(current);
  fields.title = validated.title;
  fields.rationale = validated.rationale;
  fields.model = validated.model;
  fields.interventions = validated.interventions;
  fields.constraints = validated.constraints;
  fields.weights = validated.weights;
  fields.result = computeAllocation(validated.model, validated.interventions, validated.constraints, validated.weights);
  fields.operation = { kind: "amended", note, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

export async function withdrawExercise(
  store: Store,
  input: { tenantId: string; exerciseKey: string; rationale: string; decidedBy: string; nowIso: string },
): Promise<AllocationExercise> {
  const note = requireText(input.rationale, "RA_RATIONALE_REQUIRED", "rationale", MAX_TEXT, MIN_RATIONALE);
  const current = await loadCurrentVerified(store, input.tenantId, input.exerciseKey);
  assertAllocationTransition(current.state, "withdraw");
  const fields = carriedFields(current);
  fields.state = "withdrawn";
  fields.operation = { kind: "withdrawn", note, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function getExercise(store: Store, tenantId: string, exerciseKey: string): Promise<AllocationExercise | null> {
  const row = await latestRow(store, tenantId, exerciseKey);
  return row ? parseExercise(row) : null;
}

export async function listExerciseVersions(store: Store, tenantId: string, exerciseKey: string): Promise<AllocationExercise[]> {
  const rows = await store.all<AllocationRow>(
    `SELECT ${ALLOCATION_COLUMNS} FROM resource_allocation_exercises WHERE tenant_id = ? AND exercise_key = ? ORDER BY version`,
    tenantId,
    exerciseKey,
  );
  return rows.map(parseExercise);
}

export async function listExercises(
  store: Store,
  tenantId: string,
  filters: { state?: string; outcome?: string; matterId?: string } = {},
): Promise<AllocationExercise[]> {
  if (filters.state !== undefined && !(ALLOCATION_STATES as readonly string[]).includes(filters.state)) {
    throw new ResourceAllocationError("RA_STATE_INVALID", `state must be one of: ${ALLOCATION_STATES.join(", ")}.`);
  }
  if (filters.outcome !== undefined && !(ALLOCATION_OUTCOMES as readonly string[]).includes(filters.outcome)) {
    throw new ResourceAllocationError("RA_OUTCOME_INVALID", `outcome must be one of: ${ALLOCATION_OUTCOMES.join(", ")}.`);
  }
  let sql = `SELECT ${ALLOCATION_COLUMNS} FROM resource_allocation_exercises AS e WHERE e.tenant_id = ? AND e.version = (SELECT MAX(version) FROM resource_allocation_exercises WHERE tenant_id = e.tenant_id AND exercise_key = e.exercise_key)`;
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
  sql += " ORDER BY e.exercise_key";
  const rows = await store.all<AllocationRow>(sql, ...params);
  return rows.map(parseExercise);
}
