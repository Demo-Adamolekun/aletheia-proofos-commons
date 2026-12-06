// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Refused Action Records (RFC-080): one append-only, cross-cutting record
// of every denied consequential action, written by the refusing subsystem
// at the point of refusal — the release gate (a persisted DENY
// evaluation), reviewer access grants (a refused exercise), and release
// dispatch (a replay refusal). Before this record type the refusals were
// scattered across evaluations, dispatcher state, and grant tables; an
// auditor asking "show me everything the system refused, and why" now has
// a single answer.
//
// Write-failure semantics (RFC-080): if the refusal record cannot be
// written, the *operation* fails — the refusal itself always stands. The
// writers below therefore never catch a write error: recordRefusal
// throws, and the surrounding transaction aborts with it.
//
// Content discipline: identifiers and hashes only. attemptedAction names
// the attempted operation and its target identifiers; reasons are the
// refusing subsystem's reason codes. Length caps are enforced at write
// time so a refusal record can never become a channel for document
// bodies or claim text. The table itself is append-only in the database
// (migration 025 / pg 030 triggers), not by convention.

import type { Store, TxStore } from "../db/store.js";
import { newId } from "../util.js";

export type RefusalActorClass = "human" | "advisor" | "system" | "external_reviewer";
export const REFUSAL_ACTOR_CLASSES: readonly RefusalActorClass[] = ["human", "advisor", "system", "external_reviewer"];

export type RefusalSeverity = "informational" | "policy" | "authority";
export const REFUSAL_SEVERITIES: readonly RefusalSeverity[] = ["informational", "policy", "authority"];

export interface RefusedActionRecord {
  refusalId: string;
  tenantId: string;
  matterId: string | null;
  actorRef: string;
  actorClass: RefusalActorClass;
  attemptedAction: string;
  refusingPolicy: string;
  reasons: string[];
  severity: RefusalSeverity;
  /** Identifier of the refusing subsystem's own record (grant refusal, gate evaluation, execution), where one exists. */
  sourceRef: string | null;
  occurredAt: string;
}

export interface RecordRefusalInput {
  tenantId: string;
  matterId?: string | null;
  actorRef: string;
  actorClass: RefusalActorClass;
  attemptedAction: string;
  refusingPolicy: string;
  reasons: string[];
  severity: RefusalSeverity;
  sourceRef?: string | null;
  occurredAt: string;
}

export class RefusalRecordError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "RefusalRecordError";
    this.code = code;
  }
}

const MAX_ATTEMPTED_ACTION = 500;
const MAX_REFUSING_POLICY = 200;
const MAX_ACTOR_REF = 200;
const MAX_REASON = 200;
const MAX_REASONS = 50;

function requireBounded(value: unknown, code: string, field: string, max: number): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length === 0) throw new RefusalRecordError(code, `${field} is required. A refusal record without it proves nothing.`);
  if (text.length > max) {
    throw new RefusalRecordError(code, `${field} exceeds ${max} characters. Refusal records carry identifiers and reason codes only, never document bodies or claim text.`);
  }
  return text;
}

/**
 * Validate and normalize a refusal for writing. Pure: the same checks run
 * for every refusing subsystem, so a malformed refusal fails identically
 * wherever it originates.
 */
/** A validated refusal with the nullable fields normalized to null. */
export type ValidatedRefusalInput = Omit<RecordRefusalInput, "matterId" | "sourceRef"> & {
  matterId: string | null;
  sourceRef: string | null;
};

export function validateRefusalInput(input: RecordRefusalInput): ValidatedRefusalInput {
  if (!(REFUSAL_ACTOR_CLASSES as readonly string[]).includes(input.actorClass)) {
    throw new RefusalRecordError("REFUSAL_ACTOR_CLASS_INVALID", `actorClass must be one of: ${REFUSAL_ACTOR_CLASSES.join(", ")}.`);
  }
  if (!(REFUSAL_SEVERITIES as readonly string[]).includes(input.severity)) {
    throw new RefusalRecordError("REFUSAL_SEVERITY_INVALID", `severity must be one of: ${REFUSAL_SEVERITIES.join(", ")}.`);
  }
  if (!Array.isArray(input.reasons) || input.reasons.length === 0) {
    throw new RefusalRecordError("REFUSAL_REASONS_REQUIRED", "A refusal record must carry at least one reason code from the refusing subsystem.");
  }
  if (input.reasons.length > MAX_REASONS) {
    throw new RefusalRecordError("REFUSAL_REASONS_TOO_MANY", `A refusal record carries at most ${MAX_REASONS} reason codes.`);
  }
  const reasons = input.reasons.map((r) => requireBounded(r, "REFUSAL_REASON_INVALID", "Each reason", MAX_REASON));
  if (typeof input.occurredAt !== "string" || Number.isNaN(Date.parse(input.occurredAt))) {
    throw new RefusalRecordError("REFUSAL_TIME_INVALID", "occurredAt must be an ISO-8601 timestamp.");
  }
  return {
    tenantId: requireBounded(input.tenantId, "REFUSAL_TENANT_REQUIRED", "tenantId", MAX_ACTOR_REF),
    matterId: input.matterId ?? null,
    actorRef: requireBounded(input.actorRef, "REFUSAL_ACTOR_REQUIRED", "actorRef", MAX_ACTOR_REF),
    actorClass: input.actorClass,
    attemptedAction: requireBounded(input.attemptedAction, "REFUSAL_ACTION_REQUIRED", "attemptedAction", MAX_ATTEMPTED_ACTION),
    refusingPolicy: requireBounded(input.refusingPolicy, "REFUSAL_POLICY_REQUIRED", "refusingPolicy", MAX_REFUSING_POLICY),
    reasons,
    severity: input.severity,
    sourceRef: input.sourceRef ?? null,
    occurredAt: input.occurredAt,
  };
}

