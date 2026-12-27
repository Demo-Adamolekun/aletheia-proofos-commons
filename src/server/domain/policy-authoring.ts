// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Policy as Code PC1 (backlog item 56) — policy authoring and the
// static conflict checks, in the terms of
// docs/build-specs/policy-as-code-build-spec.md (§§2, 3, 6 and 7).
//
// Authoring is a front end on machinery that already exists: a draft
// is an aletheia.policy-document/v1 document (validated by the
// Constitution Engine's closed validator, never a second one) plus
// the authoring metadata Demo's §01 list names, and a draft has no
// effect. Effect comes only through the RFC-028 lifecycle — the
// store's propose step hands the document to that lifecycle as a
// clause amendment, exactly as the engine consumes it. This module
// is pure: validation, the seven static conflict checks of spec §6,
// and the four canonical examples of spec §3 as fixtures. The checks
// are the platform's one checker per check kind for policy
// documents: FI-2 (item 38) has not landed, so under the spec's
// one-checker rule (§11) the checks are built here, once, and a
// later FI-2 consumes them for configuration records rather than
// building a second circularity/contradiction checker.
//
// The system never resolves a material conflict itself. A check
// produces a finding for the conflict queue; a draft carrying an
// unresolved material conflict cannot be proposed into the
// lifecycle. Two classes are refusals at validation in the spec's
// own table — circular approvals and impossible conditions — and
// those findings cannot be dispositioned as accepted; the draft
// must be amended. Every other class can be accepted only with a
// recorded rationale, as a sealed disposition (the store's part).
//
// Carried on every surface this slice produces, per spec §0:
// policy enforcement by this system is an evaluation against the
// institution's encoded rules; it is not a definitive determination
// of legal compliance.

import { recordHash } from "../crypto/hash.js";
import { badRequest } from "../util.js";
import {
  validatePolicyDocument,
  type AuthorityDelegation,
  type PolicyCondition,
  type PolicyDocument,
  type PolicyException,
  type PolicyRule,
  type PolicyScalar,
} from "./constitution-engine.js";

/** Spec §0, verbatim in substance: the notice the authoring UI
 * displays persistently, and the statement every authoring record
 * carries. */
export const POLICY_AUTHORING_NOTICE =
  "Policy enforcement by this system is an evaluation against the institution's encoded rules; it is not a definitive determination of legal compliance.";

export interface EscalationCondition {
  name: string;
  deadlineSeconds: number;
}

/** The §01 authoring fields that are not themselves rule data:
 * policy name, governing authority, jurisdiction, applicable
 * departments, applicable decisions, review procedures, escalation
 * conditions — plus the approval TTL the §6 deadline arithmetic
 * runs over, and the original policy text §7's versioning list
 * requires be stored with the version. Effective and expiration
 * dates, required evidence, approval requirements, and exceptions
 * are the document's own fields (effectiveFrom / effectiveTo, and
 * each rule's requirements and exceptions). */
export interface PolicyDraftMetadata {
  name: string;
  governingAuthority: string;
  jurisdiction: string;
  departments: string[];
  decisions: string[];
  reviewProcedures: string[];
  escalationConditions: EscalationCondition[];
  approvalTtlSeconds: number | null;
  sourceText: string;
}

