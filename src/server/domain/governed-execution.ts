// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Governed Execution (directive §9, the "Phoenix Kernel"; Slice 6
// of the compliance-engine build directed 2026-12-15; build spec at
// docs/build-specs/governed-execution-build-spec.md).
//
// The execution layer: the governed environment that translates a
// specifically authorized organizational decision into a controlled
// institutional action. An Execution Order binds one closed
// Resolution Book resolution — the recorded human decision — by the
// version and hash it stands at, and carries one exact intent: an
// action kind, a target, and the payload that fully determines what
// dispatch will do, sealed by an intent hash. Nothing here holds
// independent authority: an order may be dispatched only after a
// second person (never the requester) has authorized that exact
// intent, and dispatch re-verifies the order, the authorization
// binding, and every bound record before it acts — the Proof Spine
// dispatcher's re-verification discipline, applied in the record
// idiom Slices 1–4 established. An AODA evaluation may be bound as
// advisory input; it is evidence, never an authorization.
//
// The action kinds are a closed set of internal connectors acting
// only on the tenant's own Integrity Graph, through the graph's own
// domain functions: apply_node_version performs the state change
// itself and confirms it by read-back hash verification;
// record_execution_outcome records the durable account of an action
// performed outside the platform and says so plainly (confirmation
// "reported", never "confirmed"). There is no external connector
// and no network call. Exactly-once is never claimed where a
// connector cannot guarantee it: re-dispatch of an executed order
// returns the recorded receipt, and the outcome connector's
// deterministic node keys make a re-dispatch after a partial
// failure converge on the same records instead of duplicating them.
//
// The record idiom is the one Slices 1–4 established: one row per
// version, supersession with a lineage parent, a recordHash seal
// over the version's own fields, append-only enforced in the
// database (migrations 031 / pg 038), and the stored hash
// re-verified before any version is built on — a record that does
// not verify is refused, never trusted. Every dispatch refusal
// writes the refused version and an RFC-080 refused-action record
// at the point of refusal; a failed refusal write fails the
// operation, per RFC-080.

import type { Store } from "../db/store.js";
import { recordHash } from "../crypto/hash.js";
import { newId } from "../util.js";
import { createEdge, createNode, getNode, listEdges, listNodeVersions, NODE_KINDS, SENSITIVITIES, type GraphNode } from "./integrity-graph.js";
import { getResolution, listResolutionVersions, resolutionVersionHash, type ResolutionPath } from "./resolution-book.js";
import { aodaVersionHash, getEvaluation, listEvaluationVersions, type AodaEvaluation } from "./aoda.js";
import { recordRefusal } from "./refused-actions.js";

export class ExecutionError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ExecutionError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Closed vocabularies and record shapes
// ---------------------------------------------------------------------------

export const EXECUTION_STATES = ["requested", "authorized", "executed", "refused", "failed", "withdrawn"] as const;
export type ExecutionState = (typeof EXECUTION_STATES)[number];

export const EXECUTION_TERMINAL_STATES: readonly ExecutionState[] = ["executed", "refused", "failed", "withdrawn"];

export const EXECUTION_ACTION_KINDS = ["apply_node_version", "record_execution_outcome"] as const;
export type ExecutionActionKind = (typeof EXECUTION_ACTION_KINDS)[number];

export type ExecutionAction = "authorize" | "amend" | "dispatch" | "withdraw";

/** The normalized payload of an apply_node_version intent: a complete graph node record for the target key. */
export interface ApplyNodeVersionPayload {
  kind: string;
  title: string;
  summary: string | null;
  sensitivity: string;
  attributes: Record<string, unknown>;
  matterId: string | null;
  sourceRef: string | null;
}

/** One node record inside a record_execution_outcome payload. */
export interface OutcomeNodePayload {
  title: string;
  summary: string | null;
  sensitivity: string;
  attributes: Record<string, unknown>;
}

/** The normalized payload of a record_execution_outcome intent. */
export interface RecordExecutionOutcomePayload {
  execution: OutcomeNodePayload;
  outcome: OutcomeNodePayload;
  proofNodeKeys: string[];
}

export type ExecutionPayload = ApplyNodeVersionPayload | RecordExecutionOutcomePayload;

export interface ExecutionIntent {
  actionKind: ExecutionActionKind;
  targetKey: string;
  payload: ExecutionPayload;
}

export interface ExecutionAuthorization {
  recordedBy: string;
  role: string;
  recordedAt: string;
  /** The order version the authorization seals. */
  version: number;
  /** The intent hash the authorization seals: what was authorized is bit-for-bit what may execute. */
  intentHash: string;
}

export interface ExecutionReceiptNode {
  nodeKey: string;
  version: number;
  recordHash: string;
}

export interface ExecutionReceipt {
  connectorKind: ExecutionActionKind;
  /** "confirmed": the platform performed the change and verified it by read-back. "reported": the platform records the executing actor's account of an external action. */
  confirmation: "confirmed" | "reported";
  nodes: ExecutionReceiptNode[];
  dispatchedBy: string;
  dispatchedAt: string;
}

export interface ExecutionRefusal {
  reasonCodes: string[];
  decidedBy: string;
  decidedAt: string;
}

export interface ExecutionFailure {
  errorCode: string;
  decidedBy: string;
  decidedAt: string;
}

export interface ExecutionOperation {
  kind: "requested" | "authorized" | "amended" | "executed" | "refused" | "failed" | "withdrawn";
  /** The rationale for this version's own change; required for amend/withdraw. */
  note: string | null;
  decidedBy: string;
  decidedAt: string;
}

export interface ExecutionOrder {
  schema: "aletheia.execution-order/v1";
  id: string;
  tenantId: string;
  orderKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  state: ExecutionState;
  actionKind: ExecutionActionKind;
  targetKey: string;
  payload: ExecutionPayload;
  intentHash: string;
  idempotencyKey: string;
  resolutionKey: string;
  resolutionVersion: number;
  resolutionRecordHash: string;
  evaluationKey: string | null;
  evaluationVersion: number | null;
  evaluationRecordHash: string | null;
  authorization: ExecutionAuthorization | null;
  receipt: ExecutionReceipt | null;
  refusal: ExecutionRefusal | null;
  failure: ExecutionFailure | null;
  operation: ExecutionOperation;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

export interface ExecutionReconciliationItem {
  nodeKey: string;
  version: number;
  recordHash: string;
  status: "verified" | "missing" | "hash_mismatch";
}

export interface ExecutionReconciliation {
  orderKey: string;
  state: ExecutionState;
  confirmation: "confirmed" | "reported";
  consistent: boolean;
  items: ExecutionReconciliationItem[];
}

// ---------------------------------------------------------------------------
// Validation (pure — the same checks run for every writer)
// ---------------------------------------------------------------------------

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:._-]*$/;
const MAX_KEY = 200;
const MAX_TITLE = 300;
const MAX_TEXT = 5000;
const MIN_RATIONALE = 3;
const MAX_ATTRIBUTES_CHARS = 20000;
const MAX_PROOF_KEYS = 50;

function requireText(value: unknown, code: string, field: string, max: number, min = 1): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min) throw new ExecutionError(code, `${field} is required (at least ${min} characters).`);
  if (text.length > max) throw new ExecutionError(code, `${field} exceeds ${max} characters.`);
  return text;
}

function optionalText(value: unknown, code: string, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  return requireText(value, code, field, max);
}

