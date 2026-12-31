// The single protected-execution path — PostgreSQL only (v21 full cutover).
//
// Every way of executing a protected action — the API route, the administrative route and the
// scheduled-job runner — calls executeProtectedActionAsync(). There is no other code that inserts into
// `executions` or `outbox` (tests/integration/architecture.test.ts checks this), and the database
// refuses an execution row without a PERMIT evaluation for the same action (migration triggers).
//
// The synchronous SQLite gate (executeProtectedAction / previewGate) is DELETED: the gate must
// be PG-only, no fallback, no dual-write. The async entry points below require the production
// gate (app.pgGate, or explicit pgDeps) and fail closed — ServiceUnavailableError — when none
// is attached, instead of silently serving from SQLite. Gate logic itself is unchanged: it
// lives in execution-pg.ts (one SERIALIZABLE transaction: build the gate input from stored
// records, decide with the pure function, sign and persist the evaluation, and on PERMIT
// insert the execution, mark the action executed and enqueue the outbox message).

import { AppError, ServiceUnavailableError } from "../util.js";
import type { Check } from "../../../core/gate-decision.js";
import type { AppContext } from "../context.js";
import { SPAN_AUTHORIZE, withSpan } from "../telemetry.js";
import { executeProtectedActionPg, previewGatePg, type PgGateDeps } from "./execution-pg.js";
import type { EvaluationOrigin } from "./records.js";

export interface ExecuteRequest {
  actionId: string;
  requesterId: string;
  origin: Exclude<EvaluationOrigin, "dispatcher">;
  requestId: string;
  idempotencyKey: string;
}

export interface ExecuteResponse {
  decision: "PERMIT" | "DENY";
  evaluationId: string;
  executionId: string | null;
  reasons: string[];
  checks: Check[];
  idempotentReplay: boolean;
}

/** Resolve the production gate deps, or fail closed: there is no SQLite gate any more. */
export function requirePgGate(app: AppContext, pgDeps?: PgGateDeps): PgGateDeps {
  const deps = pgDeps ?? app.pgGate;
  if (!deps) {
    throw new ServiceUnavailableError(
      "POSTGRES_GATE_UNAVAILABLE",
      "The Postgres release gate is not attached. Protected execution is unavailable; no action was taken.",
    );
  }
  return deps;
}

/**
 * Async entry point: the Postgres production gate, PG-only. `pgDeps` overrides
 * app.pgGate (tests); with neither, this throws instead of falling back to SQLite.
 */
export async function executeProtectedActionAsync(app: AppContext, req: ExecuteRequest, pgDeps?: PgGateDeps): Promise<ExecuteResponse> {
  // Telemetry (Phase 6): the aletheia.authorize span belongs at THIS
  // seam — the single protected-execution path every caller (API route,
  // admin route, advisory airlock, scheduled jobs) funnels through —
  // recording only the operation code and the PERMIT/DENY outcome.
  // (The span's original home, validateAuthorizationBinding in
  // authorization.ts, is not on the production execution path; the gate
  // decides in execution-pg.ts.) The span changes nothing about the
  // decision: withSpan rethrows unchanged and is a no-op without an SDK.
  return withSpan(SPAN_AUTHORIZE, { "aletheia.operation": "execute" }, async (span) => {
    const result = await executeProtectedActionPg(requirePgGate(app, pgDeps), req);
    span.setAttribute("aletheia.authorized", result.decision === "PERMIT");
    return result;
  }) as Promise<ExecuteResponse>;
}

/** Async preview: the Postgres production gate, PG-only. Never authorizes anything. */
export async function previewGateAsync(app: AppContext, actionId: string, requesterId: string, pgDeps?: PgGateDeps) {
  return previewGatePg(requirePgGate(app, pgDeps), actionId, requesterId);
}

/**
 * Execute, and never let a refusal surface as a bare failure
 * (walkthrough fix, 2026-12-30). A gate DENY already returns its named
 * checks, and an AppError already carries a precise, user-safe message —
 * both pass through untouched. But an UNHANDLED failure inside the gate
 * (a signing or storage fault, say) rolls the transaction back and would
 * otherwise reach the user as the generic "The request failed." text,
 * naming nothing — while the same user can already see exactly which
 * gate checks fail on the gate preview. So on that path only, compute
 * the read-only preview for the same action and requester and name its
 * failing checks in the error. The preview shows that user nothing they
 * cannot already see, authorizes nothing, and if the preview itself
 * fails the original error is rethrown unchanged.
 */
export async function withGateExplanation(
  run: () => Promise<ExecuteResponse>,
  explain: () => Promise<{ checks: Check[] }>,
): Promise<ExecuteResponse> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof AppError) throw err;
    let failing: Check[] | null = null;
    try {
      failing = (await explain()).checks.filter((c) => !c.passed);
    } catch {
      failing = null;
    }
    if (failing && failing.length > 0) {
      throw new AppError(
        500,
        "EXECUTION_FAILED",
        `The release could not be completed. The release gate currently refuses this action: ${failing.map((c) => c.code).join(", ")}.`,
        { failingChecks: failing.map((c) => ({ id: c.id, code: c.code })) },
      );
    }
    throw err;
  }
}

/** executeProtectedActionAsync with withGateExplanation applied (the API routes use this). */
export async function executeProtectedActionExplainedAsync(app: AppContext, req: ExecuteRequest, pgDeps?: PgGateDeps): Promise<ExecuteResponse> {
  return withGateExplanation(
    () => executeProtectedActionAsync(app, req, pgDeps),
    () => previewGateAsync(app, req.actionId, req.requesterId, pgDeps),
  );
}
