// Retention policy and legal holds (V18-OPS-006).
//
// Rules enforced here:
//   * A matter may have at most one active hold. Placing a second hold is a 409.
//   * A hold is released by recording released_at/released_by; the row is never
//     deleted (migration 004 trigger).
//   * Retention: closed-matter records are retained for `retain_years` (default 7)
//     from the matter's last update. `purgeEligible` is the decision input for
//     purgeMatterContentAsync() below: a purge refuses unless the matter is closed,
//     the retention window has passed, and no hold is active.
//   * Placing, releasing, policy changes and purges are recorded as system
//     events so the audit trail shows who held/purged what, when.
//
// Async-only (v21 full cutover): every function here runs on `app.store`
// (Postgres by default; SqliteStore fallback) with SERIALIZABLE transactions
// and the async event append (appendEventStore). The synchronous SQLite
// variants were deleted in v21; there is no sync path left in this file.
//
// Purge / crypto-shredding (v21 prodops, V18-OPS-006):
//   purgeMatterContentAsync() destroys a matter's CONTENT — the plaintext body in
//   `contents` and the envelope in `content_envelopes`, which holds the only
//   copy of the per-content data-encryption key (DEK, fresh random per item,
//   wrapped under the operator KEK; see src/server/crypto/envelope.ts).
//   Deleting the envelope row destroys the wrapped DEK, and deleting the
//   contents row destroys the plaintext: without either, the bytes are
//   unrecoverable (AES-256-GCM, no other copy is kept). The SIGNED HASHES
//   are kept: actions.payload_hash, action_revisions / recommendations
//   record hashes, event payload hashes and manifest entries all stay, so
//   an evidence package exported BEFORE the purge still verifies afterwards
//   (the verifier checks hashes and signatures, not live content rows).
//   What is NOT deleted: matters, actions, recommendations, revisions,
//   approvals, consents, evaluations, receipts, ledger records, manifests
//   and events — the evidence trail stays append-only.
//
//   Why the purge drops triggers: `contents` and `content_envelopes` are
//   append-only by trigger in both trees (migrations 001/004), so a plain
//   DELETE is refused by design. A purge is an exceptional, separately
//   authorised operator action, not a normal write: the purge runs inside
//   ONE transaction that drops the two no-change triggers, deletes the
//   content rows, recreates the triggers VERBATIM from the migrations, and
//   verifies they exist again before committing. Any failure rolls the
//   whole transaction back, triggers included. The purge event is recorded
//   in the same transaction. The trigger SQL is duplicated here
//   deliberately (with its migration source cited) so the purge is
//   self-contained and auditable; if a migration changes a trigger, this
//   function MUST be updated with it — see the comment on the constants.
//   On Postgres the purge MUST run as the migrator role (DDL + DELETE on
//   append-only tables are revoked for aletheia_app by 008); as the app
//   role it fails with 42501 and nothing changes.

import type { AppContext } from "../context.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { SYSTEM_SCOPE, type Actor } from "../events.js";
import { AppError, badRequest, conflict, newId, notFound } from "../util.js";
import { getMatterRowAsync } from "./matters.js";

export interface LegalHold {
  id: string;
  matterId: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  releasedAt: string | null;
  releasedBy: string | null;
}

interface HoldRow {
  id: string;
  matter_id: string;
  reason: string;
  created_by: string;
  created_at: string;
  released_at: string | null;
  released_by: string | null;
}

function toHold(row: HoldRow): LegalHold {
  return {
    id: row.id,
    matterId: row.matter_id,
    reason: row.reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
    releasedAt: row.released_at,
    releasedBy: row.released_by,
  };
}

/** Async mirror of the old activeHold: the active hold for a matter, if any. */
export async function activeHoldAsync(db: Store | TxStore, matterId: string): Promise<LegalHold | null> {
  const row = await db.get<HoldRow>("SELECT * FROM legal_holds WHERE matter_id = ? AND released_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1", matterId);
  return row ? toHold(row) : null;
}

export async function listLegalHoldsAsync(db: Store | TxStore, matterId?: string): Promise<LegalHold[]> {
  const rows = matterId
    ? await db.all<HoldRow>("SELECT * FROM legal_holds WHERE matter_id = ? ORDER BY created_at DESC, rowid DESC", matterId)
    : await db.all<HoldRow>("SELECT * FROM legal_holds ORDER BY created_at DESC, rowid DESC LIMIT 200");
  return rows.map(toHold);
}