export interface PolicyDraft {
  schema: "aletheia.policy-draft/v1";
  id: string;
  tenantId: string;
  document: PolicyDocument;
  metadata: PolicyDraftMetadata;
  status: "draft" | "proposed";
  proposalId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type PolicyConflictClass =
  | "contradictory_requirements"
  | "overlapping_authority"
  | "conflicting_effective_dates"
  | "circular_approvals"
  | "impossible_conditions"
  | "undefined_exceptions"
  | "incompatible_deadlines";

export interface PolicyConflictFinding {
  /** Stable hash of class + rules + detail: the queue entry's
   * identity across re-checks of the same draft. */
  fingerprint: string;
  conflictClass: PolicyConflictClass;
  /** The rules (or delegations / versions) the finding names. */
  ruleIds: string[];
  detail: string;
  /** A material conflict blocks proposing the draft into the
   * lifecycle until it is amended away or, where the class allows,
   * accepted with a recorded rationale. */
  blocking: boolean;
  /** Circular approvals and impossible conditions are refusals at
   * validation (spec §6): they can never be accepted, only amended. */
  acceptable: boolean;
}

/** The recorded context the static checks run over, beyond the draft
 * itself: the other versions of the same policy (ratified versions
 * and sibling drafts), the tenant's recorded exceptions for the
 * policy, and the tenant's recorded delegations. */
export interface PolicyCheckContext {
  otherVersions: PolicyDocument[];
  exceptions: PolicyException[];
  delegations: AuthorityDelegation[];
}

// ------------------------------------------------------------------
// Validation — strict and closed, in the house manner. The document
// itself is validated by the engine's validator; this module adds
// only the authoring layer's own shapes.
// ------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkKeys(obj: Record<string, unknown>, allowed: readonly string[], what: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw badRequest("POLICY_DRAFT_FIELD_UNKNOWN", `${what} carries the unknown field "${key}"; these records are closed and unknown fields are refused.`);
  }
}

function requireString(value: unknown, what: string, max = 500): string {
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    throw badRequest("POLICY_DRAFT_INVALID", `${what} must be a non-empty string of at most ${max} characters.`);
  }
  return value;
}

function stringList(value: unknown, what: string, maxItems = 100): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw badRequest("POLICY_DRAFT_INVALID", `${what} must be an array of at most ${maxItems} strings.`);
  return value.map((v, i) => requireString(v, `${what}[${i}]`, 300));
}

export function validatePolicyDraftMetadata(input: unknown): PolicyDraftMetadata {
  if (!isPlainObject(input)) throw badRequest("POLICY_DRAFT_INVALID", "Draft metadata must be a JSON object.");
  checkKeys(
    input,
    ["name", "governingAuthority", "jurisdiction", "departments", "decisions", "reviewProcedures", "escalationConditions", "approvalTtlSeconds", "sourceText"],
    "draft metadata",
  );
  const escalationRaw = input["escalationConditions"] === undefined ? [] : input["escalationConditions"];
  if (!Array.isArray(escalationRaw) || escalationRaw.length > 100) throw badRequest("POLICY_DRAFT_INVALID", "draft metadata.escalationConditions must be an array of at most 100 entries.");
  const escalationConditions: EscalationCondition[] = escalationRaw.map((entry, i) => {
    if (!isPlainObject(entry)) throw badRequest("POLICY_DRAFT_INVALID", `draft metadata.escalationConditions[${i}] must be an object.`);
    checkKeys(entry, ["name", "deadlineSeconds"], `draft metadata.escalationConditions[${i}]`);
    const deadline = entry["deadlineSeconds"];
    if (typeof deadline !== "number" || !Number.isSafeInteger(deadline) || deadline < 0) {
      throw badRequest("POLICY_DRAFT_INVALID", `draft metadata.escalationConditions[${i}].deadlineSeconds must be a non-negative integer.`);
    }
    return { name: requireString(entry["name"], `draft metadata.escalationConditions[${i}].name`, 300), deadlineSeconds: deadline };
  });
  let approvalTtlSeconds: number | null = null;
  if (input["approvalTtlSeconds"] !== undefined && input["approvalTtlSeconds"] !== null) {
    const ttl = input["approvalTtlSeconds"];
    if (typeof ttl !== "number" || !Number.isSafeInteger(ttl) || ttl < 0) {
      throw badRequest("POLICY_DRAFT_INVALID", "draft metadata.approvalTtlSeconds must be a non-negative integer or null.");
    }
    approvalTtlSeconds = ttl;
  }
  return {
    name: requireString(input["name"], "draft metadata.name", 500),
    governingAuthority: requireString(input["governingAuthority"], "draft metadata.governingAuthority", 500),
    jurisdiction: requireString(input["jurisdiction"], "draft metadata.jurisdiction", 500),
    departments: stringList(input["departments"], "draft metadata.departments"),
    decisions: stringList(input["decisions"], "draft metadata.decisions"),
    reviewProcedures: stringList(input["reviewProcedures"], "draft metadata.reviewProcedures"),
    escalationConditions,
    approvalTtlSeconds,
    sourceText: input["sourceText"] === undefined ? "" : requireString(input["sourceText"], "draft metadata.sourceText", 100000),
  };
}

