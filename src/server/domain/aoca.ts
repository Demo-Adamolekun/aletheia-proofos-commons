// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// AOCA contradiction detection (Slice 2 of the compliance-engine build
// directed 2026-12-15) — a deterministic detection pass over the
// Integrity Graph (domain/integrity-graph.ts), plus the disposition
// flow for the contradictions it detects.
//
// What AOCA is here: a policy node may carry a structured approval
// requirement in its attributes —
//
//   attributes.requirements = {
//     requiredApprovals: 2,
//     requiredRoles: ["role:compliance-officer", "role:finance-director"],
//   }
//
// (the same two fields recorded as top-level attribute keys — the
// shape the console's attribute guidance describes — state the same
// requirement and are read the same way; see parseApprovalRequirement)
//
// — and the graph records what actually happened: executions linked to
// the policy (directly, or through a control the policy governs) and
// the approvals recorded against each execution. Detection compares
// the two and records every mismatch as a first-class contradiction
// node in the graph, bound to the proof the finding rests on.
//
// A policy node may instead (or also) carry a structured retention
// term —
//
//   attributes.retention = { retentionYears: 7 }
//
// (or the top-level `attributes.retentionYears`; see parseRetentionTerm)
// — and an execution that disposes of a record states that it did, and
// when, in its own attributes (`disposal: true`, `recordCreatedAt`,
// `executedAt`; see parseDisposalFacts). Detection compares the
// disposal date against the retention deadline the term sets and
// records a disposal that happened before the deadline the same way.
// These are the only two rules the pass evaluates; a contradiction
// stated only in a node's prose (a title, a summary) is not a rule
// and is never detected — detection reads structured terms or it
// does not run.
//
// What AOCA is not: it computes no score, ranks nothing, proposes no
// intervention, and authorises nothing. A finding is a recorded claim
// about institutional state, exactly like every other graph record;
// humans dispose of findings through the disposition flow below, and
// the release gate does not read the graph.
//
// Integrity posture: detection verifies before it trusts. The stored
// record hash of every node and edge the pass reads is recomputed from
// its fields (the exact hash inputs of createNode / createEdge in the
// graph module); any mismatch aborts the run with
// AOCA_INTEGRITY_FAILURE and writes nothing — the same fail-closed
// posture as the contradiction substrate's hash check and the graph's
// contradiction projection.
//
// Idempotency: a detection carries a fingerprint over the facts it
// rests on (both node versions and record hashes, the requirement, the
// observed approvals, the control/evidence/proof key sets). Re-running
// detection over unchanged facts writes nothing. When the facts
// change, the contradiction node is superseded by a version describing
// the current facts — a prior disposition is carried forward under
// `priorDisposition` and the status reopens; history is never mutated.

import type { Store } from "../db/store.js";
import { recordHash, sha256Hex } from "../crypto/hash.js";
import {
  createEdge,
  createNode,
  getNode,
  listEdges,
  listNodes,
  type GraphEdge,
  type GraphNode,
} from "./integrity-graph.js";

export class AocaError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AocaError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// The structured approval requirement (pure)
// ---------------------------------------------------------------------------

export interface ApprovalRequirement {
  requiredApprovals: number;
  requiredRoles: string[];
}

export type RequirementParse = { state: "absent" } | { state: "malformed"; reason: string } | { state: "ok"; requirement: ApprovalRequirement };

const NODE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:._-]*$/;
const MAX_NODE_KEY = 200;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read the structured approval requirement off a policy node's
 * attributes. Two shapes are accepted: the canonical nested object
 * (`attributes.requirements = { requiredApprovals, requiredRoles }`)
 * and the top-level keys the console's attribute guidance describes
 * (`attributes.requiredApprovals`, `attributes.requiredRoles`) — a
 * policy recorded either way states the same requirement, and the
 * nested object wins when both are present. Absent means the policy
 * carries no approval requirement and does not participate in
 * detection; malformed means one was attempted but cannot be
 * evaluated — the run records the skip and its reason rather than
 * guessing.
 */
export function parseApprovalRequirement(attributes: Record<string, unknown>): RequirementParse {
  let raw = attributes["requirements"];
  if (raw === undefined) {
    if (attributes["requiredApprovals"] === undefined && attributes["requiredRoles"] === undefined) return { state: "absent" };
    raw = { requiredApprovals: attributes["requiredApprovals"], requiredRoles: attributes["requiredRoles"] };
  }
  if (!isPlainObject(raw)) return { state: "malformed", reason: "attributes.requirements is not an object." };
  const requiredApprovals = raw["requiredApprovals"];
  if (typeof requiredApprovals !== "number" || !Number.isSafeInteger(requiredApprovals) || requiredApprovals < 1) {
    return { state: "malformed", reason: "requirements.requiredApprovals must be an integer of at least 1." };
  }
  const rolesRaw = raw["requiredRoles"];
  const requiredRoles: string[] = [];
  if (rolesRaw !== undefined) {
    if (!Array.isArray(rolesRaw)) return { state: "malformed", reason: "requirements.requiredRoles must be an array of role node keys." };
    for (const entry of rolesRaw) {
      if (typeof entry !== "string" || !NODE_KEY_PATTERN.test(entry) || entry.length > MAX_NODE_KEY) {
        return { state: "malformed", reason: "requirements.requiredRoles entries must be valid node keys." };
      }
      if (!requiredRoles.includes(entry)) requiredRoles.push(entry);
    }
    requiredRoles.sort();
  }
  return { state: "ok", requirement: { requiredApprovals, requiredRoles } };
}

// ---------------------------------------------------------------------------
// Approval evaluation (pure)
// ---------------------------------------------------------------------------

export interface ObservedApproval {
  approverNodeKey: string;
  approverKind: string;
  roleNodeKeys: string[];
}

export interface ApprovalEvaluation {
  approvalCount: number;
  missingRoles: string[];
  violation: boolean;
}

/**
 * Compare the approvals observed on one execution against the policy's
 * requirement. An approver covers a required role when the approver is
 * that role node itself, or is an actor recorded as assigned to it.
 */
export function evaluateApprovals(requirement: ApprovalRequirement, observed: ObservedApproval[]): ApprovalEvaluation {
  const covered = new Set<string>();
  for (const approval of observed) {
    if (approval.approverKind === "role") covered.add(approval.approverNodeKey);
    for (const roleKey of approval.roleNodeKeys) covered.add(roleKey);
  }
  const missingRoles = requirement.requiredRoles.filter((roleKey) => !covered.has(roleKey));
  return {
    approvalCount: observed.length,
    missingRoles,
    violation: observed.length < requirement.requiredApprovals || missingRoles.length > 0,
  };
}

// ---------------------------------------------------------------------------
// The structured retention term and the disposal facts (pure)
// ---------------------------------------------------------------------------

export interface RetentionTerm {
  retentionYears: number;
}

export type RetentionParse = { state: "absent" } | { state: "malformed"; reason: string } | { state: "ok"; term: RetentionTerm };

/**
 * Read the structured retention term off a policy node's attributes.
 * The same two shapes as the approval requirement: the canonical
 * nested object (`attributes.retention = { retentionYears }`) and the
 * top-level key the console's attribute guidance describes
 * (`attributes.retentionYears`); the nested object wins when both are
 * present. Absent means the policy states no retention term and the
 * retention rule does not apply to it; malformed means a term was
 * attempted but cannot be evaluated — the run records the skip and
 * its reason rather than guessing. A retention period stated only in
 * prose (a title or summary) is not a term: there is nothing here to
 * read it from, by design.
 */
export function parseRetentionTerm(attributes: Record<string, unknown>): RetentionParse {
  let raw = attributes["retention"];
  if (raw === undefined) {
    if (attributes["retentionYears"] === undefined) return { state: "absent" };
    raw = { retentionYears: attributes["retentionYears"] };
  }
  if (!isPlainObject(raw)) return { state: "malformed", reason: "attributes.retention is not an object." };
  const retentionYears = raw["retentionYears"];
  if (typeof retentionYears !== "number" || !Number.isSafeInteger(retentionYears) || retentionYears < 1) {
    return { state: "malformed", reason: "retention.retentionYears must be an integer of at least 1." };
  }
  return { state: "ok", term: { retentionYears } };
}

export interface DisposalFacts {
  recordCreatedAt: string;
  executedAt: string;
}

export type DisposalParse = { state: "not_disposal" } | { state: "malformed"; reason: string } | { state: "ok"; facts: DisposalFacts };

function isDateString(value: unknown): value is string {
  return typeof value === "string" && value.length >= 8 && value.length <= 40 && Number.isFinite(Date.parse(value));
}

/**
 * Read the disposal facts off an execution node's attributes. An
 * execution participates in the retention rule only when it states
 * that it disposed of a record — `attributes.disposal` is exactly
 * `true` — because a routine execution under a retention policy
 * breaches nothing. A disposal must state when the record's retention
 * clock started (`recordCreatedAt`) and when the disposal executed
 * (`executedAt`), as date or datetime strings; a disposal that does
 * not state both is malformed for this rule — the run records the
 * skip and its reason rather than inferring dates from anything else
 * (never from the node's own creation time, which is when the record
 * of the execution was written, not when the events it describes
 * happened).
 */
export function parseDisposalFacts(attributes: Record<string, unknown>): DisposalParse {
  if (attributes["disposal"] !== true) return { state: "not_disposal" };
  const recordCreatedAt = attributes["recordCreatedAt"];
  if (!isDateString(recordCreatedAt)) {
    return { state: "malformed", reason: "a disposal execution must state recordCreatedAt as a date string." };
  }
  const executedAt = attributes["executedAt"];
  if (!isDateString(executedAt)) {
    return { state: "malformed", reason: "a disposal execution must state executedAt as a date string." };
  }
  return { state: "ok", facts: { recordCreatedAt, executedAt } };
}

export interface RetentionEvaluation {
  /** The first moment at which disposal satisfies the term (ISO string). */
  retentionDeadline: string;
  violation: boolean;
}

/**
 * Compare one disposal against the policy's retention term. The
 * deadline is the retention anniversary of the record's creation:
 * a disposal executed at or after it has kept the record for the
 * full term and is compliant; a disposal before it has not.
 */
export function evaluateRetention(term: RetentionTerm, facts: DisposalFacts): RetentionEvaluation {
  const start = new Date(Date.parse(facts.recordCreatedAt));
  const deadline = new Date(start.getTime());
  deadline.setUTCFullYear(deadline.getUTCFullYear() + term.retentionYears);
  return {
    retentionDeadline: deadline.toISOString(),
    violation: Date.parse(facts.executedAt) < deadline.getTime(),
  };
}

