// Self-service password reset (V18-UI-003).
//
// Security properties:
//   * The response is identical whether or not the email belongs to an account
//     (no user enumeration), and whether or not mail is configured.
//   * Only the SHA-256 of the token is stored. The raw token is emailed once
//     and never stored or logged.
//   * A token is single-use and expires after RESET_TOKEN_TTL_MINUTES (60).
//     Requesting a new link deletes earlier unused tokens for that user.
//   * At most MAX_REQUESTS_PER_HOUR requests per email per hour (in-memory,
//     per process — the same scope as the existing sign-in throttle).
//   * Consuming a token sets the password through setPasswordHashTx() as the user
//     themselves, so passwordChangeRequired is cleared and every session is
//     revoked, exactly as a self-chosen password change.
//   * Request and completion are recorded as system events (user id only);
//     the token, the email address and the new password never appear in events.
//   * OIDC-only users (auth_source = 'oidc', migration 003) have no local
//     password to reset: they get the same generic response and no token.

import type { AppContext } from "../context.js";
import { SYSTEM_SCOPE } from "../events.js";
import { appendEventStore } from "../db/store.js";
import { sha256Hex } from "../crypto/hash.js";
import { setPasswordHashTx } from "./users.js";
import { hashPassword } from "../crypto/passwords.js";
import { badRequest, newId, randomToken } from "../util.js";
import { securityLogAsync } from "./security-log.js";
import { rateLimitBlockedAsync, rateLimitHitAsync } from "../http/pg-rate-limit.js";
import { passwordResetMail, type Mailer } from "../mail/mailer.js";

export const RESET_TOKEN_TTL_MINUTES = 60;
export const MAX_REQUESTS_PER_HOUR = 5;


export interface PasswordResetDeps {
  mailer: Mailer;
  /** Public base URL used to build the reset link, e.g. https://aletheia.example.org */
  baseUrl: string;
  lang?: "en" | "es";
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  status: string;
  auth_source?: string;
}


interface TokenRow {
  id: string;
  user_id: string;
  expires_at: string;
  used_at: string | null;
}


// ---------------------------------------------------------------------------------------------
// Async variants (v21 full cutover), on app.store (Postgres by default). The sync
// request/consume functions were deleted. Token consume marks
// the token used and sets the password in ONE SERIALIZABLE transaction.
// ---------------------------------------------------------------------------------------------

const requestsByAppAsync = new WeakMap<object, Map<string, { count: number; resetAt: number }>>();

function requestCountsAsync(app: AppContext): Map<string, { count: number; resetAt: number }> {
  let map = requestsByAppAsync.get(app.store);
  if (!map) requestsByAppAsync.set(app.store, (map = new Map()));
  return map;
}

async function findUserAsync(app: AppContext, email: string): Promise<UserRow | undefined> {
  // auth_source exists from migration 003 onward; select it when present.
  try {
    return await app.store.get<UserRow>("SELECT id, email, display_name, status, auth_source FROM users WHERE email = ?", email);
  } catch {
    return await app.store.get<UserRow>("SELECT id, email, display_name, status FROM users WHERE email = ?", email);
  }
}