export function validatePolicyDraft(input: unknown): PolicyDraft {
  if (!isPlainObject(input)) throw badRequest("POLICY_DRAFT_INVALID", "A policy draft must be a JSON object.");
  checkKeys(input, ["schema", "id", "tenantId", "document", "metadata", "status", "proposalId", "createdBy", "createdAt", "updatedAt"], "policy draft");
  if (input["schema"] !== undefined && input["schema"] !== "aletheia.policy-draft/v1") {
    throw badRequest("POLICY_DRAFT_INVALID", 'A policy draft\'s schema must be "aletheia.policy-draft/v1".');
  }
  const status = input["status"] === undefined ? "draft" : input["status"];
  if (status !== "draft" && status !== "proposed") throw badRequest("POLICY_DRAFT_INVALID", 'policy draft.status must be "draft" or "proposed".');
  const proposalId = input["proposalId"] === undefined || input["proposalId"] === null ? null : requireString(input["proposalId"], "policy draft.proposalId", 300);
  return {
    schema: "aletheia.policy-draft/v1",
    id: requireString(input["id"], "policy draft.id", 300),
    tenantId: requireString(input["tenantId"], "policy draft.tenantId", 200),
    document: validatePolicyDocument(input["document"]),
    metadata: validatePolicyDraftMetadata(input["metadata"]),
    status,
    proposalId,
    createdBy: requireString(input["createdBy"], "policy draft.createdBy", 300),
    createdAt: requireString(input["createdAt"], "policy draft.createdAt", 100),
    updatedAt: requireString(input["updatedAt"], "policy draft.updatedAt", 100),
  };
}

// ------------------------------------------------------------------
// The static conflict checks (spec §6). Each check is a pure
// function of the draft and the recorded context; the same draft
// and context always produce the same findings, in the same order.
// ------------------------------------------------------------------

function finding(conflictClass: PolicyConflictClass, ruleIds: string[], detail: string): PolicyConflictFinding {
  const acceptable = conflictClass !== "circular_approvals" && conflictClass !== "impossible_conditions";
  const base = { conflictClass, ruleIds, detail, blocking: true, acceptable };
  return { fingerprint: `sha256:${recordHash(base)}`, ...base };
}

/** Two rules contradict each other when one requires what the other
 * forbids — the same clash the engine detects at evaluation time,
 * caught here at authoring time (and within a single rule). */
export function checkContradictoryRequirements(document: PolicyDocument): PolicyConflictFinding[] {
  const out: PolicyConflictFinding[] = [];
  const rules = document.rules;
  const clash = (a: PolicyRule, b: PolicyRule): string[] => {
    const clashes: string[] = [];
    for (const check of a.requirements.requiredChecks) if (b.requirements.forbiddenChecks.includes(check)) clashes.push(`check "${check}" is required by ${a.ruleId} and forbidden by ${b.ruleId}`);
    for (const kind of a.requirements.requiredEvidenceKinds) if (b.requirements.forbiddenEvidenceKinds.includes(kind)) clashes.push(`evidence kind "${kind}" is required by ${a.ruleId} and forbidden by ${b.ruleId}`);
    return clashes;
  };
  for (let i = 0; i < rules.length; i++) {
    const self = clash(rules[i]!, rules[i]!);
    if (self.length > 0) out.push(finding("contradictory_requirements", [rules[i]!.ruleId], self.join("; ")));
    for (let j = i + 1; j < rules.length; j++) {
      const both = [...clash(rules[i]!, rules[j]!), ...clash(rules[j]!, rules[i]!)];
      if (both.length > 0) out.push(finding("contradictory_requirements", [rules[i]!.ruleId, rules[j]!.ruleId], both.join("; ")));
    }
  }
  return out;
}

/** Are two conditions on the same attribute provably disjoint? Only
 * clear cases count: different equality values, or numeric ranges
 * that cannot meet. Anything else is treated as overlapping — the
 * check errs toward the queue, never toward silence. */