function requireKey(value: unknown, code: string, field: string): string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value) || value.length > MAX_KEY) {
    throw new ExecutionError(code, `${field} must be at most ${MAX_KEY} characters of letters, digits and :._- and must not start with a separator.`);
  }
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownFields(raw: Record<string, unknown>, allowed: readonly string[], field: string): void {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) {
      throw new ExecutionError(
        "EXECUTION_PAYLOAD_FIELD_UNKNOWN",
        `${field} carries field "${key}", which is not part of the execution intent. An intent names exactly the fields its action kind defines — nothing else can ride along into an authorized action.`,
      );
    }
  }
}

function validateAttributes(value: unknown, field: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) throw new ExecutionError("EXECUTION_PAYLOAD_INVALID", `${field} must be a JSON object.`);
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new ExecutionError("EXECUTION_PAYLOAD_INVALID", `${field} must be JSON-serializable.`);
  }
  if (serialized.length > MAX_ATTRIBUTES_CHARS) {
    throw new ExecutionError("EXECUTION_PAYLOAD_INVALID", `${field} exceeds ${MAX_ATTRIBUTES_CHARS} characters serialized.`);
  }
  return value;
}

function validateSensitivity(value: unknown, field: string): string {
  if (value === undefined || value === null) return "internal";
  if (typeof value !== "string" || !(SENSITIVITIES as readonly string[]).includes(value)) {
    throw new ExecutionError("EXECUTION_PAYLOAD_INVALID", `${field} must be one of: ${SENSITIVITIES.join(", ")}.`);
  }
  return value;
}

const APPLY_FIELDS = ["kind", "title", "summary", "sensitivity", "attributes", "matterId", "sourceRef"] as const;
const OUTCOME_NODE_FIELDS = ["title", "summary", "sensitivity", "attributes"] as const;
const OUTCOME_FIELDS = ["execution", "outcome", "proofNodeKeys"] as const;

function validateOutcomeNode(raw: unknown, field: string): OutcomeNodePayload {
  if (!isPlainObject(raw)) throw new ExecutionError("EXECUTION_PAYLOAD_INVALID", `${field} must be an object carrying the node record.`);
  rejectUnknownFields(raw, OUTCOME_NODE_FIELDS, field);
  return {
    title: requireText(raw["title"], "EXECUTION_PAYLOAD_INVALID", `${field}.title`, MAX_TITLE),
    summary: optionalText(raw["summary"], "EXECUTION_PAYLOAD_INVALID", `${field}.summary`, MAX_TEXT),
    sensitivity: validateSensitivity(raw["sensitivity"], `${field}.sensitivity`),
    attributes: validateAttributes(raw["attributes"], `${field}.attributes`),
  };
}

/**
 * Validate and normalize an intent. The payload's field set is
 * closed per action kind — an intent is the exact thing a second
 * person will authorize, so nothing undefined may ride along in
 * it — and the returned payload is the canonical form the intent
 * hash seals: defaults filled, so two spellings of the same intent
 * hash identically.
 */
export function validateIntent(input: { actionKind: unknown; targetKey: unknown; payload: unknown }): ExecutionIntent {
  if (typeof input.actionKind !== "string" || !(EXECUTION_ACTION_KINDS as readonly string[]).includes(input.actionKind)) {
    throw new ExecutionError("EXECUTION_ACTION_KIND_INVALID", `actionKind must be one of: ${EXECUTION_ACTION_KINDS.join(", ")}.`);
  }
  const actionKind = input.actionKind as ExecutionActionKind;
  const targetKey = requireKey(input.targetKey, "EXECUTION_TARGET_KEY_INVALID", "targetKey");
  if (!isPlainObject(input.payload)) throw new ExecutionError("EXECUTION_PAYLOAD_INVALID", "payload must be an object carrying the intent's full content.");
  let payload: ExecutionPayload;
  if (actionKind === "apply_node_version") {
    rejectUnknownFields(input.payload, APPLY_FIELDS, "payload");
    const kind = input.payload["kind"];
    if (typeof kind !== "string" || !(NODE_KINDS as readonly string[]).includes(kind)) {
      throw new ExecutionError("EXECUTION_PAYLOAD_INVALID", `payload.kind must be one of: ${NODE_KINDS.join(", ")}.`);
    }
    payload = {
      kind,
      title: requireText(input.payload["title"], "EXECUTION_PAYLOAD_INVALID", "payload.title", MAX_TITLE),
      summary: optionalText(input.payload["summary"], "EXECUTION_PAYLOAD_INVALID", "payload.summary", MAX_TEXT),
      sensitivity: validateSensitivity(input.payload["sensitivity"], "payload.sensitivity"),
      attributes: validateAttributes(input.payload["attributes"], "payload.attributes"),
      matterId: optionalText(input.payload["matterId"], "EXECUTION_PAYLOAD_INVALID", "payload.matterId", 200),
      sourceRef: optionalText(input.payload["sourceRef"], "EXECUTION_PAYLOAD_INVALID", "payload.sourceRef", 500),
    };
  } else {
    rejectUnknownFields(input.payload, OUTCOME_FIELDS, "payload");
    const execution = validateOutcomeNode(input.payload["execution"], "payload.execution");
    const outcome = validateOutcomeNode(input.payload["outcome"], "payload.outcome");
    const rawProof = input.payload["proofNodeKeys"];
    if (!Array.isArray(rawProof) || rawProof.length === 0) {
      throw new ExecutionError(
        "EXECUTION_PROOF_REQUIRED",
        "A record_execution_outcome intent must name the proof nodes its resulted_in edge will cite (the graph's packet-binding rule): an outcome recorded with no proof behind it is not recorded.",
      );
    }
    if (rawProof.length > MAX_PROOF_KEYS) throw new ExecutionError("EXECUTION_PROOF_TOO_MANY", `An intent cites at most ${MAX_PROOF_KEYS} proof nodes.`);
    const proofNodeKeys = [...new Set(rawProof)].map((key) => requireKey(key, "EXECUTION_PROOF_INVALID", "proofNodeKeys entry"));
    payload = { execution, outcome, proofNodeKeys };
  }
  return { actionKind, targetKey, payload };
}

/** The seal over an intent: the recordHash of its canonical form. Deterministic in the normalized payload. */
export function executionIntentHash(intent: ExecutionIntent): string {
  return recordHash({ actionKind: intent.actionKind, targetKey: intent.targetKey, payload: intent.payload });
}

/**
 * A content hash over the fields an apply_node_version payload
 * determines on a graph node — the comparison that tells dispatch
 * whether the standing node version already carries this intent.
 */
export function nodeContentHash(fields: { kind: string; title: string; summary: string | null; sensitivity: string; attributes: Record<string, unknown>; matterId: string | null; sourceRef: string | null }): string {
  return recordHash({
    kind: fields.kind,
    title: fields.title,
    summary: fields.summary,
    sensitivity: fields.sensitivity,
    attributes: fields.attributes,
    matterId: fields.matterId,
    sourceRef: fields.sourceRef,
  });
}

function payloadContentHash(payload: ApplyNodeVersionPayload): string {
  return nodeContentHash(payload);
}

function standingContentHash(node: GraphNode): string {
  return nodeContentHash({
    kind: node.kind,
    title: node.title,
    summary: node.summary,
    sensitivity: node.sensitivity,
    attributes: node.attributes,
    matterId: node.matterId,
    sourceRef: node.sourceRef,
  });
}

