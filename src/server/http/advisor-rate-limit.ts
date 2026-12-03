// Advisor-generation rate limit (public-demo cost guardrail).
//
// POST /api/matters/:matterId/recommendations/generate is the one route that
// calls an advisor's recommend(): with the Anthropic-backed advisor
// (Aletheia AI) every call is a paid AI-model request, so an uncapped public
// demo is an open wallet. This module caps generation per signed-in user and
// per client IP over a fixed window (config: advisorRateLimit*).
//
//   * Counters live in the shared `rate_limit_counters` table (migration
//     007) under the keys `advisor-gen:user:<userId>` and
//     `advisor-gen:ip:<ip>`, incremented inside one store transaction, so
//     every app process sharing the database shares the caps and a restart
//     does not reset them.
//   * An attempt is counted when it is checked, whether or not it is
//     allowed, so repeated refused attempts cannot probe for the window
//     edge for free. The window is fixed: it ends windowMinutes after the
//     first counted attempt, and refused attempts do not extend it.
//   * FAIL CLOSED: if the counters cannot be read or written (store
//     unavailable), generation is refused with 429
//     ADVISOR_RATE_LIMIT_UNAVAILABLE rather than allowed unbounded — the
//     advisor costs money, so an unverifiable budget means no call. Only
//     this route is affected; every other route proceeds normally.
//   * The only way to run uncapped is to disable the limiter in config,
//     and production startup refuses that setting (config.ts production
//     gate), so a production deployment cannot silently lose the cap.

import type { AppContext } from "../context.js";
import { AppError } from "../util.js";

export interface AdvisorRateLimitDecision {
  allowed: boolean;
  /** Which cap refused the request when `allowed` is false. */
  scope: "user" | "ip" | null;
  /** The cap of the refusing scope (the per-user cap when allowed). */
  limit: number;
  /** Seconds until the refusing scope's window resets; 0 when allowed. */
  retryAfterSeconds: number;
}

const USER_KEY_PREFIX = "advisor-gen:user:";
const IP_KEY_PREFIX = "advisor-gen:ip:";

/**
 * Count one advisor-generation attempt for (userId, ip) and report whether
 * it is within both caps for the current window. Throws AppError 429
 * (ADVISOR_RATE_LIMIT_UNAVAILABLE) when the counters cannot be reached:
 * generation must never proceed on an unverifiable budget.
 */
export async function checkAdvisorGenerationLimitAsync(
  app: Pick<AppContext, "store" | "clock" | "config">,
  userId: string,
  ip: string,
): Promise<AdvisorRateLimitDecision> {
  const config = app.config;
  if (!config.advisorRateLimitEnabled) return { allowed: true, scope: null, limit: config.advisorRateLimitPerUser, retryAfterSeconds: 0 };
  const windowMs = config.advisorRateLimitWindowMinutes * 60_000;
  const now = app.clock.now().getTime();
  const nowIso = new Date(now).toISOString();
  try {
    return await app.store.transaction(async (tx) => {
      const hit = async (key: string): Promise<{ count: number; retryAfterMs: number }> => {
        const row = await tx.get<{ window_start: string; count: number }>("SELECT window_start, count FROM rate_limit_counters WHERE key = ?", key);
        if (!row || new Date(row.window_start).getTime() + windowMs <= now) {
          await tx.run(
            "INSERT INTO rate_limit_counters (key, window_start, count, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1, updated_at = excluded.updated_at",
            key,
            nowIso,
            nowIso,
          );
          return { count: 1, retryAfterMs: 0 };
        }
        const count = Number(row.count) + 1;
        await tx.run("UPDATE rate_limit_counters SET count = ?, updated_at = ? WHERE key = ?", count, nowIso, key);
        return { count, retryAfterMs: Math.max(0, new Date(row.window_start).getTime() + windowMs - now) };
      };
      const user = await hit(USER_KEY_PREFIX + userId);
      if (user.count > config.advisorRateLimitPerUser) {
        return { allowed: false, scope: "user" as const, limit: config.advisorRateLimitPerUser, retryAfterSeconds: Math.max(1, Math.ceil(user.retryAfterMs / 1000)) };
      }
      const addr = await hit(IP_KEY_PREFIX + ip);
      if (addr.count > config.advisorRateLimitPerIp) {
        return { allowed: false, scope: "ip" as const, limit: config.advisorRateLimitPerIp, retryAfterSeconds: Math.max(1, Math.ceil(addr.retryAfterMs / 1000)) };
      }
      return { allowed: true, scope: null, limit: config.advisorRateLimitPerUser, retryAfterSeconds: 0 };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      429,
      "ADVISOR_RATE_LIMIT_UNAVAILABLE",
      "Recommendation generation is paused because the demo's usage limit could not be checked. Nothing was generated. Please try again in a few minutes.",
    );
  }
}