function conditionsProvablyDisjoint(a: PolicyCondition, b: PolicyCondition): boolean {
  const scalar = (c: PolicyCondition): PolicyScalar | null => (typeof c === "object" ? (c.op === "eq" && !Array.isArray(c.value) ? c.value : null) : c);
  const ea = scalar(a);
  const eb = scalar(b);
  if (ea !== null && eb !== null) return ea !== eb;
  const range = (c: PolicyCondition): { lo: number | null; loIn: boolean; hi: number | null; hiIn: boolean } | null => {
    if (typeof c !== "object" || Array.isArray(c.value) || typeof c.value !== "number") return null;
    switch (c.op) {
      case "gt": return { lo: c.value, loIn: false, hi: null, hiIn: false };
      case "gte": return { lo: c.value, loIn: true, hi: null, hiIn: false };
      case "lt": return { lo: null, loIn: false, hi: c.value, hiIn: false };
      case "lte": return { lo: null, loIn: false, hi: c.value, hiIn: true };
      case "eq": return { lo: c.value, loIn: true, hi: c.value, hiIn: true };
      default: return null;
    }
  };
  const ra = range(a);
  const rb = range(b);
  if (ra && rb) {
    if (ra.hi !== null && rb.lo !== null && (ra.hi < rb.lo || (ra.hi === rb.lo && !(ra.hiIn && rb.loIn)))) return true;
    if (rb.hi !== null && ra.lo !== null && (rb.hi < ra.lo || (rb.hi === ra.lo && !(rb.hiIn && ra.loIn)))) return true;
  }
  return false;
}

function rulesOverlap(a: PolicyRule, b: PolicyRule): boolean {
  for (const attribute of Object.keys(a.conditions)) {
    const other = b.conditions[attribute];
    if (other !== undefined && conditionsProvablyDisjoint(a.conditions[attribute]!, other)) return false;
  }
  return true;
}

/** Overlapping authority: two rules govern the same action class
 * over overlapping scopes and name different approver roles, with
 * no declared priority ordering them — or two recorded delegations
 * grant the same action and role to different delegatees over
 * overlapping windows. A declared priority is the document's own
 * resolution (spec §6); differing priorities order the pair. */
export function checkOverlappingAuthority(document: PolicyDocument, delegations: readonly AuthorityDelegation[]): PolicyConflictFinding[] {
  const out: PolicyConflictFinding[] = [];
  const rules = document.rules;
  for (let i = 0; i < rules.length; i++) {
    for (let j = i + 1; j < rules.length; j++) {
      const a = rules[i]!;
      const b = rules[j]!;
      if (a.action !== b.action) continue;
      if (!rulesOverlap(a, b)) continue;
      const rolesA = [...a.requirements.requiredRoles].sort().join(",");
      const rolesB = [...b.requirements.requiredRoles].sort().join(",");
      if (rolesA === rolesB) continue;
      if (a.priority !== null && b.priority !== null && a.priority !== b.priority) continue;
      out.push(
        finding(
          "overlapping_authority",
          [a.ruleId, b.ruleId],
          `rules ${a.ruleId} and ${b.ruleId} both govern action "${a.action}" over overlapping scopes, name different required roles (${rolesA || "none"} vs ${rolesB || "none"}), and declare no differing priority`,
        ),
      );
    }
  }
  for (let i = 0; i < delegations.length; i++) {
    for (let j = i + 1; j < delegations.length; j++) {
      const a = delegations[i]!;
      const b = delegations[j]!;
      if (a.delegateeId === b.delegateeId) continue;
      if (a.effectiveFrom >= b.effectiveTo || b.effectiveFrom >= a.effectiveTo) continue;
      const sharedActions = a.scope.actions.filter((x) => b.scope.actions.includes(x));
      const sharedRoles = a.scope.roles.filter((x) => b.scope.roles.includes(x));
      const actions = sharedActions.length > 0 ? sharedActions : a.scope.actions.length === 0 || b.scope.actions.length === 0 ? ["(unscoped)"] : [];
      if (actions.length === 0 || sharedRoles.length === 0) continue;
      out.push(
        finding(
          "overlapping_authority",
          [a.id, b.id],
          `delegations ${a.id} and ${b.id} both grant role(s) ${sharedRoles.join(", ")} for action(s) ${actions.join(", ")} to different delegatees (${a.delegateeId} and ${b.delegateeId}) over overlapping windows`,
        ),
      );
    }
  }
  return out;
}

