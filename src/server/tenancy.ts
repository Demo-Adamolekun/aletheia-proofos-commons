// SPDX-License-Identifier: MPL-2.0
// Tenant context (F13, v23 Phase 6).
//
// Before F13, tenant context existed only inside the gate/dispatcher
// paths (snapshot-pg / dispatcher-pg set 'aletheia.tenant_id' on their
// own transactions) and ordinary routes never set it, while the RLS
// policies fell back to the 'default' tenant when it was unset — so an
// unset context still saw data. F13 makes the tenant a REQUEST-level
// fact:
//
//   * The HTTP layer resolves the signed-in user's tenant memberships
//     on EVERY authenticated request (resolveRequestTenancy) and
//     attaches them to the request context and the session user. The
//     primary tenant is the first membership; a user with no
//     user_tenants rows is a member of the seeded 'default' tenant
//     only — the same semantics snapshot-pg.ts has always used ("a
//     missing tenant is treated as the single default tenant, never as
//     membership everywhere").
//   * canAccessMatterAsync enforces the membership at the application
//     layer for every matter-scoped read/write (ADR 046).
//   * On Postgres, a store transaction can bind the context for the
//     row-level-security policies with setTenantContextTxAsync
//     (set_config(..., true) — transaction-local, so a pooled
//     connection never leaks one request's tenant into another).
//   * Migration 015 removes the COALESCE-to-'default' fallback from
//     every app-role policy: an unset (or empty) context now matches
//     NO tenant, so the app role with no tenant context reads ZERO
//     rows from every tenant-scoped table.

import type { Store, TxStore } from "./db/store.js";

export const DEFAULT_TENANT_ID = "default";

/** Tenant ids a user belongs to. No membership rows -> ['default'] (see header). */
export async function userTenantIdsAsync(db: Store | TxStore, userId: string): Promise<string[]> {
  const rows = await db.all<{ tenant_id: string }>("SELECT tenant_id FROM user_tenants WHERE user_id = ? ORDER BY tenant_id", userId);
  const ids = rows.map((r) => r.tenant_id).filter((t) => typeof t === "string" && t.length > 0);
  return ids.length > 0 ? [...new Set(ids)] : [DEFAULT_TENANT_ID];
}

/** The tenant a matter belongs to ('default' when unset / pre-011 row). */
export async function tenantOfMatterAsync(db: Store | TxStore, matterId: string): Promise<string> {
  const row = await db.get<{ tenant_id?: string }>("SELECT tenant_id FROM matters WHERE id = ?", matterId);
  return row?.tenant_id ?? DEFAULT_TENANT_ID;
}

export interface RequestTenancy {
  tenantIds: string[];
  /** The tenant new objects created by this request belong to: the first membership. */
  primaryTenantId: string;
}

/** Resolve the tenancy for one request from the signed-in user's membership. */
export async function resolveRequestTenancy(db: Store, userId: string): Promise<RequestTenancy> {
  const tenantIds = await userTenantIdsAsync(db, userId);
  return { tenantIds, primaryTenantId: tenantIds[0] ?? DEFAULT_TENANT_ID };
}

/**
 * Bind the RLS tenant context inside a store transaction (Postgres:
 * set_config('aletheia.tenant_id', ..., true), transaction-local).
 * SQLite has no RLS; there this is a no-op and the application-layer
 * tenant check in canAccessMatterAsync is the enforcement, exactly as
 * migration 009 already documented for the SQLite test store.
 */
export async function setTenantContextTxAsync(tx: TxStore, tenantId: string): Promise<void> {
  if (tx.kind !== "postgres") return;
  await tx.get("SELECT set_config('aletheia.tenant_id', ?, true)", tenantId);
}
