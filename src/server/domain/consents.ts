// Client consent records. Consent is recorded by staff with a reference to the underlying evidence
// (signed form, recorded call, portal confirmation). Revocation is a separate append-only record and
// takes effect immediately for every later gate evaluation, including dispatch-time re-checks.

import { ACTION_TYPES } from "../../../core/policy.js";
import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, forbidden, newId, notFound } from "../util.js";
import { normalizeRecipient, type Recipient } from "./actions.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { appendRecordToLogStore } from "../proofspine/transparency-log-pg.js";
import { getMatterRowAsync } from "./matters.js";
import { tenantOfMatterAsync } from "../tenancy.js";

export const CONSENT_METHODS = ["written", "electronic", "verbal_recorded"] as const;

export interface ConsentRecord {
  schema: "aletheia.consent/v1";
  id: string;
  matterId: string;
  subjectName: string;
  scope: string[];
  recipient: Recipient | null;
  method: (typeof CONSENT_METHODS)[number];
  evidenceReference: string;
  grantedAt: string;
  expiresAt: string | null;
  recordedBy: string;
  recordedAt: string;
}

export interface ConsentRevocationRecord {
  schema: "aletheia.consent-revocation/v1";
  id: string;
  consentId: string;
  matterId: string;
  revokedBy: string;
  reason: string;
  revokedAt: string;
}

