// Explicit release-authorization state machine + binding validation (v22).
//
// A gate PERMIT is a decision about a snapshot. An *authorization* is the
// durable, single-use, tightly bound grant that decision mints: it names the
// matter, tenant, actor, operation, resource (+ revision), policy
// (id + version + canonical definition digest), evidence digest, action
// digest, issuance/expiry, a unique authorization id, and execution
// restrictions. Nothing may execute without one, and one may only ever
// authorize the exact thing it was minted for.
//
// This module is PURE: no I/O, no clock reads (time is a parameter), no
// imports from the server. The same transition table is enforced a second
// time at the persistence boundary by the DB trigger in
// migrations/pg/011_v22_authorization_tenant.sql (and the SQLite mirror in
// migrations/009_v22_authorization_tenant.sql), so even a caller that
// bypasses this module cannot move an authorization illegally in the DB.
//
// Lifecycle:
//   draft -> evidence_pending -> evaluation_pending -> authorized
//     -> executing -> executed -> released -> verified
//   denied / failed / revoked are terminal. A denied or failed attempt never
//   becomes executable again: a new attempt mints a NEW authorization id.
//   In particular there is NO edge from any unauthorized state (draft,
//   evidence_pending, evaluation_pending, denied, failed, revoked) to
//   executing, executed, released or verified.

export type AuthorizationState =
  | "draft"
  | "evidence_pending"
  | "evaluation_pending"
  | "denied"
  | "authorized"
  | "executing"
  | "executed"
  | "released"
  | "verified"
  | "failed"
  | "revoked";

export const AUTHORIZATION_STATES: readonly AuthorizationState[] = Object.freeze([
  "draft",
  "evidence_pending",
  "evaluation_pending",
  "denied",
  "authorized",
  "executing",
  "executed",
  "released",
  "verified",
  "failed",
  "revoked",
]);

/** Legal edges. Anything not listed here is illegal and must fail closed. */
export const AUTHORIZATION_TRANSITIONS: Readonly<Record<AuthorizationState, readonly AuthorizationState[]>> = Object.freeze({
  draft: Object.freeze(["evidence_pending", "denied", "failed"] as AuthorizationState[]),
  evidence_pending: Object.freeze(["evaluation_pending", "denied", "failed", "revoked"] as AuthorizationState[]),
  evaluation_pending: Object.freeze(["authorized", "denied", "failed", "revoked"] as AuthorizationState[]),
  denied: Object.freeze([] as AuthorizationState[]),
  authorized: Object.freeze(["executing", "revoked", "failed"] as AuthorizationState[]),
  executing: Object.freeze(["executed", "failed"] as AuthorizationState[]),
  executed: Object.freeze(["released"] as AuthorizationState[]),
  released: Object.freeze(["verified"] as AuthorizationState[]),
  verified: Object.freeze([] as AuthorizationState[]),
  failed: Object.freeze([] as AuthorizationState[]),
  revoked: Object.freeze([] as AuthorizationState[]),
});

/**
 * Reachability analysis (v23 Phase 8, F15, ADR 050; evidence:
 * tests/unit/phase8-f15.test.ts pins this classification).
 *
 * - "persisted": states a production code path actually writes to
 *   `release_authorizations`. The gate (execution-pg.ts) mints
 *   `authorized` directly from a PERMIT (deriveAuthorizationFromGateEvaluation)
 *   or flips the minted record to `denied` on a DENY, and consumption moves
 *   it `authorized -> executing -> executed` in the same transaction.
 * - "in-memory": `draft` exists only via newDraftAuthorization;
 *   insertAuthorizationPg refuses to persist a record without an
 *   evaluation id, so a draft can never authorize anything.
 * - "model-only": states no production code path sets today. They stay
 *   because this module is the normative lifecycle the DB triggers in
 *   migrations/pg/011 and migrations/009 mirror exactly: evidence_pending /
 *   evaluation_pending name the pre-decision stages a future staged gate
 *   would persist; released / verified name the post-execution stages the
 *   export/verification records currently carry under their own types;
 *   failed / revoked are the fail-closed terminal outcomes for a minted
 *   authorization whose execution fails or whose key/policy is revoked
 *   before consumption. Removing them would fork the code table from the
 *   trigger tables and silently narrow the model; ADR 050 records the
 *   decision to keep and document them instead.
 */
