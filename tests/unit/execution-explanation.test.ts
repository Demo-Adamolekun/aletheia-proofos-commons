// Walkthrough fix (2026-12-30), Finding 3: a refused or failed protected
// execution must never surface as a bare generic failure. withGateExplanation
// wraps the execute call: a gate DENY and any AppError pass through
// untouched; an UNHANDLED failure is re-reported as an EXECUTION_FAILED
// AppError naming the failing gate checks the read-only preview computes
// for the same action and requester — nothing that user cannot already
// see on the preview. If the preview cannot be computed either, the
// original error is rethrown unchanged (no fabricated explanation).

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { withGateExplanation, type ExecuteResponse } from "../../src/server/proofspine/execution.js";
import { AppError } from "../../src/server/util.js";
import type { Check } from "../../core/gate-decision.js";

const RESPONSE: ExecuteResponse = { decision: "DENY", evaluationId: "gev_test", executionId: null, reasons: ["APPROVAL_MISSING"], checks: [], idempotentReplay: false };

const check = (id: string, passed: boolean, code: string): Check => ({ id, passed, code, detail: {} }) as Check;

describe("withGateExplanation", () => {
  test("a completed execution passes through untouched and never consults the preview", async () => {
    let explained = false;
    const res = await withGateExplanation(
      async () => RESPONSE,
      async () => {
        explained = true;
        return { checks: [] };
      },
    );
    assert.equal(res, RESPONSE);
    assert.equal(explained, false);
  });

  test("an AppError (step-up, forbidden, not-found) passes through untouched", async () => {
    const original = new AppError(403, "STEP_UP_REQUIRED", "Sign in again to confirm this change.");
    await assert.rejects(
      withGateExplanation(
        async () => {
          throw original;
        },
        async () => ({ checks: [check("approvals", false, "APPROVAL_MISSING")] }),
      ),
      (err: unknown) => err === original,
    );
  });

  test("an unhandled failure is re-reported naming the preview's failing checks", async () => {
    await assert.rejects(
      withGateExplanation(
        async () => {
          throw new Error("key service unavailable");
        },
        async () => ({
          checks: [check("snapshot", true, "OK"), check("approvals", false, "APPROVAL_MISSING"), check("consent", false, "CONSENT_MISSING")],
        }),
      ),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.status, 500);
        assert.equal(err.code, "EXECUTION_FAILED");
        assert.match(err.message, /APPROVAL_MISSING/);
        assert.match(err.message, /CONSENT_MISSING/);
        assert.doesNotMatch(err.message, /\bOK\b/);
        assert.deepEqual(err.details, {
          failingChecks: [
            { id: "approvals", code: "APPROVAL_MISSING" },
            { id: "consent", code: "CONSENT_MISSING" },
          ],
        });
        return true;
      },
    );
  });

  test("when the preview also fails, the original error is rethrown — nothing is fabricated", async () => {
    const original = new Error("database unreachable");
    await assert.rejects(
      withGateExplanation(
        async () => {
          throw original;
        },
        async () => {
          throw new Error("preview failed too");
        },
      ),
      (err: unknown) => err === original,
    );
  });

  test("when the preview shows no failing check, the original error is rethrown", async () => {
    const original = new Error("storage fault after the decision");
    await assert.rejects(
      withGateExplanation(
        async () => {
          throw original;
        },
        async () => ({ checks: [check("snapshot", true, "OK")] }),
      ),
      (err: unknown) => err === original,
    );
  });
});