// ---------------------------------------------------------------------------
// Async-only (v21 Postgres cutover, V18-OPS-001, ADR 010): every function
// here runs on `app.store` (Postgres by default; SqliteStore fallback)
// with SERIALIZABLE transactions and the async event append
// (appendEventStore). The sync SQLite variants were deleted in v21; there
// is no sync path left in this file.
// ---------------------------------------------------------------------------
export async function recordConsentAsync(
  app: AppContext,
  matterId: string,
  input: {
    subjectName: string;
    scope: string[];
    recipient: Recipient | null;
    method: (typeof CONSENT_METHODS)[number];
    evidenceReference: string;
    grantedAt: string | null;
    expiresAt: string | null;
  },
  actor: Actor & { userId: string },
): Promise<ConsentRecord & { recordHash: string }> {
  const db = app.store;
  const now = app.clock.now();
  const scope = [...new Set(input.scope)].sort();
  if (scope.length === 0 || scope.some((s) => !(ACTION_TYPES as readonly string[]).includes(s))) {
    throw badRequest("INVALID_SCOPE", "Consent scope must list one or more known action types.");
  }
  const grantedAt = input.grantedAt ? new Date(input.grantedAt) : now;
  if (Number.isNaN(grantedAt.getTime())) throw badRequest("INVALID_DATE", "grantedAt is not a valid date.");
  if (grantedAt.getTime() > now.getTime() + 60_000) throw badRequest("INVALID_DATE", "Consent cannot be recorded as granted in the future.");
  let expiresAt: string | null = null;
  if (input.expiresAt) {
    const e = new Date(input.expiresAt);
    if (Number.isNaN(e.getTime()) || e <= grantedAt) throw badRequest("INVALID_DATE", "expiresAt must be a valid date after grantedAt.");
    expiresAt = e.toISOString();
  }
  const subjectName = input.subjectName.trim();
  const evidenceReference = input.evidenceReference.trim();
  if (!subjectName || subjectName.length > 200) throw badRequest("INVALID_SUBJECT", "The person giving consent must be named.");
  if (!evidenceReference || evidenceReference.length > 500) throw badRequest("EVIDENCE_REFERENCE_REQUIRED", "Reference the evidence of consent (form ID, call record, …).");
  return await db.transaction(async (tx) => {
    if ((await getMatterRowAsync(tx, matterId)).status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
    const record: ConsentRecord = {
      schema: "aletheia.consent/v1",
      id: newId("cns"),
      matterId,
      subjectName,
      scope,
      recipient: input.recipient ? normalizeRecipient(input.recipient) : null,
      method: input.method,
      evidenceReference,
      grantedAt: grantedAt.toISOString(),
      expiresAt,
      recordedBy: actor.userId,
      recordedAt: now.toISOString(),
    };
    const sealed = sealRecord(record);
    await tx.run("INSERT INTO consents (id, matter_id, record_json, record_hash, created_at, tenant_id) VALUES (?, ?, ?, ?, ?, ?)", record.id, matterId, sealed.json, sealed.hash, record.recordedAt, await tenantOfMatterAsync(tx, matterId));
    await appendRecordToLogStore(tx, { recordKind: "consent", recordId: record.id, recordHash: sealed.hash, nowIso: record.recordedAt });
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "consent.recorded",
      actor,
      occurredAt: record.recordedAt,
      subjectHash: sealed.hash,
      payload: { consentId: record.id, recordHash: sealed.hash, scope },
    });
    return { ...record, recordHash: sealed.hash };
  });
}
export async function revokeConsentAsync(app: AppContext, consentId: string, reason: string, actor: Actor & { userId: string }): Promise<ConsentRevocationRecord & { recordHash: string }> {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const row = await tx.get<{ matter_id: string; record_json: string }>("SELECT matter_id, record_json FROM consents WHERE id = ?", consentId);
    if (!row) throw notFound("Consent");
    // v22 (D8): authorship check, mirroring revokeApprovalAsync — only the
    // staff member who recorded the consent can revoke it. Any other holder
    // of `consents.revoke` gets 403, and a record whose authorship cannot be
    // established (corrupt/unparseable) fails closed the same way.
    let recordedBy: unknown = null;
    try {
      recordedBy = (JSON.parse(row.record_json) as ConsentRecord).recordedBy;
    } catch {
      recordedBy = null;
    }
    if (typeof recordedBy !== "string" || recordedBy === "" || recordedBy !== actor.userId) {
      throw forbidden("Only the staff member who recorded this consent can revoke it.");
    }
    if ((await getMatterRowAsync(tx, row.matter_id)).status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed; its consent records can no longer change.");
    if (await tx.get("SELECT 1 FROM consent_revocations WHERE consent_id = ?", consentId)) throw conflict("ALREADY_REVOKED", "This consent has already been revoked.");
    const record: ConsentRevocationRecord = {
      schema: "aletheia.consent-revocation/v1",
      id: newId("crv"),
      consentId,
      matterId: row.matter_id,
      revokedBy: actor.userId,
      reason: reason.trim().slice(0, 1000),
      revokedAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run(
      "INSERT INTO consent_revocations (id, consent_id, matter_id, record_json, record_hash, created_at, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      record.id,
      consentId,
      row.matter_id,
      sealed.json,
      sealed.hash,
      now,
      await tenantOfMatterAsync(tx, row.matter_id),
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(row.matter_id),
      type: "consent.revoked",
      actor,
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { consentId, revocationId: record.id, recordHash: sealed.hash },
    });
    return { ...record, recordHash: sealed.hash };
  });
}
export async function listConsentsAsync(app: AppContext, matterId: string) {
  const db = app.store;
  const now = nowIso(app);
  const rows = await db.all<{ id: string; record_json: string; record_hash: string }>("SELECT id, record_json, record_hash FROM consents WHERE matter_id = ? ORDER BY created_at, rowid", matterId);
  const out = [];
  for (const row of rows) {
    const { record, valid } = openRecord<ConsentRecord>(row.record_json, row.record_hash);
    const rev = await db.get<{ record_json: string }>("SELECT record_json FROM consent_revocations WHERE consent_id = ?", row.id);
    const revocation = rev ? (JSON.parse(rev.record_json) as ConsentRevocationRecord) : null;
    const status = revocation ? "revoked" : record.expiresAt && record.expiresAt <= now ? "expired" : record.grantedAt > now ? "not_yet_valid" : "active";
    out.push({ ...record, recordHash: row.record_hash, integrityVerified: valid, revocation, status });
  }
  return out;
}
