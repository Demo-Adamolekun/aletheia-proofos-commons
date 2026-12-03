// SPDX-License-Identifier: MPL-2.0
// Step-up authentication (V18-ID-003; v23 Phase 5, F10).
//
// Protected changes — account/role/policy/key changes, pending-change decisions,
// and release (execute) — require authentication fresher than STEP_UP_MAX_AGE_MS
// (5 minutes). The fact is stored server-side on the session row
// (`sessions.last_auth_at`), set at sign-in and refreshed only by a successful
// re-authentication through POST /api/auth/step-up or by a fresh sign-in. The
// client never asserts its own freshness: requireStepUp reads the session row
// from the database inside the request, using the app clock, so a forged or
// replayed "fresh" claim cannot pass.
//
// F10 (v23): step-up requires the STRONGEST factor the user has enrolled and
// never less than sign-in requires — sign-in demands password + TOTP when
// TOTP is enrolled, so a password alone is rejected for those users; a user
// with a registered passkey and no TOTP must present a passkey assertion.
// Failed step-ups count toward the account lockout AND the distributed
// per-user rate limit (scope `stepup:user`, separate from the sign-in
// scopes so one session cannot starve everyone's sign-ins), and every
// failure and throttle event is written to the security log.

import { AppError, forbidden } from "../util.js";
import type { AppContext } from "../context.js";
import { verifyPasswordAsync } from "../crypto/passwords.js";
import { loadTotpSecretAsync, consumeTotpStepAsync } from "./totp-store.js";
import { securityLogAsync } from "./security-log.js";
import { rateLimitBlockedAsync, rateLimitHitAsync } from "../http/pg-rate-limit.js";
import { verifyAssertionForUserAsync, type AssertionInput } from "./webauthn.js";
import type { SessionUser } from "./users.js";

export const STEP_UP_MAX_AGE_MS = 5 * 60_000;

export interface StepUpState {
  lastAuthAt: string | null;
  authMethods: string[];
}

