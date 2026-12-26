// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Constitution Engine — the recursive policy evaluator (directive
// Step 4; build spec docs/build-specs/constitution-engine-build-spec.md).
//
// The RFC-028 lifecycle (domain/constitution.ts) governs how the
// institution's rule-book changes. This module is the engine that
// evaluates the rules the rule-book carries: a policy document is
// structured data (schema aletheia.policy-document/v1) whose versions
// take effect only as ratified ConstitutionVersions, and this pure
// evaluator reads a version and an evaluation context and returns a
// sealed evaluation record (schema aletheia.policy-evaluation/v1)
// with one of four outcomes — PERMIT, DENY, INDETERMINATE,
// NOT_APPLICABLE — and a full per-rule trace.
//
// The evaluator is a pure function: no wall clock, no randomness, no
// I/O. The evaluation instant is an input, so a past decision can be
// re-evaluated against the rules actually in force when it was made.
// The same versioned policy and the same input produce byte-identical
// evaluated content (the record id and recording timestamp live in
// the store's wrapper, outside the evaluated content).
//
// INDETERMINATE is a terminal value of the outcome type. There is no
// override flag, no coercion path, and no parameter of this module
// that converts it to PERMIT: a re-evaluation with more input is a
// new evaluation record. The engine authorises nothing — an engine
// PERMIT is evidence an execution order may cite, never authority,
// and the release gate (core/gate-decision.js over the active
// aletheia.policy/v1 version, with its HARD_FLOORS) remains the sole
// decider for the protected action types. Exceptions and delegations
// in this module act only on the requirements a policy document
// itself declares; they never touch the gate's hard floors.

import { recordHash } from "../crypto/hash.js";
import { badRequest, conflict } from "../util.js";

export type PolicyOutcome = "PERMIT" | "DENY" | "INDETERMINATE" | "NOT_APPLICABLE";

/** A scalar context value. Numbers are integers: the canonical form
 * every record hash in this tree is computed over admits safe
 * integers only (core/canonical.js), so a fractional threshold could
 * never be sealed — validation refuses it rather than rounding it. */
export type PolicyScalar = string | number | boolean;

export interface PolicyPredicate {
  op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in";
  value: PolicyScalar | PolicyScalar[];
}

/** A condition is a typed predicate over one context attribute: a
 * scalar means equality; a predicate object carries its operator. */
export type PolicyCondition = PolicyScalar | PolicyPredicate;

export interface PolicyProvenance {
  source: string;
  provision: string;
  reference: string;
}

export interface PolicyRequirements {
  requiredApprovals: number;
  requiredRoles: string[];
  requiredEvidenceKinds: string[];
  requiredChecks: string[];
  forbiddenChecks: string[];
  forbiddenEvidenceKinds: string[];
}

export interface PolicyRule {
  ruleId: string;
  action: string;
  conditions: Record<string, PolicyCondition>;
  requirements: PolicyRequirements;
  /** Exception ids this rule names. An exception the rule does not
   * name never fires for it (see §3 of the build spec). */
  exceptions: string[];
  provenance: PolicyProvenance[];
  priority: number | null;
}

export interface PolicyDocument {
  schema: "aletheia.policy-document/v1";
  policyId: string;
  version: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  allowRedelegation: boolean;
  rules: PolicyRule[];
}

export interface PolicyException {
  schema: "aletheia.policy-exception/v1";
  id: string;
  tenantId: string;
  policyId: string;
  scope: { kind: "rule"; ruleId: string } | { kind: "document" };
  exceptedRequirements: string[];
  /** The recorded human authorization that created the exception.
   * Null means unrecorded, and an unrecorded exception is treated
   * as absent by the evaluator. */
  authorization: { authorizedBy: string; rationale: string; recordedAt: string } | null;
  expiresAt: string;
  createdBy: string;
  createdAt: string;
}

export interface AuthorityDelegation {
  schema: "aletheia.authority-delegation/v1";
  id: string;
  tenantId: string;
  delegatorId: string;
  /** The roles the delegator held when the delegation was recorded.
   * A delegation never counts beyond this authority. */
  delegatorRoles: string[];
  delegateeId: string;
  scope: { actions: string[]; roles: string[] };
  effectiveFrom: string;
  effectiveTo: string;
  /** Set when this delegation was itself created under another
   * delegation (a re-delegation). Single-hop by default: it counts
   * only where the policy document declares allowRedelegation. */
  viaDelegationId: string | null;
  createdBy: string;
  createdAt: string;
}

export interface EvaluationApproval {
  actorId: string;
  roles: string[];
}

export interface EvaluationContext {
  action: string;
  attributes: Record<string, PolicyScalar>;
  approvals: EvaluationApproval[];
  evidenceKinds: string[];
  checks: Record<string, boolean>;
}

export interface ConditionTrace {
  attribute: string;
  expected: PolicyCondition;
  actual: PolicyScalar | null;
  result: "met" | "not_met" | "absent" | "ambiguous";
}

export interface RequirementTrace {
  requirement: string;
  satisfied: boolean;
  exceptedBy: string | null;
  detail: string;
}

export interface RuleTrace {
  ruleId: string;
  action: string;
  applicable: boolean;
  conditions: ConditionTrace[];
  requirements: RequirementTrace[];
  exceptionsApplied: string[];
  delegationsApplied: string[];
  provenance: PolicyProvenance[];
  provenanceRecorded: boolean;
  priority: number | null;
  priorityApplied: boolean;
  supersededByPriorityOf: string | null;
}

