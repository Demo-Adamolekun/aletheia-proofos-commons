// Redaction review. A reviewer looks at the exact payload (bound by hash), sees every automated
// finding, and either clears it (acknowledging each non-blocking finding) or requires changes.
// Findings in a policy's blocking categories cannot be cleared; they must be redacted first.

import { scanForEvidence, scanText } from "../../../core/redaction-scan.js";
import { type AppContext, nowIso } from "../context.js";
import { matterScope } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, forbidden, newId, notFound } from "../util.js";
import { getActivePolicyAsync } from "./policies.js";
import type { SessionUser } from "../auth/users.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { appendRecordToLogStore } from "../proofspine/transparency-log-pg.js";
import { getActionRowAsync } from "./actions.js";
import { tenantOfMatterAsync } from "../tenancy.js";
import { getContentAsync } from "./contents.js";
import { assertionRequiredAsync, verifyDecisionAssertionAsync, type DecisionAssertion } from "../auth/approval-assertion.js";
import { stepUpStateAsync } from "../auth/stepup.js";
import { AppError } from "../util.js";

export interface RedactionReviewRecord {
  schema: "aletheia.redaction-review/v1";
  id: string;
  matterId: string;
  actionId: string;
  actionRevision: number;
  payloadHash: string;
  reviewerId: string;
  reviewerRolesAtDecision: string[];
  decision: "cleared" | "changes_required";
  findingsAtReview: { category: string; fingerprint: string }[];
  acknowledgedFingerprints: string[];
  notes: string;
  createdAt: string;
  /** Authentication methods the reviewer's session had used (F10). */
  authMethods?: string[];
  /** The reviewer's own WebAuthn assertion over this review (F12). */
  assertion?: DecisionAssertion;
}