export const AUTHORIZATION_STATE_REACHABILITY: Readonly<Record<AuthorizationState, "persisted" | "in-memory" | "model-only">> = Object.freeze({
  draft: "in-memory",
  evidence_pending: "model-only",
  evaluation_pending: "model-only",
  denied: "persisted",
  authorized: "persisted",
  executing: "persisted",
  executed: "persisted",
  released: "model-only",
  verified: "model-only",
  failed: "model-only",
  revoked: "model-only",
});

export const AUTHORIZATION_TERMINAL_STATES: ReadonlySet<AuthorizationState> = new Set([
  "denied",
  "failed",
  "revoked",
  "verified",
]);

export type AuthorizationOperation = "execute" | "dispatch";

export interface ExecutionRestrictions {
  /** Maximum number of executions this authorization permits. Always 1: authorizations are single-use. */
  maxExecutions: 1;
  /** Origins allowed to consume this authorization (e.g. ["api"], ["dispatcher"]). Empty/absent = any origin is NOT permitted: the caller must name at least one. */
  allowedOrigins: string[];
}

export interface AuthorizationBinding {
  authorizationId: string;
  /** Evaluation this authorization was minted from (unique per authorization). */
  evaluationId: string;
  matterId: string;
  tenantId: string;
  actorId: string;
  operation: AuthorizationOperation;
  /** The protected resource: the action id. */
  resourceId: string;
  resourceRevision: number;
  policyId: string;
  policyVersion: number;
  /** SHA-256 of the canonical JSON of the policy definition in force. */
  policyDefinitionHash: string;
  /** SHA-256 of the canonical JSON of the gate input snapshot (evidence digest). */
  evidenceDigest: string;
  /** SHA-256 of the exact action payload (action digest). */
  actionDigest: string;
  issuedAt: string;
  expiresAt: string;
  executionRestrictions: ExecutionRestrictions;
}

export interface AuthorizationRecord extends AuthorizationBinding {
  state: AuthorizationState;
  executionId: string | null;
  consumedAt: string | null;
  executionsUsed: number;
  createdAt: string;
  updatedAt: string;
}

export class AuthorizationTransitionError extends Error {
  readonly code = "AUTHORIZATION_TRANSITION_ILLEGAL";
  constructor(
    readonly from: AuthorizationState,
    readonly to: AuthorizationState,
  ) {
    super(`Illegal authorization transition: ${from} -> ${to}. No execution may follow an unauthorized state.`);
    this.name = "AuthorizationTransitionError";
  }
}