export interface PolicyConflict {
  ruleIds: string[];
  detail: string;
  resolvedByPriority: string | null;
}

export interface PolicyEvaluation {
  schema: "aletheia.policy-evaluation/v1";
  policyId: string;
  documentVersion: number;
  documentHash: string;
  constitutionVersionId: string | null;
  contextHash: string;
  atInstant: string;
  outcome: PolicyOutcome;
  conflicts: PolicyConflict[];
  trace: RuleTrace[];
  evaluatedContentHash: string;
}

/** One ratified version of a policy document, as the store resolves
 * it from the constitution chain. */
export interface PolicyDocumentVersion {
  document: PolicyDocument;
  constitutionVersionId: string;
  ratifiedAt: string;
  rolledBackAt: string | null;
}

export type EffectiveResolution =
  | { status: "none" }
  | { status: "one"; version: PolicyDocumentVersion }
  | { status: "overlap"; versions: PolicyDocumentVersion[] };

// ------------------------------------------------------------------
// Validation — strict and closed, in the manner of core/policy.js:
// unknown fields are refused, so a document cannot smuggle in a
// field the evaluator would silently ignore.
// ------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkKeys(obj: Record<string, unknown>, allowed: readonly string[], what: string, code = "POLICY_DOCUMENT_FIELD_UNKNOWN"): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw badRequest(code, `${what} carries the unknown field "${key}"; these records are closed and unknown fields are refused.`);
  }
}

function requireString(value: unknown, what: string, max = 500): string {
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    throw badRequest("POLICY_DOCUMENT_INVALID", `${what} must be a non-empty string of at most ${max} characters.`);
  }
  return value;
}

function optionalTimestamp(value: unknown, what: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw badRequest("POLICY_DOCUMENT_INVALID", `${what} must be an ISO timestamp or null.`);
  }
  return value;
}

function requireTimestamp(value: unknown, what: string): string {
  const ts = optionalTimestamp(value, what);
  if (ts === null) throw badRequest("POLICY_DOCUMENT_INVALID", `${what} must be an ISO timestamp.`);
  return ts;
}

function checkScalar(value: unknown, what: string): PolicyScalar {
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  throw badRequest("POLICY_DOCUMENT_INVALID", `${what} must be a string, a boolean, or a safe integer (record hashes are computed over canonical JSON, which admits integers only).`);
}

function checkCondition(value: unknown, what: string): PolicyCondition {
  if (!isPlainObject(value)) return checkScalar(value, what);
  checkKeys(value, ["op", "value"], what);
  const op = value["op"];
  if (op !== "eq" && op !== "neq" && op !== "gt" && op !== "gte" && op !== "lt" && op !== "lte" && op !== "in") {
    throw badRequest("POLICY_DOCUMENT_INVALID", `${what}.op must be one of eq, neq, gt, gte, lt, lte, in.`);
  }
  if (op === "in") {
    const list = value["value"];
    if (!Array.isArray(list) || list.length === 0) throw badRequest("POLICY_DOCUMENT_INVALID", `${what}.value must be a non-empty array for the "in" operator.`);
    return { op, value: list.map((v, i) => checkScalar(v, `${what}.value[${i}]`)) };
  }
  return { op, value: checkScalar(value["value"], `${what}.value`) };
}

function stringList(value: unknown, what: string, maxItems = 100): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw badRequest("POLICY_DOCUMENT_INVALID", `${what} must be an array of at most ${maxItems} strings.`);
  return value.map((v, i) => requireString(v, `${what}[${i}]`, 300));
}

function checkRequirements(value: unknown, what: string): PolicyRequirements {
  if (value === undefined) {
    return { requiredApprovals: 0, requiredRoles: [], requiredEvidenceKinds: [], requiredChecks: [], forbiddenChecks: [], forbiddenEvidenceKinds: [] };
  }
  if (!isPlainObject(value)) throw badRequest("POLICY_DOCUMENT_INVALID", `${what} must be an object.`);
  checkKeys(value, ["requiredApprovals", "requiredRoles", "requiredEvidenceKinds", "requiredChecks", "forbiddenChecks", "forbiddenEvidenceKinds"], what);
  const approvals = value["requiredApprovals"] === undefined ? 0 : value["requiredApprovals"];
  if (typeof approvals !== "number" || !Number.isSafeInteger(approvals) || approvals < 0 || approvals > 1000) {
    throw badRequest("POLICY_DOCUMENT_INVALID", `${what}.requiredApprovals must be an integer between 0 and 1000.`);
  }
  return {
    requiredApprovals: approvals,
    requiredRoles: stringList(value["requiredRoles"], `${what}.requiredRoles`),
    requiredEvidenceKinds: stringList(value["requiredEvidenceKinds"], `${what}.requiredEvidenceKinds`),
    requiredChecks: stringList(value["requiredChecks"], `${what}.requiredChecks`),
    forbiddenChecks: stringList(value["forbiddenChecks"], `${what}.forbiddenChecks`),
    forbiddenEvidenceKinds: stringList(value["forbiddenEvidenceKinds"], `${what}.forbiddenEvidenceKinds`),
  };
}

function checkProvenance(value: unknown, what: string): PolicyProvenance[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 50) throw badRequest("POLICY_DOCUMENT_INVALID", `${what} must be an array of at most 50 provenance references.`);
  return value.map((entry, i) => {
    if (!isPlainObject(entry)) throw badRequest("POLICY_DOCUMENT_INVALID", `${what}[${i}] must be an object.`);
    checkKeys(entry, ["source", "provision", "reference"], `${what}[${i}]`);
    return {
      source: requireString(entry["source"], `${what}[${i}].source`, 300),
      provision: requireString(entry["provision"], `${what}[${i}].provision`, 300),
      reference: requireString(entry["reference"], `${what}[${i}].reference`, 2000),
    };
  });
}