export async function placeLegalHoldAsync(app: AppContext, matterId: string, reason: string, actor: Actor): Promise<LegalHold> {
  if (!reason.trim()) throw badRequest("REASON_REQUIRED", "A legal hold needs a reason.");
  await getMatterRowAsync(app.store, matterId);
  const now = app.clock.now().toISOString();
  let hold: LegalHold | undefined;
  await app.store.transaction(async (tx) => {
    if (await activeHoldAsync(tx, matterId)) throw conflict("LEGAL_HOLD_ACTIVE", "This matter is already under a legal hold.");
    const id = newId("hld");
    await tx.run("INSERT INTO legal_holds (id, matter_id, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?)", id, matterId, reason.trim(), actor.userId, now);
    await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "matter.legal_hold_placed", actor, occurredAt: now, payload: { holdId: id, matterId, reason: reason.trim() } });
    hold = toHold({ id, matter_id: matterId, reason: reason.trim(), created_by: actor.userId ?? "", created_at: now, released_at: null, released_by: null });
  });
  if (!hold) throw new Error("Legal hold was not created.");
  return hold;
}

export async function releaseLegalHoldAsync(app: AppContext, matterId: string, actor: Actor): Promise<LegalHold> {
  const now = app.clock.now().toISOString();
  let released: LegalHold | undefined;
  await app.store.transaction(async (tx) => {
    const hold = await activeHoldAsync(tx, matterId);
    if (!hold) throw notFound("Legal hold");
    await tx.run("UPDATE legal_holds SET released_at = ?, released_by = ? WHERE id = ?", now, actor.userId, hold.id);
    await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "matter.legal_hold_released", actor, occurredAt: now, payload: { holdId: hold.id, matterId } });
    released = { ...hold, releasedAt: now, releasedBy: actor.userId ?? null };
  });
  if (!released) throw new Error("Legal hold was not released.");
  return released;
}

/** Throws 409 while a matter is under an active legal hold. Call before any purge/delete. */
export async function assertNotUnderHoldAsync(db: Store | TxStore, matterId: string): Promise<void> {
  const hold = await activeHoldAsync(db, matterId);
  if (hold) throw new AppError(409, "LEGAL_HOLD_ACTIVE", "This matter is under a legal hold and cannot be deleted or purged.");
}

export interface RetentionPolicy {
  scope: string;
  retainYears: number;
  note: string;
  updatedAt: string;
}

export async function getRetentionPolicyAsync(db: Store | TxStore): Promise<RetentionPolicy> {
  const row = await db.get<{ scope: string; retain_years: number; note: string; updated_at: string }>(
    "SELECT scope, retain_years, note, updated_at FROM retention_policies WHERE scope = 'matter'",
  );
  if (!row) return { scope: "matter", retainYears: 7, note: "", updatedAt: "" };
  return { scope: row.scope, retainYears: row.retain_years, note: row.note, updatedAt: row.updated_at };
}

export async function setRetentionPolicyAsync(app: AppContext, retainYears: number, note: string, actor: Actor): Promise<RetentionPolicy> {
  if (!Number.isInteger(retainYears) || retainYears < 0 || retainYears > 100) throw badRequest("INVALID_RETENTION", "Retention must be a whole number of years from 0 to 100.");
  const now = app.clock.now().toISOString();
  await app.store.transaction(async (tx) => {
    await tx.run(
      "INSERT INTO retention_policies (id, scope, retain_years, note, updated_at, updated_by) VALUES ('retention-default', 'matter', ?, ?, ?, ?) ON CONFLICT(scope) DO UPDATE SET retain_years = excluded.retain_years, note = excluded.note, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
      retainYears,
      note,
      now,
      actor.userId,
    );
    await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "retention.policy_changed", actor, occurredAt: now, payload: { scope: "matter", retainYears, note } });
  });
  return getRetentionPolicyAsync(app.store);
}

export interface RetentionStatus {
  matterId: string;
  status: string;
  underHold: boolean;
  hold: LegalHold | null;
  retainYears: number;
  retainUntil: string | null;
  /** Purge-eligible only: closed, retention window passed, no active hold. See purgeMatterContentAsync(). */
  purgeEligible: boolean;
}