function windowsOverlap(a: PolicyDocument, b: PolicyDocument): boolean {
  const aFrom = a.effectiveFrom ?? "";
  const bFrom = b.effectiveFrom ?? "";
  const aTo = a.effectiveTo ?? "￿";
  const bTo = b.effectiveTo ?? "￿";
  return aFrom < bTo && bFrom < aTo;
}

/** Conflicting effective dates: another version of the same policy
 * whose effective window overlaps this draft's, or the same version
 * number carried by different content. The engine's overlap →
 * INDETERMINATE is the runtime backstop; this is the authoring-time
 * warning the queue exists to surface first. */
export function checkConflictingEffectiveDates(document: PolicyDocument, otherVersions: readonly PolicyDocument[]): PolicyConflictFinding[] {
  const out: PolicyConflictFinding[] = [];
  for (const other of otherVersions) {
    if (other.policyId !== document.policyId) continue;
    if (other.version === document.version) {
      if (recordHash(other) !== recordHash(document)) {
        out.push(
          finding(
            "conflicting_effective_dates",
            document.rules.map((r) => r.ruleId),
            `version ${document.version} of policy ${document.policyId} already exists with different content; a version number names one document`,
          ),
        );
      }
      continue;
    }
    if (windowsOverlap(document, other)) {
      out.push(
        finding(
          "conflicting_effective_dates",
          document.rules.map((r) => r.ruleId),
          `the effective window of version ${document.version} of policy ${document.policyId} overlaps version ${other.version} (${other.effectiveFrom ?? "open"} → ${other.effectiveTo ?? "open"}); overlapping effective versions are a conflict, never a pick`,
        ),
      );
    }
  }
  return out;
}

/** Circular approvals: a cycle in the recorded delegation graph —
 * authority that returns to its holder through a chain of
 * delegations, so an approval chain can loop instead of ending at
 * an accountable holder. The named cycle is shown; the check is
 * refused at validation, never accepted away. */
export function checkCircularApprovals(delegations: readonly AuthorityDelegation[]): PolicyConflictFinding[] {
  const out: PolicyConflictFinding[] = [];
  const edges = new Map<string, string[]>();
  for (const d of delegations) {
    const list = edges.get(d.delegatorId) ?? [];
    if (!list.includes(d.delegateeId)) list.push(d.delegateeId);
    edges.set(d.delegatorId, list);
  }
  const reported = new Set<string>();
  const visit = (node: string, path: string[]): void => {
    for (const next of edges.get(node) ?? []) {
      const at = path.indexOf(next);
      if (at >= 0) {
        const cycle = [...path.slice(at), next];
        const key = [...new Set(cycle)].sort().join(",");
        if (!reported.has(key)) {
          reported.add(key);
          out.push(finding("circular_approvals", cycle, `the delegation chain is circular: ${cycle.join(" → ")}; an approval chain that loops has no accountable end`));
        }
        continue;
      }
      if (path.length < 64) visit(next, [...path, next]);
    }
  };
  for (const node of [...edges.keys()].sort()) visit(node, [node]);
  // A viaDelegationId chain that revisits a delegation is the same
  // circle recorded the other way.
  const byId = new Map(delegations.map((d) => [d.id, d]));
  for (const d of delegations) {
    const seen: string[] = [d.id];
    let cursor: AuthorityDelegation | undefined = d;
    while (cursor && cursor.viaDelegationId !== null) {
      const nextId: string = cursor.viaDelegationId;
      if (seen.includes(nextId)) {
        const key = [...new Set(seen)].sort().join(",");
        if (!reported.has(key)) {
          reported.add(key);
          out.push(finding("circular_approvals", [...seen, nextId], `the re-delegation chain is circular: ${[...seen, nextId].join(" → ")}`));
        }
        break;
      }
      seen.push(nextId);
      cursor = byId.get(nextId);
    }
  }
  return out;
}