function checkRule(value: unknown, what: string): PolicyRule {
  if (!isPlainObject(value)) throw badRequest("POLICY_DOCUMENT_INVALID", `${what} must be an object.`);
  checkKeys(value, ["ruleId", "action", "conditions", "requirements", "exceptions", "provenance", "priority"], what);
  const conditionsRaw = value["conditions"] === undefined ? {} : value["conditions"];
  if (!isPlainObject(conditionsRaw)) throw badRequest("POLICY_DOCUMENT_INVALID", `${what}.conditions must be an object mapping attribute names to typed predicates.`);
  const conditions: Record<string, PolicyCondition> = {};
  for (const [attribute, condition] of Object.entries(conditionsRaw)) {
    conditions[attribute] = checkCondition(condition, `${what}.conditions.${attribute}`);
  }
  let priority: number | null = null;
  if (value["priority"] !== undefined && value["priority"] !== null) {
    if (typeof value["priority"] !== "number" || !Number.isSafeInteger(value["priority"])) {
      throw badRequest("POLICY_DOCUMENT_INVALID", `${what}.priority must be an integer or null.`);
    }
    priority = value["priority"];
  }
  return {
    ruleId: requireString(value["ruleId"], `${what}.ruleId`, 200),
    action: requireString(value["action"], `${what}.action`, 200),
    conditions,
    requirements: checkRequirements(value["requirements"], `${what}.requirements`),
    exceptions: stringList(value["exceptions"], `${what}.exceptions`),
    provenance: checkProvenance(value["provenance"], `${what}.provenance`),
    priority,
  };
}

/**
 * Validate and normalize a policy document. Two shapes are admitted:
 * the canonical form (a `rules` array) and the directive's canonical
 * example — a flat single-rule document carrying top-level `action`,
 * `conditions`, and `requirements` — which normalizes to a one-rule
 * document whose ruleId is the policyId. Anything else, and any
 * unknown field in either shape, is refused.
 */
export function validatePolicyDocument(input: unknown): PolicyDocument {
  if (!isPlainObject(input)) throw badRequest("POLICY_DOCUMENT_INVALID", "A policy document must be a JSON object.");
  checkKeys(input, ["schema", "policyId", "version", "effectiveFrom", "effectiveTo", "allowRedelegation", "rules", "action", "conditions", "requirements", "exceptions", "provenance", "priority"], "policy document");
  if (input["schema"] !== undefined && input["schema"] !== "aletheia.policy-document/v1") {
    throw badRequest("POLICY_DOCUMENT_INVALID", 'A policy document\'s schema must be "aletheia.policy-document/v1".');
  }
  const policyId = requireString(input["policyId"], "policy document.policyId", 200);
  const version = input["version"];
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw badRequest("POLICY_DOCUMENT_INVALID", "policy document.version must be a positive integer.");
  }
  const effectiveFrom = optionalTimestamp(input["effectiveFrom"], "policy document.effectiveFrom");
  const effectiveTo = optionalTimestamp(input["effectiveTo"], "policy document.effectiveTo");
  if (effectiveFrom !== null && effectiveTo !== null && effectiveTo <= effectiveFrom) {
    throw badRequest("POLICY_DOCUMENT_INVALID", "policy document.effectiveTo must be after effectiveFrom.");
  }
  if (input["allowRedelegation"] !== undefined && typeof input["allowRedelegation"] !== "boolean") {
    throw badRequest("POLICY_DOCUMENT_INVALID", "policy document.allowRedelegation must be a boolean.");
  }
  let rules: PolicyRule[];
  if (input["rules"] !== undefined) {
    if (input["action"] !== undefined || input["conditions"] !== undefined || input["requirements"] !== undefined) {
      throw badRequest("POLICY_DOCUMENT_INVALID", "A policy document carries either a rules array or the flat single-rule fields, never both.");
    }
    if (!Array.isArray(input["rules"]) || input["rules"].length === 0 || input["rules"].length > 500) {
      throw badRequest("POLICY_DOCUMENT_INVALID", "policy document.rules must be a non-empty array of at most 500 rules.");
    }
    rules = input["rules"].map((rule, i) => checkRule(rule, `policy document.rules[${i}]`));
  } else {
    rules = [
      checkRule(
        {
          ruleId: policyId,
          action: input["action"],
          conditions: input["conditions"],
          requirements: input["requirements"],
          exceptions: input["exceptions"],
          provenance: input["provenance"],
          priority: input["priority"],
        },
        "policy document",
      ),
    ];
  }
  const seen = new Set<string>();
  for (const rule of rules) {
    if (seen.has(rule.ruleId)) throw badRequest("POLICY_DOCUMENT_INVALID", `policy document carries ruleId "${rule.ruleId}" twice; rule ids are unique within a document version.`);
    seen.add(rule.ruleId);
  }
  return {
    schema: "aletheia.policy-document/v1",
    policyId,
    version,
    effectiveFrom,
    effectiveTo,
    allowRedelegation: input["allowRedelegation"] === true,
    rules,
  };
}

/** Try to read a constitution clause text as a policy document.
 * Returns null for any text that is not a valid policy document —
 * prose clauses of the rule-book are simply not the engine's. */
