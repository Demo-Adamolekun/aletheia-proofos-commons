import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, newId, notFound } from "../util.js";
import { randomInt } from "node:crypto";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { DEFAULT_TENANT_ID, setTenantContextTxAsync, tenantOfMatterAsync, userTenantIdsAsync } from "../tenancy.js";

export const MATTER_CATEGORIES = ["housing", "public_benefits", "immigration", "consumer", "family", "employment", "licensing", "other"] as const;
export type MatterCategory = (typeof MATTER_CATEGORIES)[number];

export interface MatterRow {
  id: string;
  reference: string;
  title: string;
  category: MatterCategory;
  client_name: string;
  description: string;
  status: "open" | "closed";
  is_synthetic: number;
  ethical_wall: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  row_version: number;
  /** v22 tenant binding (migration 011). Absent on pre-011 databases. */
  tenant_id?: string;
}

export interface MatterView {
  id: string;
  reference: string;
  title: string;
  category: MatterCategory;
  clientName: string;
  description: string;
  status: "open" | "closed";
  isSynthetic: boolean;
  /** True when the per-matter ethical wall is on: only listed users + admins may see it. */
  ethicalWall: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}

export function matterView(row: MatterRow): MatterView {
  return {
    id: row.id,
    reference: row.reference,
    title: row.title,
    category: row.category,
    clientName: row.client_name,
    description: row.description,
    status: row.status,
    isSynthetic: Number(row.is_synthetic) === 1,
    ethicalWall: Number(row.ethical_wall ?? 0) === 1,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    rowVersion: Number(row.row_version),
  };
}