export async function stepUpStateAsync(app: Pick<AppContext, "store">, sessionId: string): Promise<StepUpState> {
  // A caller without a real session id has no recorded step-up state.
  if (typeof sessionId !== "string" || sessionId.length === 0) return { lastAuthAt: null, authMethods: [] };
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

export async function isStepUpFreshAsync(app: Pick<AppContext, "store" | "clock">, sessionId: string): Promise<boolean> {
  const state = await stepUpStateAsync(app, sessionId);
  if (!state.lastAuthAt) return false;
  const ageMs = app.clock.now().getTime() - new Date(state.lastAuthAt).getTime();
  return ageMs >= 0 && ageMs < STEP_UP_MAX_AGE_MS;
}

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

export async function recordFreshAuthAsync(app: Pick<AppContext, "store" | "clock">, sessionId: string, methods: string[]): Promise<void> {
  const now = app.clock.now().toISOString();
  const merged = [...new Set(methods)];
  await app.store.run("UPDATE sessions SET last_auth_at = ?, auth_methods = ? WHERE id = ?", now, JSON.stringify(merged), sessionId);
}

/** The factors a user must present at step-up: never less than sign-in requires. */
export async function requiredStepUpFactorsAsync(app: AppContext, userId: string): Promise<{ password: boolean; totp: boolean; webauthn: boolean }> {
  const row = await app.store.get<{ auth_source: string }>("SELECT auth_source FROM users WHERE id = ?", userId);
  const totp = await loadTotpSecretAsync(app, userId).catch(() => null);
  const cred = await app.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM webauthn_credentials WHERE user_id = ?", userId);
  const hasPasskey = Number(cred?.n ?? 0) > 0;
  const totpEnrolled = !!totp && totp.enabled;
  return {
    password: (row?.auth_source ?? "local") === "local",
    totp: totpEnrolled,
    // A passkey is required only when it is the user's strongest enrolled
    // second factor (no TOTP); with TOTP enrolled, TOTP is the step-up
    // second factor exactly as at sign-in.
    webauthn: hasPasskey && !totpEnrolled,
  };
}

export interface StepUpInput {
  password?: string;
  totpCode?: string;
  assertion?: AssertionInput;
}

export async function performStepUpAsync(
  app: AppContext,
  user: SessionUser,
  input: StepUpInput,
): Promise<{ freshUntil: string; methods: string[] }> {
  // Per-user throttle first: this scope is separate from sign-in, so a
  // stuck or hostile session cannot consume the sign-in budget.
  if (await rateLimitBlockedAsync(app, "stepup:user", user.id)) {
    await securityLogAsync(app, "stepup.throttled", user.id, null, {});
    throw new AppError(429, "STEP_UP_THROTTLED", "Too many failed step-up attempts. Wait a few minutes and try again.");
  }
  const account = await app.store.get<{ password_hash: string; status: string; failed_logins: number; locked_until: string | null }>(
    "SELECT password_hash, status, failed_logins, locked_until FROM users WHERE id = ?",
    user.id,
  );
  if (!account || account.status !== "active") throw forbidden("This account cannot step up.");
  if (account.locked_until && account.locked_until > app.clock.now().toISOString()) {
    await securityLogAsync(app, "stepup.locked", user.id, null, {});
    throw new AppError(429, "ACCOUNT_LOCKED", "This account is temporarily locked after failed authentication attempts.");
  }
  const required = await requiredStepUpFactorsAsync(app, user.id);
  const fail = async (reason: string, error: AppError): Promise<never> => {
    await rateLimitHitAsync(app, "stepup:user", user.id);
    // Failed step-ups count toward the same account lockout as sign-in.
    const failures = Number(account.failed_logins) + 1;
    if (failures >= app.config.loginMaxFailures) {
      const until = new Date(app.clock.now().getTime() + app.config.loginLockMinutes * 60_000).toISOString();
      await app.store.run("UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?", until, user.id);
      await securityLogAsync(app, "stepup.lockout", user.id, null, { until });
    } else {
      await app.store.run("UPDATE users SET failed_logins = ? WHERE id = ?", failures, user.id);
    }
    await securityLogAsync(app, "stepup.failed", user.id, null, { reason });
    throw error;
  };
  if (required.password && input.password === undefined) {
    throw new AppError(400, "STEP_UP_FACTOR_REQUIRED", "Confirm this change with your current password.");
  }
  if (required.totp && input.totpCode === undefined) {
    // F10 core case: TOTP enrolled -> password alone is NOT enough.
    throw new AppError(400, "STEP_UP_MFA_REQUIRED", "This account uses an authenticator app: step-up requires your password AND a current TOTP code, exactly as sign-in does.");
  }
  if (required.webauthn && !input.assertion) {
    throw new AppError(400, "STEP_UP_MFA_REQUIRED", "This account has a passkey and no TOTP: step-up requires a passkey assertion.");
  }
  if (!required.password && !required.totp && !required.webauthn && input.password === undefined && input.totpCode === undefined && !input.assertion) {
    throw new AppError(400, "STEP_UP_FACTOR_REQUIRED", "Provide a factor to confirm this change.");
  }
  const methods: string[] = [];
  if (input.password !== undefined) {
    if (!(await verifyPasswordAsync(input.password, account.password_hash))) {
      return await fail("bad_password", forbidden("The current password is incorrect."));
    }
    methods.push("password");
  }
  if (required.totp || input.totpCode !== undefined) {
    const totp = await loadTotpSecretAsync(app, user.id);
    if (!totp || !totp.enabled) throw new AppError(400, "TOTP_NOT_ENROLLED", "TOTP is not enrolled for this account.");
    try {
      // Single-use: the same code cannot step up twice in one time-step (F3).
      await consumeTotpStepAsync(app, user.id, totp.secret, input.totpCode as string, app.clock.now().getTime());
    } catch (error) {
      return await fail("bad_totp", error instanceof AppError ? error : forbidden("The authenticator code is incorrect."));
    }
    methods.push("totp");
  }
  if (input.assertion) {
    try {
      await verifyAssertionForUserAsync(app, user.id, input.assertion, "step_up");
    } catch (error) {
      return await fail("bad_webauthn", error instanceof AppError ? error : forbidden("The passkey assertion did not verify."));
    }
    methods.push("webauthn");
  }
  await app.store.run("UPDATE users SET failed_logins = 0 WHERE id = ?", user.id);
  const prior = (await stepUpStateAsync(app, user.sessionId)).authMethods;
  const merged = [...new Set([...prior, ...methods])];
  await recordFreshAuthAsync(app, user.sessionId, merged);
  await securityLogAsync(app, "stepup.succeeded", user.id, null, { methods: merged });
  return { freshUntil: new Date(app.clock.now().getTime() + STEP_UP_MAX_AGE_MS).toISOString(), methods: merged };
}