export function parsePolicyDocument(text: string): PolicyDocument | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed) || parsed["schema"] !== "aletheia.policy-document/v1") return null;
  try {
    return validatePolicyDocument(parsed);
  } catch {
    return null;
  }
}

export function validateEvaluationContext(input: unknown): EvaluationContext {
  if (!isPlainObject(input)) throw badRequest("EVALUATION_CONTEXT_INVALID", "An evaluation context must be a JSON object.");
  checkKeys(input, ["action", "attributes", "approvals", "evidenceKinds", "checks"], "evaluation context", "EVALUATION_CONTEXT_INVALID");
  const action = requireString(input["action"], "evaluation context.action", 200);
  const attributesRaw = input["attributes"] === undefined ? {} : input["attributes"];
  if (!isPlainObject(attributesRaw)) throw badRequest("EVALUATION_CONTEXT_INVALID", "evaluation context.attributes must be an object.");
  const attributes: Record<string, PolicyScalar> = {};
  for (const [name, value] of Object.entries(attributesRaw)) {
    attributes[name] = checkScalar(value, `evaluation context.attributes.${name}`);
  }
  const approvalsRaw = input["approvals"] === undefined ? [] : input["approvals"];
  if (!Array.isArray(approvalsRaw) || approvalsRaw.length > 200) throw badRequest("EVALUATION_CONTEXT_INVALID", "evaluation context.approvals must be an array of at most 200 approvals.");
  const approvals: EvaluationApproval[] = approvalsRaw.map((entry, i) => {
    if (!isPlainObject(entry)) throw badRequest("EVALUATION_CONTEXT_INVALID", `evaluation context.approvals[${i}] must be an object.`);
    checkKeys(entry, ["actorId", "roles"], `evaluation context.approvals[${i}]`, "EVALUATION_CONTEXT_INVALID");
    return { actorId: requireString(entry["actorId"], `evaluation context.approvals[${i}].actorId`, 300), roles: stringList(entry["roles"], `evaluation context.approvals[${i}].roles`) };
  });
  const checksRaw = input["checks"] === undefined ? {} : input["checks"];
  if (!isPlainObject(checksRaw)) throw badRequest("EVALUATION_CONTEXT_INVALID", "evaluation context.checks must be an object mapping check names to booleans.");
  const checks: Record<string, boolean> = {};
  for (const [name, value] of Object.entries(checksRaw)) {
    if (typeof value !== "boolean") throw badRequest("EVALUATION_CONTEXT_INVALID", `evaluation context.checks.${name} must be a boolean.`);
    checks[name] = value;
  }
  return { action, attributes, approvals, evidenceKinds: stringList(input["evidenceKinds"], "evaluation context.evidenceKinds"), checks };
}

const EXCEPTED_REQUIREMENT_PATTERN = /^(requiredApprovals|requiredRoles|requiredEvidenceKinds|requiredChecks|forbiddenChecks|forbiddenEvidenceKinds)(:.+)?$/;

export function validatePolicyException(input: unknown): PolicyException {
  if (!isPlainObject(input)) throw badRequest("POLICY_EXCEPTION_INVALID", "A policy exception must be a JSON object.");
  checkKeys(input, ["schema", "id", "tenantId", "policyId", "scope", "exceptedRequirements", "authorization", "expiresAt", "createdBy", "createdAt"], "policy exception");
  if (input["schema"] !== undefined && input["schema"] !== "aletheia.policy-exception/v1") {
    throw badRequest("POLICY_EXCEPTION_INVALID", 'A policy exception\'s schema must be "aletheia.policy-exception/v1".');
  }
  const scopeRaw = input["scope"];
  if (!isPlainObject(scopeRaw)) throw badRequest("POLICY_EXCEPTION_INVALID", "policy exception.scope must be an object.");
  checkKeys(scopeRaw, ["kind", "ruleId"], "policy exception.scope");
  let scope: PolicyException["scope"];
  if (scopeRaw["kind"] === "document") {
    scope = { kind: "document" };
  } else if (scopeRaw["kind"] === "rule") {
    scope = { kind: "rule", ruleId: requireString(scopeRaw["ruleId"], "policy exception.scope.ruleId", 200) };
  } else {
    throw badRequest("POLICY_EXCEPTION_INVALID", 'policy exception.scope.kind must be "rule" or "document".');
  }
  const excepted = stringList(input["exceptedRequirements"], "policy exception.exceptedRequirements");
  if (excepted.length === 0) throw badRequest("POLICY_EXCEPTION_INVALID", "A policy exception must name at least one requirement it excepts; an exception that names nothing excepts nothing.");
  for (const entry of excepted) {
    if (!EXCEPTED_REQUIREMENT_PATTERN.test(entry)) {
      throw badRequest("POLICY_EXCEPTION_INVALID", `policy exception.exceptedRequirements entry "${entry}" does not name a requirement (expected e.g. "requiredApprovals" or "requiredRoles:<role>").`);
    }
  }
  let authorization: PolicyException["authorization"] = null;
  if (input["authorization"] !== undefined && input["authorization"] !== null) {
    const auth = input["authorization"];
    if (!isPlainObject(auth)) throw badRequest("POLICY_EXCEPTION_INVALID", "policy exception.authorization must be an object or null.");
    checkKeys(auth, ["authorizedBy", "rationale", "recordedAt"], "policy exception.authorization");
    authorization = {
      authorizedBy: requireString(auth["authorizedBy"], "policy exception.authorization.authorizedBy", 300),
      rationale: requireString(auth["rationale"], "policy exception.authorization.rationale", 5000),
      recordedAt: requireTimestamp(auth["recordedAt"], "policy exception.authorization.recordedAt"),
    };
  }
  return {
    schema: "aletheia.policy-exception/v1",
    id: requireString(input["id"], "policy exception.id", 300),
    tenantId: requireString(input["tenantId"], "policy exception.tenantId", 200),
    policyId: requireString(input["policyId"], "policy exception.policyId", 200),
    scope,
    exceptedRequirements: excepted,
    authorization,
    expiresAt: requireTimestamp(input["expiresAt"], "policy exception.expiresAt"),
    createdBy: requireString(input["createdBy"], "policy exception.createdBy", 300),
    createdAt: requireTimestamp(input["createdAt"], "policy exception.createdAt"),
  };
}