/** Retention status for one matter. Closed matters become purge-eligible only after the retention window and only with no active hold. */
export async function retentionStatusAsync(app: AppContext, matterId: string): Promise<RetentionStatus> {
  const matter = await getMatterRowAsync(app.store, matterId);
  const hold = await activeHoldAsync(app.store, matterId);
  const policy = await getRetentionPolicyAsync(app.store);
  const retainUntil =
    matter.status === "closed"
      ? new Date(new Date(matter.updated_at).getTime() + policy.retainYears * 365.25 * 24 * 60 * 60 * 1000).toISOString()
      : null;
  const purgeEligible = matter.status === "closed" && hold === null && retainUntil !== null && app.clock.now().toISOString() > retainUntil;
  return { matterId, status: matter.status, underHold: hold !== null, hold, retainYears: policy.retainYears, retainUntil, purgeEligible };
}

// ---------------------------------------------------------------------------------------------
// Purge / crypto-shredding (v21 prodops, V18-OPS-006). See the module header.
// ---------------------------------------------------------------------------------------------

/** Trigger DDL copied verbatim from migrations/pg/001_initial.sql (contents) and migrations/pg/004_ops_interface_v19.sql (content_envelopes). */
const PG_PURGE_TRIGGERS_DROP = ["DROP TRIGGER IF EXISTS contents_no_change ON contents", "DROP TRIGGER IF EXISTS content_envelopes_no_change ON content_envelopes"];
const PG_PURGE_TRIGGERS_CREATE = [
  "CREATE TRIGGER contents_no_change BEFORE UPDATE OR DELETE ON contents FOR EACH ROW EXECUTE FUNCTION forbid_change()",
  "CREATE TRIGGER content_envelopes_no_change BEFORE UPDATE OR DELETE ON content_envelopes FOR EACH ROW EXECUTE FUNCTION forbid_change()",
];

export interface PurgeResult {
  matterId: string;
  purgedHashes: string[];
  envelopeRowsDeleted: number;
  contentRowsDeleted: number;
  purgedAt: string;
  purgedBy: string | null;
}

/** Content hashes referenced by one matter: action payloads plus recommendation draft bodies (record JSON). */
export async function matterContentHashesAsync(db: Store | TxStore, matterId: string): Promise<string[]> {
  const hashes = new Set<string>();
  for (const r of await db.all<{ payload_hash: string }>("SELECT payload_hash FROM actions WHERE matter_id = ?", matterId)) {
    if (r.payload_hash) hashes.add(r.payload_hash);
  }
  for (const r of await db.all<{ record_json: string }>("SELECT record_json FROM recommendations WHERE matter_id = ?", matterId)) {
    try {
      const rec = JSON.parse(r.record_json) as { draftContentHash?: string | null };
      if (rec.draftContentHash) hashes.add(rec.draftContentHash);
    } catch {
      // An unparsable record is left unpurged.
    }
  }
  return [...hashes].sort();
}

/**
 * Refuse a purge when any of the matter's content hashes is also referenced
 * by ANOTHER matter's action or recommendation. Content is hash-addressed
 * and shared across matters; destroying it would destroy the other matter's
 * content too. Returns the shared hashes (empty = safe to purge).
 */
export async function sharedContentHashesAsync(db: Store | TxStore, matterId: string, hashes: string[]): Promise<string[]> {
  const shared: string[] = [];
  for (const hash of hashes) {
    const otherAction = await db.get("SELECT 1 FROM actions WHERE payload_hash = ? AND matter_id <> ?", hash, matterId);
    if (otherAction) {
      shared.push(hash);
      continue;
    }
    const recs = await db.all<{ record_json: string }>("SELECT record_json FROM recommendations WHERE matter_id <> ?", matterId);
    for (const r of recs) {
      try {
        if ((JSON.parse(r.record_json) as { draftContentHash?: string | null }).draftContentHash === hash) {
          shared.push(hash);
          break;
        }
      } catch {
        // Unparsable record: cannot prove sharing; treat as not shared (its hash is not this one anyway).
      }
    }
  }
  return shared;
}

