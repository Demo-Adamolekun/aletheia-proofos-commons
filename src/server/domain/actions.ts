// Proposed protected actions ("release this document to this recipient").
//
// An action's content and recipient are frozen in immutable, hash-identified revisions. Approvals
// and redaction reviews bind to a specific revision and payload hash, so any change to what would be
// released invalidates them. Only the proposer may edit; edits are only possible in draft
// (also enforced by a database trigger).

import { ACTION_TYPES, RECIPIENT_KINDS } from "../../../core/policy.js";
import { applyRedactions, scanText } from "../../../core/redaction-scan.js";
import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, forbidden, newId, notFound } from "../util.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getContentAsync } from "./contents.js";
import { getMatterRowAsync } from "./matters.js";
import { putContentAsync } from "./contents.js";
import { actionRevisionRef, appendActionLineagePacket } from "./lineage-packet-writes.js";

export interface Recipient {
  kind: string;
  name: string;
  address: string;
}

export type ActionStatus = "draft" | "submitted" | "executed" | "delivered" | "halted" | "failed" | "cancelled";

export interface ActionRow {
  id: string;
  matter_id: string;
  action_type: string;
  title: string;
  status: ActionStatus;
  revision: number;
  payload_hash: string;
  recipient_json: string;
  recommendation_id: string | null;
  proposed_by: string;
  created_at: string;
  updated_at: string;
}

export interface ActionRevisionRecord {
  schema: "aletheia.action-revision/v1";
  actionId: string;
  matterId: string;
  revision: number;
  actionType: string;
  title: string;
  recipient: Recipient;
  payloadHash: string;
  recommendationId: string | null;
  authoredBy: string;
  createdAt: string;
  change: "created" | "edited" | "redactions_applied" | "withdrawn";
}

export function normalizeRecipient(input: Recipient): Recipient {
  const kind = input.kind;
  if (!(RECIPIENT_KINDS as readonly string[]).includes(kind)) throw badRequest("INVALID_RECIPIENT", "Unknown recipient kind.");
  const name = input.name.trim();
  let address = input.address.trim();
  if (!name || !address) throw badRequest("INVALID_RECIPIENT", "Recipient name and address are required.");
  if (address.includes("@")) address = address.toLowerCase();
  if (name.length > 200 || address.length > 500) throw badRequest("INVALID_RECIPIENT", "Recipient name or address is too long.");
  return { kind, name, address };
}

