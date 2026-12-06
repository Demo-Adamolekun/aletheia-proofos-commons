// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// External Reviewer Access Grants (RFC-076): a time-boxed, scope-limited
// access grant for a named outside reviewer, where every exercise of the
// grant is itself recorded — allowed accesses as receipts, refused ones
// as refusal records in the Refused Action Record field shape (RFC-080).
//
// A grant confers read access only. It can never satisfy an approval,
// consent, or gate requirement, and it composes with — never replaces —
// tenant and ACL checks. Issuance fails closed: no grant without an
// expiry, no grant with an unbounded matter scope, no grant to a user
// who does not exist in the tenant, and no grant naming a matter that
// does not exist in the tenant.

import type { Store } from "../db/store.js";
import { recordRefusal as recordUnifiedRefusal, severityForGrantReason } from "../domain/refused-actions.js";
import { newId } from "../util.js";

export type ArtifactScope = "metadata_only" | "redacted_bundle" | "specific_artifacts";
export const ARTIFACT_SCOPES: readonly ArtifactScope[] = ["metadata_only", "redacted_bundle", "specific_artifacts"];

/** Scope classes are ordered: a grant for a wider class covers narrower exercises. */
const SCOPE_RANK: Readonly<Record<ArtifactScope, number>> = {
  metadata_only: 1,
  redacted_bundle: 2,
  specific_artifacts: 3,
};

export type GrantStatus = "active" | "revoked";

export interface ReviewerAccessGrant {
  grantId: string;
  tenantId: string;
  reviewerUserId: string;
  matterScope: string[];
  artifactScope: ArtifactScope;
  issuedBy: string;
  issuedAt: string;
  expiresAt: string;
  status: GrantStatus;
  revokedBy: string | null;
  revokedAt: string | null;
}

export interface AccessReceipt {
  receiptId: string;
  grantId: string;
  tenantId: string;
  artifactRef: string;
  scopeExercised: ArtifactScope;
  accessedAt: string;
}

export interface AccessRefusal {
  refusalId: string;
  grantId: string;
  tenantId: string;
  actorRef: string;
  actorClass: "external_reviewer" | "human";
  attemptedAction: string;
  refusingPolicy: string;
  reasons: string[];
  occurredAt: string;
}

export type AccessRefusalReason =
  | "NOT_THE_NAMED_REVIEWER"
  | "GRANT_REVOKED"
  | "GRANT_EXPIRED"
  | "MATTER_OUT_OF_SCOPE"
  | "SCOPE_EXCEEDS_GRANT";

export type AccessDecision = { allowed: true } | { allowed: false; reason: AccessRefusalReason };

export class ReviewerGrantError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ReviewerGrantError";
    this.code = code;
  }
}

export const REFUSING_POLICY = "RFC-076 external reviewer access grant";

/**
 * The pure access decision. Boundary semantics: an exercise exactly at
 * expiresAt is expired (the grant covers [issuedAt, expiresAt)).
 */
export function evaluateAccess(
  grant: Pick<ReviewerAccessGrant, "status" | "expiresAt" | "matterScope" | "artifactScope">,
  input: { matterId: string; requestedScope: ArtifactScope; nowIso: string },
): AccessDecision {
  if (grant.status !== "active") return { allowed: false, reason: "GRANT_REVOKED" };
  if (input.nowIso >= grant.expiresAt) return { allowed: false, reason: "GRANT_EXPIRED" };
  if (!grant.matterScope.includes(input.matterId)) return { allowed: false, reason: "MATTER_OUT_OF_SCOPE" };
  if (SCOPE_RANK[input.requestedScope] > SCOPE_RANK[grant.artifactScope]) return { allowed: false, reason: "SCOPE_EXCEEDS_GRANT" };
  return { allowed: true };
}

interface GrantRow {
  id: string;
  tenantId: string;
  reviewerUserId: string;
  matterScope: string;
  artifactScope: string;
  issuedBy: string;
  issuedAt: string;
  expiresAt: string;
  status: string;
  revokedBy: string | null;
  revokedAt: string | null;
}