export function validateAuthorityDelegation(input: unknown): AuthorityDelegation {
  if (!isPlainObject(input)) throw badRequest("POLICY_DELEGATION_INVALID", "An authority delegation must be a JSON object.");
  checkKeys(input, ["schema", "id", "tenantId", "delegatorId", "delegatorRoles", "delegateeId", "scope", "effectiveFrom", "effectiveTo", "viaDelegationId", "createdBy", "createdAt"], "authority delegation");
  if (input["schema"] !== undefined && input["schema"] !== "aletheia.authority-delegation/v1") {
    throw badRequest("POLICY_DELEGATION_INVALID", 'An authority delegation\'s schema must be "aletheia.authority-delegation/v1".');
  }
  const delegatorId = requireString(input["delegatorId"], "authority delegation.delegatorId", 300);
  const delegateeId = requireString(input["delegateeId"], "authority delegation.delegateeId", 300);
  if (delegatorId === delegateeId) {
    throw conflict("SELF_DELEGATION_NOT_PERMITTED", "Self-delegation is refused: an authority holder cannot delegate authority to themselves.");
  }
  const scopeRaw = input["scope"];
  if (!isPlainObject(scopeRaw)) throw badRequest("POLICY_DELEGATION_INVALID", "authority delegation.scope must be an object.");
  checkKeys(scopeRaw, ["actions", "roles"], "authority delegation.scope");
  const effectiveFrom = requireTimestamp(input["effectiveFrom"], "authority delegation.effectiveFrom");
  const effectiveTo = requireTimestamp(input["effectiveTo"], "authority delegation.effectiveTo");
  if (effectiveTo <= effectiveFrom) throw badRequest("POLICY_DELEGATION_INVALID", "authority delegation.effectiveTo must be after effectiveFrom.");
  return {
    schema: "aletheia.authority-delegation/v1",
    id: requireString(input["id"], "authority delegation.id", 300),
    tenantId: requireString(input["tenantId"], "authority delegation.tenantId", 200),
    delegatorId,
    delegatorRoles: stringList(input["delegatorRoles"], "authority delegation.delegatorRoles"),
    delegateeId,
    scope: { actions: stringList(scopeRaw["actions"], "authority delegation.scope.actions"), roles: stringList(scopeRaw["roles"], "authority delegation.scope.roles") },
    effectiveFrom,
    effectiveTo,
    viaDelegationId: input["viaDelegationId"] === undefined || input["viaDelegationId"] === null ? null : requireString(input["viaDelegationId"], "authority delegation.viaDelegationId", 300),
    createdBy: requireString(input["createdBy"], "authority delegation.createdBy", 300),
    createdAt: requireTimestamp(input["createdAt"], "authority delegation.createdAt"),
  };
}

// ------------------------------------------------------------------
// Effective-version resolution. A version is a candidate at an
// instant only when it was ratified at or before the instant, its
// declared window contains the instant, and it was not rolled back
// at or before the instant. More than one candidate is an overlap:
// the engine never picks a winner silently.
// ------------------------------------------------------------------

export function resolveEffectiveVersion(versions: readonly PolicyDocumentVersion[], atInstant: string): EffectiveResolution {
  const candidates = versions.filter((v) => {
    if (v.ratifiedAt > atInstant) return false;
    if (v.rolledBackAt !== null && v.rolledBackAt <= atInstant) return false;
    const doc = v.document;
    if (doc.effectiveFrom !== null && doc.effectiveFrom > atInstant) return false;
    if (doc.effectiveTo !== null && atInstant >= doc.effectiveTo) return false;
    return true;
  });
  if (candidates.length === 0) return { status: "none" };
  if (candidates.length === 1) return { status: "one", version: candidates[0]! };
  const sorted = [...candidates].sort((a, b) => (a.constitutionVersionId < b.constitutionVersionId ? -1 : 1));
  return { status: "overlap", versions: sorted };
}

// ------------------------------------------------------------------
// The evaluator.
// ------------------------------------------------------------------

function evalCondition(condition: PolicyCondition, actual: PolicyScalar | undefined): ConditionTrace["result"] {
  if (actual === undefined) return "absent";
  if (!isPlainObject(condition)) return actual === condition ? "met" : "not_met";
  const value = condition.value;
  switch (condition.op) {
    case "eq":
      return actual === value ? "met" : "not_met";
    case "neq":
      return actual !== value ? "met" : "not_met";
    case "in":
      return Array.isArray(value) && value.includes(actual) ? "met" : "not_met";
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      if (typeof actual !== "number" || typeof value !== "number") return "ambiguous";
      if (condition.op === "gt") return actual > value ? "met" : "not_met";
      if (condition.op === "gte") return actual >= value ? "met" : "not_met";
      if (condition.op === "lt") return actual < value ? "met" : "not_met";
      return actual <= value ? "met" : "not_met";
    }
    default:
      return "ambiguous";
  }
}