/**
 * The state machine, as one pure check every operation passes
 * through: authorization and withdrawal act on a requested order
 * (withdrawal also on an authorized one); amendment acts on a
 * requested or authorized order and always lands back at requested,
 * voiding any authorization. Terminal states admit no operation:
 * an executed, refused, failed, or withdrawn order's history
 * stands, and a new action is a new order.
 */
export function assertExecutionTransition(state: string, action: ExecutionAction): void {
  if (!(EXECUTION_STATES as readonly string[]).includes(state)) {
    throw new ExecutionError("EXECUTION_STATE_INVALID", `Unknown execution order state "${state}".`);
  }
  if (action === "dispatch") {
    throw new ExecutionError("EXECUTION_STATE_INVALID", "Dispatch does not pass through the transition table; it is gated by dispatchExecutionOrder itself.");
  }
  if (EXECUTION_TERMINAL_STATES.includes(state as ExecutionState)) {
    throw new ExecutionError(
      "EXECUTION_ORDER_TERMINAL",
      `This order is ${state}; ${action} is not possible. Its history stands — a new action is a new order.`,
    );
  }
  if (action === "authorize" && state !== "requested") {
    throw new ExecutionError("EXECUTION_NOT_REQUESTED", `This order is ${state}; only a requested order can be authorized.`);
  }
}

// ---------------------------------------------------------------------------
// Hash seal (the graph idiom: recordHash over the version's own fields)
// ---------------------------------------------------------------------------

export interface ExecutionHashFields {
  tenantId: string;
  orderKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  state: string;
  actionKind: string;
  targetKey: string;
  payload: ExecutionPayload;
  intentHash: string;
  idempotencyKey: string;
  resolutionKey: string;
  resolutionVersion: number;
  resolutionRecordHash: string;
  evaluationKey: string | null;
  evaluationVersion: number | null;
  evaluationRecordHash: string | null;
  authorization: ExecutionAuthorization | null;
  receipt: ExecutionReceipt | null;
  refusal: ExecutionRefusal | null;
  failure: ExecutionFailure | null;
  operation: ExecutionOperation;
}

/** The seal over one version's fields — deterministic, and sensitive to every field, the intent and its outcome alike. */
export function executionVersionHash(fields: ExecutionHashFields): string {
  return recordHash({
    tenantId: fields.tenantId,
    orderKey: fields.orderKey,
    version: fields.version,
    lineageParentId: fields.lineageParentId,
    matterId: fields.matterId,
    state: fields.state,
    actionKind: fields.actionKind,
    targetKey: fields.targetKey,
    payload: fields.payload,
    intentHash: fields.intentHash,
    idempotencyKey: fields.idempotencyKey,
    resolutionKey: fields.resolutionKey,
    resolutionVersion: fields.resolutionVersion,
    resolutionRecordHash: fields.resolutionRecordHash,
    evaluationKey: fields.evaluationKey,
    evaluationVersion: fields.evaluationVersion,
    evaluationRecordHash: fields.evaluationRecordHash,
    authorization: fields.authorization,
    receipt: fields.receipt,
    refusal: fields.refusal,
    failure: fields.failure,
    operation: fields.operation,
  });
}

function verifyVersionHash(record: ExecutionOrder): void {
  let recomputed: string;
  try {
    recomputed = executionVersionHash(record);
  } catch {
    throw new ExecutionError("EXECUTION_INTEGRITY_FAILURE", `Execution order "${record.orderKey}" (version ${record.version}) cannot be re-hashed from its stored fields; governed execution refuses to build on an unverifiable record.`);
  }
  if (recomputed !== record.recordHash) {
    throw new ExecutionError("EXECUTION_INTEGRITY_FAILURE", `Execution order "${record.orderKey}" (version ${record.version}) does not verify against its stored record hash; governed execution refuses to build on an unverifiable record.`);
  }
}

/** Recompute a graph node's seal (the exact hash inputs of createNode in the graph module). */
function verifyGraphNodeHash(node: GraphNode, code: string): void {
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
    throw new ExecutionError(code, `Graph node "${node.nodeKey}" (version ${node.version}) cannot be re-hashed from its stored fields; governed execution refuses to rely on an unverifiable record.`);
  }
  if (recomputed !== node.recordHash) {
    throw new ExecutionError(code, `Graph node "${node.nodeKey}" (version ${node.version}) does not verify against its stored record hash; governed execution refuses to rely on an unverifiable record.`);
  }
}

/**
 * Re-verify the bound Resolution Book version: it must be in the
 * resolution's lineage, its stored hash must equal the hash the
 * order bound, its seal must recompute, and it must stand closed.
 * Returns the bound version. Any failure is an authorization-source
 * failure, not a detail: a decision that does not verify, or is not
 * closed, authorizes nothing.
 */
async function verifyBoundResolution(store: Store, order: ExecutionOrder): Promise<ResolutionPath> {
  const versions = await listResolutionVersions(store, order.tenantId, order.resolutionKey);
  const bound = versions.find((entry) => entry.version === order.resolutionVersion);
  if (!bound || bound.recordHash !== order.resolutionRecordHash) {
    throw new ExecutionError(
      "EXECUTION_AUTHORIZATION_SOURCE_INVALID",
      `The bound resolution "${order.resolutionKey}" does not stand at version ${order.resolutionVersion} with the hash this order bound; the authorization source does not verify.`,
    );
  }
  let recomputed: string;
  try {
    recomputed = resolutionVersionHash(bound);
  } catch {
    throw new ExecutionError("EXECUTION_AUTHORIZATION_SOURCE_INVALID", `The bound resolution "${order.resolutionKey}" (version ${bound.version}) cannot be re-hashed from its stored fields.`);
  }
  if (recomputed !== bound.recordHash) {
    throw new ExecutionError("EXECUTION_AUTHORIZATION_SOURCE_INVALID", `The bound resolution "${order.resolutionKey}" (version ${bound.version}) does not verify against its stored record hash.`);
  }
  if (bound.state !== "closed" && bound.state !== "closed_with_exceptions") {
    throw new ExecutionError(
      "EXECUTION_AUTHORIZATION_SOURCE_INVALID",
      `The bound resolution "${order.resolutionKey}" stands ${bound.state} at the bound version; only a closed resolution authorizes an execution.`,
    );
  }
  return bound;
}

/**
 * Re-verify the bound AODA evaluation version the same way. An
 * evaluation is advisory input, but advisory input is still
 * evidence: a tampered evaluation refuses dispatch.
 */
