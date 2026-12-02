// SPDX-License-Identifier: MPL-2.0
// Distributed rate limiting (v23 Phase 5, F10).
//
// The prompt cited this file as the existing Postgres rate limiter; it did
// not exist — limiting was per-process in memory (users.ts), so counters
// reset on restart and were not shared between processes. This module is
// the limiter the prompt assumed:
//
//   * On a Postgres-backed store, counters live in `rate_limit_counters`
//     (created by migration 007 — one row per composite scope+key) and are
//     incremented inside a store transaction, so every app process
//     sharing the database shares the limits.
//   * On the test-only SQLite store the same table is used, so behaviour
//     is identical in tests.
//   * Scopes are deliberately separate per surface and per key kind —
//     `login:ip`, `login:account`, `stepup:user`, `totp:user`,
//     `reset:ip`, `reset:email` — so failures on one surface (e.g. one
//     session's step-up attempts) can never consume another surface's
//     budget or starve everyone's sign-ins (F10 per-user throttling).
//   * `rateLimitEnabled` (config) defaults ON; production refuses to
//     start with it disabled (see config.ts production gate).

import type { AppContext } from "../context.js";

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  retryAfterMs: number;
}

export const RATE_LIMIT_WINDOW_MS = 10 * 60_000;

export const RATE_LIMITS = {
  "login:ip": 30,
  "login:account": 20,
  "stepup:user": 10,
  "totp:user": 20,
  "reset:ip": 20,
  "reset:email": 5,
} as const;

export type RateLimitScope = keyof typeof RATE_LIMITS;

/**
 * Record one attempt in (scope, key) and report whether it is within the
 * scope's limit for the current window. The increment and the read happen
 * in one store transaction so concurrent processes cannot both slip under
 * the limit. When limiting is disabled in config, always allows (and
 * records nothing) — production config refuses that setting.
 */
export async function rateLimitHitAsync(
  app: Pick<AppContext, "store" | "clock" | "config">,
  scope: RateLimitScope,
  key: string,
  nowMs?: number,
): Promise<RateLimitResult> {
  const limit = RATE_LIMITS[scope];
  if (!app.config.rateLimitEnabled) return { allowed: true, count: 0, limit, retryAfterMs: 0 };
  const now = nowMs ?? app.clock.now().getTime();
  const windowStart = new Date(now).toISOString();
  const compositeKey = `${scope}:${key}`;
  return await app.store.transaction(async (tx) => {
    const row = await tx.get<{ window_start: string; count: number }>(
      "SELECT window_start, count FROM rate_limit_counters WHERE key = ?",
      compositeKey,
    );
    if (!row || new Date(row.window_start).getTime() + RATE_LIMIT_WINDOW_MS <= now) {
      await tx.run(
        "INSERT INTO rate_limit_counters (key, window_start, count, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1, updated_at = excluded.updated_at",
        compositeKey,
        windowStart,
        windowStart,
      );
      return { allowed: true, count: 1, limit, retryAfterMs: 0 };
    }
    const count = Number(row.count) + 1;
    await tx.run("UPDATE rate_limit_counters SET count = ?, updated_at = ? WHERE key = ?", count, windowStart, compositeKey);
    const retryAfterMs = Math.max(0, new Date(row.window_start).getTime() + RATE_LIMIT_WINDOW_MS - now);
    return { allowed: count <= limit, count, limit, retryAfterMs };
  });
}

/** Read-only check (records nothing): is (scope, key) already at/over its limit? */
export async function rateLimitBlockedAsync(
  app: Pick<AppContext, "store" | "clock" | "config">,
  scope: RateLimitScope,
  key: string,
  nowMs?: number,
): Promise<boolean> {
  if (!app.config.rateLimitEnabled) return false;
  const now = nowMs ?? app.clock.now().getTime();
  const row = await app.store.get<{ window_start: string; count: number }>(
    "SELECT window_start, count FROM rate_limit_counters WHERE key = ?",
    `${scope}:${key}`,
  );
  if (!row) return false;
  if (new Date(row.window_start).getTime() + RATE_LIMIT_WINDOW_MS <= now) return false;
  return Number(row.count) >= RATE_LIMITS[scope];
}