interface AttributeConstraints {
  eqValues: PolicyScalar[];
  inLists: PolicyScalar[][];
  neqValues: PolicyScalar[];
  lo: number | null;
  loInclusive: boolean;
  hi: number | null;
  hiInclusive: boolean;
}

function accumulateConstraint(c: AttributeConstraints, condition: PolicyCondition): void {
  if (typeof condition !== "object") {
    c.eqValues.push(condition);
    if (typeof condition === "number") {
      if (c.lo === null || condition > c.lo) { c.lo = condition; c.loInclusive = true; }
      if (c.hi === null || condition < c.hi) { c.hi = condition; c.hiInclusive = true; }
    }
    return;
  }
  const value = condition.value;
  switch (condition.op) {
    case "eq":
      if (!Array.isArray(value)) {
        c.eqValues.push(value);
        if (typeof value === "number") {
          if (c.lo === null || value > c.lo) { c.lo = value; c.loInclusive = true; }
          if (c.hi === null || value < c.hi) { c.hi = value; c.hiInclusive = true; }
        }
      }
      break;
    case "neq":
      if (!Array.isArray(value)) c.neqValues.push(value);
      break;
    case "in":
      if (Array.isArray(value)) c.inLists.push(value);
      break;
    case "gt":
      if (typeof value === "number" && (c.lo === null || value > c.lo || (value === c.lo && c.loInclusive))) { c.lo = value; c.loInclusive = false; }
      break;
    case "gte":
      if (typeof value === "number" && (c.lo === null || value > c.lo)) { c.lo = value; c.loInclusive = true; }
      break;
    case "lt":
      if (typeof value === "number" && (c.hi === null || value < c.hi || (value === c.hi && c.hiInclusive))) { c.hi = value; c.hiInclusive = false; }
      break;
    case "lte":
      if (typeof value === "number" && (c.hi === null || value < c.hi)) { c.hi = value; c.hiInclusive = true; }
      break;
  }
}

/** The conjunction solver for one attribute: given every predicate
 * a rule imposes on that attribute, could any context value satisfy
 * them all? Exported so the conjunction logic is testable in its
 * own right: the landed aletheia.policy-document/v1 schema admits
 * one predicate per attribute per rule, so the walker below feeds
 * it each rule's predicates as the schema admits them, and the
 * solver stands ready for compound conditions the moment a schema
 * admits them — it is the one checker for this kind, per spec §11. */
export function attributeConjunctionProblems(attribute: string, predicates: readonly PolicyCondition[]): string[] {
  const c: AttributeConstraints = { eqValues: [], inLists: [], neqValues: [], lo: null, loInclusive: true, hi: null, hiInclusive: true };
  for (const predicate of predicates) accumulateConstraint(c, predicate);
  const problems: string[] = [];
  const distinctEq = [...new Set(c.eqValues.map((v) => JSON.stringify(v)))];
  if (distinctEq.length > 1) problems.push(`attribute "${attribute}" must equal both ${distinctEq.join(" and ")}`);
  for (const value of c.eqValues) {
    if (c.neqValues.includes(value)) problems.push(`attribute "${attribute}" must equal ${JSON.stringify(value)} and also not equal it`);
    for (const list of c.inLists) if (!list.includes(value)) problems.push(`attribute "${attribute}" must equal ${JSON.stringify(value)}, which is outside the admitted list ${JSON.stringify(list)}`);
    if (typeof value === "number") {
      if (c.lo !== null && (value < c.lo || (value === c.lo && !c.loInclusive))) problems.push(`attribute "${attribute}" must equal ${value} and also be ${c.loInclusive ? "at least" : "greater than"} ${c.lo}`);
      if (c.hi !== null && (value > c.hi || (value === c.hi && !c.hiInclusive))) problems.push(`attribute "${attribute}" must equal ${value} and also be ${c.hiInclusive ? "at most" : "less than"} ${c.hi}`);
    }
  }
  if (c.lo !== null && c.hi !== null && (c.lo > c.hi || (c.lo === c.hi && !(c.loInclusive && c.hiInclusive)))) {
    problems.push(`attribute "${attribute}" must be ${c.loInclusive ? "at least" : "greater than"} ${c.lo} and ${c.hiInclusive ? "at most" : "less than"} ${c.hi}, which no value satisfies`);
  }
  return problems;
}