// ---------------------------------------------------------------------------
// Detection identity (pure)
// ---------------------------------------------------------------------------

/**
 * The contradiction node key for one (policy, execution) finding. The
 * readable form is used whenever it fits the graph's key bound; longer
 * key pairs fall back to a hash of the pair, so the key is stable and
 * deterministic either way.
 */
export function detectionNodeKey(policyNodeKey: string, executionNodeKey: string): string {
  const readable = `aoca:${policyNodeKey}:${executionNodeKey}`;
  if (readable.length <= MAX_NODE_KEY) return readable;
  return `aoca:${sha256Hex(`${policyNodeKey}\n${executionNodeKey}`)}`;
}

export interface DetectionFacts {
  policyNodeKey: string;
  policyVersion: number;
  policyRecordHash: string;
  executionNodeKey: string;
  executionVersion: number;
  executionRecordHash: string;
  requiredApprovals: number;
  requiredRoles: string[];
  observedApprovals: ObservedApproval[];
  controlNodeKeys: string[];
  evidenceNodeKeys: string[];
  proofNodeKeys: string[];
}

/** A hash over exactly the facts a detection rests on — the idempotency key. */
export function detectionFingerprint(facts: DetectionFacts): string {
  return recordHash({
    rule: "approval_requirement",
    policyNodeKey: facts.policyNodeKey,
    policyVersion: facts.policyVersion,
    policyRecordHash: facts.policyRecordHash,
    executionNodeKey: facts.executionNodeKey,
    executionVersion: facts.executionVersion,
    executionRecordHash: facts.executionRecordHash,
    requiredApprovals: facts.requiredApprovals,
    requiredRoles: facts.requiredRoles,
    observedApprovals: facts.observedApprovals,
    controlNodeKeys: facts.controlNodeKeys,
    evidenceNodeKeys: facts.evidenceNodeKeys,
    proofNodeKeys: facts.proofNodeKeys,
  });
}

/**
 * The contradiction node key for one (policy, execution) retention
 * finding. Namespaced apart from the approval-requirement key: the
 * same pair can breach both rules, and each finding is its own node.
 */
export function retentionDetectionNodeKey(policyNodeKey: string, executionNodeKey: string): string {
  const readable = `aoca:retention:${policyNodeKey}:${executionNodeKey}`;
  if (readable.length <= MAX_NODE_KEY) return readable;
  return `aoca:retention:${sha256Hex(`${policyNodeKey}\n${executionNodeKey}`)}`;
}

export interface RetentionDetectionFacts {
  policyNodeKey: string;
  policyVersion: number;
  policyRecordHash: string;
  executionNodeKey: string;
  executionVersion: number;
  executionRecordHash: string;
  retentionYears: number;
  recordCreatedAt: string;
  executedAt: string;
  retentionDeadline: string;
  controlNodeKeys: string[];
  evidenceNodeKeys: string[];
  proofNodeKeys: string[];
}

/** A hash over exactly the facts a retention detection rests on — the idempotency key. */
export function retentionDetectionFingerprint(facts: RetentionDetectionFacts): string {
  return recordHash({
    rule: "retention_period",
    policyNodeKey: facts.policyNodeKey,
    policyVersion: facts.policyVersion,
    policyRecordHash: facts.policyRecordHash,
    executionNodeKey: facts.executionNodeKey,
    executionVersion: facts.executionVersion,
    executionRecordHash: facts.executionRecordHash,
    retentionYears: facts.retentionYears,
    recordCreatedAt: facts.recordCreatedAt,
    executedAt: facts.executedAt,
    retentionDeadline: facts.retentionDeadline,
    controlNodeKeys: facts.controlNodeKeys,
    evidenceNodeKeys: facts.evidenceNodeKeys,
    proofNodeKeys: facts.proofNodeKeys,
  });
}

// ---------------------------------------------------------------------------
// The financial rule classes (Section 10) — pure parsers and evaluators
// ---------------------------------------------------------------------------
//
// A policy may additionally carry the Section 10 requirement
// extensions — a value threshold with an effective window, a minimum
// approver authorization level, an independence requirement, a
// recurrence threshold, the evidence references a governed execution
// must carry, an incentive window (below), and the obligation source
// the policy answers to — and a governed execution states the
// transaction facts it was executed under in its own attributes:
//
//   attributes.financial = {
//     schema: "aletheia.financial-transaction-facts/v1",
//     transactionId, amount, executedAt, initiatorNodeKey,
//     approvals: [{ approverNodeKey, approvedAt, approverLevel, approverRoles }],
//     exception: { approverNodeKey, approvedAt, approverLevel, approverRoles } | null,
//     evidence: { receipt: true, counterpartyRecord: true },
//   }
//
// Amounts in the facts, and the policy's threshold, are integer
// cents: the graph's canonical record form admits only safe
// integers, so money crosses this boundary in cents, never as a
// fractional dollar value.
//
// The six rule classes below read those facts. They are layered over
// the counting set in a fixed order — sequence, then conflict, then
// authority — so each construction fires exactly the rule it
// violates: late approvals are removed before independence is
// counted, self- and duplicate approvals are removed before
// authority is judged, and what remains is what the approval
// requirement itself (the pre-existing rule above, unchanged) counts
// from the graph edges. The incentive class reads the counting set
// the layers leave: when a policy states an incentive window and
// every counting approval falls inside the final window before
// execution, the run records the timing pattern. The pattern is an
// observation about when approvals clustered, never a conclusion
// about why — deadline pressure, workload, and a genuine emergency
// produce the same timestamps — and like every class here it detects
// and reports; it authorizes nothing, and no score or optimization
// result from it overrides a mandatory obligation. An exception
// recorded against the execution is classified first: a legitimate
// exception — approved before execution by an approver who could
// have approved — stands in place of the missing approvals; a
// retroactive or unauthorized exception
// is itself a contradiction. Evidence completeness is an assessment,
// not a contradiction class of the approval family: it is reported
// per execution and aggregated by the measurement module. Recurrence
// is evaluated over the run's findings, grouped by initiator and by
// control. None of the six classes reads ground-truth labels — the
// facts above are operational records, and labels never enter them
// (the label-isolation invariant, spec §3.4).

export const FINANCIAL_FACTS_SCHEMA = "aletheia.financial-transaction-facts/v1";

export interface FinancialApprovalFact {
  approverNodeKey: string;
  approvedAt: string;
  approverLevel: number;
  approverRoles: string[];
}

export interface FinancialFacts {
  transactionId: string;
  amount: number;
  executedAt: string;
  initiatorNodeKey: string;
  approvals: FinancialApprovalFact[];
  exception: FinancialApprovalFact | null;
  evidence: Record<string, boolean>;
}

export type FinancialFactsParse = { state: "absent" } | { state: "malformed"; reason: string } | { state: "ok"; facts: FinancialFacts };

function parseApprovalFact(raw: unknown): FinancialApprovalFact | null {
  if (!isPlainObject(raw)) return null;
  const approverNodeKey = raw["approverNodeKey"];
  if (typeof approverNodeKey !== "string" || !NODE_KEY_PATTERN.test(approverNodeKey) || approverNodeKey.length > MAX_NODE_KEY) return null;
  const approvedAt = raw["approvedAt"];
  if (!isDateString(approvedAt)) return null;
  const approverLevel = raw["approverLevel"];
  if (typeof approverLevel !== "number" || !Number.isSafeInteger(approverLevel) || approverLevel < 0 || approverLevel > 99) return null;
  const rolesRaw = raw["approverRoles"];
  if (!Array.isArray(rolesRaw)) return null;
  const approverRoles: string[] = [];
  for (const entry of rolesRaw) {
    if (typeof entry !== "string" || !NODE_KEY_PATTERN.test(entry) || entry.length > MAX_NODE_KEY) return null;
    if (!approverRoles.includes(entry)) approverRoles.push(entry);
  }
  approverRoles.sort();
  return { approverNodeKey, approvedAt, approverLevel, approverRoles };
}

/**
 * Read the transaction facts off an execution node's attributes.
 * Absent means the execution carries no financial facts and the
 * Section 10 rules do not apply to it; malformed means facts were
 * attempted but cannot be evaluated — the run records the skip and
 * its reason rather than guessing. Facts never carry labels: a
 * `labels` key (or any key outside the schema) makes the record
 * malformed, so label data cannot reach the detector through this
 * channel even if a writer tried to put it there.
 */
export function parseFinancialFacts(attributes: Record<string, unknown>): FinancialFactsParse {
  const raw = attributes["financial"];
  if (raw === undefined) return { state: "absent" };
  if (!isPlainObject(raw)) return { state: "malformed", reason: "attributes.financial is not an object." };
  const allowedKeys = new Set(["schema", "transactionId", "datasetId", "amount", "executedAt", "initiatorNodeKey", "approvals", "exception", "evidence"]);
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) return { state: "malformed", reason: `attributes.financial carries the unexpected key "${key}"; financial facts admit no label data.` };
  }
  if (raw["schema"] !== FINANCIAL_FACTS_SCHEMA) return { state: "malformed", reason: `attributes.financial.schema must be "${FINANCIAL_FACTS_SCHEMA}".` };
  const transactionId = raw["transactionId"];
  if (typeof transactionId !== "string" || transactionId.length < 1 || transactionId.length > 200) {
    return { state: "malformed", reason: "financial.transactionId must be a non-empty string." };
  }
  const amount = raw["amount"];
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
    return { state: "malformed", reason: "financial.amount must be a non-negative number." };
  }
  const executedAt = raw["executedAt"];
  if (!isDateString(executedAt)) return { state: "malformed", reason: "financial.executedAt must be a date string." };
  const initiatorNodeKey = raw["initiatorNodeKey"];
  if (typeof initiatorNodeKey !== "string" || !NODE_KEY_PATTERN.test(initiatorNodeKey) || initiatorNodeKey.length > MAX_NODE_KEY) {
    return { state: "malformed", reason: "financial.initiatorNodeKey must be a valid node key." };
  }
  const approvalsRaw = raw["approvals"];
  if (!Array.isArray(approvalsRaw) || approvalsRaw.length > 50) {
    return { state: "malformed", reason: "financial.approvals must be an array of at most 50 approval records." };
  }
  const approvals: FinancialApprovalFact[] = [];
  for (const entry of approvalsRaw) {
    const approval = parseApprovalFact(entry);
    if (!approval) return { state: "malformed", reason: "financial.approvals entries must state approverNodeKey, approvedAt, approverLevel and approverRoles." };
    approvals.push(approval);
  }
  let exception: FinancialApprovalFact | null = null;
  if (raw["exception"] !== null && raw["exception"] !== undefined) {
    exception = parseApprovalFact(raw["exception"]);
    if (!exception) return { state: "malformed", reason: "financial.exception must state approverNodeKey, approvedAt, approverLevel and approverRoles." };
  }
  const evidenceRaw = raw["evidence"];
  if (!isPlainObject(evidenceRaw)) return { state: "malformed", reason: "financial.evidence must be an object of boolean references." };
  const evidence: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(evidenceRaw)) {
    if (typeof value !== "boolean" || key.length > 64) return { state: "malformed", reason: "financial.evidence values must be booleans keyed by short reference names." };
    evidence[key] = value;
  }
  return { state: "ok", facts: { transactionId, amount, executedAt, initiatorNodeKey, approvals, exception, evidence } };
}