function exceptionFiresFor(exception: PolicyException, document: PolicyDocument, rule: PolicyRule, atInstant: string): boolean {
  if (exception.policyId !== document.policyId) return false;
  if (exception.authorization === null) return false;
  if (exception.createdAt > atInstant) return false;
  if (atInstant >= exception.expiresAt) return false;
  if (exception.scope.kind === "rule" && exception.scope.ruleId !== rule.ruleId) return false;
  if (rule.exceptions.length > 0 && !rule.exceptions.includes(exception.id)) return false;
  return true;
}

function requirementExcepted(exception: PolicyException, requirement: string, item?: string): boolean {
  return exception.exceptedRequirements.some((entry) => entry === requirement || (item !== undefined && entry === `${requirement}:${item}`));
}

interface CountingApproval {
  actorId: string;
  roles: Set<string>;
  delegationsApplied: string[];
}

/** Resolve an offered approval to the roles it counts for, applying
 * live, in-scope delegations. A delegated role counts only when the
 * delegation is in its window, covers the action and the role, and
 * the delegator actually holds the role; a re-delegation counts
 * only where the document declares allowRedelegation. */
function countingApprovals(
  document: PolicyDocument,
  context: EvaluationContext,
  delegations: readonly AuthorityDelegation[],
  atInstant: string,
): CountingApproval[] {
  return context.approvals.map((approval) => {
    const roles = new Set<string>(approval.roles);
    const applied: string[] = [];
    for (const delegation of delegations) {
      if (delegation.delegateeId !== approval.actorId) continue;
      if (delegation.delegatorId === delegation.delegateeId) continue;
      if (delegation.effectiveFrom > atInstant || atInstant >= delegation.effectiveTo) continue;
      if (delegation.scope.actions.length > 0 && !delegation.scope.actions.includes(context.action)) continue;
      if (delegation.viaDelegationId !== null && !document.allowRedelegation) continue;
      for (const role of delegation.scope.roles) {
        if (!delegation.delegatorRoles.includes(role)) continue;
        if (!roles.has(role)) {
          roles.add(role);
          if (!applied.includes(delegation.id)) applied.push(delegation.id);
        }
      }
    }
    return { actorId: approval.actorId, roles, delegationsApplied: applied };
  });
}

export interface EvaluateOptions {
  exceptions?: readonly PolicyException[];
  delegations?: readonly AuthorityDelegation[];
  constitutionVersionId?: string | null;
}

/**
 * Evaluate one policy document version against a context at an
 * instant. Pure: the result depends only on the arguments.
 */