/** Impossible conditions: one rule's conditions on a single
 * attribute that no context value can satisfy together — an
 * equality against two different values, a numeric range that
 * closes on itself, an equality outside the range or the admitted
 * list. Refused at validation, with the unsatisfiable pair named. */
export function checkImpossibleConditions(document: PolicyDocument): PolicyConflictFinding[] {
  const out: PolicyConflictFinding[] = [];
  for (const rule of document.rules) {
    for (const [attribute, condition] of Object.entries(rule.conditions)) {
      const problems = attributeConjunctionProblems(attribute, [condition]);
      if (problems.length > 0) {
        out.push(finding("impossible_conditions", [rule.ruleId], `rule ${rule.ruleId} carries conditions that cannot be satisfied together: ${problems.join("; ")}`));
      }
    }
  }
  return out;
}

/** Undefined exceptions: an exception the draft's rules name but no
 * recorded exception carries, a recorded exception scoped to a rule
 * the document does not contain, or an exception excepting a named
 * item (a role, an evidence kind, a check) the rule does not
 * impose. The engine treats such exceptions as absent; the queue
 * flags them at authoring so the absence is a decision, not a
 * surprise. */
export function checkUndefinedExceptions(document: PolicyDocument, exceptions: readonly PolicyException[]): PolicyConflictFinding[] {
  const out: PolicyConflictFinding[] = [];
  const recorded = new Map(exceptions.filter((e) => e.policyId === document.policyId).map((e) => [e.id, e]));
  const ruleById = new Map(document.rules.map((r) => [r.ruleId, r]));
  for (const rule of document.rules) {
    for (const exceptionId of rule.exceptions) {
      if (!recorded.has(exceptionId)) {
        out.push(
          finding("undefined_exceptions", [rule.ruleId], `rule ${rule.ruleId} names exception ${exceptionId}, but no recorded exception with that id exists for policy ${document.policyId}; an unrecorded exception is treated as absent`),
        );
      }
    }
  }
  for (const exception of recorded.values()) {
    const targets: PolicyRule[] = exception.scope.kind === "rule" ? [ruleById.get(exception.scope.ruleId)].filter((r): r is PolicyRule => r !== undefined) : document.rules;
    if (exception.scope.kind === "rule" && targets.length === 0) {
      out.push(
        finding("undefined_exceptions", [exception.id], `exception ${exception.id} is scoped to rule ${exception.scope.ruleId}, which policy ${document.policyId} v${document.version} does not contain; it is treated as absent`),
      );
      continue;
    }
    for (const entry of exception.exceptedRequirements) {
      const [requirement, item] = entry.split(/:(.*)/s).filter((s) => s !== "") as [string, string?];
      if (item === undefined) continue;
      const imposed = targets.some((rule) => {
        const req = rule.requirements;
        switch (requirement) {
          case "requiredRoles": return req.requiredRoles.includes(item);
          case "requiredEvidenceKinds": return req.requiredEvidenceKinds.includes(item);
          case "requiredChecks": return req.requiredChecks.includes(item);
          case "forbiddenChecks": return req.forbiddenChecks.includes(item);
          case "forbiddenEvidenceKinds": return req.forbiddenEvidenceKinds.includes(item);
          default: return true;
        }
      });
      if (!imposed) {
        out.push(
          finding("undefined_exceptions", [exception.id, ...targets.map((r) => r.ruleId)], `exception ${exception.id} excepts ${entry}, which no rule it is scoped to imposes; that part of the exception excepts nothing`),
        );
      }
    }
  }
  return out;
}

/** Incompatible deadlines: the draft's approval window runs past an
 * escalation deadline — approvals may still be open when the
 * escalation condition fires, so the two clocks cannot both be
 * honoured as written. */