async function verifyBoundEvaluation(store: Store, order: ExecutionOrder): Promise<AodaEvaluation> {
  const versions = await listEvaluationVersions(store, order.tenantId, order.evaluationKey as string);
  const bound = versions.find((entry) => entry.version === order.evaluationVersion);
  if (!bound || bound.recordHash !== order.evaluationRecordHash) {
    throw new ExecutionError(
      "EXECUTION_EVALUATION_SOURCE_INVALID",
      `The bound evaluation "${order.evaluationKey}" does not stand at version ${order.evaluationVersion} with the hash this order bound; the advisory record does not verify.`,
    );
  }
  let recomputed: string;
  try {
    recomputed = aodaVersionHash(bound);
  } catch {
    throw new ExecutionError("EXECUTION_EVALUATION_SOURCE_INVALID", `The bound evaluation "${order.evaluationKey}" (version ${bound.version}) cannot be re-hashed from its stored fields.`);
  }
  if (recomputed !== bound.recordHash) {
    throw new ExecutionError("EXECUTION_EVALUATION_SOURCE_INVALID", `The bound evaluation "${order.evaluationKey}" (version ${bound.version}) does not verify against its stored record hash.`);
  }
  return bound;
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const EXECUTION_COLUMNS =
  "id, tenant_id AS \"tenantId\", order_key AS \"orderKey\", version, lineage_parent_id AS \"lineageParentId\", matter_id AS \"matterId\", state, action_kind AS \"actionKind\", target_key AS \"targetKey\", payload, intent_hash AS \"intentHash\", idempotency_key AS \"idempotencyKey\", resolution_key AS \"resolutionKey\", resolution_version AS \"resolutionVersion\", resolution_record_hash AS \"resolutionRecordHash\", evaluation_key AS \"evaluationKey\", evaluation_version AS \"evaluationVersion\", evaluation_record_hash AS \"evaluationRecordHash\", authorization_json AS \"authorization\", receipt, refusal, failure, operation, record_hash AS \"recordHash\", created_by AS \"createdBy\", created_at AS \"createdAt\"";

interface ExecutionRow {
  id: string;
  tenantId: string;
  orderKey: string;
  version: number | string;
  lineageParentId: string | null;
  matterId: string | null;
  state: string;
  actionKind: string;
  targetKey: string;
  payload: string;
  intentHash: string;
  idempotencyKey: string;
  resolutionKey: string;
  resolutionVersion: number | string;
  resolutionRecordHash: string;
  evaluationKey: string | null;
  evaluationVersion: number | string | null;
  evaluationRecordHash: string | null;
  authorization: string | null;
  receipt: string | null;
  refusal: string | null;
  failure: string | null;
  operation: string;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

function parseJsonColumn<T>(raw: string, rowId: string, column: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ExecutionError("EXECUTION_RECORD_CORRUPT", `Stored execution order ${rowId} has unparseable ${column}.`);
  }
}

function parseNullableJsonColumn<T>(raw: string | null, rowId: string, column: string): T | null {
  if (raw === null) return null;
  return parseJsonColumn<T>(raw, rowId, column);
}

function parseOrder(row: ExecutionRow): ExecutionOrder {
  const payload = parseJsonColumn<unknown>(row.payload, row.id, "payload");
  const operation = parseJsonColumn<unknown>(row.operation, row.id, "operation");
  if (!isPlainObject(payload)) throw new ExecutionError("EXECUTION_RECORD_CORRUPT", `Stored execution order ${row.id} has a malformed payload.`);
  if (!isPlainObject(operation)) throw new ExecutionError("EXECUTION_RECORD_CORRUPT", `Stored execution order ${row.id} has a malformed operation.`);
  return {
    schema: "aletheia.execution-order/v1",
    id: row.id,
    tenantId: row.tenantId,
    orderKey: row.orderKey,
    version: Number(row.version),
    lineageParentId: row.lineageParentId,
    matterId: row.matterId,
    state: row.state as ExecutionState,
    actionKind: row.actionKind as ExecutionActionKind,
    targetKey: row.targetKey,
    payload: payload as unknown as ExecutionPayload,
    intentHash: row.intentHash,
    idempotencyKey: row.idempotencyKey,
    resolutionKey: row.resolutionKey,
    resolutionVersion: Number(row.resolutionVersion),
    resolutionRecordHash: row.resolutionRecordHash,
    evaluationKey: row.evaluationKey,
    evaluationVersion: row.evaluationVersion === null ? null : Number(row.evaluationVersion),
    evaluationRecordHash: row.evaluationRecordHash,
    authorization: parseNullableJsonColumn<ExecutionAuthorization>(row.authorization, row.id, "authorization"),
    receipt: parseNullableJsonColumn<ExecutionReceipt>(row.receipt, row.id, "receipt"),
    refusal: parseNullableJsonColumn<ExecutionRefusal>(row.refusal, row.id, "refusal"),
    failure: parseNullableJsonColumn<ExecutionFailure>(row.failure, row.id, "failure"),
    operation: operation as unknown as ExecutionOperation,
    recordHash: row.recordHash,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

async function latestRow(store: Store, tenantId: string, orderKey: string): Promise<ExecutionRow | undefined> {
  return store.get<ExecutionRow>(
    `SELECT ${EXECUTION_COLUMNS} FROM execution_orders WHERE tenant_id = ? AND order_key = ? ORDER BY version DESC LIMIT 1`,
    tenantId,
    orderKey,
  );
}

async function writeVersion(store: Store, fields: ExecutionHashFields & { createdBy: string; nowIso: string }): Promise<ExecutionOrder> {
  const id = newId("exo");
  const hash = executionVersionHash(fields);
  await store.run(
    "INSERT INTO execution_orders (id, tenant_id, order_key, version, lineage_parent_id, matter_id, state, action_kind, target_key, payload, intent_hash, idempotency_key, resolution_key, resolution_version, resolution_record_hash, evaluation_key, evaluation_version, evaluation_record_hash, authorization_json, receipt, refusal, failure, operation, record_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    fields.tenantId,
    fields.orderKey,
    fields.version,
    fields.lineageParentId,
    fields.matterId,
    fields.state,
    fields.actionKind,
    fields.targetKey,
    JSON.stringify(fields.payload),
    fields.intentHash,
    fields.idempotencyKey,
    fields.resolutionKey,
    fields.resolutionVersion,
    fields.resolutionRecordHash,
    fields.evaluationKey,
    fields.evaluationVersion,
    fields.evaluationRecordHash,
    fields.authorization === null ? null : JSON.stringify(fields.authorization),
    fields.receipt === null ? null : JSON.stringify(fields.receipt),
    fields.refusal === null ? null : JSON.stringify(fields.refusal),
    fields.failure === null ? null : JSON.stringify(fields.failure),
    JSON.stringify(fields.operation),
    hash,
    fields.createdBy,
    fields.nowIso,
  );
  const row = await store.get<ExecutionRow>(`SELECT ${EXECUTION_COLUMNS} FROM execution_orders WHERE id = ?`, id);
  if (!row) throw new ExecutionError("EXECUTION_RECORD_CORRUPT", "The execution order version was written but could not be read back.");
  return parseOrder(row);
}

/** Load the current version of an order and verify its seal before anything builds on it. */
async function loadCurrentVerified(store: Store, tenantId: string, orderKey: string): Promise<ExecutionOrder> {
  requireKey(orderKey, "EXECUTION_KEY_INVALID", "orderKey");
  const row = await latestRow(store, tenantId, orderKey);
  if (!row) throw new ExecutionError("EXECUTION_NOT_FOUND", `No execution order "${orderKey}" exists in this institution.`);
  const record = parseOrder(row);
  verifyVersionHash(record);
  return record;
}

/** The fields every successor version carries forward from the current one. */
function carriedFields(current: ExecutionOrder): ExecutionHashFields {
  return {
    tenantId: current.tenantId,
    orderKey: current.orderKey,
    version: current.version + 1,
    lineageParentId: current.id,
    matterId: current.matterId,
    state: current.state,
    actionKind: current.actionKind,
    targetKey: current.targetKey,
    payload: current.payload,
    intentHash: current.intentHash,
    idempotencyKey: current.idempotencyKey,
    resolutionKey: current.resolutionKey,
    resolutionVersion: current.resolutionVersion,
    resolutionRecordHash: current.resolutionRecordHash,
    evaluationKey: current.evaluationKey,
    evaluationVersion: current.evaluationVersion,
    evaluationRecordHash: current.evaluationRecordHash,
    authorization: current.authorization,
    receipt: current.receipt,
    refusal: current.refusal,
    failure: current.failure,
    operation: current.operation,
  };
}

/** The order's requester: the actor who recorded version 1. The two-person rule is measured against this identity. */
async function requesterOf(store: Store, order: ExecutionOrder): Promise<string> {
  const first = await store.get<{ createdBy: string }>(
    "SELECT created_by AS \"createdBy\" FROM execution_orders WHERE tenant_id = ? AND order_key = ? AND version = 1",
    order.tenantId,
    order.orderKey,
  );
  return first?.createdBy ?? order.createdBy;
}

// ---------------------------------------------------------------------------
// Requesting an order
// ---------------------------------------------------------------------------

export interface CreateOrderInput {
  tenantId: string;
  orderKey: string;
  idempotencyKey: string;
  actionKind: unknown;
  targetKey: unknown;
  payload: unknown;
  resolutionKey: string;
  evaluationKey?: string | null;
  createdBy: string;
  nowIso: string;
}

/** The deterministic node keys a record_execution_outcome dispatch writes for an order. */
export function outcomeNodeKeys(orderKey: string): { executionKey: string; outcomeKey: string } {
  return { executionKey: `execution:${orderKey}`, outcomeKey: `outcome:${orderKey}` };
}

function assertDerivedKeysFit(orderKey: string, actionKind: ExecutionActionKind): void {
  if (actionKind !== "record_execution_outcome") return;
  const { executionKey } = outcomeNodeKeys(orderKey);
  if (executionKey.length > MAX_KEY) {
    throw new ExecutionError(
      "EXECUTION_ORDER_KEY_TOO_LONG",
      `Order key "${orderKey}" is too long for a record_execution_outcome intent: the deterministic execution node key "${executionKey}" would exceed ${MAX_KEY} characters.`,
    );
  }
}

/**
 * Request an execution order: version 1 of a new key. The bound
 * resolution must stand closed at its current version and verify
 * against its seal — a decision that is not closed, or does not
 * verify, authorizes nothing and no order is recorded against it.
 * The optional evaluation is bound by the version and hash it
 * stands at, hash-verified the same way; it informs the record and
 * authorizes nothing. The order inherits the resolution's matter.
 * The idempotency key is reserved by this order: a second order
 * carrying a used key is refused, in the domain and in the
 * database (the version-1 partial unique index).
 */
export async function createOrder(store: Store, input: CreateOrderInput): Promise<ExecutionOrder> {
  const tenantId = requireText(input.tenantId, "EXECUTION_TENANT_REQUIRED", "tenantId", 200);
  const orderKey = requireKey(input.orderKey, "EXECUTION_KEY_INVALID", "orderKey");
  const idempotencyKey = requireKey(input.idempotencyKey, "EXECUTION_IDEMPOTENCY_KEY_INVALID", "idempotencyKey");
  const intent = validateIntent({ actionKind: input.actionKind, targetKey: input.targetKey, payload: input.payload });
  assertDerivedKeysFit(orderKey, intent.actionKind);
  const createdBy = requireText(input.createdBy, "EXECUTION_ACTOR_REQUIRED", "createdBy", 200);
  const resolutionKey = requireKey(input.resolutionKey, "EXECUTION_RESOLUTION_KEY_INVALID", "resolutionKey");
  const evaluationKey =
    input.evaluationKey === null || input.evaluationKey === undefined ? null : requireKey(input.evaluationKey, "EXECUTION_EVALUATION_KEY_INVALID", "evaluationKey");

  const existing = await latestRow(store, tenantId, orderKey);
  if (existing) {
    throw new ExecutionError(
      "EXECUTION_KEY_EXISTS",
      `Execution order "${orderKey}" already exists in this institution (version ${Number(existing.version)}). Requesting is once per key; later change goes through the order's own operations, never a fresh request.`,
    );
  }
  const usedKey = await store.get<{ id: string }>(
    "SELECT id FROM execution_orders WHERE tenant_id = ? AND idempotency_key = ? AND version = 1 LIMIT 1",
    tenantId,
    idempotencyKey,
  );
  if (usedKey) {
    throw new ExecutionError(
      "EXECUTION_IDEMPOTENCY_KEY_USED",
      `Idempotency key "${idempotencyKey}" is already reserved by another order in this institution; an execution identifier is reserved once.`,
    );
  }

  const resolution = await getResolution(store, tenantId, resolutionKey);
  if (!resolution) {
    throw new ExecutionError("EXECUTION_RESOLUTION_NOT_FOUND", `No resolution "${resolutionKey}" exists in this institution; an order can only execute a recorded decision.`);
  }
  let resolutionHash: string;
  try {
    resolutionHash = resolutionVersionHash(resolution);
  } catch {
    throw new ExecutionError("EXECUTION_INTEGRITY_FAILURE", `Resolution "${resolutionKey}" (version ${resolution.version}) cannot be re-hashed from its stored fields; governed execution refuses to rely on an unverifiable record.`);
  }
  if (resolutionHash !== resolution.recordHash) {
    throw new ExecutionError("EXECUTION_INTEGRITY_FAILURE", `Resolution "${resolutionKey}" (version ${resolution.version}) does not verify against its stored record hash; governed execution refuses to rely on an unverifiable record.`);
  }
  if (resolution.state !== "closed" && resolution.state !== "closed_with_exceptions") {
    throw new ExecutionError(
      "EXECUTION_RESOLUTION_NOT_CLOSED",
      `Resolution "${resolutionKey}" stands ${resolution.state}; an order may only be requested against a closed resolution — closure is the recorded human decision this layer executes.`,
    );
  }

  let evaluationVersion: number | null = null;
  let evaluationRecordHash: string | null = null;
  if (evaluationKey !== null) {
    const evaluation = await getEvaluation(store, tenantId, evaluationKey);
    if (!evaluation) {
      throw new ExecutionError("EXECUTION_EVALUATION_NOT_FOUND", `No evaluation "${evaluationKey}" exists in this institution; an order can only cite advisory input that is recorded.`);
    }
    let evaluationHash: string;
    try {
      evaluationHash = aodaVersionHash(evaluation);
    } catch {
      throw new ExecutionError("EXECUTION_INTEGRITY_FAILURE", `Evaluation "${evaluationKey}" (version ${evaluation.version}) cannot be re-hashed from its stored fields; governed execution refuses to rely on an unverifiable record.`);
    }
    if (evaluationHash !== evaluation.recordHash) {
      throw new ExecutionError("EXECUTION_INTEGRITY_FAILURE", `Evaluation "${evaluationKey}" (version ${evaluation.version}) does not verify against its stored record hash; governed execution refuses to rely on an unverifiable record.`);
    }
    evaluationVersion = evaluation.version;
    evaluationRecordHash = evaluation.recordHash;
  }

  return writeVersion(store, {
    tenantId,
    orderKey,
    version: 1,
    lineageParentId: null,
    matterId: resolution.matterId,
    state: "requested",
    actionKind: intent.actionKind,
    targetKey: intent.targetKey,
    payload: intent.payload,
    intentHash: executionIntentHash(intent),
    idempotencyKey,
    resolutionKey,
    resolutionVersion: resolution.version,
    resolutionRecordHash: resolution.recordHash,
    evaluationKey,
    evaluationVersion,
    evaluationRecordHash,
    authorization: null,
    receipt: null,
    refusal: null,
    failure: null,
    operation: { kind: "requested", note: null, decidedBy: createdBy, decidedAt: input.nowIso },
    createdBy,
    nowIso: input.nowIso,
  });
}

// ---------------------------------------------------------------------------
// Operations on a standing order (each writes the next version)
// ---------------------------------------------------------------------------

/**
 * Authorize a requested order. Authorization is a distinct recorded
 * act by a second person: it verifies the order and its bound
 * resolution (hash + closed) at authorization time, and seals the
 * exact (version, intentHash) it authorizes into the new version.
 * The requester can never authorize their own order — the refusal
 * is recorded as an RFC-080 refused-action record before the error
 * is returned — and no role, including admin, bypasses the
 * two-person rule: the permission governs who may ask, not an
 * exception to separation of duties.
 */
export async function authorizeOrder(
  store: Store,
  input: { tenantId: string; orderKey: string; role: string; decidedBy: string; nowIso: string },
): Promise<ExecutionOrder> {
  const role = requireText(input.role, "EXECUTION_ROLE_REQUIRED", "role", 200);
  const current = await loadCurrentVerified(store, input.tenantId, input.orderKey);
  assertExecutionTransition(current.state, "authorize");
  await verifyBoundResolution(store, current);
  const requester = await requesterOf(store, current);
  if (input.decidedBy === requester) {
    await recordRefusal(store, {
      tenantId: current.tenantId,
      matterId: current.matterId,
      actorRef: input.decidedBy,
      actorClass: "human",
      attemptedAction: `authorize execution order ${current.orderKey}`,
      refusingPolicy: "aletheia.execution-order/v1",
      reasons: ["EXECUTION_SELF_AUTHORIZATION"],
      severity: "authority",
      sourceRef: current.orderKey,
      occurredAt: input.nowIso,
    });
    throw new ExecutionError(
      "EXECUTION_SELF_AUTHORIZATION",
      `The requester of order "${current.orderKey}" cannot authorize it; authorization is a second person's recorded act, and no role bypasses the two-person rule.`,
    );
  }
  const fields = carriedFields(current);
  fields.state = "authorized";
  fields.authorization = { recordedBy: input.decidedBy, role, recordedAt: input.nowIso, version: fields.version, intentHash: current.intentHash };
  fields.operation = { kind: "authorized", note: null, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

/**
 * Amend an order's intent by supersession: the new version carries
 * the replacement intent in full, returns to `requested`, and
 * carries no authorization — an intent amended after authorization
 * has no authorization, which is the no-substitution rule: what was
 * authorized is bit-for-bit what may execute, and a changed intent
 * is a new thing to authorize. The bindings and the idempotency
 * key carry forward untouched.
 */
export async function amendOrderIntent(
  store: Store,
  input: { tenantId: string; orderKey: string; actionKind: unknown; targetKey: unknown; payload: unknown; note: string; decidedBy: string; nowIso: string },
): Promise<ExecutionOrder> {
  const note = requireText(input.note, "EXECUTION_NOTE_REQUIRED", "note", MAX_TEXT, MIN_RATIONALE);
  const intent = validateIntent({ actionKind: input.actionKind, targetKey: input.targetKey, payload: input.payload });
  const current = await loadCurrentVerified(store, input.tenantId, input.orderKey);
  assertExecutionTransition(current.state, "amend");
  assertDerivedKeysFit(current.orderKey, intent.actionKind);
  const fields = carriedFields(current);
  fields.state = "requested";
  fields.actionKind = intent.actionKind;
  fields.targetKey = intent.targetKey;
  fields.payload = intent.payload;
  fields.intentHash = executionIntentHash(intent);
  fields.authorization = null;
  fields.receipt = null;
  fields.refusal = null;
  fields.failure = null;
  fields.operation = { kind: "amended", note, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

/**
 * Withdraw a requested or authorized order, with the reason
 * recorded. A withdrawn order's versions stand as history; the
 * action it carried is simply not taken, and taking it later is a
 * new order.
 */
export async function withdrawOrder(
  store: Store,
  input: { tenantId: string; orderKey: string; rationale: string; decidedBy: string; nowIso: string },
): Promise<ExecutionOrder> {
  const note = requireText(input.rationale, "EXECUTION_RATIONALE_REQUIRED", "rationale", MAX_TEXT, MIN_RATIONALE);
  const current = await loadCurrentVerified(store, input.tenantId, input.orderKey);
  assertExecutionTransition(current.state, "withdraw");
  const fields = carriedFields(current);
  fields.state = "withdrawn";
  fields.operation = { kind: "withdrawn", note, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  return writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
}

// ---------------------------------------------------------------------------
// Dispatch: the authorization gate and the controlled connectors
// ---------------------------------------------------------------------------

/**
 * Write the refused version of an order and its RFC-080
 * refused-action record, then throw the refusal's error. The
 * refusal record is written at the point of refusal; if that write
 * fails, the operation fails with it (RFC-080 semantics) — the
 * refused version stands either way, and no institutional state
 * has changed.
 */
async function refuseDispatch(
  store: Store,
  current: ExecutionOrder,
  code: string,
  message: string,
  decidedBy: string,
  nowIso: string,
): Promise<never> {
  const fields = carriedFields(current);
  fields.state = "refused";
  fields.refusal = { reasonCodes: [code], decidedBy, decidedAt: nowIso };
  fields.operation = { kind: "refused", note: message, decidedBy, decidedAt: nowIso };
  await writeVersion(store, { ...fields, createdBy: decidedBy, nowIso });
  await recordRefusal(store, {
    tenantId: current.tenantId,
    matterId: current.matterId,
    actorRef: decidedBy,
    actorClass: "human",
    attemptedAction: `dispatch execution order ${current.orderKey} (${current.actionKind} -> ${current.targetKey})`,
    refusingPolicy: "aletheia.execution-order/v1",
    reasons: [code],
    severity: "authority",
    sourceRef: current.orderKey,
    occurredAt: nowIso,
  });
  throw new ExecutionError(code, message);
}

/** Write the failed version of an order: the authorization was in order; the connector could not complete the action. */
async function failDispatch(
  store: Store,
  current: ExecutionOrder,
  errorCode: string,
  decidedBy: string,
  nowIso: string,
): Promise<ExecutionOrder> {
  const fields = carriedFields(current);
  fields.state = "failed";
  fields.failure = { errorCode, decidedBy, decidedAt: nowIso };
  fields.operation = { kind: "failed", note: null, decidedBy, decidedAt: nowIso };
  return writeVersion(store, { ...fields, createdBy: decidedBy, nowIso });
}

function errorCodeOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof (error as { code: unknown }).code === "string") {
    return (error as { code: string }).code;
  }
  return "EXECUTION_CONNECTOR_FAILED";
}

/**
 * The apply_node_version connector: the kernel itself performs the
 * institutional state change, through the graph's own domain
 * function. Confirmation is "confirmed": after writing, dispatch
 * reads the node back and verifies its stored record hash before
 * any receipt is issued — a read-back mismatch is a failed
 * dispatch, never a receipt. Idempotent application: if the target
 * node's current version already carries the intent's payload
 * hash, the action already stands applied and the receipt names
 * that standing version.
 */
async function runApplyNodeVersion(
  store: Store,
  current: ExecutionOrder,
  standing: GraphNode | null,
  decidedBy: string,
  nowIso: string,
): Promise<{ receipt: ExecutionReceipt } | { failureCode: string }> {
  const payload = current.payload as ApplyNodeVersionPayload;
  if (standing && standing.kind !== payload.kind) return { failureCode: "EXECUTION_TARGET_KIND_MISMATCH" };
  if (standing && standingContentHash(standing) === payloadContentHash(payload)) {
    return {
      receipt: {
        connectorKind: "apply_node_version",
        confirmation: "confirmed",
        nodes: [{ nodeKey: standing.nodeKey, version: standing.version, recordHash: standing.recordHash }],
        dispatchedBy: decidedBy,
        dispatchedAt: nowIso,
      },
    };
  }
  try {
    const written = await createNode(store, {
      tenantId: current.tenantId,
      nodeKey: current.targetKey,
      kind: payload.kind,
      matterId: payload.matterId,
      title: payload.title,
      summary: payload.summary,
      attributes: payload.attributes,
      sensitivity: payload.sensitivity,
      sourceRef: payload.sourceRef,
      createdBy: decidedBy,
      nowIso,
    });
    const readBack = await getNode(store, current.tenantId, current.targetKey);
    if (!readBack || readBack.version !== written.version) return { failureCode: "EXECUTION_READBACK_MISMATCH" };
    verifyGraphNodeHash(readBack, "EXECUTION_READBACK_MISMATCH");
    return {
      receipt: {
        connectorKind: "apply_node_version",
        confirmation: "confirmed",
        nodes: [{ nodeKey: readBack.nodeKey, version: readBack.version, recordHash: readBack.recordHash }],
        dispatchedBy: decidedBy,
        dispatchedAt: nowIso,
      },
    };
  } catch (error) {
    return { failureCode: errorCodeOf(error) };
  }
}

/**
 * The record_execution_outcome connector: the intervention was
 * performed outside the platform; the kernel records its durable
 * account — an Execution node and an Outcome node under
 * deterministic keys (`execution:<orderKey>`, `outcome:<orderKey>`)
 * joined by a resulted_in edge citing the intent's proof nodes.
 * Confirmation is "reported": the receipt states plainly that the
 * execution is recorded as reported by the executing actor; the
 * platform confirms only that the record was written and verifies.
 * The deterministic keys and the content comparison make a
 * re-dispatch after a partial failure converge on the same
 * records: a node already standing with this intent's content is
 * the record of this action, not a duplicate of it; a node
 * standing with different content is a divergence, and the
 * dispatch fails rather than papering over it.
 */
async function runRecordExecutionOutcome(
  store: Store,
  current: ExecutionOrder,
  decidedBy: string,
  nowIso: string,
): Promise<{ receipt: ExecutionReceipt } | { failureCode: string }> {
  const payload = current.payload as RecordExecutionOutcomePayload;
  const { executionKey, outcomeKey } = outcomeNodeKeys(current.orderKey);
  const sourceRef = `execution_orders:${current.orderKey}`;
  const planned: { nodeKey: string; kind: "execution" | "outcome"; record: OutcomeNodePayload }[] = [
    { nodeKey: executionKey, kind: "execution", record: payload.execution },
    { nodeKey: outcomeKey, kind: "outcome", record: payload.outcome },
  ];
  const nodes: ExecutionReceiptNode[] = [];
  try {
    for (const step of planned) {
      const desired = {
        kind: step.kind,
        title: step.record.title,
        summary: step.record.summary,
        sensitivity: step.record.sensitivity,
        attributes: step.record.attributes,
        matterId: current.matterId,
        sourceRef,
      };
      const standing = await getNode(store, current.tenantId, step.nodeKey);
      if (standing) {
        if (standing.kind !== step.kind) return { failureCode: "EXECUTION_TARGET_KIND_MISMATCH" };
        if (standingContentHash(standing) !== nodeContentHash(desired)) return { failureCode: "EXECUTION_OUTCOME_DIVERGED" };
        nodes.push({ nodeKey: standing.nodeKey, version: standing.version, recordHash: standing.recordHash });
        continue;
      }
      const written = await createNode(store, {
        tenantId: current.tenantId,
        nodeKey: step.nodeKey,
        kind: step.kind,
        matterId: desired.matterId,
        title: desired.title,
        summary: desired.summary,
        attributes: desired.attributes,
        sensitivity: desired.sensitivity,
        sourceRef,
        createdBy: decidedBy,
        nowIso,
      });
      nodes.push({ nodeKey: written.nodeKey, version: written.version, recordHash: written.recordHash });
    }
    const existingEdges = await listEdges(store, current.tenantId, executionKey, { edgeType: "resulted_in", direction: "out" });
    const proofSorted = [...payload.proofNodeKeys].sort();
    const alreadyRecorded = existingEdges.some(
      (edge) => edge.toNodeKey === outcomeKey && [...edge.evidence].sort().join("") === proofSorted.join(""),
    );
    if (!alreadyRecorded) {
      await createEdge(store, {
        tenantId: current.tenantId,
        edgeType: "resulted_in",
        fromNodeKey: executionKey,
        toNodeKey: outcomeKey,
        evidence: payload.proofNodeKeys,
        createdBy: decidedBy,
        nowIso,
      });
    }
    return {
      receipt: { connectorKind: "record_execution_outcome", confirmation: "reported", nodes, dispatchedBy: decidedBy, dispatchedAt: nowIso },
    };
  } catch (error) {
    return { failureCode: errorCodeOf(error) };
  }
}

export interface DispatchResult {
  order: ExecutionOrder;
  receipt: ExecutionReceipt | null;
  /** True when the order already stood executed and the recorded receipt was returned without acting again. */
  idempotentReplay: boolean;
}

/**
 * Dispatch an order. The gate runs in order, inside the operation,
 * and any failure writes the refused version (plus the RFC-080
 * record) and changes no institutional state:
 *
 * 1. The order verifies and stands `authorized`.
 * 2. The authorization on record binds this version and this
 *    intent hash — an intent amended after authorization has no
 *    authorization (the no-substitution rule).
 * 3. The bound resolution still verifies and stands closed at the
 *    bound version.
 * 4. A bound evaluation still verifies (advisory input is still
 *    evidence).
 * 5. Scope: the order's matter and the target's matter, where both
 *    are recorded, agree.
 * 6. The authorizer is not the requester, re-checked from the
 *    sealed fields.
 *
 * A connector failure after the gate — the authorization was in
 * order; the action could not be completed — writes the `failed`
 * version with the error code and returns it; it is not a refusal
 * and no receipt is issued.
 */
export async function dispatchOrder(
  store: Store,
  input: { tenantId: string; orderKey: string; decidedBy: string; nowIso: string },
): Promise<DispatchResult> {
  const current = await loadCurrentVerified(store, input.tenantId, input.orderKey);
  if (current.state === "executed") {
    return { order: current, receipt: current.receipt, idempotentReplay: true };
  }
  if (current.state === "refused" || current.state === "failed" || current.state === "withdrawn") {
    throw new ExecutionError(
      "EXECUTION_ORDER_TERMINAL",
      `This order is ${current.state}; dispatch is not possible. Its history stands — a new action is a new order.`,
    );
  }

  // 1. State.
  if (current.state !== "authorized") {
    await refuseDispatch(store, current, "EXECUTION_NOT_AUTHORIZED", `Order "${current.orderKey}" stands ${current.state}; only an authorized order may be dispatched.`, input.decidedBy, input.nowIso);
  }
  // 2. The authorization binds this version and this intent.
  const authorization = current.authorization;
  if (!authorization || authorization.version !== current.version || authorization.intentHash !== current.intentHash) {
    await refuseDispatch(
      store,
      current,
      "EXECUTION_AUTHORIZATION_STALE",
      `The authorization on record for order "${current.orderKey}" does not bind this version and intent; what was authorized is bit-for-bit what may execute, and this intent was not it.`,
      input.decidedBy,
      input.nowIso,
    );
  }
  // 3. The bound resolution still verifies and stands closed.
  try {
    await verifyBoundResolution(store, current);
  } catch (error) {
    if (error instanceof ExecutionError && error.code === "EXECUTION_AUTHORIZATION_SOURCE_INVALID") {
      await refuseDispatch(store, current, error.code, error.message, input.decidedBy, input.nowIso);
    }
    throw error;
  }
  // 4. A bound evaluation still verifies.
  if (current.evaluationKey !== null) {
    try {
      await verifyBoundEvaluation(store, current);
    } catch (error) {
      if (error instanceof ExecutionError && error.code === "EXECUTION_EVALUATION_SOURCE_INVALID") {
        await refuseDispatch(store, current, error.code, error.message, input.decidedBy, input.nowIso);
      }
      throw error;
    }
  }
  // 5. Scope.
  const standingTarget = await getNode(store, current.tenantId, current.targetKey);
  const targetMatter =
    current.actionKind === "apply_node_version"
      ? ((current.payload as ApplyNodeVersionPayload).matterId ?? standingTarget?.matterId ?? null)
      : (standingTarget?.matterId ?? null);
  if (current.matterId !== null && targetMatter !== null && current.matterId !== targetMatter) {
    await refuseDispatch(
      store,
      current,
      "EXECUTION_SCOPE_MISMATCH",
      `Order "${current.orderKey}" belongs to matter "${current.matterId}" but its target stands in matter "${targetMatter}"; an action authorized for one target may not be substituted with an action affecting another.`,
      input.decidedBy,
      input.nowIso,
    );
  }
  // 6. The authorizer is not the requester, from the sealed fields.
  const requester = await requesterOf(store, current);
  if ((authorization as ExecutionAuthorization).recordedBy === requester) {
    await refuseDispatch(
      store,
      current,
      "EXECUTION_SELF_AUTHORIZATION",
      `The authorization on record for order "${current.orderKey}" was recorded by its requester; the two-person rule admits no such authorization.`,
      input.decidedBy,
      input.nowIso,
    );
  }

  const outcome =
    current.actionKind === "apply_node_version"
      ? await runApplyNodeVersion(store, current, standingTarget, input.decidedBy, input.nowIso)
      : await runRecordExecutionOutcome(store, current, input.decidedBy, input.nowIso);
  if ("failureCode" in outcome) {
    const failed = await failDispatch(store, current, outcome.failureCode, input.decidedBy, input.nowIso);
    return { order: failed, receipt: null, idempotentReplay: false };
  }
  const fields = carriedFields(current);
  fields.state = "executed";
  fields.receipt = outcome.receipt;
  fields.operation = { kind: "executed", note: null, decidedBy: input.decidedBy, decidedAt: input.nowIso };
  const executed = await writeVersion(store, { ...fields, createdBy: input.decidedBy, nowIso: input.nowIso });
  return { order: executed, receipt: outcome.receipt, idempotentReplay: false };
}

// ---------------------------------------------------------------------------
// Reconciliation (a read — it writes nothing)
// ---------------------------------------------------------------------------

/**
 * Re-verify an executed order's receipt against standing graph
 * state: every node the receipt names must still stand at the
 * recorded version, with a record hash that matches the receipt
 * and recomputes from the node's own fields. Reconciliation
 * computes its answer at request time and records nothing — a
 * written reconciliation would be a record whose own staleness
 * then needs reconciling.
 */
export async function reconcileOrder(store: Store, input: { tenantId: string; orderKey: string }): Promise<ExecutionReconciliation> {
  const current = await loadCurrentVerified(store, input.tenantId, input.orderKey);
  if (current.state !== "executed" || current.receipt === null) {
    throw new ExecutionError("EXECUTION_NOT_EXECUTED", `Order "${current.orderKey}" stands ${current.state}; only an executed order carries a receipt to reconcile.`);
  }
  const items: ExecutionReconciliationItem[] = [];
  for (const entry of current.receipt.nodes) {
    const versions = await listNodeVersions(store, current.tenantId, entry.nodeKey);
    const standing = versions.find((node) => node.version === entry.version);
    if (!standing) {
      items.push({ nodeKey: entry.nodeKey, version: entry.version, recordHash: entry.recordHash, status: "missing" });
      continue;
    }
    let status: ExecutionReconciliationItem["status"] = "verified";
    if (standing.recordHash !== entry.recordHash) {
      status = "hash_mismatch";
    } else {
      try {
        verifyGraphNodeHash(standing, "EXECUTION_INTEGRITY_FAILURE");
      } catch {
        status = "hash_mismatch";
      }
    }
    items.push({ nodeKey: entry.nodeKey, version: entry.version, recordHash: entry.recordHash, status });
  }
  return {
    orderKey: current.orderKey,
    state: current.state,
    confirmation: current.receipt.confirmation,
    consistent: items.every((item) => item.status === "verified"),
    items,
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The latest version of an order, or null when the tenant holds no such key. */
export async function getOrder(store: Store, tenantId: string, orderKey: string): Promise<ExecutionOrder | null> {
  const row = await latestRow(store, tenantId, orderKey);
  return row ? parseOrder(row) : null;
}

/** Every recorded version of an order, oldest first — the full lineage. */
export async function listOrderVersions(store: Store, tenantId: string, orderKey: string): Promise<ExecutionOrder[]> {
  const rows = await store.all<ExecutionRow>(
    `SELECT ${EXECUTION_COLUMNS} FROM execution_orders WHERE tenant_id = ? AND order_key = ? ORDER BY version`,
    tenantId,
    orderKey,
  );
  return rows.map(parseOrder);
}

/** Latest version of every order in the tenant, optionally filtered by state, matter, or bound resolution. */
export async function listOrders(
  store: Store,
  tenantId: string,
  filters: { state?: string; matterId?: string; resolutionKey?: string } = {},
): Promise<ExecutionOrder[]> {
  if (filters.state !== undefined && !(EXECUTION_STATES as readonly string[]).includes(filters.state)) {
    throw new ExecutionError("EXECUTION_STATE_INVALID", `state must be one of: ${EXECUTION_STATES.join(", ")}.`);
  }
  let sql = `SELECT ${EXECUTION_COLUMNS} FROM execution_orders AS o WHERE o.tenant_id = ? AND o.version = (SELECT MAX(version) FROM execution_orders WHERE tenant_id = o.tenant_id AND order_key = o.order_key)`;
  const params: string[] = [tenantId];
  if (filters.state !== undefined) {
    sql += " AND o.state = ?";
    params.push(filters.state);
  }
  if (filters.matterId !== undefined) {
    sql += " AND o.matter_id = ?";
    params.push(filters.matterId);
  }
  if (filters.resolutionKey !== undefined) {
    sql += " AND o.resolution_key = ?";
    params.push(filters.resolutionKey);
  }
  sql += " ORDER BY o.order_key";
  const rows = await store.all<ExecutionRow>(sql, ...params);
  return rows.map(parseOrder);
}