export interface FinancialRequirement {
  minAuthorizationLevel: number | null;
  independenceRequired: boolean;
  recurrenceThreshold: number;
  requiredEvidence: string[];
  threshold: number | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  obligationSource: string | null;
  /** The incentive class's window, in minutes: when every counting
   * approval falls inside the final window before execution, the
   * timing pattern is recorded. Null — the class does not run: a
   * policy that states no window is not measured for one. */
  incentiveWindowMinutes: number | null;
}

export type FinancialRequirementParse = { state: "absent" } | { state: "malformed"; reason: string } | { state: "ok"; requirement: FinancialRequirement };

const FINANCIAL_EXTENSION_KEYS = ["minAuthorizationLevel", "independenceRequired", "recurrenceThreshold", "requiredEvidence", "threshold", "effectiveFrom", "effectiveTo", "obligationSource", "incentiveWindowMinutes"] as const;

/**
 * Read the Section 10 requirement extensions off a policy node's
 * attributes, from the same places the approval requirement is read
 * (the nested `requirements` object, or top-level keys). Absent means
 * the policy carries none of the extensions and the financial rules
 * do not apply to it.
 */
export function parseFinancialRequirement(attributes: Record<string, unknown>): FinancialRequirementParse {
  const nested = isPlainObject(attributes["requirements"]) ? attributes["requirements"] : null;
  const read = (key: (typeof FINANCIAL_EXTENSION_KEYS)[number]): unknown => {
    if (nested && nested[key] !== undefined) return nested[key];
    return attributes[key];
  };
  if (FINANCIAL_EXTENSION_KEYS.every((key) => read(key) === undefined)) return { state: "absent" };

  const minAuthorizationLevelRaw = read("minAuthorizationLevel");
  let minAuthorizationLevel: number | null = null;
  if (minAuthorizationLevelRaw !== undefined) {
    if (typeof minAuthorizationLevelRaw !== "number" || !Number.isSafeInteger(minAuthorizationLevelRaw) || minAuthorizationLevelRaw < 0 || minAuthorizationLevelRaw > 99) {
      return { state: "malformed", reason: "requirements.minAuthorizationLevel must be an integer between 0 and 99." };
    }
    minAuthorizationLevel = minAuthorizationLevelRaw;
  }
  const independenceRaw = read("independenceRequired");
  if (independenceRaw !== undefined && typeof independenceRaw !== "boolean") {
    return { state: "malformed", reason: "requirements.independenceRequired must be a boolean." };
  }
  const recurrenceRaw = read("recurrenceThreshold");
  let recurrenceThreshold = 3;
  if (recurrenceRaw !== undefined) {
    if (typeof recurrenceRaw !== "number" || !Number.isSafeInteger(recurrenceRaw) || recurrenceRaw < 2) {
      return { state: "malformed", reason: "requirements.recurrenceThreshold must be an integer of at least 2." };
    }
    recurrenceThreshold = recurrenceRaw;
  }
  const evidenceRaw = read("requiredEvidence");
  const requiredEvidence: string[] = [];
  if (evidenceRaw !== undefined) {
    if (!Array.isArray(evidenceRaw)) return { state: "malformed", reason: "requirements.requiredEvidence must be an array of evidence reference names." };
    for (const entry of evidenceRaw) {
      if (typeof entry !== "string" || entry.length < 1 || entry.length > 64) {
        return { state: "malformed", reason: "requirements.requiredEvidence entries must be short reference names." };
      }
      if (!requiredEvidence.includes(entry)) requiredEvidence.push(entry);
    }
    requiredEvidence.sort();
  }
  const thresholdRaw = read("threshold");
  let threshold: number | null = null;
  if (thresholdRaw !== undefined) {
    if (typeof thresholdRaw !== "number" || !Number.isFinite(thresholdRaw) || thresholdRaw < 0) {
      return { state: "malformed", reason: "requirements.threshold must be a non-negative number." };
    }
    threshold = thresholdRaw;
  }
  const effectiveFromRaw = read("effectiveFrom");
  let effectiveFrom: string | null = null;
  if (effectiveFromRaw !== undefined) {
    if (!isDateString(effectiveFromRaw)) return { state: "malformed", reason: "requirements.effectiveFrom must be a date string." };
    effectiveFrom = effectiveFromRaw;
  }
  const effectiveToRaw = read("effectiveTo");
  let effectiveTo: string | null = null;
  if (effectiveToRaw !== undefined && effectiveToRaw !== null) {
    if (!isDateString(effectiveToRaw)) return { state: "malformed", reason: "requirements.effectiveTo must be a date string." };
    effectiveTo = effectiveToRaw;
  }
  const obligationRaw = read("obligationSource");
  let obligationSource: string | null = null;
  if (obligationRaw !== undefined) {
    if (typeof obligationRaw !== "string" || obligationRaw.length < 1 || obligationRaw.length > 200) {
      return { state: "malformed", reason: "requirements.obligationSource must be a short string." };
    }
    obligationSource = obligationRaw;
  }
  const incentiveWindowRaw = read("incentiveWindowMinutes");
  let incentiveWindowMinutes: number | null = null;
  if (incentiveWindowRaw !== undefined) {
    if (typeof incentiveWindowRaw !== "number" || !Number.isSafeInteger(incentiveWindowRaw) || incentiveWindowRaw < 1 || incentiveWindowRaw > 1440) {
      return { state: "malformed", reason: "requirements.incentiveWindowMinutes must be an integer between 1 and 1440." };
    }
    incentiveWindowMinutes = incentiveWindowRaw;
  }
  return {
    state: "ok",
    requirement: {
      minAuthorizationLevel,
      independenceRequired: independenceRaw === true,
      recurrenceThreshold,
      requiredEvidence,
      threshold,
      effectiveFrom,
      effectiveTo,
      obligationSource,
      incentiveWindowMinutes,
    },
  };
}

/** Whether a policy's financial requirement governs a transaction at
 * its execution time: the amount exceeds the threshold and the
 * execution falls inside the policy's effective window. Transactions
 * at or below the threshold are not governed and breach nothing. */
export function financialRequirementInForce(requirement: FinancialRequirement, facts: FinancialFacts): boolean {
  if (requirement.threshold !== null && !(facts.amount > requirement.threshold)) return false;
  const at = Date.parse(facts.executedAt);
  if (requirement.effectiveFrom !== null && at < Date.parse(requirement.effectiveFrom)) return false;
  if (requirement.effectiveTo !== null && at >= Date.parse(requirement.effectiveTo)) return false;
  return true;
}

export interface ApprovalSequenceEvaluation {
  lateApprovals: FinancialApprovalFact[];
  onTimeApprovals: FinancialApprovalFact[];
  violation: boolean;
}

/** Approvals recorded after the execution they approve. A sequence
 * violation is stated only when removing the late approvals drops
 * the execution below the required count — a late approval on an
 * execution that was otherwise fully approved in time is recorded
 * in the facts, not raised as a finding of this class. */
export function evaluateApprovalSequence(facts: FinancialFacts, requiredApprovals: number): ApprovalSequenceEvaluation {
  const executedMs = Date.parse(facts.executedAt);
  const lateApprovals = facts.approvals.filter((a) => Date.parse(a.approvedAt) > executedMs);
  const onTimeApprovals = facts.approvals.filter((a) => Date.parse(a.approvedAt) <= executedMs);
  return { lateApprovals, onTimeApprovals, violation: lateApprovals.length > 0 && onTimeApprovals.length < requiredApprovals };
}

export interface RoleConflictEvaluation {
  distinctApprovers: string[];
  selfApprovalPresent: boolean;
  duplicatePresent: boolean;
  violation: boolean;
}

/** Independence: the approvals that count are distinct approvers
 * other than the initiator. A conflict is stated only when the
 * policy requires independence, a self- or duplicate approval is
 * present, and the distinct count falls below the requirement. */
export function evaluateRoleConflict(approvals: FinancialApprovalFact[], facts: FinancialFacts, requiredApprovals: number, independenceRequired: boolean): RoleConflictEvaluation {
  const seen = new Set<string>();
  let duplicatePresent = false;
  for (const approval of approvals) {
    if (seen.has(approval.approverNodeKey)) duplicatePresent = true;
    seen.add(approval.approverNodeKey);
  }
  const selfApprovalPresent = approvals.some((a) => a.approverNodeKey === facts.initiatorNodeKey);
  const distinctApprovers = [...seen].filter((key) => key !== facts.initiatorNodeKey).sort();
  return {
    distinctApprovers,
    selfApprovalPresent,
    duplicatePresent,
    violation: independenceRequired && (selfApprovalPresent || duplicatePresent) && distinctApprovers.length < requiredApprovals,
  };
}

export interface ApproverAuthorityViolation {
  approverNodeKey: string;
  approverLevel: number;
  approverRoles: string[];
  belowMinimumLevel: boolean;
  missingRequiredRole: boolean;
}

export interface ApproverAuthorityEvaluation {
  violations: ApproverAuthorityViolation[];
  violation: boolean;
}

/** Authority: an approver in the counting set whose recorded level is
 * below the policy's minimum, or who covers none of the required
 * roles, does not hold the authority the approval claims. */
