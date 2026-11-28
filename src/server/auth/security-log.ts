import type { AppContext } from "../context.js";
import { canonicalize } from "../../../core/canonical.js";


// ---------------------------------------------------------------------------------------------
// Async variants (v21 full cutover). Writes go to app.store (Postgres by
// default) and never to app.db. Fail-open contract: a failed write is
// logged, never thrown, so the security log can't become a way to block the
// request path it describes. The sync securityLog was deleted.
// ---------------------------------------------------------------------------------------------

/** Record security-relevant activity that is not itself evidence: failed logins, lockouts,
 * rejected authorization assertions, permission denials. Same row as before, on app.store. */
export async function securityLogAsync(app: Pick<AppContext, "store" | "clock" | "log">, kind: string, userId: string | null, ip: string | null, detail: Record<string, unknown>): Promise<void> {
  try {
    await app.store.run(
      "INSERT INTO security_log (occurred_at, kind, user_id, ip, detail_json) VALUES (?, ?, ?, ?, ?)",
      app.clock.now().toISOString(),
      kind,
      userId,
      ip,
      canonicalize(detail),
    );
  } catch (error) {
    app.log.warn("security log write failed", { kind, error: error instanceof Error ? error.message : String(error) });
  }
}