/** Async mirror of requestPasswordReset. Always resolves successfully (generic response). */
export async function requestPasswordResetAsync(app: AppContext, emailInput: string, deps: PasswordResetDeps, ip: string): Promise<{ ok: true }> {
  const email = emailInput.trim().toLowerCase();
  const now = app.clock.now();
  // F10: distributed limiter scopes for password reset (per-IP, per-email),
  // in addition to the per-process counter below.
  if ((await rateLimitBlockedAsync(app, "reset:ip", ip)) || (await rateLimitBlockedAsync(app, "reset:email", email))) {
    await securityLogAsync(app, "password_reset.rate_limited", null, ip, { scope: "distributed" });
    return { ok: true };
  }
  await rateLimitHitAsync(app, "reset:ip", ip, now.getTime());
  await rateLimitHitAsync(app, "reset:email", email, now.getTime());
  const counts = requestCountsAsync(app);
  const entry = counts.get(email);
  if (entry && entry.resetAt > now.getTime() && entry.count >= MAX_REQUESTS_PER_HOUR) {
    await securityLogAsync(app, "password_reset.rate_limited", null, ip, {});
    return { ok: true };
  }
  if (!entry || entry.resetAt <= now.getTime()) counts.set(email, { count: 1, resetAt: now.getTime() + 60 * 60_000 });
  else entry.count += 1;

  const user = await findUserAsync(app, email);
  if (!user || user.status !== "active" || user.auth_source === "oidc") {
    await securityLogAsync(app, "password_reset.requested_unknown_or_ineligible", null, ip, {});
    return { ok: true };
  }
  const token = randomToken(32);
  const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_MINUTES * 60_000).toISOString();
  const nowIso = now.toISOString();
  await app.store.transaction(async (tx) => {
    // A new link supersedes earlier unused links for that user.
    await tx.run("DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL", user.id);
    await tx.run("DELETE FROM password_reset_tokens WHERE expires_at < ?", nowIso);
    await tx.run(
      "INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at, requested_ip) VALUES (?, ?, ?, ?, ?, ?)",
      newId("prt"),
      user.id,
      sha256Hex(token),
      nowIso,
      expiresAt,
      ip,
    );
    await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "user.password_reset_requested", actor: { kind: "system", userId: null }, occurredAt: nowIso, payload: { userId: user.id } });
  });
  const resetUrl = `${deps.baseUrl.replace(/\/$/, "")}/#/reset-password?token=${encodeURIComponent(token)}`;
  const receipt = await deps.mailer.send(passwordResetMail({ to: user.email, displayName: user.display_name, resetUrl, expiresMinutes: RESET_TOKEN_TTL_MINUTES, lang: deps.lang ?? "en" }));
  await app.store.run(
    "INSERT INTO mail_log (to_address, subject, message_id, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    user.email,
    "password reset",
    receipt.messageId,
    receipt.accepted ? "sent" : "no_transport",
    receipt.detail,
    nowIso,
  );
  if (!receipt.accepted) await securityLogAsync(app, "password_reset.mail_failed", user.id, ip, { detail: receipt.detail });
  return { ok: true };
}

/** Async mirror of consumePasswordReset. Throws INVALID/EXPIRED token errors. */
export async function consumePasswordResetAsync(app: AppContext, token: string, newPassword: string): Promise<{ userId: string }> {
  if (!token || token.length > 200) throw badRequest("RESET_TOKEN_INVALID", "This password-reset link is not valid. Request a new one.");
  const row = await app.store.get<TokenRow>("SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?", sha256Hex(token));
  if (!row) throw badRequest("RESET_TOKEN_INVALID", "This password-reset link is not valid. Request a new one.");
  if (row.used_at) throw badRequest("RESET_TOKEN_INVALID", "This password-reset link has already been used. Request a new one.");
  const now = app.clock.now();
  if (row.expires_at <= now.toISOString()) {
    await app.store.run("DELETE FROM password_reset_tokens WHERE id = ?", row.id);
    throw badRequest("RESET_TOKEN_EXPIRED", "This password-reset link has expired. Request a new one.");
  }
  if (newPassword.length < 12) throw badRequest("WEAK_PASSWORD", "Choose a password of at least 12 characters.");
  const nowIso = now.toISOString();
  // The password is hashed BEFORE the transaction opens (scrypt is CPU work,
  // not a database wait); the token-used mark, the password set and the event
  // then commit atomically, exactly as the sync version's single transaction.
  let passwordHash: string;
  try {
    passwordHash = hashPassword(newPassword, app.config.passwordHash);
  } catch (error) {
    throw badRequest("WEAK_PASSWORD", error instanceof Error ? error.message : "Password rejected.");
  }
  await app.store.transaction(async (tx) => {
    await tx.run("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?", nowIso, row.id);
    await tx.run("DELETE FROM password_reset_tokens WHERE user_id = ? AND id <> ? AND used_at IS NULL", row.user_id, row.id);
    await setPasswordHashTx(tx, app.store.eventKeys, row.user_id, passwordHash, { kind: "user", userId: row.user_id }, nowIso);
    await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "user.password_reset_completed", actor: { kind: "user", userId: row.user_id }, occurredAt: nowIso, payload: { userId: row.user_id } });
  });
  return { userId: row.user_id };
}

/** Async mirror of liveTokenCount (test helper). */
export async function liveTokenCountAsync(app: Pick<AppContext, "store">, userId: string, nowIso: string): Promise<number> {
  return Number((await app.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL AND expires_at > ?", userId, nowIso))?.n ?? 0);
}