// ---------------------------------------------------------------------------------------------
// Per-matter ethical walls (V18-ID-004).
//
// A wall is OFF by default: any user with matters.read may see the matter (v18
// behaviour, preserved so existing workflows keep working). When an administrator
// turns a wall ON, only users on that matter's access list — plus administrators,
// who manage access — may see it. Everyone else gets 404 (the matter's existence
// is not leaked to them). The creator is granted access automatically at creation
// so enabling a wall later never locks the creator out.
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Async-only (v21 Postgres cutover, V18-OPS-001, ADR 010): every function
// here runs on `app.store` (Postgres by default; SqliteStore fallback)
// with SERIALIZABLE transactions and the async event append
// (appendEventStore). The sync SQLite variants were deleted in v21; there
// is no sync path left in this file.
// ---------------------------------------------------------------------------
export async function getMatterRowAsync(db: Store | TxStore, id: string): Promise<MatterRow> {
  const row = await db.get<MatterRow>("SELECT * FROM matters WHERE id = ?", id);
  if (!row) throw notFound("Matter");
  return row;
}
export async function listMattersAsync(db: Store | TxStore): Promise<(MatterView & { openActions: number; deliveredActions: number })[]> {
  const rows = await db.all<MatterRow & { open_actions: number; delivered_actions: number }>(
    `SELECT m.*,
       (SELECT COUNT(*) FROM actions a WHERE a.matter_id = m.id AND a.status IN ('draft','submitted','executed')) AS open_actions,
       (SELECT COUNT(*) FROM actions a WHERE a.matter_id = m.id AND a.status = 'delivered') AS delivered_actions
     FROM matters m ORDER BY m.created_at DESC, m.rowid DESC`,
  );
  return rows.map((r) => ({ ...matterView(r), openActions: Number(r.open_actions), deliveredActions: Number(r.delivered_actions) }));
}
export async function canAccessMatterAsync(
  db: Store | TxStore,
  userId: string,
  roles: readonly string[],
  matterId: string,
  tenantIds?: readonly string[],
): Promise<boolean> {
  const row = await db.get<{ ethical_wall: number; tenant_id?: string }>("SELECT ethical_wall, tenant_id FROM matters WHERE id = ?", matterId);
  if (!row) return false;
  // F13 tenant check (v23 Phase 6): the caller must be a member of the
  // matter's tenant. Membership comes from user_tenants (resolved by
  // the caller — the HTTP layer attaches it to every request — or
  // loaded here); a user with no membership rows belongs to the
  // 'default' tenant only. There is NO admin bypass for the tenant
  // check: an administrator of another tenant is a stranger to this
  // matter. (Admins still bypass the ethical WALL below, within their
  // own tenant.)
  const matterTenant = row.tenant_id ?? DEFAULT_TENANT_ID;
  const memberships = tenantIds ?? (await userTenantIdsAsync(db, userId));
  if (!memberships.includes(matterTenant)) return false;
  if (Number(row.ethical_wall) !== 1) return true;
  if (roles.includes("admin")) return true;
  return !!await db.get("SELECT 1 FROM matter_acl WHERE matter_id = ? AND user_id = ?", matterId, userId);
}
export async function assertMatterAccessAsync(db: Store | TxStore, user: { id: string; roles: readonly string[]; tenantIds?: readonly string[] }, matterId: string): Promise<void> {
  if (!await canAccessMatterAsync(db, user.id, user.roles, matterId, user.tenantIds)) throw notFound("Matter");
}
export async function listMattersForAsync(
  db: Store | TxStore,
  user: { id: string; roles: readonly string[]; tenantIds?: readonly string[] },
): Promise<(MatterView & { openActions: number; deliveredActions: number })[]> {
  const all = await listMattersAsync(db);
  const out = [];
  for (const m of all) {
    if (await canAccessMatterAsync(db, user.id, user.roles, m.id, user.tenantIds)) out.push(m);
  }
  return out;
}
export async function listMatterAclAsync(db: Store | TxStore, matterId: string): Promise<{ userId: string; grantedBy: string | null; grantedAt: string }[]> {
  await getMatterRowAsync(db, matterId);
  return (await db.all<{ user_id: string; granted_by: string | null; granted_at: string }>("SELECT user_id, granted_by, granted_at FROM matter_acl WHERE matter_id = ? ORDER BY granted_at, user_id", matterId))
    .map((r) => ({ userId: r.user_id, grantedBy: r.granted_by, grantedAt: r.granted_at }));
}
export async function setMatterWallAsync(
  app: AppContext,
  matterId: string,
  input: { enabled: boolean; grantUserIds?: string[] },
  actor: Actor & { userId: string },
): Promise<MatterView> {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const row = await getMatterRowAsync(tx, matterId);
    if (row.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed and cannot be changed.");
    await tx.run("UPDATE matters SET ethical_wall = ?, updated_at = ? WHERE id = ?", input.enabled ? 1 : 0, now, matterId);
    if (input.enabled) {
      const grants = [...new Set([row.created_by, ...(input.grantUserIds ?? [])])];
      for (const userId of grants) {
        if (!await tx.get("SELECT 1 FROM users WHERE id = ?", userId)) throw notFound("User");
        await tx.run("INSERT OR IGNORE INTO matter_acl (matter_id, user_id, granted_by, granted_at, tenant_id) VALUES (?, ?, ?, ?, ?)", matterId, userId, actor.userId, now, await tenantOfMatterAsync(tx, matterId));
      }
    }
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: input.enabled ? "matter.ethical_wall_enabled" : "matter.ethical_wall_disabled",
      actor,
      occurredAt: now,
      payload: { matterId, grantedUserIds: input.enabled ? [...new Set([row.created_by, ...(input.grantUserIds ?? [])])] : [] },
    });
    return matterView(await getMatterRowAsync(tx, matterId));
  });
}
export async function grantMatterAccessAsync(app: AppContext, matterId: string, userId: string, actor: Actor & { userId: string }): Promise<void> {
  const db = app.store;
  const now = nowIso(app);
  await db.transaction(async (tx) => {
    await getMatterRowAsync(tx, matterId);
    if (!await tx.get("SELECT 1 FROM users WHERE id = ?", userId)) throw notFound("User");
    await tx.run("INSERT OR IGNORE INTO matter_acl (matter_id, user_id, granted_by, granted_at, tenant_id) VALUES (?, ?, ?, ?, ?)", matterId, userId, actor.userId, now, await tenantOfMatterAsync(tx, matterId));
    await appendEventStore(tx, db.eventKeys, { scope: matterScope(matterId), type: "matter.access_granted", actor, occurredAt: now, payload: { matterId, userId } });
  });
}
export async function revokeMatterAccessAsync(app: AppContext, matterId: string, userId: string, actor: Actor & { userId: string }): Promise<void> {
  const db = app.store;
  const now = nowIso(app);
  await db.transaction(async (tx) => {
    const row = await getMatterRowAsync(tx, matterId);
    if (userId === row.created_by) throw badRequest("CREATOR_ACCESS_REQUIRED", "The matter creator always keeps access while the wall is on; turn the wall off instead.");
    await tx.run("DELETE FROM matter_acl WHERE matter_id = ? AND user_id = ?", matterId, userId);
    await appendEventStore(tx, db.eventKeys, { scope: matterScope(matterId), type: "matter.access_revoked", actor, occurredAt: now, payload: { matterId, userId } });
  });
}
export async function createMatterAsync(
  app: AppContext,
  input: { title: string; category: MatterCategory; clientName: string; description: string; isSynthetic: boolean },
  actor: Actor & { userId: string },
): Promise<MatterView> {
  const db = app.store;
  const id = newId("mat");
  const now = nowIso(app);
  const year = now.slice(0, 4);
  return await db.transaction(async (tx) => {
    // F13: a new matter belongs to the creator's primary tenant (their
    // first membership; 'default' when they have no membership rows),
    // and the transaction's RLS context is bound to it before the
    // insert so the WITH CHECK policy admits the row on Postgres.
    const creatorTenants = await userTenantIdsAsync(tx, actor.userId);
    const tenantId = creatorTenants[0] ?? DEFAULT_TENANT_ID;
    await setTenantContextTxAsync(tx, tenantId);
    let reference = "";
    for (let attempt = 0; attempt < 10; attempt += 1) {
      reference = `M-${year}-${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;
      if (!await tx.get("SELECT 1 FROM matters WHERE reference = ?", reference)) break;
    }
    await tx.run(
      `INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at, tenant_id)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
      id,
      reference,
      input.title.trim(),
      input.category,
      input.clientName.trim(),
      input.description.trim(),
      input.isSynthetic,
      actor.userId,
      now,
      now,
      tenantId,
    );
    // The creator is on the matter's access list from the start, so enabling the
    // ethical wall later never locks them out.
    await tx.run("INSERT OR IGNORE INTO matter_acl (matter_id, user_id, granted_by, granted_at, tenant_id) VALUES (?, ?, ?, ?, ?)", id, actor.userId, actor.userId, now, tenantId);
    const record = {
      schema: "aletheia.matter/v1",
      id,
      reference,
      title: input.title.trim(),
      category: input.category,
      clientName: input.clientName.trim(),
      description: input.description.trim(),
      isSynthetic: input.isSynthetic,
      createdBy: actor.userId,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await appendEventStore(tx, db.eventKeys, { scope: matterScope(id), type: "matter.created", actor, occurredAt: now, subjectHash: sealed.hash, payload: { record } });
    return matterView(await getMatterRowAsync(tx, id));
  });
}
export async function updateMatterAsync(
  app: AppContext,
  id: string,
  changes: { title?: string; clientName?: string; description?: string; expectedRowVersion: number },
  actor: Actor,
): Promise<MatterView> {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const row = await getMatterRowAsync(tx, id);
    if (row.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed and cannot be changed.");
    if (Number(row.row_version) !== changes.expectedRowVersion) {
      throw conflict("STALE_VERSION", "Someone else changed this matter. Reload and try again.");
    }
    const next = {
      title: changes.title?.trim() ?? row.title,
      client_name: changes.clientName?.trim() ?? row.client_name,
      description: changes.description?.trim() ?? row.description,
    };
    if (!next.title) throw badRequest("TITLE_REQUIRED", "A matter needs a title.");
    const changed: Record<string, string> = {};
    if (next.title !== row.title) changed["title"] = next.title;
    if (next.client_name !== row.client_name) changed["clientName"] = next.client_name;
    if (next.description !== row.description) changed["description"] = next.description;
    if (Object.keys(changed).length === 0) return matterView(row);
    await tx.run(
      "UPDATE matters SET title = ?, client_name = ?, description = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
      next.title,
      next.client_name,
      next.description,
      now,
      id,
      changes.expectedRowVersion,
    );
    await appendEventStore(tx, db.eventKeys, { scope: matterScope(id), type: "matter.updated", actor, occurredAt: now, payload: { changed } });
    return matterView(await getMatterRowAsync(tx, id));
  });
}
