// Step-up authentication (V18-ID-003).
//
// Protected changes — account/role/policy/key changes, pending-change decisions,
// and release (execute) — require authentication fresher than STEP_UP_MAX_AGE_MS
// (5 minutes). The fact is stored server-side on the session row
// (`sessions.last_auth_at`), set at sign-in and refreshed only by a successful
// re-authentication through POST /api/auth/step-up (password and/or TOTP) or by a
// fresh sign-in. The client never asserts its own freshness: requireStepUp reads
// the session row from the database inside the request, using the app clock, so a
// forged or replayed "fresh" claim cannot pass.
//
// Enforcement points live in src/server/routes.ts via requireStepUpAsync();
// the release gate itself is unchanged (the gate still
// decides from stored records in its own transaction).

import { AppError, forbidden } from "../util.js";
import type { AppContext } from "../context.js";
import { verifyPasswordAsync } from "../crypto/passwords.js";
import { loadTotpSecretAsync, consumeTotpStepAsync } from "./totp-store.js";
import type { SessionUser } from "./users.js";

export const STEP_UP_MAX_AGE_MS = 5 * 60_000;

export interface StepUpState {
  lastAuthAt: string | null;
  authMethods: string[];
}


// ---------------------------------------------------------------------------------------------
// Async variants (v21 full cutover), on app.store (Postgres by default).
// The sync versions were deleted in the v21 full cutover.
// ---------------------------------------------------------------------------------------------

/** Async mirror of stepUpState. */
export async function stepUpStateAsync(app: Pick<AppContext, "store">, sessionId: string): Promise<StepUpState> {
  const row = await app.store.get<{ last_auth_at: string | null; auth_methods: string }>("SELECT last_auth_at, auth_methods FROM sessions WHERE id = ?", sessionId);
  if (!row) return { lastAuthAt: null, authMethods: [] };
  let methods: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.auth_methods);
    if (Array.isArray(parsed)) methods = parsed.filter((m): m is string => typeof m === "string");
  } catch {
    methods = [];
  }
  return { lastAuthAt: row.last_auth_at, authMethods: methods };
}

/** Async mirror of isStepUpFresh. */
export async function isStepUpFreshAsync(app: Pick<AppContext, "store" | "clock">, sessionId: string): Promise<boolean> {
  const state = await stepUpStateAsync(app, sessionId);
  if (!state.lastAuthAt) return false;
  const ageMs = app.clock.now().getTime() - new Date(state.lastAuthAt).getTime();
  return ageMs >= 0 && ageMs < STEP_UP_MAX_AGE_MS;
}

/** Async mirror of requireStepUp. Throws 403 STEP_UP_REQUIRED when stale or missing. */
export async function requireStepUpAsync(app: Pick<AppContext, "store" | "clock">, session: SessionUser): Promise<void> {
  const state = await stepUpStateAsync(app, session.sessionId);
  if (!state.lastAuthAt) {
    throw new AppError(403, "STEP_UP_REQUIRED", "Sign in again to confirm this change. Your last sign-in was not recorded.");
  }
  const ageMs = app.clock.now().getTime() - new Date(state.lastAuthAt).getTime();
  if (ageMs < 0 || ageMs >= STEP_UP_MAX_AGE_MS) {
    throw new AppError(403, "STEP_UP_REQUIRED", `Sign in again to confirm this change. Your last sign-in was ${Math.floor(Math.max(0, ageMs) / 1000)} seconds ago; protected changes need one within the last 5 minutes.`);
  }
}

/** Async mirror of recordFreshAuth. */
export async function recordFreshAuthAsync(app: Pick<AppContext, "store" | "clock">, sessionId: string, methods: string[]): Promise<void> {
  const now = app.clock.now().toISOString();
  const merged = [...new Set(methods)];
  await app.store.run("UPDATE sessions SET last_auth_at = ?, auth_methods = ? WHERE id = ?", now, JSON.stringify(merged), sessionId);
}

/** Async mirror of performStepUp. At least one factor must verify. */
export async function performStepUpAsync(
  app: AppContext,
  user: SessionUser,
  input: { password?: string; totpCode?: string },
): Promise<{ freshUntil: string; methods: string[] }> {
  if (!input.password && !input.totpCode) {
    throw new AppError(400, "STEP_UP_FACTOR_REQUIRED", "Provide your current password and/or a TOTP code to confirm this change.");
  }
  const methods: string[] = [];
  if (input.password !== undefined) {
    const row = await app.store.get<{ password_hash: string; status: string }>("SELECT password_hash, status FROM users WHERE id = ?", user.id);
    if (!row || row.status !== "active" || !(await verifyPasswordAsync(input.password, row.password_hash))) {
      throw forbidden("The current password is incorrect.");
    }
    methods.push("password");
  }
  if (input.totpCode !== undefined) {
    const totp = await loadTotpSecretAsync(app, user.id);
    if (!totp || !totp.enabled) throw new AppError(400, "TOTP_NOT_ENROLLED", "TOTP is not enrolled for this account.");
    // Single-use: the same code cannot step up twice in one time-step (F3).
    await consumeTotpStepAsync(app, user.id, totp.secret, input.totpCode, app.clock.now().getTime());
    methods.push("totp");
  }
  const prior = (await stepUpStateAsync(app, user.sessionId)).authMethods;
  const merged = [...new Set([...prior, ...methods])];
  await recordFreshAuthAsync(app, user.sessionId, merged);
  return { freshUntil: new Date(app.clock.now().getTime() + STEP_UP_MAX_AGE_MS).toISOString(), methods: merged };
}