// Column aliases in this module's SELECTs are double-quoted on purpose:
// PostgreSQL folds unquoted identifiers to lowercase, so AS tenantId
// returns the key "tenantid" and every camelCase field reads back
// undefined (SQLite preserves the case, which hid this until PG).
const GRANT_COLUMNS =
  "id, tenant_id AS \"tenantId\", reviewer_user_id AS \"reviewerUserId\", matter_scope AS \"matterScope\", artifact_scope AS \"artifactScope\", issued_by AS \"issuedBy\", issued_at AS \"issuedAt\", expires_at AS \"expiresAt\", status, revoked_by AS \"revokedBy\", revoked_at AS \"revokedAt\"";

function parseGrant(row: GrantRow): ReviewerAccessGrant {
  let matterScope: unknown;
  try {
    matterScope = JSON.parse(row.matterScope);
  } catch {
    throw new ReviewerGrantError("GRANT_RECORD_CORRUPT", `Stored reviewer access grant ${row.id} has an unparseable matter scope.`);
  }
  if (!Array.isArray(matterScope) || matterScope.some((m) => typeof m !== "string")) {
    throw new ReviewerGrantError("GRANT_RECORD_CORRUPT", `Stored reviewer access grant ${row.id} has a malformed matter scope.`);
  }
  return {
    grantId: row.id,
    tenantId: row.tenantId,
    reviewerUserId: row.reviewerUserId,
    matterScope: matterScope as string[],
    artifactScope: row.artifactScope as ArtifactScope,
    issuedBy: row.issuedBy,
    issuedAt: row.issuedAt,
    expiresAt: row.expiresAt,
    status: row.status as GrantStatus,
    revokedBy: row.revokedBy,
    revokedAt: row.revokedAt,
  };
}

/** Tenant ids a user belongs to, with the same default-tenant rule the learning routes use. */
async function tenantIdsFor(store: Store, userId: string): Promise<string[]> {
  const memberships = await store.all<{ tenant_id: string }>("SELECT tenant_id FROM user_tenants WHERE user_id = ? ORDER BY tenant_id", userId);
  return memberships.length > 0 ? memberships.map((m) => m.tenant_id) : ["default"];
}

export interface IssueGrantInput {
  tenantId: string;
  reviewerUserId: string;
  matterScope: string[];
  artifactScope: ArtifactScope;
  expiresAt: string;
  issuedBy: string;
  nowIso: string;
}

/** Issue a grant. Every validation failure is a refusal to issue — there is no partial grant. */
export async function issueReviewerGrant(store: Store, input: IssueGrantInput): Promise<ReviewerAccessGrant> {
  if (!(ARTIFACT_SCOPES as readonly string[]).includes(input.artifactScope)) {
    throw new ReviewerGrantError("GRANT_SCOPE_CLASS_INVALID", `artifactScope must be one of: ${ARTIFACT_SCOPES.join(", ")}.`);
  }
  if (!Array.isArray(input.matterScope) || input.matterScope.length === 0 || input.matterScope.some((m) => typeof m !== "string" || m.length === 0)) {
    throw new ReviewerGrantError("GRANT_MATTER_SCOPE_REQUIRED", "A grant must name an explicit, non-empty set of matters. Unbounded grants do not exist.");
  }
  const expiresMs = Date.parse(input.expiresAt);
  if (Number.isNaN(expiresMs)) {
    throw new ReviewerGrantError("GRANT_EXPIRY_INVALID", "expiresAt must be an ISO-8601 timestamp. A grant without an expiry cannot be issued.");
  }
  if (expiresMs <= Date.parse(input.nowIso)) {
    throw new ReviewerGrantError("GRANT_EXPIRY_IN_PAST", "expiresAt must be in the future. An already-expired grant cannot be issued.");
  }
  const reviewer = await store.get<{ id: string }>("SELECT id FROM users WHERE id = ?", input.reviewerUserId);
  if (!reviewer) {
    throw new ReviewerGrantError("GRANT_REVIEWER_NOT_FOUND", "The named reviewer does not exist. Grants are issued to named accounts only.");
  }
  const reviewerTenants = await tenantIdsFor(store, input.reviewerUserId);
  if (!reviewerTenants.includes(input.tenantId)) {
    throw new ReviewerGrantError("GRANT_REVIEWER_NOT_IN_TENANT", "The named reviewer does not belong to that institution; a grant cannot cross tenant boundaries.");
  }
  for (const matterId of input.matterScope) {
    const matter = await store.get<{ id: string }>("SELECT id FROM matters WHERE id = ? AND tenant_id = ?", matterId, input.tenantId);
    if (!matter) {
      throw new ReviewerGrantError("GRANT_MATTER_NOT_FOUND", `Matter ${matterId} does not exist in that institution; a grant cannot name it.`);
    }
  }
  const grantId = newId("grant");
  await store.run(
    "INSERT INTO reviewer_access_grants (id, tenant_id, reviewer_user_id, matter_scope, artifact_scope, issued_by, issued_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')",
    grantId,
    input.tenantId,
    input.reviewerUserId,
    JSON.stringify(input.matterScope),
    input.artifactScope,
    input.issuedBy,
    input.nowIso,
    new Date(expiresMs).toISOString(),
  );
  const grant = await getReviewerGrant(store, input.tenantId, grantId);
  if (!grant) throw new ReviewerGrantError("GRANT_RECORD_CORRUPT", "The grant was written but could not be read back.");
  return grant;
}

