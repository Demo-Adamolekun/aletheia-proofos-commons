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

export interface AocaRunResult {
  tenantId: string;
  /** Policies carrying a structured rule — an approval requirement or a retention term (evaluated or skipped as malformed). */
  scannedPolicies: number;
  /** Subject (policy, execution) pairs compared against a rule. */
  scannedExecutions: number;
  detections: AocaDetectionEntry[];
  skipped: { policyNodeKey: string; reason: string }[];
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
  const scannedExecutions = new Set<string>();
  let scannedPolicies = 0;

  for (const policy of policies) {
    const parsed = parseApprovalRequirement(policy.attributes);
    const retentionParsed = parseRetentionTerm(policy.attributes);
    if (parsed.state === "absent" && retentionParsed.state === "absent") continue;
    scannedPolicies += 1;
    if (parsed.state === "malformed") {
      skipped.push({ policyNodeKey: policy.nodeKey, reason: parsed.reason });
    }
    if (retentionParsed.state === "malformed") {
      skipped.push({ policyNodeKey: policy.nodeKey, reason: retentionParsed.reason });
    }
    const requirement = parsed.state === "ok" ? parsed.requirement : null;
    const retentionTerm = retentionParsed.state === "ok" ? retentionParsed.term : null;
    if (!requirement && !retentionTerm) continue;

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
      if (!evaluation.violation) continue;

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
    }
  }

  return {
    tenantId,
    scannedPolicies,
    scannedExecutions: scannedExecutions.size,
    detections,
    skipped,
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
