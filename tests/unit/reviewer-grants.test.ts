// External Reviewer Access Grants (RFC-076) — the pure access decision.
//
// The decision is fail-closed and ordered: revocation is reported before
// expiry, expiry before scope, so a refused exercise always names the
// strongest reason. The expiry boundary is exclusive: an exercise
// exactly at expiresAt is already expired.

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAccess, type ReviewerAccessGrant } from "../../src/server/pilot/reviewer-grants.js";

const base: Pick<ReviewerAccessGrant, "status" | "expiresAt" | "matterScope" | "artifactScope"> = {
  status: "active",
  expiresAt: "2026-11-20T17:00:00.000Z",
  matterScope: ["matter_a", "matter_b"],
  artifactScope: "redacted_bundle",
};
const NOW = "2026-11-20T16:00:00.000Z";

test("positive: in-scope matter at the granted scope is allowed", () => {
  assert.deepEqual(evaluateAccess(base, { matterId: "matter_a", requestedScope: "redacted_bundle", nowIso: NOW }), { allowed: true });
});

test("positive: a narrower exercise than the grant allows is allowed", () => {
  assert.deepEqual(evaluateAccess(base, { matterId: "matter_b", requestedScope: "metadata_only", nowIso: NOW }), { allowed: true });
  assert.deepEqual(
    evaluateAccess({ ...base, artifactScope: "specific_artifacts" }, { matterId: "matter_a", requestedScope: "redacted_bundle", nowIso: NOW }),
    { allowed: true },
  );
});

test("negative: a revoked grant refuses everything", () => {
  assert.deepEqual(evaluateAccess({ ...base, status: "revoked" }, { matterId: "matter_a", requestedScope: "metadata_only", nowIso: NOW }), {
    allowed: false,
    reason: "GRANT_REVOKED",
  });
});

test("negative: an expired grant refuses, and expiry is reported before scope failures", () => {
  assert.deepEqual(evaluateAccess(base, { matterId: "matter_a", requestedScope: "metadata_only", nowIso: "2026-11-20T17:00:00.001Z" }), {
    allowed: false,
    reason: "GRANT_EXPIRED",
  });
  assert.deepEqual(evaluateAccess(base, { matterId: "matter_elsewhere", requestedScope: "specific_artifacts", nowIso: "2026-11-21T00:00:00.000Z" }), {
    allowed: false,
    reason: "GRANT_EXPIRED",
  });
});

test("boundary: an exercise exactly at expiresAt is expired; one second before is allowed", () => {
  assert.deepEqual(evaluateAccess(base, { matterId: "matter_a", requestedScope: "metadata_only", nowIso: "2026-11-20T17:00:00.000Z" }), {
    allowed: false,
    reason: "GRANT_EXPIRED",
  });
  assert.deepEqual(evaluateAccess(base, { matterId: "matter_a", requestedScope: "metadata_only", nowIso: "2026-11-20T16:59:59.000Z" }), { allowed: true });
});

test("negative: a matter outside the grant's explicit scope is refused", () => {
  assert.deepEqual(evaluateAccess(base, { matterId: "matter_elsewhere", requestedScope: "metadata_only", nowIso: NOW }), {
    allowed: false,
    reason: "MATTER_OUT_OF_SCOPE",
  });
});

test("negative: an exercise wider than the granted scope class is refused", () => {
  assert.deepEqual(evaluateAccess(base, { matterId: "matter_a", requestedScope: "specific_artifacts", nowIso: NOW }), {
    allowed: false,
    reason: "SCOPE_EXCEEDS_GRANT",
  });
  assert.deepEqual(
    evaluateAccess({ ...base, artifactScope: "metadata_only" }, { matterId: "matter_a", requestedScope: "redacted_bundle", nowIso: NOW }),
    { allowed: false, reason: "SCOPE_EXCEEDS_GRANT" },
  );
});

test("adversarial: revocation outranks expiry and scope in the reported reason", () => {
  assert.deepEqual(
    evaluateAccess({ ...base, status: "revoked" }, { matterId: "matter_elsewhere", requestedScope: "specific_artifacts", nowIso: "2027-01-01T00:00:00.000Z" }),
    { allowed: false, reason: "GRANT_REVOKED" },
  );
});

test("adversarial: an empty matter scope can never allow anything", () => {
  assert.deepEqual(evaluateAccess({ ...base, matterScope: [] }, { matterId: "matter_a", requestedScope: "metadata_only", nowIso: NOW }), {
    allowed: false,
    reason: "MATTER_OUT_OF_SCOPE",
  });
});