export function evaluatePolicyDocument(document: PolicyDocument, context: EvaluationContext, atInstant: string, options: EvaluateOptions = {}): PolicyEvaluation {
  const exceptions = options.exceptions ?? [];
  const delegations = options.delegations ?? [];
  const counting = countingApprovals(document, context, delegations, atInstant);

  const traces: RuleTrace[] = [];
  const conflicts: PolicyConflict[] = [];
  let sawActionRule = false;
  let anyApplicable = false;
  let anyUnresolved = false;
  let anyFailed = false;

  // First pass: applicability per rule.
  interface RuleWork {
    rule: PolicyRule;
    trace: RuleTrace;
    state: "applicable" | "not_applicable" | "unresolved";
  }
  const work: RuleWork[] = [];
  for (const rule of document.rules) {
    const trace: RuleTrace = {
      ruleId: rule.ruleId,
      action: rule.action,
      applicable: false,
      conditions: [],
      requirements: [],
      exceptionsApplied: [],
      delegationsApplied: [],
      provenance: rule.provenance.map((p) => ({ ...p })),
      provenanceRecorded: rule.provenance.length > 0,
      priority: rule.priority,
      priorityApplied: false,
      supersededByPriorityOf: null,
    };
    if (rule.action !== context.action) {
      work.push({ rule, trace, state: "not_applicable" });
      traces.push(trace);
      continue;
    }
    sawActionRule = true;
    let state: RuleWork["state"] = "applicable";
    for (const [attribute, condition] of Object.entries(rule.conditions)) {
      const actual = context.attributes[attribute];
      const result = evalCondition(condition, actual);
      trace.conditions.push({ attribute, expected: condition, actual: actual === undefined ? null : actual, result });
      if (result === "absent" || result === "ambiguous") state = "unresolved";
      else if (result === "not_met" && state === "applicable") state = "not_applicable";
    }
    trace.applicable = state === "applicable";
    work.push({ rule, trace, state });
    traces.push(trace);
  }

  const applicable = work.filter((w) => w.state === "applicable");
  if (work.some((w) => w.state === "unresolved")) anyUnresolved = true;

  // Conflicts between applicable rules: two rules conflict when one
  // requires what the other forbids (a named check or an evidence
  // kind) — jointly unsatisfiable — or when a live exception excepts
  // a requirement for one applicable rule that another applicable
  // rule also imposes and the exception does not name that rule.
  // A declared priority resolves a conflict only where the document
  // itself declares differing priorities; its use is recorded.
  const superseded = new Set<string>();
  const conflictPairs: { a: RuleWork; b: RuleWork; detail: string }[] = [];
  for (let i = 0; i < applicable.length; i++) {
    for (let j = i + 1; j < applicable.length; j++) {
      const a = applicable[i]!;
      const b = applicable[j]!;
      const clashes: string[] = [];
      for (const check of a.rule.requirements.requiredChecks) if (b.rule.requirements.forbiddenChecks.includes(check)) clashes.push(`check "${check}" is required by ${a.rule.ruleId} and forbidden by ${b.rule.ruleId}`);
      for (const check of b.rule.requirements.requiredChecks) if (a.rule.requirements.forbiddenChecks.includes(check)) clashes.push(`check "${check}" is required by ${b.rule.ruleId} and forbidden by ${a.rule.ruleId}`);
      for (const kind of a.rule.requirements.requiredEvidenceKinds) if (b.rule.requirements.forbiddenEvidenceKinds.includes(kind)) clashes.push(`evidence kind "${kind}" is required by ${a.rule.ruleId} and forbidden by ${b.rule.ruleId}`);
      for (const kind of b.rule.requirements.requiredEvidenceKinds) if (a.rule.requirements.forbiddenEvidenceKinds.includes(kind)) clashes.push(`evidence kind "${kind}" is required by ${b.rule.ruleId} and forbidden by ${a.rule.ruleId}`);
      if (clashes.length > 0) conflictPairs.push({ a, b, detail: clashes.join("; ") });
    }
  }
  // Exception collisions.
  for (const w of applicable) {
    for (const exception of exceptions) {
      if (!exceptionFiresFor(exception, document, w.rule, atInstant)) continue;
      for (const other of applicable) {
        if (other === w) continue;
        if (exception.scope.kind === "rule" && exception.scope.ruleId === other.rule.ruleId) continue;
        const shared = ["requiredApprovals", "requiredRoles", "requiredEvidenceKinds", "requiredChecks"].filter((req) => {
          if (!requirementExcepted(exception, req) && !exception.exceptedRequirements.some((e) => e.startsWith(`${req}:`))) return false;
          const otherReq = other.rule.requirements[req as keyof PolicyRequirements];
          return Array.isArray(otherReq) ? otherReq.length > 0 : typeof otherReq === "number" ? otherReq > 0 : false;
        });
        if (shared.length > 0) {
          conflictPairs.push({
            a: w,
            b: other,
            detail: `exception ${exception.id} excepts ${shared.join(", ")} for ${w.rule.ruleId} but does not name ${other.rule.ruleId}, which also imposes it`,
          });
        }
      }
    }
  }
  for (const pair of conflictPairs) {
    const pa = pair.a.rule.priority;
    const pb = pair.b.rule.priority;
    if (pa !== null && pb !== null && pa !== pb) {
      const winner = pa > pb ? pair.a : pair.b;
      const loser = pa > pb ? pair.b : pair.a;
      loser.trace.supersededByPriorityOf = winner.rule.ruleId;
      winner.trace.priorityApplied = true;
      superseded.add(loser.rule.ruleId);
      conflicts.push({ ruleIds: [pair.a.rule.ruleId, pair.b.rule.ruleId], detail: pair.detail, resolvedByPriority: winner.rule.ruleId });
    } else {
      conflicts.push({ ruleIds: [pair.a.rule.ruleId, pair.b.rule.ruleId], detail: pair.detail, resolvedByPriority: null });
    }
  }
  const unresolvedConflict = conflicts.some((c) => c.resolvedByPriority === null);

  // Requirement checks for applicable, non-superseded rules.
  for (const w of applicable) {
    if (superseded.has(w.rule.ruleId)) continue;
    anyApplicable = true;
    const rule = w.rule;
    const trace = w.trace;
    const firing = exceptions.filter((e) => exceptionFiresFor(e, document, rule, atInstant));
    const exceptedBy = (requirement: string, item?: string): string | null => {
      for (const e of firing) if (requirementExcepted(e, requirement, item)) return e.id;
      return null;
    };
    const noteExcepted = (id: string): void => {
      if (!trace.exceptionsApplied.includes(id)) trace.exceptionsApplied.push(id);
    };

    // requiredApprovals + requiredRoles, jointly: an approval counts
    // toward the count only if it carries at least one required role
    // (or any role, where the rule names none).
    const req = rule.requirements;
    const countingForRule = counting.filter((c) => req.requiredRoles.length === 0 || req.requiredRoles.some((r) => c.roles.has(r)));
    for (const c of countingForRule) for (const d of c.delegationsApplied) if (!trace.delegationsApplied.includes(d)) trace.delegationsApplied.push(d);

    const approvalsExceptedBy = exceptedBy("requiredApprovals");
    if (approvalsExceptedBy) noteExcepted(approvalsExceptedBy);
    const approvalsSatisfied = approvalsExceptedBy !== null || countingForRule.length >= req.requiredApprovals;
    trace.requirements.push({
      requirement: "requiredApprovals",
      satisfied: approvalsSatisfied,
      exceptedBy: approvalsExceptedBy,
      detail: approvalsExceptedBy ? `excepted by ${approvalsExceptedBy}` : `${countingForRule.length} counting approval(s) of ${req.requiredApprovals} required`,
    });
    if (!approvalsSatisfied) anyFailed = true;

    for (const role of req.requiredRoles) {
      const ex = exceptedBy("requiredRoles", role) ?? exceptedBy("requiredRoles");
      if (ex) noteExcepted(ex);
      const held = counting.some((c) => c.roles.has(role));
      const satisfied = ex !== null || held;
      trace.requirements.push({
        requirement: `requiredRoles:${role}`,
        satisfied,
        exceptedBy: ex,
        detail: ex ? `excepted by ${ex}` : held ? `an approval carries the role ${role}` : `no approval carries the role ${role}`,
      });
      if (!satisfied) anyFailed = true;
    }

    for (const kind of req.requiredEvidenceKinds) {
      const ex = exceptedBy("requiredEvidenceKinds", kind) ?? exceptedBy("requiredEvidenceKinds");
      if (ex) noteExcepted(ex);
      const present = context.evidenceKinds.includes(kind);
      const satisfied = ex !== null || present;
      trace.requirements.push({
        requirement: `requiredEvidenceKinds:${kind}`,
        satisfied,
        exceptedBy: ex,
        detail: ex ? `excepted by ${ex}` : present ? `evidence kind ${kind} is present` : `evidence kind ${kind} is absent`,
      });
      if (!satisfied) anyFailed = true;
    }

    for (const check of req.requiredChecks) {
      const ex = exceptedBy("requiredChecks", check) ?? exceptedBy("requiredChecks");
      if (ex) noteExcepted(ex);
      const value = context.checks[check];
      if (ex !== null) {
        trace.requirements.push({ requirement: `requiredChecks:${check}`, satisfied: true, exceptedBy: ex, detail: `excepted by ${ex}` });
      } else if (value === undefined) {
        anyUnresolved = true;
        trace.requirements.push({ requirement: `requiredChecks:${check}`, satisfied: false, exceptedBy: null, detail: `check ${check} is absent from the context; its result is unresolved` });
      } else {
        trace.requirements.push({ requirement: `requiredChecks:${check}`, satisfied: value, exceptedBy: null, detail: value ? `check ${check} passed` : `check ${check} failed` });
        if (!value) anyFailed = true;
      }
    }

    for (const check of req.forbiddenChecks) {
      const ex = exceptedBy("forbiddenChecks", check) ?? exceptedBy("forbiddenChecks");
      if (ex) noteExcepted(ex);
      const value = context.checks[check];
      if (ex !== null) {
        trace.requirements.push({ requirement: `forbiddenChecks:${check}`, satisfied: true, exceptedBy: ex, detail: `excepted by ${ex}` });
      } else if (value === undefined) {
        anyUnresolved = true;
        trace.requirements.push({ requirement: `forbiddenChecks:${check}`, satisfied: false, exceptedBy: null, detail: `check ${check} is absent from the context; its result is unresolved` });
      } else {
        trace.requirements.push({ requirement: `forbiddenChecks:${check}`, satisfied: !value, exceptedBy: null, detail: value ? `check ${check} is present but forbidden` : `check ${check} is absent, as required` });
        if (value) anyFailed = true;
      }
    }

    for (const kind of req.forbiddenEvidenceKinds) {
      const ex = exceptedBy("forbiddenEvidenceKinds", kind) ?? exceptedBy("forbiddenEvidenceKinds");
      if (ex) noteExcepted(ex);
      const present = context.evidenceKinds.includes(kind);
      const satisfied = ex !== null || !present;
      trace.requirements.push({
        requirement: `forbiddenEvidenceKinds:${kind}`,
        satisfied,
        exceptedBy: ex,
        detail: ex ? `excepted by ${ex}` : present ? `evidence kind ${kind} is present but forbidden` : `evidence kind ${kind} is absent, as required`,
      });
      if (!satisfied) anyFailed = true;
    }
  }

  let outcome: PolicyOutcome;
  if (!sawActionRule) outcome = "NOT_APPLICABLE";
  else if (unresolvedConflict) outcome = "INDETERMINATE";
  else if (!anyApplicable && !anyUnresolved) outcome = "NOT_APPLICABLE";
  else if (anyUnresolved) outcome = "INDETERMINATE";
  else if (anyFailed) outcome = "DENY";
  else outcome = "PERMIT";

  const evaluation: PolicyEvaluation = {
    schema: "aletheia.policy-evaluation/v1",
    policyId: document.policyId,
    documentVersion: document.version,
    documentHash: `sha256:${recordHash(document)}`,
    constitutionVersionId: options.constitutionVersionId ?? null,
    contextHash: `sha256:${recordHash(context)}`,
    atInstant,
    outcome,
    conflicts,
    trace: traces,
    evaluatedContentHash: "",
  };
  evaluation.evaluatedContentHash = `sha256:${recordHash({ ...evaluation, evaluatedContentHash: "" })}`;
  return evaluation;
}