/**
 * Gate-denial severity: a denial whose reasons turn on *who* acted —
 * self-approval, an unauthorized or inactive approver, a revoked or
 * rejected approval — is an authority refusal; every other gate denial is
 * a policy refusal (the action failed the policy's conditions).
 */
const AUTHORITY_GATE_REASONS: ReadonlySet<string> = new Set([
  "APPROVAL_SELF_APPROVAL",
  "APPROVER_NOT_AUTHORIZED",
  "APPROVER_INACTIVE",
  "APPROVAL_REVOKED",
  "APPROVAL_REJECTED",
]);

export function severityForGateReasons(reasons: readonly string[]): RefusalSeverity {
  return reasons.some((r) => AUTHORITY_GATE_REASONS.has(r)) ? "authority" : "policy";
}

/** Grant-exercise severity, mirroring severityForGateReasons: a refusal that turns on who acted is an authority refusal. */
export function severityForGrantReason(reason: string): RefusalSeverity {
  return reason === "NOT_THE_NAMED_REVIEWER" ? "authority" : "policy";
}

type RunStore = Store | TxStore;

// Aliases are double-quoted on purpose: PostgreSQL folds unquoted aliases
// to lowercase, which would silently empty the camelCase fields on the PG
// store; both engines preserve a quoted alias exactly.
const REFUSAL_COLUMNS =
  "id, tenant_id AS \"tenantId\", matter_id AS \"matterId\", actor_ref AS \"actorRef\", actor_class AS \"actorClass\", attempted_action AS \"attemptedAction\", refusing_policy AS \"refusingPolicy\", reasons, severity, source_ref AS \"sourceRef\", occurred_at AS \"occurredAt\"";

interface RefusalRow {
  id: string;
  tenantId: string;
  matterId: string | null;
  actorRef: string;
  actorClass: string;
  attemptedAction: string;
  refusingPolicy: string;
  reasons: string;
  severity: string;
  sourceRef: string | null;
  occurredAt: string;
}

function parseRefusal(row: RefusalRow): RefusedActionRecord {
  let reasons: unknown;
  try {
    reasons = JSON.parse(row.reasons);
  } catch {
    throw new RefusalRecordError("REFUSAL_RECORD_CORRUPT", `Stored refusal record ${row.id} has unparseable reasons.`);
  }
  if (!Array.isArray(reasons) || reasons.some((r) => typeof r !== "string")) {
    throw new RefusalRecordError("REFUSAL_RECORD_CORRUPT", `Stored refusal record ${row.id} has malformed reasons.`);
  }
  return {
    refusalId: row.id,
    tenantId: row.tenantId,
    matterId: row.matterId,
    actorRef: row.actorRef,
    actorClass: row.actorClass as RefusalActorClass,
    attemptedAction: row.attemptedAction,
    refusingPolicy: row.refusingPolicy,
    reasons: reasons as string[],
    severity: row.severity as RefusalSeverity,
    sourceRef: row.sourceRef,
    occurredAt: row.occurredAt,
  };
}

/**
 * Write one refusal record. Throws on any failure — validation or
 * storage — so the refusing operation aborts rather than completing with
 * its refusal unrecorded (RFC-080 write-failure semantics).
 */
export async function recordRefusal(store: RunStore, rawInput: RecordRefusalInput): Promise<RefusedActionRecord> {
  const input = validateRefusalInput(rawInput);
  const record: RefusedActionRecord = { refusalId: newId("refusal"), ...input };
  await store.run(
    "INSERT INTO refused_action_records (id, tenant_id, matter_id, actor_ref, actor_class, attempted_action, refusing_policy, reasons, severity, source_ref, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    record.refusalId,
    record.tenantId,
    record.matterId,
    record.actorRef,
    record.actorClass,
    record.attemptedAction,
    record.refusingPolicy,
    JSON.stringify(record.reasons),
    record.severity,
    record.sourceRef,
    record.occurredAt,
  );
  return record;
}

export interface ListRefusalsFilter {
  matterId?: string | null;
  severity?: RefusalSeverity;
  actorClass?: RefusalActorClass;
  limit?: number;
}

/** Tenant-wide refusal list, newest first — the auditor's single answer to "what did the system refuse, and why". */
export async function listRefusals(store: RunStore, tenantId: string, filter: ListRefusalsFilter = {}): Promise<RefusedActionRecord[]> {
  const clauses = ["tenant_id = ?"];
  const params: (string | number | null)[] = [tenantId];
  if (filter.matterId !== undefined) {
    if (filter.matterId === null) clauses.push("matter_id IS NULL");
    else {
      clauses.push("matter_id = ?");
      params.push(filter.matterId);
    }
  }
  if (filter.severity) {
    clauses.push("severity = ?");
    params.push(filter.severity);
  }
  if (filter.actorClass) {
    clauses.push("actor_class = ?");
    params.push(filter.actorClass);
  }
  const limit = Math.min(Math.max(filter.limit ?? 200, 1), 1000);
  const rows = await store.all<RefusalRow>(
    `SELECT ${REFUSAL_COLUMNS} FROM refused_action_records WHERE ${clauses.join(" AND ")} ORDER BY occurred_at DESC, id DESC LIMIT ${limit}`,
    ...params,
  );
  return rows.map(parseRefusal);
}

/** All refusals recorded against one matter, newest first. */
export async function listRefusalsForMatter(store: RunStore, tenantId: string, matterId: string): Promise<RefusedActionRecord[]> {
  return listRefusals(store, tenantId, { matterId, limit: 1000 });
}