/**
 * Crypto-shred a matter's content on Postgres (async Store path).
 * Refuses (409) under a legal hold, when the matter is not purge-eligible,
 * or when any content hash is shared with another matter. Destroys the
 * plaintext body and the envelope (wrapped DEK) for each of the matter's
 * content hashes; keeps every signed hash and every evidence record.
 * Records a `matter.content_purged` system event in the same transaction.
 * The caller is responsible for the operator authorisation (admin only);
 * this function enforces the retention/hold/shared rules, not the role.
 * MUST run on a migrator-role connection: the app role has no DDL and no
 * DELETE on the append-only tables (008), so an app-role call fails with
 * 42501 and changes nothing. Requires migration 007 (the payload/envelope
 * FKs are dropped there); on a pre-007 database the DELETE fails with
 * 23503 instead of silently leaving content behind.
 */
export async function purgeMatterContentAsync(store: Store, matterId: string, actor: Actor, nowIso?: string): Promise<PurgeResult> {
  const now = nowIso ?? new Date().toISOString();
  const matter = await store.get<{ id: string; status: string; updated_at: string }>("SELECT id, status, updated_at FROM matters WHERE id = ?", matterId);
  if (!matter) throw new AppError(404, "NOT_FOUND", "Matter not found.");
  const hold = await store.get("SELECT id FROM legal_holds WHERE matter_id = ? AND released_at IS NULL ORDER BY created_at DESC LIMIT 1", matterId);
  if (hold) throw new AppError(409, "LEGAL_HOLD_ACTIVE", "This matter is under a legal hold and cannot be deleted or purged.");
  const policy = await store.get<{ retain_years: number }>("SELECT retain_years FROM retention_policies WHERE scope = 'matter'");
  const retainYears = policy ? Number(policy.retain_years) : 7;
  const retainUntil = matter.status === "closed" ? new Date(new Date(matter.updated_at).getTime() + retainYears * 365.25 * 24 * 60 * 60 * 1000).toISOString() : null;
  const purgeEligible = matter.status === "closed" && retainUntil !== null && now > retainUntil;
  if (!purgeEligible) {
    const reason = matter.status !== "closed" ? "the matter is not closed" : `the retention window has not passed (retain until ${retainUntil})`;
    throw new AppError(409, "PURGE_NOT_ELIGIBLE", `This matter cannot be purged: ${reason}.`);
  }
  const hashes = await matterContentHashesAsync(store, matterId);
  const shared = await sharedContentHashesAsync(store, matterId, hashes);
  if (shared.length > 0) {
    throw new AppError(409, "CONTENT_SHARED", `Content is shared with another matter and cannot be purged: ${shared.join(", ")}.`);
  }
  const eventKeys = store.eventKeys;
  return store.transaction(async (tx) => {
    for (const sql of PG_PURGE_TRIGGERS_DROP) await tx.exec(sql);
    let envelopes = 0;
    let contents = 0;
    for (const hash of hashes) {
      envelopes += (await tx.run("DELETE FROM content_envelopes WHERE sha256 = ?", hash)).changes;
      contents += (await tx.run("DELETE FROM contents WHERE sha256 = ?", hash)).changes;
    }
    for (const hash of hashes) {
      if (await tx.get("SELECT 1 FROM contents WHERE sha256 = ?", hash)) throw new Error(`purge failed: content row ${hash} still present`);
      if (await tx.get("SELECT 1 FROM content_envelopes WHERE sha256 = ?", hash)) throw new Error(`purge failed: envelope row ${hash} still present`);
    }
    for (const sql of PG_PURGE_TRIGGERS_CREATE) await tx.exec(sql);
    const triggers = await tx.all<{ trigger_name: string }>(
      // DISTINCT: information_schema.triggers returns one row per (trigger,
      // event) — each trigger fires on UPDATE OR DELETE, so 2 rows each.
      "SELECT DISTINCT trigger_name FROM information_schema.triggers WHERE trigger_name IN ('contents_no_change', 'content_envelopes_no_change')",
    );
    if (triggers.length !== 2) throw new Error(`purge failed: only ${triggers.length}/2 append-only triggers restored`);
    await appendEventStore(tx, eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "matter.content_purged",
      actor,
      occurredAt: now,
      payload: { matterId, purgedHashes: hashes, envelopeRowsDeleted: envelopes, contentRowsDeleted: contents },
    });
    return { matterId, purgedHashes: hashes, envelopeRowsDeleted: envelopes, contentRowsDeleted: contents, purgedAt: now, purgedBy: actor.userId ?? null };
  });
}