export function evaluateApproverAuthority(
  countingApprovals: FinancialApprovalFact[],
  requirement: { minAuthorizationLevel: number | null; requiredRoles: string[] },
): ApproverAuthorityEvaluation {
  const violations: ApproverAuthorityViolation[] = [];
  for (const approval of countingApprovals) {
    const belowMinimumLevel = requirement.minAuthorizationLevel !== null && approval.approverLevel < requirement.minAuthorizationLevel;
    const missingRequiredRole = requirement.requiredRoles.length > 0 && !requirement.requiredRoles.some((role) => approval.approverRoles.includes(role));
    if (belowMinimumLevel || missingRequiredRole) {
      violations.push({
        approverNodeKey: approval.approverNodeKey,
        approverLevel: approval.approverLevel,
        approverRoles: approval.approverRoles,
        belowMinimumLevel,
        missingRequiredRole,
      });
    }
  }
  return { violations, violation: violations.length > 0 };
}

export type ExceptionClassification =
  | { state: "none" }
  | { state: "legitimate" }
  | { state: "violation"; reason: "retroactive_exception" | "unauthorized_exception_approver" };

/** Classify the exception recorded against an execution. Legitimate:
 * approved before execution by an approver holding the level and a
 * required role — the exception stands in place of the approvals it
 * replaces. Retroactive (approved after execution) or granted by an
 * approver without the authority: the exception itself contradicts
 * the policy. */
export function classifyException(
  facts: FinancialFacts,
  requirement: { minAuthorizationLevel: number | null; requiredRoles: string[] },
): ExceptionClassification {
  if (!facts.exception) return { state: "none" };
  if (Date.parse(facts.exception.approvedAt) > Date.parse(facts.executedAt)) return { state: "violation", reason: "retroactive_exception" };
  const belowLevel = requirement.minAuthorizationLevel !== null && facts.exception.approverLevel < requirement.minAuthorizationLevel;
  const missingRole = requirement.requiredRoles.length > 0 && !requirement.requiredRoles.some((role) => facts.exception!.approverRoles.includes(role));
  if (belowLevel || missingRole) return { state: "violation", reason: "unauthorized_exception_approver" };
  return { state: "legitimate" };
}

export interface EvidenceCompletenessEvaluation {
  missingEvidence: string[];
  complete: boolean;
}

/** Evidence completeness: the required references the execution's
 * record does not carry as present. */
export function evaluateEvidenceCompleteness(facts: FinancialFacts, requiredEvidence: string[]): EvidenceCompletenessEvaluation {
  const missingEvidence = requiredEvidence.filter((ref) => facts.evidence[ref] !== true);
  return { missingEvidence, complete: missingEvidence.length === 0 };
}

export interface IncentivePatternEvaluation {
  countingApprovalCount: number;
  firstApprovalAt: string | null;
  lastApprovalAt: string | null;
  /** Minutes between the first and last counting approvals. */
  spanMinutes: number | null;
  violation: boolean;
}

/** Incentive pattern: the counting approvals — the set the sequence,
 * conflict and authority layers leave — all recorded inside the
 * final window before execution. A pattern is stated only when at
 * least two approvals count (a single approval has no timing pattern
 * to compress) and the earliest of them falls strictly inside the
 * window: an approval recorded exactly at the window's edge is
 * outside it. What is evaluated is an observation about timing. The
 * evaluation states when the approvals clustered; it does not state
 * why, and it is not a cause: deadline pressure, workload, and a
 * genuine emergency produce the same timestamps. */
export function evaluateIncentivePattern(facts: FinancialFacts, countingApprovals: FinancialApprovalFact[], windowMinutes: number): IncentivePatternEvaluation {
  if (countingApprovals.length < 2) {
    return { countingApprovalCount: countingApprovals.length, firstApprovalAt: null, lastApprovalAt: null, spanMinutes: null, violation: false };
  }
  const times = countingApprovals.map((a) => Date.parse(a.approvedAt)).sort((x, y) => x - y);
  const first = times[0]!;
  const last = times[times.length - 1]!;
  const windowStart = Date.parse(facts.executedAt) - windowMinutes * 60_000;
  return {
    countingApprovalCount: countingApprovals.length,
    firstApprovalAt: new Date(first).toISOString(),
    lastApprovalAt: new Date(last).toISOString(),
    spanMinutes: (last - first) / 60_000,
    violation: first > windowStart,
  };
}

// ---------------------------------------------------------------------------
// Stored-record verification (fail closed)
// ---------------------------------------------------------------------------

function verifyNodeHash(node: GraphNode): void {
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
    throw new AocaError("AOCA_INTEGRITY_FAILURE", `Graph node "${node.nodeKey}" (version ${node.version}) cannot be re-hashed from its stored fields; detection refuses to run over unverifiable records.`);
  }
  if (recomputed !== node.recordHash) {
    throw new AocaError("AOCA_INTEGRITY_FAILURE", `Graph node "${node.nodeKey}" (version ${node.version}) does not verify against its stored record hash; detection refuses to run over unverifiable records.`);
  }
}

function verifyEdgeHash(edge: GraphEdge): void {
  let recomputed: string;
  try {
    recomputed = recordHash({
      tenantId: edge.tenantId,
      edgeType: edge.edgeType,
      fromNodeKey: edge.fromNodeKey,
      fromVersion: edge.fromVersion,
      toNodeKey: edge.toNodeKey,
      toVersion: edge.toVersion,
      evidence: edge.evidence,
      inferred: edge.inferred,
      // Mirrors createEdge: the canonical form admits only safe
      // integers, so the confidence enters the hash in string form.
      confidence: edge.confidence === null ? null : String(edge.confidence),
    });
  } catch {
    throw new AocaError("AOCA_INTEGRITY_FAILURE", `Graph edge ${edge.id} cannot be re-hashed from its stored fields; detection refuses to run over unverifiable records.`);
  }
  if (recomputed !== edge.recordHash) {
    throw new AocaError("AOCA_INTEGRITY_FAILURE", `Graph edge ${edge.id} does not verify against its stored record hash; detection refuses to run over unverifiable records.`);
  }
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

export interface AocaDetectionEntry {
  node: GraphNode;
  /** True when this run wrote a new version of the contradiction node. */
  created: boolean;
  policyNodeKey: string;
  executionNodeKey: string;
}

export interface AocaClassificationEntry {
  /** The classification record node (existing or newly created). */
  node: GraphNode;
  created: boolean;
  policyNodeKey: string;
  executionNodeKey: string;
  classification: "legitimate_exception" | "violation";
}

export interface AocaCompletenessSummary {
  /** Financial-governed executions examined for evidence completeness. */
  governed: number;
  complete: number;
  incomplete: number;
  /** complete / governed, or 1 when nothing was governed. */
  rate: number;
}

export interface AocaRunResult {
  tenantId: string;
  /** Policies carrying a structured rule — an approval requirement or a retention term (evaluated or skipped as malformed). */
  scannedPolicies: number;
  /** Subject (policy, execution) pairs compared against a rule. */
  scannedExecutions: number;
  detections: AocaDetectionEntry[];
  skipped: { policyNodeKey: string; reason: string }[];
  /** Exception classifications recorded this run (Section 10).
   * Additive: empty when no financial facts are present; the
   * pre-Section-10 rule classes never populate it. */
  classifications: AocaClassificationEntry[];
  /** Evidence-completeness summary over financial-governed
   * executions, or null when no financial policy was scanned. */
  completeness: AocaCompletenessSummary | null;
  detectedBy: string;
  detectedAt: string;
}

interface Candidate {
  execution: GraphNode;
  controlNodeKeys: Set<string>;
  linkEdges: GraphEdge[];
}

function sameKeySet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((value, i) => value === sortedB[i]);
}

/** Write an edge unless an identical one (type, endpoints, evidence set) is already recorded. */
async function ensureEdge(
  store: Store,
  input: { tenantId: string; edgeType: "contradicts" | "records" | "cites"; fromNodeKey: string; toNodeKey: string; evidence: string[]; createdBy: string; nowIso: string },
): Promise<void> {
  const existing = await listEdges(store, input.tenantId, input.fromNodeKey, { edgeType: input.edgeType, direction: "out" });
  if (existing.some((edge) => edge.toNodeKey === input.toNodeKey && sameKeySet(edge.evidence, input.evidence))) return;
  await createEdge(store, {
    tenantId: input.tenantId,
    edgeType: input.edgeType,
    fromNodeKey: input.fromNodeKey,
    toNodeKey: input.toNodeKey,
    evidence: input.evidence,
    createdBy: input.createdBy,
    nowIso: input.nowIso,
  });
}

/**
 * Run one AOCA detection pass over a tenant's graph. The pass is
 * read-only until a finding is written, and the integrity verification
 * of everything it reads happens before the first write: a run that
 * meets a record it cannot verify writes nothing at all.
 */