/** Build the INDETERMINATE evaluation for an overlap of effective
 * versions: the engine records the conflict and picks no winner. */
export function overlappingVersionsEvaluation(policyId: string, versions: readonly PolicyDocumentVersion[], context: EvaluationContext, atInstant: string): PolicyEvaluation {
  const evaluation: PolicyEvaluation = {
    schema: "aletheia.policy-evaluation/v1",
    policyId,
    documentVersion: 0,
    documentHash: `sha256:${recordHash(versions.map((v) => v.constitutionVersionId))}`,
    constitutionVersionId: null,
    contextHash: `sha256:${recordHash(context)}`,
    atInstant,
    outcome: "INDETERMINATE",
    conflicts: [
      {
        ruleIds: [],
        detail: `more than one ratified version of policy document ${policyId} is in effect at ${atInstant} (${versions.map((v) => `v${v.document.version} via ${v.constitutionVersionId}`).join(", ")}); overlapping effective versions are a conflict, never a pick`,
        resolvedByPriority: null,
      },
    ],
    trace: [],
    evaluatedContentHash: "",
  };
  evaluation.evaluatedContentHash = `sha256:${recordHash({ ...evaluation, evaluatedContentHash: "" })}`;
  return evaluation;
}

export function policyDocumentHash(document: PolicyDocument): string {
  return `sha256:${recordHash(document)}`;
}