export function checkIncompatibleDeadlines(metadata: PolicyDraftMetadata): PolicyConflictFinding[] {
  const out: PolicyConflictFinding[] = [];
  if (metadata.approvalTtlSeconds === null) return out;
  for (const condition of metadata.escalationConditions) {
    if (condition.deadlineSeconds < metadata.approvalTtlSeconds) {
      out.push(
        finding(
          "incompatible_deadlines",
          [],
          `approvals may remain open for ${metadata.approvalTtlSeconds}s, but escalation condition "${condition.name}" fires at ${condition.deadlineSeconds}s; the approval window runs past the escalation deadline`,
        ),
      );
    }
  }
  return out;
}

/** Run every static check over a draft. Deterministic: the same
 * draft and recorded context produce the same findings. */
export function checkPolicyDraft(draft: PolicyDraft, context: PolicyCheckContext): PolicyConflictFinding[] {
  const document = draft.document;
  return [
    ...checkContradictoryRequirements(document),
    ...checkOverlappingAuthority(document, context.delegations),
    ...checkConflictingEffectiveDates(document, context.otherVersions),
    ...checkCircularApprovals(context.delegations),
    ...checkImpossibleConditions(document),
    ...checkUndefinedExceptions(document, context.exceptions),
    ...checkIncompatibleDeadlines(draft.metadata),
  ];
}

// ------------------------------------------------------------------
// The four canonical examples (spec §3), as fixtures. Examples 1–2
// are rule data; example 3 is a hard floor the authoring surface
// lists among the floors no policy document can weaken; example 4
// is a lifecycle property of the engine's delegation records. The
// authoring UI presents all four; the tests exercise all four.
// ------------------------------------------------------------------

export type CanonicalPolicyExample =
  | { id: string; kind: "rule"; statement: string; document: PolicyDocument }
  | { id: string; kind: "hard_floor" | "lifecycle_property"; statement: string };

export const CANONICAL_POLICY_EXAMPLES: readonly CanonicalPolicyExample[] = Object.freeze([
  {
    id: "procurement-dual-approval",
    kind: "rule",
    statement: "A procurement decision exceeding a configured monetary threshold requires approval from two independently authorized organizational roles.",
    document: {
      schema: "aletheia.policy-document/v1",
      policyId: "PROCUREMENT",
      version: 1,
      effectiveFrom: null,
      effectiveTo: null,
      allowRedelegation: false,
      rules: [
        {
          ruleId: "procurement-over-threshold",
          action: "procurement",
          conditions: { amount: { op: "gt", value: 10000 } },
          requirements: {
            requiredApprovals: 2,
            requiredRoles: ["ProcurementOfficer", "FinanceDirector"],
            requiredEvidenceKinds: [],
            requiredChecks: [],
            forbiddenChecks: [],
            forbiddenEvidenceKinds: [],
          },
          exceptions: [],
          provenance: [],
          priority: null,
        },
      ],
    },
  },
  {
    id: "disciplinary-evidence-and-review",
    kind: "rule",
    statement: "A disciplinary resolution cannot proceed until required evidence and applicable review opportunities have been documented.",
    document: {
      schema: "aletheia.policy-document/v1",
      policyId: "DISCIPLINE",
      version: 1,
      effectiveFrom: null,
      effectiveTo: null,
      allowRedelegation: false,
      rules: [
        {
          ruleId: "disciplinary-evidence-review",
          action: "disciplinaryResolution",
          conditions: {},
          requirements: {
            requiredApprovals: 1,
            requiredRoles: ["ReviewOfficer"],
            requiredEvidenceKinds: ["hearingRecord", "noticeOfCharges"],
            requiredChecks: ["reviewOpportunityDocumented"],
            forbiddenChecks: [],
            forbiddenEvidenceKinds: [],
          },
          exceptions: [],
          provenance: [],
          priority: null,
        },
      ],
    },
  },
  {
    id: "ai-recommendation-no-authority",
    kind: "hard_floor",
    statement: "An AI generated recommendation cannot independently authorize a consequential institutional action.",
  },
  {
    id: "expired-delegation-no-authority",
    kind: "lifecycle_property",
    statement: "An expired delegation cannot authorize a new decision.",
  },
]);