/** Async mirror of listRedactionReviews on the v21 store (Postgres by default). */
export async function listRedactionReviewsAsync(db: Store | TxStore, actionId: string) {
  return (await db.all<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM redaction_reviews WHERE action_id = ? ORDER BY created_at, rowid", actionId))
    .map((row) => {
      const { record, valid } = openRecord<RedactionReviewRecord>(row.record_json, row.record_hash);
      return { ...record, recordHash: row.record_hash, integrityVerified: valid };
    });
}

// ---------------------------------------------------------------------------
// Async-only (v21 Postgres cutover, V18-OPS-001, ADR 010): every function
// here runs on `app.store` (Postgres by default; SqliteStore fallback)
// with SERIALIZABLE transactions and the async event append
// (appendEventStore). The sync SQLite variants were deleted in v21; there
// is no sync path left in this file.
// ---------------------------------------------------------------------------
export async function findingsForActionAsync(app: AppContext, actionId: string) {
  const db = app.store;
  const action = await getActionRowAsync(db, actionId);
  const content = await getContentAsync(db, action.payload_hash);
  if (!content) throw notFound("Action content");
  let blocking: string[] = [];
  try {
    blocking = (await getActivePolicyAsync(db)).definition.actionRules[action.action_type]?.redaction.blockingCategories ?? [];
  } catch {
    blocking = [];
  }
  return scanText(content.body).map((f) => ({ ...f, blocking: blocking.includes(f.category) }));
}
export async function recordRedactionReviewAsync(
  app: AppContext,
  actionId: string,
  input: { expectedRevision: number; decision: "cleared" | "changes_required"; acknowledgedFingerprints: string[]; notes: string; assertion?: DecisionAssertion },
  user: SessionUser,
): Promise<RedactionReviewRecord & { recordHash: string }> {
  const db = app.store;
  const now = nowIso(app);
  const sessionMethods = (await stepUpStateAsync(app, user.sessionId)).authMethods;
  // F10+F12: the record's auth methods are the session's methods PLUS the
  // decision's own assertion when one was carried — the assertion IS a
  // webauthn authentication for this decision.
  const authMethods = input.assertion ? [...new Set([...sessionMethods, "webauthn"])] : sessionMethods;
  return await db.transaction(async (tx) => {
    const action = await getActionRowAsync(tx, actionId);
    if (action.status !== "draft" && action.status !== "submitted") throw conflict("ACTION_NOT_REVIEWABLE", "Only draft or submitted actions can be reviewed.");
    if (action.revision !== input.expectedRevision) throw conflict("STALE_REVISION", `This action is now at revision ${action.revision}. Review the current text.`);
    if (action.proposed_by === user.id) throw conflict("SELF_REVIEW_NOT_PERMITTED", "You proposed this action, so you cannot perform its redaction review.");
    const policy = await getActivePolicyAsync(tx);
    const rule = policy.definition.actionRules[action.action_type];
    if (!rule) throw conflict("ACTION_TYPE_NOT_PERMITTED", "The active policy does not permit this action type.");
    if (!rule.redaction.reviewerRoles.some((r) => user.roles.includes(r as never))) {
      throw forbidden(`Under the active policy, redaction reviews for this action require one of these roles: ${rule.redaction.reviewerRoles.join(", ")}.`);
    }
    const content = await getContentAsync(tx, action.payload_hash);
    if (!content || !content.intact) throw conflict("CONTENT_INTEGRITY_FAILURE", "The stored document failed its integrity check.");
    const findings = scanForEvidence(content.body);
    const fingerprints = findings.map((f) => f.fingerprint);
    const acknowledged = [...new Set(input.acknowledgedFingerprints)].sort();
    const unknown = acknowledged.filter((fp) => !fingerprints.includes(fp));
    if (unknown.length > 0) throw badRequest("UNKNOWN_FINDINGS", "Some acknowledged findings do not exist in the current text.", { unknown });
    if (input.decision === "cleared") {
      const blocking = findings.filter((f) => rule.redaction.blockingCategories.includes(f.category)).map((f) => f.fingerprint);
      if (blocking.length > 0) {
        throw conflict("BLOCKING_FINDINGS_PRESENT", "The text still contains findings this policy never allows to be released. Ask the proposer to redact them.", { blocking });
      }
      const missing = fingerprints.filter((fp) => !acknowledged.includes(fp));
      if (missing.length > 0) throw badRequest("FINDINGS_NOT_ACKNOWLEDGED", "Acknowledge every finding before clearing the document.", { missing });
    }
    // F12: verify (or require) the reviewer's assertion over THIS review.
    const binding = { kind: "redaction-review" as const, actionId, actionRevision: action.revision, payloadHash: action.payload_hash, decision: input.decision, reviewerId: user.id };
    if (input.assertion) {
      await verifyDecisionAssertionAsync(app, binding, input.assertion);
    } else if (await assertionRequiredAsync(app, user.id)) {
      throw new AppError(400, "APPROVER_ASSERTION_REQUIRED", "This reviewer has a passkey (or policy requires one): the review must carry the reviewer's WebAuthn assertion over the decision digest.");
    }
    const record: RedactionReviewRecord = {
      schema: "aletheia.redaction-review/v1",
      id: newId("rdr"),
      matterId: action.matter_id,
      actionId,
      actionRevision: action.revision,
      payloadHash: action.payload_hash,
      reviewerId: user.id,
      reviewerRolesAtDecision: [...user.roles].sort(),
      decision: input.decision,
      findingsAtReview: findings,
      acknowledgedFingerprints: acknowledged,
      notes: input.notes.trim().slice(0, 2000),
      createdAt: now,
      authMethods: [...authMethods].sort(),
      ...(input.assertion ? { assertion: input.assertion } : {}),
    };
    const sealed = sealRecord(record);
    await tx.run(
      `INSERT INTO redaction_reviews (id, matter_id, action_id, action_revision, payload_hash, reviewer_id, decision, record_json, record_hash, created_at, tenant_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      record.id,
      record.matterId,
      actionId,
      record.actionRevision,
      record.payloadHash,
      user.id,
      record.decision,
      sealed.json,
      sealed.hash,
      now,
      await tenantOfMatterAsync(tx, record.matterId),
    );
    await appendRecordToLogStore(tx, { recordKind: "redaction_review", recordId: record.id, recordHash: sealed.hash, nowIso: now });
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(action.matter_id),
      type: "redaction_review.recorded",
      actor: { kind: "user", userId: user.id },
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { reviewId: record.id, actionId, revision: action.revision, decision: record.decision, recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}