export async function getReviewerGrant(store: Store, tenantId: string, grantId: string): Promise<ReviewerAccessGrant | null> {
  const row = await store.get<GrantRow>(`SELECT ${GRANT_COLUMNS} FROM reviewer_access_grants WHERE tenant_id = ? AND id = ?`, tenantId, grantId);
  return row ? parseGrant(row) : null;
}

export async function listReviewerGrants(store: Store, tenantId: string): Promise<ReviewerAccessGrant[]> {
  const rows = await store.all<GrantRow>(`SELECT ${GRANT_COLUMNS} FROM reviewer_access_grants WHERE tenant_id = ? ORDER BY issued_at DESC`, tenantId);
  return rows.map(parseGrant);
}

/** Revoke a grant. Revocation is immediate and is itself a recorded state change. Idempotent. */
export async function revokeReviewerGrant(
  store: Store,
  input: { tenantId: string; grantId: string; revokedBy: string; nowIso: string },
): Promise<ReviewerAccessGrant | null> {
  const grant = await getReviewerGrant(store, input.tenantId, input.grantId);
  if (!grant) return null;
  if (grant.status === "active") {
    await store.run(
      "UPDATE reviewer_access_grants SET status = 'revoked', revoked_by = ?, revoked_at = ? WHERE tenant_id = ? AND id = ? AND status = 'active'",
      input.revokedBy,
      input.nowIso,
      input.tenantId,
      input.grantId,
    );
    return getReviewerGrant(store, input.tenantId, input.grantId);
  }
  return grant;
}

export interface ExerciseAccessInput {
  tenantId: string;
  grantId: string;
  actorUserId: string;
  matterId: string;
  artifactRef: string;
  requestedScope: ArtifactScope;
  nowIso: string;
}

export type ExerciseAccessResult = { allowed: true; receipt: AccessReceipt } | { allowed: false; reason: AccessRefusalReason; refusal: AccessRefusal };

/**
 * Exercise a grant: the enforcement point. Only the named reviewer may
 * exercise their own grant. An allowed exercise writes a receipt; a
 * refused exercise writes a refusal record. If the record cannot be
 * written, this function throws — the exercise fails, never silently
 * succeeds unrecorded.
 */