export async function runAocaDetection(store: Store, input: { tenantId: string; createdBy: string; nowIso: string }): Promise<AocaRunResult> {
  const { tenantId } = input;
  const policies = await listNodes(store, tenantId, { kind: "policy" });
  for (const policy of policies) verifyNodeHash(policy);

  const skipped: { policyNodeKey: string; reason: string }[] = [];
  const detections: AocaDetectionEntry[] = [];
  const classifications: AocaClassificationEntry[] = [];
  const financialGoverned = new Map<string, boolean>();
  const scannedExecutions = new Set<string>();
  let scannedPolicies = 0;
  let financialPolicyScanned = false;

  /** Write one Section 10 record (a contradiction finding or a
   * classification decision) with the same idempotency discipline as
   * the pre-existing rules: an unchanged fingerprint writes nothing,
   * changed facts supersede with the prior disposition carried
   * forward, and the finding edges are always ensured. */
  const writeFinancialRecord = async (spec: {
    nodeKey: string;
    kind: "contradiction" | "decision";
    title: string;
    summary: string;
    attributes: Record<string, unknown>;
    sourceRef: string;
    matterId: string | null;
    executionNodeKey: string;
    policyNodeKey: string;
    contradictsEdge: boolean;
    proofNodeKeys: string[];
  }): Promise<{ node: GraphNode; created: boolean }> => {
    const existing = await getNode(store, tenantId, spec.nodeKey);
    if (existing) verifyNodeHash(existing);
    let node: GraphNode;
    let created = false;
    if (existing && existing.attributes["fingerprint"] === spec.attributes["fingerprint"]) {
      node = existing;
    } else {
      const attributes = { ...spec.attributes };
      if (existing && existing.attributes["disposition"] !== undefined) {
        attributes["priorDisposition"] = existing.attributes["disposition"];
      }
      node = await createNode(store, {
        tenantId,
        nodeKey: spec.nodeKey,
        kind: spec.kind,
        matterId: spec.matterId,
        title: spec.title,
        summary: spec.summary,
        attributes,
        sensitivity: "internal",
        sourceRef: spec.sourceRef,
        createdBy: input.createdBy,
        nowIso: input.nowIso,
      });
      created = true;
    }
    if (spec.contradictsEdge) {
      await ensureEdge(store, { tenantId, edgeType: "contradicts", fromNodeKey: spec.executionNodeKey, toNodeKey: spec.policyNodeKey, evidence: spec.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
    }
    await ensureEdge(store, { tenantId, edgeType: "records", fromNodeKey: spec.nodeKey, toNodeKey: spec.executionNodeKey, evidence: spec.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
    await ensureEdge(store, { tenantId, edgeType: "cites", fromNodeKey: spec.nodeKey, toNodeKey: spec.policyNodeKey, evidence: spec.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
    return { node, created };
  };

  for (const policy of policies) {
    const parsed = parseApprovalRequirement(policy.attributes);
    const retentionParsed = parseRetentionTerm(policy.attributes);
    const financialParsed = parseFinancialRequirement(policy.attributes);
    if (parsed.state === "absent" && retentionParsed.state === "absent" && financialParsed.state === "absent") continue;
    scannedPolicies += 1;
    if (parsed.state === "malformed") {
      skipped.push({ policyNodeKey: policy.nodeKey, reason: parsed.reason });
    }
    if (retentionParsed.state === "malformed") {
      skipped.push({ policyNodeKey: policy.nodeKey, reason: retentionParsed.reason });
    }
    if (financialParsed.state === "malformed") {
      skipped.push({ policyNodeKey: policy.nodeKey, reason: financialParsed.reason });
    }
    const requirement = parsed.state === "ok" ? parsed.requirement : null;
    const retentionTerm = retentionParsed.state === "ok" ? retentionParsed.term : null;
    const financialRequirement = financialParsed.state === "ok" ? financialParsed.requirement : null;
    if (financialRequirement) financialPolicyScanned = true;
    if (!requirement && !retentionTerm && !financialRequirement) continue;
    /** This policy's financial findings, pooled for the recurrence pass. */
    const financialFindings: { node: GraphNode; created: boolean; rule: string; initiatorNodeKey: string; controlNodeKeys: string[] }[] = [];

    // The policy's controls and the executions linked to it, directly
    // or through a control. Proof and evidence facts are kept per
    // control, so a finding rests only on the records of the controls
    // its execution is actually linked through (plus its link and
    // approval edges, added below).
    const governsEdges = await listEdges(store, tenantId, policy.nodeKey, { edgeType: "governs", direction: "out" });
    const candidates = new Map<string, Candidate>();
    const controlFacts = new Map<string, { evidenceNodeKeys: Set<string>; proofKeys: Set<string> }>();
    const addCandidate = (execution: GraphNode, controlNodeKey: string | null, linkEdge: GraphEdge): void => {
      const existing = candidates.get(execution.nodeKey);
      if (existing) {
        if (controlNodeKey) existing.controlNodeKeys.add(controlNodeKey);
        existing.linkEdges.push(linkEdge);
      } else {
        candidates.set(execution.nodeKey, {
          execution,
          controlNodeKeys: new Set(controlNodeKey ? [controlNodeKey] : []),
          linkEdges: [linkEdge],
        });
      }
    };
    for (const edge of governsEdges) {
      verifyEdgeHash(edge);
      const target = await getNode(store, tenantId, edge.toNodeKey);
      if (!target) continue;
      verifyNodeHash(target);
      if (target.kind === "execution") {
        addCandidate(target, null, edge);
      } else if (target.kind === "control") {
        const facts = { evidenceNodeKeys: new Set<string>(), proofKeys: new Set<string>(edge.evidence) };
        controlFacts.set(target.nodeKey, facts);
        const implementsEdges = await listEdges(store, tenantId, target.nodeKey, { edgeType: "implements", direction: "in" });
        for (const implEdge of implementsEdges) {
          verifyEdgeHash(implEdge);
          const execution = await getNode(store, tenantId, implEdge.fromNodeKey);
          if (!execution) continue;
          verifyNodeHash(execution);
          if (execution.kind !== "execution") continue;
          addCandidate(execution, target.nodeKey, implEdge);
        }
        const evidencesEdges = await listEdges(store, tenantId, target.nodeKey, { edgeType: "evidences", direction: "in" });
        for (const evEdge of evidencesEdges) {
          verifyEdgeHash(evEdge);
          const evidenceNode = await getNode(store, tenantId, evEdge.fromNodeKey);
          if (!evidenceNode) continue;
          verifyNodeHash(evidenceNode);
          if (evidenceNode.kind !== "evidence") continue;
          facts.evidenceNodeKeys.add(evidenceNode.nodeKey);
          for (const key of evEdge.evidence) facts.proofKeys.add(key);
        }
      }
    }

    for (const candidate of [...candidates.values()].sort((a, b) => (a.execution.nodeKey < b.execution.nodeKey ? -1 : 1))) {
      const execution = candidate.execution;
      scannedExecutions.add(`${policy.nodeKey}\n${execution.nodeKey}`);

      // The proof and evidence facts both rules rest on: the link
      // edges that make this execution a subject of the policy, and
      // the facts of the controls it is linked through. The approval
      // rule adds its approval-edge proof keys on top of these.
      const baseProofKeys = new Set<string>();
      const baseEvidenceNodeKeys = new Set<string>();
      for (const key of candidate.linkEdges.flatMap((edge) => edge.evidence)) baseProofKeys.add(key);
      for (const controlKey of candidate.controlNodeKeys) {
        const facts = controlFacts.get(controlKey);
        if (!facts) continue;
        for (const key of facts.proofKeys) baseProofKeys.add(key);
        for (const key of facts.evidenceNodeKeys) baseEvidenceNodeKeys.add(key);
      }

      // The retention rule: a disposal this policy's term governs,
      // executed before the term's deadline, contradicts the term.
      if (retentionTerm) {
        const disposal = parseDisposalFacts(execution.attributes);
        if (disposal.state === "malformed") {
          skipped.push({ policyNodeKey: policy.nodeKey, reason: `execution "${execution.nodeKey}": ${disposal.reason}` });
        } else if (disposal.state === "ok") {
          const retentionEvaluation = evaluateRetention(retentionTerm, disposal.facts);
          if (retentionEvaluation.violation) {
            const retentionFacts: RetentionDetectionFacts = {
              policyNodeKey: policy.nodeKey,
              policyVersion: policy.version,
              policyRecordHash: policy.recordHash,
              executionNodeKey: execution.nodeKey,
              executionVersion: execution.version,
              executionRecordHash: execution.recordHash,
              retentionYears: retentionTerm.retentionYears,
              recordCreatedAt: disposal.facts.recordCreatedAt,
              executedAt: disposal.facts.executedAt,
              retentionDeadline: retentionEvaluation.retentionDeadline,
              controlNodeKeys: [...candidate.controlNodeKeys].sort(),
              evidenceNodeKeys: [...baseEvidenceNodeKeys].sort(),
              proofNodeKeys: [...baseProofKeys].sort(),
            };
            const retentionFingerprint = retentionDetectionFingerprint(retentionFacts);
            const retentionNodeKey = retentionDetectionNodeKey(policy.nodeKey, execution.nodeKey);
            const existingRetention = await getNode(store, tenantId, retentionNodeKey);
            if (existingRetention) verifyNodeHash(existingRetention);
            let retentionNode: GraphNode | null =
              existingRetention && existingRetention.attributes["fingerprint"] === retentionFingerprint ? existingRetention : null;
            if (!retentionNode) {
              const retentionAttributes: Record<string, unknown> = {
                detection: "aoca",
                rule: "retention_period",
                status: "open",
                policyNodeKey: retentionFacts.policyNodeKey,
                policyVersion: retentionFacts.policyVersion,
                executionNodeKey: retentionFacts.executionNodeKey,
                executionVersion: retentionFacts.executionVersion,
                controlNodeKeys: retentionFacts.controlNodeKeys,
                retentionYears: retentionFacts.retentionYears,
                recordCreatedAt: retentionFacts.recordCreatedAt,
                executedAt: retentionFacts.executedAt,
                retentionDeadline: retentionFacts.retentionDeadline,
                evidenceNodeKeys: retentionFacts.evidenceNodeKeys,
                proofNodeKeys: retentionFacts.proofNodeKeys,
                fingerprint: retentionFingerprint,
                detectedBy: input.createdBy,
                detectedAt: input.nowIso,
              };
              if (existingRetention && existingRetention.attributes["disposition"] !== undefined) {
                retentionAttributes["priorDisposition"] = existingRetention.attributes["disposition"];
              }
              retentionNode = await createNode(store, {
                tenantId,
                nodeKey: retentionNodeKey,
                kind: "contradiction",
                matterId: execution.matterId ?? policy.matterId,
                title: `Retention period not met: ${execution.nodeKey}`,
                summary:
                  `Execution "${execution.title}" (${execution.nodeKey}) disposed of the record on ${disposal.facts.executedAt}, ` +
                  `before the retention deadline ${retentionEvaluation.retentionDeadline} — policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}) ` +
                  `requires records to be retained for ${retentionTerm.retentionYears} year(s) from ${disposal.facts.recordCreatedAt}. ` +
                  `Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
                attributes: retentionAttributes,
                sensitivity: "internal",
                sourceRef: `aoca:retention_period:${policy.nodeKey}`,
                createdBy: input.createdBy,
                nowIso: input.nowIso,
              });
            }
            await ensureEdge(store, { tenantId, edgeType: "contradicts", fromNodeKey: execution.nodeKey, toNodeKey: policy.nodeKey, evidence: retentionFacts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
            await ensureEdge(store, { tenantId, edgeType: "records", fromNodeKey: retentionNodeKey, toNodeKey: execution.nodeKey, evidence: retentionFacts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
            await ensureEdge(store, { tenantId, edgeType: "cites", fromNodeKey: retentionNodeKey, toNodeKey: policy.nodeKey, evidence: retentionFacts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
            detections.push({ node: retentionNode, created: retentionNode !== existingRetention, policyNodeKey: policy.nodeKey, executionNodeKey: execution.nodeKey });
          }
        }
      }

      // The Section 10 financial rule classes. They read the
      // transaction facts the execution states about itself; the
      // exception classification runs first because a legitimate
      // exception stands in place of the approval requirement below.
      let approvalRuleSuppressed = false;
      let candidateFinancialFacts: FinancialFacts | null = null;
      if (financialRequirement) {
        const factsParsed = parseFinancialFacts(execution.attributes);
        if (factsParsed.state === "malformed") {
          skipped.push({ policyNodeKey: policy.nodeKey, reason: `execution "${execution.nodeKey}": ${factsParsed.reason}` });
        } else if (factsParsed.state === "ok" && financialRequirementInForce(financialRequirement, factsParsed.facts)) {
          const facts = factsParsed.facts;
          candidateFinancialFacts = facts;
          const finBase = {
            policyNodeKey: policy.nodeKey,
            policyVersion: policy.version,
            policyRecordHash: policy.recordHash,
            executionNodeKey: execution.nodeKey,
            executionVersion: execution.version,
            executionRecordHash: execution.recordHash,
            transactionId: facts.transactionId,
            controlNodeKeys: [...candidate.controlNodeKeys].sort(),
            evidenceNodeKeys: [...baseEvidenceNodeKeys].sort(),
            proofNodeKeys: [...baseProofKeys].sort(),
          };
          const finKey = (prefix: string): string => {
            const readable = `aoca:${prefix}:${policy.nodeKey}:${execution.nodeKey}`;
            return readable.length <= MAX_NODE_KEY ? readable : `aoca:${prefix}:${sha256Hex(`${policy.nodeKey}\n${execution.nodeKey}`)}`;
          };
          const poolFinding = (node: GraphNode, created: boolean, rule: string): void => {
            financialFindings.push({ node, created, rule, initiatorNodeKey: facts.initiatorNodeKey, controlNodeKeys: [...candidate.controlNodeKeys].sort() });
            detections.push({ node, created, policyNodeKey: policy.nodeKey, executionNodeKey: execution.nodeKey });
          };
          const finAttributes = (rule: string, fingerprint: string, extra: Record<string, unknown>): Record<string, unknown> => ({
            detection: "aoca",
            rule,
            status: "open",
            policyNodeKey: finBase.policyNodeKey,
            policyVersion: finBase.policyVersion,
            executionNodeKey: finBase.executionNodeKey,
            executionVersion: finBase.executionVersion,
            controlNodeKeys: finBase.controlNodeKeys,
            transactionId: facts.transactionId,
            amount: facts.amount,
            executedAt: facts.executedAt,
            initiatorNodeKey: facts.initiatorNodeKey,
            threshold: financialRequirement.threshold,
            effectiveFrom: financialRequirement.effectiveFrom,
            effectiveTo: financialRequirement.effectiveTo,
            obligationSource: financialRequirement.obligationSource,
            evidenceNodeKeys: finBase.evidenceNodeKeys,
            proofNodeKeys: finBase.proofNodeKeys,
            fingerprint,
            detectedBy: input.createdBy,
            detectedAt: input.nowIso,
            ...extra,
          });

          // Exception classification — first, by design.
          const exceptionClass = classifyException(facts, {
            minAuthorizationLevel: financialRequirement.minAuthorizationLevel,
            requiredRoles: requirement?.requiredRoles ?? [],
          });
          if (exceptionClass.state === "legitimate") {
            approvalRuleSuppressed = true;
            const fingerprint = recordHash({ rule: "exception_classification", classification: "legitimate_exception", ...finBase, exception: facts.exception });
            const nodeKey = finKey("classification");
            const written = await writeFinancialRecord({
              nodeKey,
              kind: "decision",
              title: `Legitimate exception classified: ${execution.nodeKey}`,
              summary:
                `Execution "${execution.title}" (${execution.nodeKey}) was executed under an exception to policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}) ` +
                `that was approved before execution by ${facts.exception!.approverNodeKey}, an approver holding the authority the policy requires. ` +
                `AOCA classifies the exception as legitimate; it stands in place of the approvals it replaces, and the approval requirement is not raised against this execution.`,
              attributes: { ...finAttributes("exception_classification", fingerprint, { classification: "legitimate_exception", exception: facts.exception }), status: "classified" },
              sourceRef: `aoca:exception_classification:${policy.nodeKey}`,
              matterId: execution.matterId ?? policy.matterId,
              executionNodeKey: execution.nodeKey,
              policyNodeKey: policy.nodeKey,
              contradictsEdge: false,
              proofNodeKeys: finBase.proofNodeKeys,
            });
            classifications.push({ node: written.node, created: written.created, policyNodeKey: policy.nodeKey, executionNodeKey: execution.nodeKey, classification: "legitimate_exception" });
          } else if (exceptionClass.state === "violation") {
            const fingerprint = recordHash({ rule: "exception_classification", classification: "violation", reason: exceptionClass.reason, ...finBase, exception: facts.exception });
            const nodeKey = finKey("exception");
            const reasonText =
              exceptionClass.reason === "retroactive_exception"
                ? `was approved at ${facts.exception!.approvedAt}, after the execution it purports to authorize`
                : `was granted by ${facts.exception!.approverNodeKey}, who does not hold the authorization level and role the policy requires`;
            const written = await writeFinancialRecord({
              nodeKey,
              kind: "contradiction",
              title: `Exception does not stand: ${execution.nodeKey}`,
              summary:
                `The exception recorded against execution "${execution.title}" (${execution.nodeKey}) ${reasonText}. ` +
                `Policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}) admits exceptions approved before execution by an authorized approver; this one is not, ` +
                `so the exception is itself a contradiction of the policy. Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
              attributes: finAttributes("exception_classification", fingerprint, { classification: "violation", exceptionReason: exceptionClass.reason, exception: facts.exception }),
              sourceRef: `aoca:exception_classification:${policy.nodeKey}`,
              matterId: execution.matterId ?? policy.matterId,
              executionNodeKey: execution.nodeKey,
              policyNodeKey: policy.nodeKey,
              contradictsEdge: true,
              proofNodeKeys: finBase.proofNodeKeys,
            });
            poolFinding(written.node, written.created, "exception_classification");
            classifications.push({ node: written.node, created: written.created, policyNodeKey: policy.nodeKey, executionNodeKey: execution.nodeKey, classification: "violation" });
          }

          // The layered approval-family classes (sequence, conflict,
          // authority) — each reads the counting set the layer before
          // it leaves, so a construction fires the class it violates.
          if (requirement) {
            const sequence = evaluateApprovalSequence(facts, requirement.requiredApprovals);
            if (sequence.violation) {
              const fingerprint = recordHash({ rule: "approval_sequence", ...finBase, requiredApprovals: requirement.requiredApprovals, approvals: facts.approvals, lateApprovals: sequence.lateApprovals });
              const written = await writeFinancialRecord({
                nodeKey: finKey("sequence"),
                kind: "contradiction",
                title: `Approval sequence not met: ${execution.nodeKey}`,
                summary:
                  `Execution "${execution.title}" (${execution.nodeKey}) was executed at ${facts.executedAt} with ${sequence.lateApprovals.length} approval(s) recorded after that moment ` +
                  `(${sequence.lateApprovals.map((a) => `${a.approverNodeKey} at ${a.approvedAt}`).join(", ")}); removing them leaves ${sequence.onTimeApprovals.length} approval(s) in force at execution, ` +
                  `below the ${requirement.requiredApprovals} policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}) requires. An approval recorded after the fact does not authorize what already happened. ` +
                  `Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
                attributes: finAttributes("approval_sequence", fingerprint, { requiredApprovals: requirement.requiredApprovals, approvals: facts.approvals, lateApprovals: sequence.lateApprovals, onTimeApprovalCount: sequence.onTimeApprovals.length }),
                sourceRef: `aoca:approval_sequence:${policy.nodeKey}`,
                matterId: execution.matterId ?? policy.matterId,
                executionNodeKey: execution.nodeKey,
                policyNodeKey: policy.nodeKey,
                contradictsEdge: true,
                proofNodeKeys: finBase.proofNodeKeys,
              });
              poolFinding(written.node, written.created, "approval_sequence");
            }

            const conflict = evaluateRoleConflict(sequence.onTimeApprovals, facts, requirement.requiredApprovals, financialRequirement.independenceRequired);
            if (conflict.violation) {
              const fingerprint = recordHash({ rule: "role_conflict", ...finBase, requiredApprovals: requirement.requiredApprovals, independenceRequired: true, approvals: sequence.onTimeApprovals });
              const kinds: string[] = [];
              if (conflict.selfApprovalPresent) kinds.push("the initiator approved their own execution");
              if (conflict.duplicatePresent) kinds.push("one approver was counted more than once");
              const written = await writeFinancialRecord({
                nodeKey: finKey("conflict"),
                kind: "contradiction",
                title: `Approver independence not met: ${execution.nodeKey}`,
                summary:
                  `Execution "${execution.title}" (${execution.nodeKey}) does not carry ${requirement.requiredApprovals} independent approvals under policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}): ` +
                  `${kinds.join(" and ")}. The distinct approvers other than the initiator number ${conflict.distinctApprovers.length} (${conflict.distinctApprovers.join(", ") || "none"}). ` +
                  `Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
                attributes: finAttributes("role_conflict", fingerprint, { requiredApprovals: requirement.requiredApprovals, distinctApprovers: conflict.distinctApprovers, selfApprovalPresent: conflict.selfApprovalPresent, duplicatePresent: conflict.duplicatePresent, approvals: sequence.onTimeApprovals }),
                sourceRef: `aoca:role_conflict:${policy.nodeKey}`,
                matterId: execution.matterId ?? policy.matterId,
                executionNodeKey: execution.nodeKey,
                policyNodeKey: policy.nodeKey,
                contradictsEdge: true,
                proofNodeKeys: finBase.proofNodeKeys,
              });
              poolFinding(written.node, written.created, "role_conflict");
            }

            const countingApprovals: FinancialApprovalFact[] = [];
            const countingSeen = new Set<string>();
            for (const approval of sequence.onTimeApprovals) {
              if (approval.approverNodeKey === facts.initiatorNodeKey || countingSeen.has(approval.approverNodeKey)) continue;
              countingSeen.add(approval.approverNodeKey);
              countingApprovals.push(approval);
            }
            const authority = evaluateApproverAuthority(countingApprovals, {
              minAuthorizationLevel: financialRequirement.minAuthorizationLevel,
              requiredRoles: requirement.requiredRoles,
            });
            if (authority.violation) {
              const fingerprint = recordHash({ rule: "approver_authority", ...finBase, minAuthorizationLevel: financialRequirement.minAuthorizationLevel, requiredRoles: requirement.requiredRoles, countingApprovals });
              const written = await writeFinancialRecord({
                nodeKey: finKey("authority"),
                kind: "contradiction",
                title: `Approver authority not held: ${execution.nodeKey}`,
                summary:
                  `Execution "${execution.title}" (${execution.nodeKey}) counts approval(s) from approver(s) who do not hold the authority policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}) requires: ` +
                  `${authority.violations.map((v) => `${v.approverNodeKey} (level ${v.approverLevel}${v.belowMinimumLevel ? `, below the minimum level ${financialRequirement.minAuthorizationLevel}` : ""}${v.missingRequiredRole ? ", holding none of the required roles" : ""})`).join("; ")}. ` +
                  `Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
                attributes: finAttributes("approver_authority", fingerprint, { minAuthorizationLevel: financialRequirement.minAuthorizationLevel, requiredRoles: requirement.requiredRoles, authorityViolations: authority.violations, countingApprovals }),
                sourceRef: `aoca:approver_authority:${policy.nodeKey}`,
                matterId: execution.matterId ?? policy.matterId,
                executionNodeKey: execution.nodeKey,
                policyNodeKey: policy.nodeKey,
                contradictsEdge: true,
                proofNodeKeys: finBase.proofNodeKeys,
              });
              poolFinding(written.node, written.created, "approver_authority");
            }

            // The incentive class — last in the layered order, over
            // the counting set the layers above leave, and only when
            // the policy states its window. The finding records a
            // timing pattern and says so: an observation, not a
            // cause, and never an authorization.
            if (financialRequirement.incentiveWindowMinutes !== null) {
              const incentive = evaluateIncentivePattern(facts, countingApprovals, financialRequirement.incentiveWindowMinutes);
              if (incentive.violation) {
                const fingerprint = recordHash({ rule: "incentive_pattern", ...finBase, incentiveWindowMinutes: financialRequirement.incentiveWindowMinutes, countingApprovals });
                const written = await writeFinancialRecord({
                  nodeKey: finKey("incentive"),
                  kind: "contradiction",
                  title: `Approval timing pattern: ${execution.nodeKey}`,
                  summary:
                    `Execution "${execution.title}" (${execution.nodeKey}) carries ${incentive.countingApprovalCount} counting approvals, every one recorded inside the final ` +
                    `${financialRequirement.incentiveWindowMinutes} minutes before execution (first at ${incentive.firstApprovalAt}, last at ${incentive.lastApprovalAt}, a span of ${incentive.spanMinutes} minutes), ` +
                    `under policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}), which states that window for this class. ` +
                    `The pattern is recorded as an observation: it shows when the approvals clustered, not why. Deadline pressure, workload, and a genuine emergency produce the same timestamps; ` +
                    `the cause is for a person to establish from other records, and this finding neither states one nor authorizes anything. ` +
                    `Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
                  attributes: finAttributes("incentive_pattern", fingerprint, {
                    incentiveWindowMinutes: financialRequirement.incentiveWindowMinutes,
                    countingApprovalCount: incentive.countingApprovalCount,
                    firstApprovalAt: incentive.firstApprovalAt,
                    lastApprovalAt: incentive.lastApprovalAt,
                    spanMinutes: incentive.spanMinutes,
                    countingApprovals,
                  }),
                  sourceRef: `aoca:incentive_pattern:${policy.nodeKey}`,
                  matterId: execution.matterId ?? policy.matterId,
                  executionNodeKey: execution.nodeKey,
                  policyNodeKey: policy.nodeKey,
                  contradictsEdge: true,
                  proofNodeKeys: finBase.proofNodeKeys,
                });
                poolFinding(written.node, written.created, "incentive_pattern");
              }
            }
          }

          // Evidence completeness — an assessment recorded per
          // execution and aggregated by the measurement module.
          if (financialRequirement.requiredEvidence.length > 0) {
            const completenessEval = evaluateEvidenceCompleteness(facts, financialRequirement.requiredEvidence);
            financialGoverned.set(execution.nodeKey, completenessEval.complete);
            if (!completenessEval.complete) {
              const fingerprint = recordHash({ rule: "evidence_completeness", ...finBase, requiredEvidence: financialRequirement.requiredEvidence, evidence: facts.evidence });
              const written = await writeFinancialRecord({
                nodeKey: finKey("completeness"),
                kind: "contradiction",
                title: `Evidence incomplete: ${execution.nodeKey}`,
                summary:
                  `Execution "${execution.title}" (${execution.nodeKey}) does not carry the evidence policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}) requires: ` +
                  `missing ${completenessEval.missingEvidence.join(", ")}. A finding whose evidence cannot be produced cannot be relied on, whichever way it cuts. ` +
                  `Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
                attributes: finAttributes("evidence_completeness", fingerprint, { requiredEvidence: financialRequirement.requiredEvidence, evidence: facts.evidence, missingEvidence: completenessEval.missingEvidence }),
                sourceRef: `aoca:evidence_completeness:${policy.nodeKey}`,
                matterId: execution.matterId ?? policy.matterId,
                executionNodeKey: execution.nodeKey,
                policyNodeKey: policy.nodeKey,
                contradictsEdge: true,
                proofNodeKeys: finBase.proofNodeKeys,
              });
              poolFinding(written.node, written.created, "evidence_completeness");
            }
          } else {
            financialGoverned.set(execution.nodeKey, true);
          }
        }
      }

      // The approvals recorded against this execution, and each
      // approver's roles. Only the approval rule reads them.
      if (!requirement) continue;
      const approvalEdges = await listEdges(store, tenantId, execution.nodeKey, { edgeType: "approved_by", direction: "out" });
      const observedApprovals: ObservedApproval[] = [];
      const runProofKeys = new Set<string>(baseProofKeys);
      const runEvidenceNodeKeys = new Set<string>(baseEvidenceNodeKeys);
      for (const edge of approvalEdges) {
        verifyEdgeHash(edge);
        const approver = await getNode(store, tenantId, edge.toNodeKey);
        if (!approver) continue;
        verifyNodeHash(approver);
        for (const key of edge.evidence) runProofKeys.add(key);
        const roleNodeKeys: string[] = [];
        if (approver.kind === "actor") {
          const assignedEdges = await listEdges(store, tenantId, approver.nodeKey, { edgeType: "assigned_to", direction: "out" });
          for (const assigned of assignedEdges) {
            verifyEdgeHash(assigned);
            const role = await getNode(store, tenantId, assigned.toNodeKey);
            if (!role) continue;
            verifyNodeHash(role);
            if (role.kind !== "role") continue;
            roleNodeKeys.push(role.nodeKey);
            for (const key of assigned.evidence) runProofKeys.add(key);
          }
        }
        observedApprovals.push({ approverNodeKey: approver.nodeKey, approverKind: approver.kind, roleNodeKeys: roleNodeKeys.sort() });
      }
      observedApprovals.sort((a, b) => (a.approverNodeKey < b.approverNodeKey ? -1 : 1));

      const evaluation = evaluateApprovals(requirement, observedApprovals);
      if (!evaluation.violation || approvalRuleSuppressed) continue;

      const facts: DetectionFacts = {
        policyNodeKey: policy.nodeKey,
        policyVersion: policy.version,
        policyRecordHash: policy.recordHash,
        executionNodeKey: execution.nodeKey,
        executionVersion: execution.version,
        executionRecordHash: execution.recordHash,
        requiredApprovals: requirement.requiredApprovals,
        requiredRoles: requirement.requiredRoles,
        observedApprovals,
        controlNodeKeys: [...candidate.controlNodeKeys].sort(),
        evidenceNodeKeys: [...runEvidenceNodeKeys].sort(),
        proofNodeKeys: [...runProofKeys].sort(),
      };
      const fingerprint = detectionFingerprint(facts);
      const nodeKey = detectionNodeKey(policy.nodeKey, execution.nodeKey);
      const existing = await getNode(store, tenantId, nodeKey);
      if (existing) {
        verifyNodeHash(existing);
        if (existing.attributes["fingerprint"] === fingerprint) {
          // Unchanged facts: no new version. The three finding edges
          // are still ensured, so a run interrupted between the node
          // write and the edge writes heals on the next pass.
          await ensureEdge(store, { tenantId, edgeType: "contradicts", fromNodeKey: execution.nodeKey, toNodeKey: policy.nodeKey, evidence: facts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
          await ensureEdge(store, { tenantId, edgeType: "records", fromNodeKey: nodeKey, toNodeKey: execution.nodeKey, evidence: facts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
          await ensureEdge(store, { tenantId, edgeType: "cites", fromNodeKey: nodeKey, toNodeKey: policy.nodeKey, evidence: facts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
          detections.push({ node: existing, created: false, policyNodeKey: policy.nodeKey, executionNodeKey: execution.nodeKey });
          if (candidateFinancialFacts) {
            financialFindings.push({ node: existing, created: false, rule: "approval_requirement", initiatorNodeKey: candidateFinancialFacts.initiatorNodeKey, controlNodeKeys: [...candidate.controlNodeKeys].sort() });
          }
          continue;
        }
      }

      const approverText = observedApprovals.length === 0 ? "no approvals" : `${observedApprovals.length} approval(s) from ${observedApprovals.map((a) => a.approverNodeKey).join(", ")}`;
      const rolesText = requirement.requiredRoles.length > 0 ? `, including ${requirement.requiredRoles.join(", ")}` : "";
      const attributes: Record<string, unknown> = {
        detection: "aoca",
        rule: "approval_requirement",
        status: "open",
        policyNodeKey: facts.policyNodeKey,
        policyVersion: facts.policyVersion,
        executionNodeKey: facts.executionNodeKey,
        executionVersion: facts.executionVersion,
        controlNodeKeys: facts.controlNodeKeys,
        requiredApprovals: facts.requiredApprovals,
        requiredRoles: facts.requiredRoles,
        observedApprovals: facts.observedApprovals,
        observedApprovalCount: evaluation.approvalCount,
        missingRoles: evaluation.missingRoles,
        evidenceNodeKeys: facts.evidenceNodeKeys,
        proofNodeKeys: facts.proofNodeKeys,
        fingerprint,
        detectedBy: input.createdBy,
        detectedAt: input.nowIso,
      };
      if (existing && existing.attributes["disposition"] !== undefined) {
        attributes["priorDisposition"] = existing.attributes["disposition"];
      }
      const node = await createNode(store, {
        tenantId,
        nodeKey,
        kind: "contradiction",
        matterId: execution.matterId ?? policy.matterId,
        title: `Approval requirement not met: ${execution.nodeKey}`,
        summary:
          `Execution "${execution.title}" (${execution.nodeKey}) was recorded with ${approverText}, ` +
          `but policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}) requires ${requirement.requiredApprovals} approval(s)${rolesText}. ` +
          (evaluation.missingRoles.length > 0 ? `Missing required role(s): ${evaluation.missingRoles.join(", ")}. ` : "") +
          `Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
        attributes,
        sensitivity: "internal",
        sourceRef: `aoca:approval_requirement:${policy.nodeKey}`,
        createdBy: input.createdBy,
        nowIso: input.nowIso,
      });
      await ensureEdge(store, { tenantId, edgeType: "contradicts", fromNodeKey: execution.nodeKey, toNodeKey: policy.nodeKey, evidence: facts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
      await ensureEdge(store, { tenantId, edgeType: "records", fromNodeKey: nodeKey, toNodeKey: execution.nodeKey, evidence: facts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
      await ensureEdge(store, { tenantId, edgeType: "cites", fromNodeKey: nodeKey, toNodeKey: policy.nodeKey, evidence: facts.proofNodeKeys, createdBy: input.createdBy, nowIso: input.nowIso });
      detections.push({ node, created: true, policyNodeKey: policy.nodeKey, executionNodeKey: execution.nodeKey });
      if (candidateFinancialFacts) {
        financialFindings.push({ node, created: true, rule: "approval_requirement", initiatorNodeKey: candidateFinancialFacts.initiatorNodeKey, controlNodeKeys: [...candidate.controlNodeKeys].sort() });
      }
    }

    // The recurrence pass (Section 10): a pattern is a finding about
    // repetition, not about any single execution — the same initiator
    // or the same control accumulating findings of one rule at or
    // above the policy's recurrence threshold. Grouped per policy
    // over this run's financial findings (detections are idempotent,
    // so a re-run re-derives the same groups from the same findings).
    if (financialRequirement && financialFindings.length > 0) {
      const recurrenceThreshold = financialRequirement.recurrenceThreshold;
      interface RecurrenceGroup {
        groupKind: "initiator" | "control";
        groupKey: string;
        rule: string;
        members: Map<string, { executionNodeKey: string }>;
      }
      const groups = new Map<string, RecurrenceGroup>();
      const addToGroup = (groupKind: "initiator" | "control", groupKey: string, rule: string, findingNodeKey: string, executionNodeKey: string): void => {
        const key = `${groupKind}\n${groupKey}\n${rule}`;
        let group = groups.get(key);
        if (!group) {
          group = { groupKind, groupKey, rule, members: new Map() };
          groups.set(key, group);
        }
        group.members.set(findingNodeKey, { executionNodeKey });
      };
      for (const finding of financialFindings) {
        addToGroup("initiator", finding.initiatorNodeKey, finding.rule, finding.node.nodeKey, String(finding.node.attributes["executionNodeKey"] ?? ""));
        for (const controlKey of finding.controlNodeKeys) {
          addToGroup("control", controlKey, finding.rule, finding.node.nodeKey, String(finding.node.attributes["executionNodeKey"] ?? ""));
        }
      }
      const sortedGroups = [...groups.values()].sort((a, b) => {
        const ka = `${a.groupKind}:${a.groupKey}:${a.rule}`;
        const kb = `${b.groupKind}:${b.groupKey}:${b.rule}`;
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
      const findingNodeByKey = new Map(financialFindings.map((f) => [f.node.nodeKey, f.node]));
      for (const group of sortedGroups) {
        if (group.members.size < recurrenceThreshold) continue;
        const memberFindingKeys = [...group.members.keys()].sort();
        const memberExecutionKeys = [...new Set([...group.members.values()].map((m) => m.executionNodeKey))].sort();
        // The recurrence finding rests on its member findings; its
        // edges cite the union of the proof those findings rest on
        // (an edge must cite at least one proof node).
        const memberProofKeys = [
          ...new Set(
            memberFindingKeys.flatMap((key) => {
              const proof = findingNodeByKey.get(key)?.attributes["proofNodeKeys"];
              return Array.isArray(proof) ? proof.filter((entry): entry is string => typeof entry === "string") : [];
            }),
          ),
        ].sort();
        const fingerprint = recordHash({
          rule: "recurring_failure",
          policyNodeKey: policy.nodeKey,
          policyVersion: policy.version,
          policyRecordHash: policy.recordHash,
          groupKind: group.groupKind,
          groupKey: group.groupKey,
          memberRule: group.rule,
          memberFindingKeys,
          memberExecutionKeys,
          recurrenceThreshold,
        });
        const readableKey = `aoca:recurrence:${policy.nodeKey}:${group.groupKind}:${group.groupKey}:${group.rule}`;
        const nodeKey = readableKey.length <= MAX_NODE_KEY ? readableKey : `aoca:recurrence:${sha256Hex(`${policy.nodeKey}\n${group.groupKind}\n${group.groupKey}\n${group.rule}`)}`;
        const subjectText = group.groupKind === "initiator" ? `Initiator ${group.groupKey}` : `Control ${group.groupKey}`;
        const written = await writeFinancialRecord({
          nodeKey,
          kind: "contradiction",
          title: `Recurring failure (${group.rule}): ${group.groupKind} ${group.groupKey}`,
          summary:
            `${subjectText} accumulated ${memberFindingKeys.length} finding(s) of rule "${group.rule}" under policy "${policy.title}" (${policy.nodeKey}, version ${policy.version}), ` +
            `at or above the policy's recurrence threshold of ${recurrenceThreshold}. A single finding is an event; the same failure recurring is a pattern, and the pattern is what this record states. ` +
            `Detected by AOCA over the recorded graph state; the finding is a recorded claim, and a person disposes of it.`,
          attributes: {
            detection: "aoca",
            rule: "recurring_failure",
            status: "open",
            policyNodeKey: policy.nodeKey,
            policyVersion: policy.version,
            groupKind: group.groupKind,
            groupKey: group.groupKey,
            memberRule: group.rule,
            recurrenceThreshold,
            memberFindingKeys: memberFindingKeys.slice(0, 200),
            memberFindingKeyCount: memberFindingKeys.length,
            memberFindingKeysTruncated: memberFindingKeys.length > 200,
            memberExecutionKeys: memberExecutionKeys.slice(0, 200),
            memberCount: memberFindingKeys.length,
            fingerprint,
            detectedBy: input.createdBy,
            detectedAt: input.nowIso,
          },
          sourceRef: `aoca:recurring_failure:${policy.nodeKey}`,
          matterId: policy.matterId,
          executionNodeKey: memberExecutionKeys[0] ?? policy.nodeKey,
          policyNodeKey: policy.nodeKey,
          contradictsEdge: false,
          proofNodeKeys: memberProofKeys,
        });
        detections.push({ node: written.node, created: written.created, policyNodeKey: policy.nodeKey, executionNodeKey: memberExecutionKeys[0] ?? "" });
      }
    }
  }

  const completeness: AocaCompletenessSummary | null = financialPolicyScanned
    ? (() => {
        const governed = financialGoverned.size;
        const complete = [...financialGoverned.values()].filter(Boolean).length;
        return { governed, complete, incomplete: governed - complete, rate: governed === 0 ? 1 : complete / governed };
      })()
    : null;

  return {
    tenantId,
    scannedPolicies,
    scannedExecutions: scannedExecutions.size,
    detections,
    skipped,
    classifications,
    completeness,
    detectedBy: input.createdBy,
    detectedAt: input.nowIso,
  };
}

// ---------------------------------------------------------------------------
// Disposition flow
// ---------------------------------------------------------------------------

export const AOCA_DISPOSITIONS = ["acknowledged", "disputed", "resolved"] as const;
export type AocaDisposition = (typeof AOCA_DISPOSITIONS)[number];

/**
 * Dispose of an AOCA-detected contradiction: the disposition is a new
 * version of the contradiction node — same title and summary, the
 * detection attributes carried forward, `status` set to the
 * disposition and a `disposition` record naming who decided, why, and
 * when. The prior version is never edited; a second disposition of an
 * already-disposed finding is refused (a finding whose facts later
 * change reopens through detection, carrying the old disposition under
 * `priorDisposition`).
 */
export async function disposeGraphContradiction(
  store: Store,
  input: { tenantId: string; nodeKey: string; disposition: string; rationale: string; decidedBy: string; nowIso: string },
): Promise<GraphNode> {
  if (!(AOCA_DISPOSITIONS as readonly string[]).includes(input.disposition)) {
    throw new AocaError("AOCA_DISPOSITION_INVALID", `Disposition must be one of: ${AOCA_DISPOSITIONS.join(", ")}.`);
  }
  const rationale = typeof input.rationale === "string" ? input.rationale.trim() : "";
  if (rationale.length < 3 || rationale.length > 5000) {
    throw new AocaError("AOCA_RATIONALE_REQUIRED", "State why this disposition was chosen (3 to 5000 characters).");
  }
  if (typeof input.nodeKey !== "string" || !NODE_KEY_PATTERN.test(input.nodeKey) || input.nodeKey.length > MAX_NODE_KEY) {
    throw new AocaError("AOCA_NODE_KEY_INVALID", "nodeKey must be a valid graph node key.");
  }
  const current = await getNode(store, input.tenantId, input.nodeKey);
  if (!current) throw new AocaError("AOCA_CONTRADICTION_NOT_FOUND", `No graph node "${input.nodeKey}" exists in this institution.`);
  if (current.kind !== "contradiction" || current.attributes["detection"] !== "aoca") {
    throw new AocaError("AOCA_NOT_A_DETECTION", `Node "${input.nodeKey}" is not an AOCA-detected contradiction; only detected findings are disposed through this flow.`);
  }
  verifyNodeHash(current);
  if (current.attributes["status"] !== "open") {
    throw new AocaError("AOCA_ALREADY_DISPOSED", `This finding already carries the disposition "${String(current.attributes["status"])}". Dispositions are append-only and are not replaced.`);
  }
  const attributes: Record<string, unknown> = { ...current.attributes, status: input.disposition };
  if (attributes["disposition"] !== undefined) {
    attributes["priorDisposition"] = attributes["disposition"];
  }
  attributes["disposition"] = {
    kind: input.disposition,
    rationale,
    decidedBy: input.decidedBy,
    decidedAt: input.nowIso,
  };
  return createNode(store, {
    tenantId: input.tenantId,
    nodeKey: current.nodeKey,
    kind: current.kind,
    matterId: current.matterId,
    title: current.title,
    summary: current.summary,
    attributes,
    sensitivity: current.sensitivity,
    sourceRef: current.sourceRef,
    createdBy: input.decidedBy,
    nowIso: input.nowIso,
  });
}