export function actionView(row: ActionRow) {
  return {
    id: row.id,
    matterId: row.matter_id,
    type: row.action_type,
    title: row.title,
    status: row.status,
    revision: row.revision,
    payloadHash: row.payload_hash,
    recipient: JSON.parse(row.recipient_json) as Recipient,
    recommendationId: row.recommendation_id,
    proposedBy: row.proposed_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function requireProposer(row: ActionRow, actor: { userId: string }): void {
  if (row.proposed_by !== actor.userId) throw forbidden("Only the person who proposed this action can change it.");
}

function requireRevision(row: ActionRow, expected: number): void {
  if (row.revision !== expected) {
    throw conflict("STALE_REVISION", `This action is now at revision ${row.revision}. Reload before making changes.`, { currentRevision: row.revision });
  }
}

/** Async mirror of listRevisions on the v21 store (Postgres by default). */
export async function listRevisionsAsync(db: Store | TxStore, actionId: string) {
  return (await db.all<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM action_revisions WHERE action_id = ? ORDER BY revision", actionId))
    .map((r) => ({ ...(JSON.parse(r.record_json) as ActionRevisionRecord), recordHash: r.record_hash }));
}

// ---------------------------------------------------------------------------
// Async-only (v21 Postgres cutover, V18-OPS-001, ADR 010): every function
// here runs on `app.store` (Postgres by default; SqliteStore fallback)
// with SERIALIZABLE transactions and the async event append
// (appendEventStore). The sync SQLite variants were deleted in v21; there
// is no sync path left in this file.
// ---------------------------------------------------------------------------
export async function getActionRowAsync(db: Store | TxStore, id: string): Promise<ActionRow> {
  const row = await db.get<ActionRow>("SELECT * FROM actions WHERE id = ?", id);
  if (!row) throw notFound("Action");
  return { ...row, revision: Number(row.revision) };
}
async function writeRevisionAsync(
  db: Store | TxStore, row: ActionRow, change: ActionRevisionRecord["change"], authoredBy: string, now: string): Promise<string> {
  const record: ActionRevisionRecord = {
    schema: "aletheia.action-revision/v1",
    actionId: row.id,
    matterId: row.matter_id,
    revision: row.revision,
    actionType: row.action_type,
    title: row.title,
    recipient: JSON.parse(row.recipient_json) as Recipient,
    payloadHash: row.payload_hash,
    recommendationId: row.recommendation_id,
    authoredBy,
    createdAt: now,
    change,
  };
  const sealed = sealRecord(record);
  await db.run(
    "INSERT INTO action_revisions (action_id, revision, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    row.id,
    row.revision,
    sealed.json,
    sealed.hash,
    now,
  );
  return sealed.hash;
}
export async function createActionAsync(
  app: AppContext,
  matterId: string,
  input: { type: string; title: string; recipient: Recipient; content: string; recommendationId: string | null },
  actor: Actor & { userId: string },
) {
  const db = app.store;
  if (!(ACTION_TYPES as readonly string[]).includes(input.type)) throw badRequest("INVALID_ACTION_TYPE", "Unknown action type.");
  const title = input.title.trim();
  if (!title || title.length > 200) throw badRequest("INVALID_TITLE", "A title of up to 200 characters is required.");
  const recipient = normalizeRecipient(input.recipient);
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
    if (input.recommendationId) {
      const rec = await tx.get<{ matter_id: string }>("SELECT matter_id FROM recommendations WHERE id = ?", input.recommendationId);
      if (!rec || rec.matter_id !== matterId) throw badRequest("INVALID_RECOMMENDATION", "That recommendation does not belong to this matter.");
    }
    const payloadHash = await putContentAsync(tx, input.content, now);
    const id = newId("act");
    await tx.run(
      `INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, recommendation_id, proposed_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'draft', 1, ?, ?, ?, ?, ?, ?)`,
      id,
      matterId,
      input.type,
      title,
      payloadHash,
      JSON.stringify(recipient),
      input.recommendationId,
      actor.userId,
      now,
      now,
    );
    const row = await getActionRowAsync(tx, id);
    const revisionHash = await writeRevisionAsync(tx, row, "created", actor.userId, now);
    const createdEvent = await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "action.created",
      actor,
      occurredAt: now,
      subjectHash: revisionHash,
      payload: { actionId: id, revision: 1, actionType: input.type, payloadHash, revisionHash, recommendationId: input.recommendationId },
    });
    // RFC-074 LP-2 (pilot scope): the action's first Lineage Packet,
    // written in this transaction. Its advisory lineage cites the
    // recommendation the action was drafted from, where one exists,
    // including that run's RFC-067 snapshot hash.
    let snapshotHashHex: string | null = null;
    if (input.recommendationId) {
      const recRow = await tx.get<{ record_json: string }>("SELECT record_json FROM recommendations WHERE id = ?", input.recommendationId);
      if (recRow) {
        try {
          const rec = JSON.parse(recRow.record_json) as { snapshotHash?: string };
          snapshotHashHex = rec.snapshotHash ?? null;
        } catch {
          snapshotHashHex = null;
        }
      }
    }
    await appendActionLineagePacket(tx, {
      tenantId: matter.tenant_id ?? "default",
      matterId,
      actionId: id,
      stage: "intake",
      artifactVersion: 1,
      now,
      outputHashHex: payloadHash,
      sourceHashHexes: [payloadHash],
      snapshotHashHex,
      configurationRef: `action-formation; actionType=${input.type}`,
      recommendationRef: input.recommendationId,
      draftRevisionRefs: [actionRevisionRef(id, 1)],
      decisionRef: null,
      eventSeq: createdEvent.seq,
    });
    return actionView(row);
  });
}
export async function reviseActionAsync(
  app: AppContext,
  actionId: string,
  input: { title?: string; recipient?: Recipient; content?: string; expectedRevision: number },
  actor: Actor & { userId: string },
  change: "edited" | "redactions_applied" = "edited",
) {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const row = await getActionRowAsync(tx, actionId);
    requireProposer(row, actor);
    if (row.status !== "draft") throw conflict("ACTION_NOT_DRAFT", "Only draft actions can be edited. Withdraw the action to edit it.");
    requireRevision(row, input.expectedRevision);
    const title = input.title !== undefined ? input.title.trim() : row.title;
    if (!title || title.length > 200) throw badRequest("INVALID_TITLE", "A title of up to 200 characters is required.");
    const recipient = input.recipient ? normalizeRecipient(input.recipient) : (JSON.parse(row.recipient_json) as Recipient);
    const payloadHash = input.content !== undefined ? await putContentAsync(tx, input.content, now) : row.payload_hash;
    const recipientJson = JSON.stringify(recipient);
    if (title === row.title && payloadHash === row.payload_hash && recipientJson === row.recipient_json) return actionView(row);
    const revision = row.revision + 1;
    await tx.run(
      "UPDATE actions SET title = ?, payload_hash = ?, recipient_json = ?, revision = ?, updated_at = ? WHERE id = ? AND revision = ?",
      title,
      payloadHash,
      recipientJson,
      revision,
      now,
      actionId,
      row.revision,
    );
    const next = await getActionRowAsync(tx, actionId);
    const revisionHash = await writeRevisionAsync(tx, next, change, actor.userId, now);
    const revisedEvent = await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(row.matter_id),
      type: "action.revised",
      actor,
      occurredAt: now,
      subjectHash: revisionHash,
      payload: { actionId, revision, payloadHash, revisionHash, change },
    });
    // RFC-074 LP-2 (pilot scope): a draft-stage packet for this
    // revision, in the same transaction as the revision's own write.
    const matterRow = await getMatterRowAsync(tx, row.matter_id);
    await appendActionLineagePacket(tx, {
      tenantId: matterRow.tenant_id ?? "default",
      matterId: row.matter_id,
      actionId,
      stage: "draft",
      artifactVersion: revision,
      now,
      outputHashHex: payloadHash,
      sourceHashHexes: [row.payload_hash],
      snapshotHashHex: null,
      configurationRef: `action-revision; change=${change}`,
      recommendationRef: row.recommendation_id,
      draftRevisionRefs: [actionRevisionRef(actionId, revision)],
      decisionRef: null,
      eventSeq: revisedEvent.seq,
    });
    return actionView(next);
  });
}
export async function applyRedactionsToActionAsync(app: AppContext, actionId: string, input: { expectedRevision: number; fingerprints: string[] }, actor: Actor & { userId: string }) {
  const db = app.store;
  const row = await getActionRowAsync(db, actionId);
  const content = await getContentAsync(db, row.payload_hash);
  if (!content) throw notFound("Action content");
  const findings = scanText(content.body);
  const selected = findings.filter((f) => input.fingerprints.includes(f.fingerprint));
  const unknown = input.fingerprints.filter((fp) => !findings.some((f) => f.fingerprint === fp));
  if (unknown.length > 0) throw badRequest("UNKNOWN_FINDINGS", "Some findings no longer exist in the current text. Reload and try again.", { unknown });
  if (selected.length === 0) throw badRequest("NO_FINDINGS_SELECTED", "Select at least one finding to redact.");
  return await reviseActionAsync(app, actionId, { content: applyRedactions(content.body, selected), expectedRevision: input.expectedRevision }, actor, "redactions_applied");
}
export async function submitActionAsync(app: AppContext, actionId: string, input: { expectedRevision: number }, actor: Actor & { userId: string }) {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const row = await getActionRowAsync(tx, actionId);
    requireProposer(row, actor);
    if (row.status !== "draft") throw conflict("ACTION_NOT_DRAFT", "Only draft actions can be submitted for approval.");
    requireRevision(row, input.expectedRevision);
    if ((await getMatterRowAsync(tx, row.matter_id)).status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
    await tx.run("UPDATE actions SET status = 'submitted', updated_at = ? WHERE id = ? AND status = 'draft'", now, actionId);
    const submittedEvent = await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(row.matter_id),
      type: "action.submitted",
      actor,
      occurredAt: now,
      payload: { actionId, revision: row.revision, payloadHash: row.payload_hash },
    });
    // RFC-074 LP-2 (pilot scope): a review-stage packet on submission,
    // in the same transaction.
    const matterRow = await getMatterRowAsync(tx, row.matter_id);
    await appendActionLineagePacket(tx, {
      tenantId: matterRow.tenant_id ?? "default",
      matterId: row.matter_id,
      actionId,
      stage: "review",
      artifactVersion: row.revision,
      now,
      outputHashHex: row.payload_hash,
      sourceHashHexes: [row.payload_hash],
      snapshotHashHex: null,
      configurationRef: "action-submission",
      recommendationRef: row.recommendation_id,
      draftRevisionRefs: [actionRevisionRef(actionId, row.revision)],
      decisionRef: null,
      eventSeq: submittedEvent.seq,
    });
    return actionView(await getActionRowAsync(tx, actionId));
  });
}
export async function withdrawActionAsync(app: AppContext, actionId: string, actor: Actor & { userId: string }) {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const row = await getActionRowAsync(tx, actionId);
    requireProposer(row, actor);
    if (row.status !== "submitted") throw conflict("ACTION_NOT_SUBMITTED", "Only submitted actions can be withdrawn.");
    await tx.run("UPDATE actions SET status = 'draft', updated_at = ? WHERE id = ?", now, actionId);
    await tx.run("UPDATE actions SET revision = revision + 1, updated_at = ? WHERE id = ?", now, actionId);
    const next = await getActionRowAsync(tx, actionId);
    const revisionHash = await writeRevisionAsync(tx, next, "withdrawn", actor.userId, now);
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(row.matter_id),
      type: "action.withdrawn",
      actor,
      occurredAt: now,
      subjectHash: revisionHash,
      payload: { actionId, revision: next.revision, payloadHash: next.payload_hash, revisionHash },
    });
    return actionView(next);
  });
}
export async function cancelActionAsync(app: AppContext, actionId: string, reason: string, actor: Actor & { userId: string }, actorRoles: readonly string[]) {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const row = await getActionRowAsync(tx, actionId);
    if (row.proposed_by !== actor.userId && !actorRoles.includes("reviewer")) throw forbidden("Only the proposer or a reviewer can cancel this action.");
    if (row.status !== "draft" && row.status !== "submitted") throw conflict("ACTION_NOT_CANCELLABLE", "Only draft or submitted actions can be cancelled.");
    await tx.run("UPDATE actions SET status = 'cancelled', updated_at = ? WHERE id = ?", now, actionId);
    await appendEventStore(tx, db.eventKeys, { scope: matterScope(row.matter_id), type: "action.cancelled", actor, occurredAt: now, payload: { actionId, reason: reason.slice(0, 1000) } });
    return actionView(await getActionRowAsync(tx, actionId));
  });
}
export async function listActionsAsync(db: Store | TxStore, matterId: string) {
  return (await db.all<ActionRow>("SELECT * FROM actions WHERE matter_id = ? ORDER BY created_at DESC, rowid DESC", matterId)).map((r) => actionView({ ...r, revision: Number(r.revision) }));
}