export async function exerciseReviewerAccess(store: Store, input: ExerciseAccessInput): Promise<ExerciseAccessResult> {
  const grant = await getReviewerGrant(store, input.tenantId, input.grantId);
  if (!grant) {
    throw new ReviewerGrantError("GRANT_NOT_FOUND", "No such reviewer access grant in that institution.");
  }
  const recordRefusal = async (reason: AccessRefusalReason): Promise<AccessRefusal> => {
    const refusal: AccessRefusal = {
      refusalId: newId("refusal"),
      grantId: grant.grantId,
      tenantId: input.tenantId,
      actorRef: input.actorUserId,
      actorClass: input.actorUserId === grant.reviewerUserId ? "external_reviewer" : "human",
      attemptedAction: `read ${input.artifactRef} at scope ${input.requestedScope} on matter ${input.matterId}`,
      refusingPolicy: REFUSING_POLICY,
      reasons: [reason],
      occurredAt: input.nowIso,
    };
    await store.run(
      "INSERT INTO reviewer_access_refusals (id, grant_id, tenant_id, actor_ref, actor_class, attempted_action, refusing_policy, reasons, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      refusal.refusalId,
      refusal.grantId,
      refusal.tenantId,
      refusal.actorRef,
      refusal.actorClass,
      refusal.attemptedAction,
      refusal.refusingPolicy,
      JSON.stringify(refusal.reasons),
      refusal.occurredAt,
    );
    // RFC-080 unification: the same refusal is written to the cross-cutting
    // Refused Action Record, linked back to this grant refusal by sourceRef.
    // A failure of either write fails the exercise — a refusal is never
    // left half-recorded.
    await recordUnifiedRefusal(store, {
      tenantId: refusal.tenantId,
      matterId: input.matterId,
      actorRef: refusal.actorRef,
      actorClass: refusal.actorClass,
      attemptedAction: refusal.attemptedAction,
      refusingPolicy: refusal.refusingPolicy,
      reasons: refusal.reasons,
      severity: severityForGrantReason(reason),
      sourceRef: refusal.refusalId,
      occurredAt: refusal.occurredAt,
    });
    return refusal;
  };
  if (input.actorUserId !== grant.reviewerUserId) {
    const refusal = await recordRefusal("NOT_THE_NAMED_REVIEWER");
    return { allowed: false, reason: "NOT_THE_NAMED_REVIEWER", refusal };
  }
  const decision = evaluateAccess(grant, { matterId: input.matterId, requestedScope: input.requestedScope, nowIso: input.nowIso });
  if (!decision.allowed) {
    const refusal = await recordRefusal(decision.reason);
    return { allowed: false, reason: decision.reason, refusal };
  }
  const receipt: AccessReceipt = {
    receiptId: newId("receipt"),
    grantId: grant.grantId,
    tenantId: input.tenantId,
    artifactRef: input.artifactRef,
    scopeExercised: input.requestedScope,
    accessedAt: input.nowIso,
  };
  await store.run(
    "INSERT INTO reviewer_access_receipts (id, grant_id, tenant_id, artifact_ref, scope_exercised, accessed_at) VALUES (?, ?, ?, ?, ?, ?)",
    receipt.receiptId,
    receipt.grantId,
    receipt.tenantId,
    receipt.artifactRef,
    receipt.scopeExercised,
    receipt.accessedAt,
  );
  return { allowed: true, receipt };
}

export async function listAccessReceipts(store: Store, tenantId: string, grantId: string): Promise<AccessReceipt[]> {
  const rows = await store.all<{ id: string; grantId: string; tenantId: string; artifactRef: string; scopeExercised: string; accessedAt: string }>(
    "SELECT id, grant_id AS \"grantId\", tenant_id AS \"tenantId\", artifact_ref AS \"artifactRef\", scope_exercised AS \"scopeExercised\", accessed_at AS \"accessedAt\" FROM reviewer_access_receipts WHERE tenant_id = ? AND grant_id = ? ORDER BY accessed_at",
    tenantId,
    grantId,
  );
  return rows.map((r) => ({ receiptId: r.id, grantId: r.grantId, tenantId: r.tenantId, artifactRef: r.artifactRef, scopeExercised: r.scopeExercised as ArtifactScope, accessedAt: r.accessedAt }));
}

export async function listAccessRefusals(store: Store, tenantId: string, grantId: string): Promise<AccessRefusal[]> {
  const rows = await store.all<{ id: string; grantId: string; tenantId: string; actorRef: string; actorClass: string; attemptedAction: string; refusingPolicy: string; reasons: string; occurredAt: string }>(
    "SELECT id, grant_id AS \"grantId\", tenant_id AS \"tenantId\", actor_ref AS \"actorRef\", actor_class AS \"actorClass\", attempted_action AS \"attemptedAction\", refusing_policy AS \"refusingPolicy\", reasons, occurred_at AS \"occurredAt\" FROM reviewer_access_refusals WHERE tenant_id = ? AND grant_id = ? ORDER BY occurred_at",
    tenantId,
    grantId,
  );
  return rows.map((r) => ({
    refusalId: r.id,
    grantId: r.grantId,
    tenantId: r.tenantId,
    actorRef: r.actorRef,
    actorClass: r.actorClass as AccessRefusal["actorClass"],
    attemptedAction: r.attemptedAction,
    refusingPolicy: r.refusingPolicy,
    reasons: JSON.parse(r.reasons) as string[],
    occurredAt: r.occurredAt,
  }));
}