/** True exactly when `to` is a legal successor of `from`. */
export function canTransition(from: AuthorizationState, to: AuthorizationState): boolean {
  return (AUTHORIZATION_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * Move an authorization to a new state, enforcing the transition table.
 * Returns a new record (the input is not mutated). Throws
 * AuthorizationTransitionError on any illegal edge. Consumption bookkeeping
 * is applied by the caller: moving into `executed` must also set
 * executionId/consumedAt/executionsUsed — use `consumeAuthorization()`.
 */
export function transitionAuthorization(
  auth: AuthorizationRecord,
  to: AuthorizationState,
  nowIso: string,
): AuthorizationRecord {
  if (!canTransition(auth.state, to)) {
    throw new AuthorizationTransitionError(auth.state, to);
  }
  return { ...auth, state: to, updatedAt: nowIso };
}

export interface Consumption {
  executionId: string;
  consumedAt: string;
}

/**
 * Consume an `authorized` authorization for one execution: the only legal
 * path into execution is authorized -> executing -> executed, and this
 * helper performs both edges atomically (in memory; the persistence layer
 * must persist both in the same transaction as the execution row). A second
 * call on the same record throws: authorizations are single-use.
 */
export function consumeAuthorization(
  auth: AuthorizationRecord,
  consumption: Consumption,
): AuthorizationRecord {
  const executing = transitionAuthorization(auth, "executing", consumption.consumedAt);
  const executed: AuthorizationRecord = {
    ...transitionAuthorization(executing, "executed", consumption.consumedAt),
    executionId: consumption.executionId,
    consumedAt: consumption.consumedAt,
    executionsUsed: 1,
  };
  return executed;
}

const HEX64 = /^[0-9a-f]{64}$/;
const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

function parseMs(v: string): number | null {
  if (!ISO_MS.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

export interface ExpectedAuthorizationContext {
  matterId: string;
  tenantId: string;
  actorId: string;
  operation: AuthorizationOperation;
  resourceId: string;
  resourceRevision: number;
  policyId: string;
  policyVersion: number;
  policyDefinitionHash: string;
  evidenceDigest: string;
  actionDigest: string;
  origin: string;
}

export interface BindingValidation {
  valid: boolean;
  reasons: string[];
}

/**
 * Validate that an authorization record is usable for exactly the execution
 * described by `expected`, right now. Fail-closed: any missing/malformed
 * field, any mismatch, any expiry, any prior consumption, or any state
 * other than `authorized` yields valid: false with a specific reason code.
 * `nowMs` is epoch milliseconds (the caller owns the clock).
 */
export function validateAuthorizationBinding(
  auth: AuthorizationRecord | null | undefined,
  expected: ExpectedAuthorizationContext,
  nowMs: number,
): BindingValidation {
  const reasons: string[] = [];
  if (!auth || typeof auth !== "object") return { valid: false, reasons: ["AUTHORIZATION_MISSING"] };

  // Shape: every binding field must be present and well-formed. A malformed
  // record is not "close enough" — it is unusable.
  if (!isNonEmptyString(auth.authorizationId)) reasons.push("AUTHORIZATION_ID_MISSING");
  if (!isNonEmptyString(auth.evaluationId)) reasons.push("AUTHORIZATION_EVALUATION_MISSING");
  if (!isNonEmptyString(auth.matterId)) reasons.push("AUTHORIZATION_MATTER_MISSING");
  if (!isNonEmptyString(auth.tenantId)) reasons.push("AUTHORIZATION_TENANT_MISSING");
  if (!isNonEmptyString(auth.actorId)) reasons.push("AUTHORIZATION_ACTOR_MISSING");
  if (auth.operation !== "execute" && auth.operation !== "dispatch") reasons.push("AUTHORIZATION_OPERATION_INVALID");
  if (!isNonEmptyString(auth.resourceId)) reasons.push("AUTHORIZATION_RESOURCE_MISSING");
  if (!Number.isSafeInteger(auth.resourceRevision) || auth.resourceRevision < 1) reasons.push("AUTHORIZATION_REVISION_INVALID");
  if (!isNonEmptyString(auth.policyId)) reasons.push("AUTHORIZATION_POLICY_MISSING");
  if (!Number.isSafeInteger(auth.policyVersion) || auth.policyVersion < 1) reasons.push("AUTHORIZATION_POLICY_VERSION_INVALID");
  if (typeof auth.policyDefinitionHash !== "string" || !HEX64.test(auth.policyDefinitionHash)) reasons.push("AUTHORIZATION_POLICY_DIGEST_INVALID");
  if (typeof auth.evidenceDigest !== "string" || !HEX64.test(auth.evidenceDigest)) reasons.push("AUTHORIZATION_EVIDENCE_DIGEST_INVALID");
  if (typeof auth.actionDigest !== "string" || !HEX64.test(auth.actionDigest)) reasons.push("AUTHORIZATION_ACTION_DIGEST_INVALID");
  const issuedMs = typeof auth.issuedAt === "string" ? parseMs(auth.issuedAt) : null;
  const expiresMs = typeof auth.expiresAt === "string" ? parseMs(auth.expiresAt) : null;
  if (issuedMs === null) reasons.push("AUTHORIZATION_ISSUED_AT_INVALID");
  if (expiresMs === null) reasons.push("AUTHORIZATION_EXPIRES_AT_INVALID");
  if (
    !auth.executionRestrictions ||
    auth.executionRestrictions.maxExecutions !== 1 ||
    !Array.isArray(auth.executionRestrictions.allowedOrigins) ||
    auth.executionRestrictions.allowedOrigins.length === 0
  ) {
    reasons.push("AUTHORIZATION_RESTRICTIONS_INVALID");
  }
  if (reasons.length > 0) return { valid: false, reasons };

  // State: only `authorized` may execute, and only once.
  if (auth.state !== "authorized") reasons.push(`AUTHORIZATION_STATE_${auth.state.toUpperCase()}`);
  if (auth.executionsUsed !== 0 || auth.consumedAt !== null || auth.executionId !== null) {
    reasons.push("AUTHORIZATION_ALREADY_CONSUMED");
  }

  // Time window: not yet valid, or expired, is not usable.
  if (issuedMs !== null && nowMs < issuedMs) reasons.push("AUTHORIZATION_NOT_YET_VALID");
  if (expiresMs !== null && nowMs >= expiresMs) reasons.push("AUTHORIZATION_EXPIRED");

  // Binding: every dimension must match the execution being attempted.
  // A mismatch is a different authorization, not this one.
  if (auth.matterId !== expected.matterId) reasons.push("AUTHORIZATION_WRONG_MATTER");
  if (auth.tenantId !== expected.tenantId) reasons.push("AUTHORIZATION_WRONG_TENANT");
  if (auth.actorId !== expected.actorId) reasons.push("AUTHORIZATION_WRONG_ACTOR");
  if (auth.operation !== expected.operation) reasons.push("AUTHORIZATION_WRONG_OPERATION");
  if (auth.resourceId !== expected.resourceId) reasons.push("AUTHORIZATION_WRONG_RESOURCE");
  if (auth.resourceRevision !== expected.resourceRevision) reasons.push("AUTHORIZATION_STALE_REVISION");
  if (auth.policyId !== expected.policyId || auth.policyVersion !== expected.policyVersion) {
    reasons.push("AUTHORIZATION_POLICY_VERSION_MISMATCH");
  }
  if (auth.policyDefinitionHash !== expected.policyDefinitionHash) reasons.push("AUTHORIZATION_POLICY_DIGEST_MISMATCH");
  if (auth.evidenceDigest !== expected.evidenceDigest) reasons.push("AUTHORIZATION_EVIDENCE_CHANGED");
  if (auth.actionDigest !== expected.actionDigest) reasons.push("AUTHORIZATION_ACTION_CHANGED");
  if (!auth.executionRestrictions.allowedOrigins.includes(expected.origin)) {
    reasons.push("AUTHORIZATION_ORIGIN_NOT_ALLOWED");
  }
  return { valid: reasons.length === 0, reasons };
}

export interface GateEvaluationBindingInput {
  evaluationId: string;
  matterId: string;
  tenantId: string;
  actorId: string;
  operation: AuthorizationOperation;
  actionId: string;
  actionRevision: number;
  policyId: string;
  policyVersion: number;
  policyDefinitionHash: string;
  /** recordHash(inputSnapshot) — the evidence digest. */
  evidenceDigest: string;
  /** The action's payload hash — the action digest. */
  actionDigest: string;
  issuedAt: string;
  /** Expiry of the earliest-expiring approval the PERMIT rests on. */
  expiresAt: string;
  allowedOrigins: string[];
}

/**
 * Mint the binding for a fresh PERMIT evaluation. The record starts in
 * state `authorized` (the evaluation IS the authorization decision) and is
 * single-use; the caller persists it in the same transaction as the
 * evaluation and the execution.
 */
export function deriveAuthorizationFromGateEvaluation(
  input: GateEvaluationBindingInput,
  authorizationId: string,
): AuthorizationRecord {
  return {
    authorizationId,
    evaluationId: input.evaluationId,
    matterId: input.matterId,
    tenantId: input.tenantId,
    actorId: input.actorId,
    operation: input.operation,
    resourceId: input.actionId,
    resourceRevision: input.actionRevision,
    policyId: input.policyId,
    policyVersion: input.policyVersion,
    policyDefinitionHash: input.policyDefinitionHash,
    evidenceDigest: input.evidenceDigest,
    actionDigest: input.actionDigest,
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
    executionRestrictions: { maxExecutions: 1, allowedOrigins: [...input.allowedOrigins] },
    state: "authorized",
    executionId: null,
    consumedAt: null,
    executionsUsed: 0,
    createdAt: input.issuedAt,
    updatedAt: input.issuedAt,
  };
}

/** A fresh authorization for a request that has not yet gathered evidence. */
export function newDraftAuthorization(
  authorizationId: string,
  partial: Pick<AuthorizationBinding, "matterId" | "tenantId" | "actorId" | "operation" | "resourceId" | "resourceRevision">,
  nowIso: string,
): AuthorizationRecord {
  return {
    authorizationId,
    evaluationId: "",
    matterId: partial.matterId,
    tenantId: partial.tenantId,
    actorId: partial.actorId,
    operation: partial.operation,
    resourceId: partial.resourceId,
    resourceRevision: partial.resourceRevision,
    policyId: "",
    policyVersion: 0,
    policyDefinitionHash: "0".repeat(64),
    evidenceDigest: "0".repeat(64),
    actionDigest: "0".repeat(64),
    issuedAt: nowIso,
    expiresAt: nowIso,
    executionRestrictions: { maxExecutions: 1, allowedOrigins: [] },
    state: "draft",
    executionId: null,
    consumedAt: null,
    executionsUsed: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
