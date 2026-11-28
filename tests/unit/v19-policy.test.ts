// V19 unit tests for core/policy.js — branch coverage was 53.49% from unit
// tests alone (2026-11-21). These cases hit every validation branch in
// validateRule / validatePolicyDefinition that the earlier suite did not reach.

import { test } from "node:test";
import assert from "node:assert/strict";
import { validateRule, validatePolicyDefinition, defaultPolicyDefinition } from "../../core/policy.js";

function rule(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    requiredApprovals: 1,
    approverRoles: ["reviewer"],
    executorRoles: ["caseworker"],
    approvalTtlSeconds: 3600,
    consent: { required: false, mustCoverRecipient: false },
    redaction: { reviewRequired: true, reviewerRoles: ["reviewer"], blockingCategories: ["ssn"] },
    allowedRecipientKinds: ["client"],
    ...overrides,
  };
}

test("validateRule: non-objects, missing and unknown fields", () => {
  for (const bad of [null, "x", 3, [], true]) assert.deepEqual(validateRule(bad), ["rule must be an object"]);
  const missing = rule();
  delete missing["approvalTtlSeconds"];
  assert.ok(validateRule(missing).some((e) => e.includes("approvalTtlSeconds is required")));
  const extra = rule({ surprise: 1 });
  assert.ok(validateRule(extra).some((e) => e.includes("surprise is not a recognized field")));
});

test("validateRule: requiredApprovals and TTL hard floors", () => {
  for (const n of [0, 6, 1.5, "1", NaN]) {
    assert.ok(validateRule(rule({ requiredApprovals: n })).some((e) => e.includes("requiredApprovals")), String(n));
  }
  assert.deepEqual(validateRule(rule({ requiredApprovals: 5 })), []);
  for (const ttl of [59, 30 * 24 * 3600 + 1, 1.5, "3600"]) {
    assert.ok(validateRule(rule({ approvalTtlSeconds: ttl })).some((e) => e.includes("approvalTtlSeconds")), String(ttl));
  }
  assert.deepEqual(validateRule(rule({ approvalTtlSeconds: 60 })), []);
  assert.deepEqual(validateRule(rule({ approvalTtlSeconds: 30 * 24 * 3600 })), []);
});

test("validateRule: role lists — non-array, empty, duplicates, unknown roles, admin floor", () => {
  assert.ok(validateRule(rule({ approverRoles: "reviewer" })).some((e) => e.includes("approverRoles must be an array")));
  assert.ok(validateRule(rule({ approverRoles: [] })).some((e) => e.includes("must not be empty")));
  assert.ok(validateRule(rule({ approverRoles: ["reviewer", "reviewer"] })).some((e) => e.includes("duplicate")));
  assert.ok(validateRule(rule({ approverRoles: ["superuser"] })).some((e) => e.includes("unknown value")));
  assert.ok(validateRule(rule({ approverRoles: ["admin"] })).some((e) => e.includes("must not include admin")));
  assert.ok(validateRule(rule({ executorRoles: [] })).some((e) => e.includes("must not be empty")));
  assert.ok(validateRule(rule({ executorRoles: [1] })).some((e) => e.includes("unknown value")));
  // Admin may execute but may never approve or review.
  assert.deepEqual(validateRule(rule({ executorRoles: ["admin"] })), []);
  assert.ok(
    validateRule(rule({ redaction: { reviewRequired: true, reviewerRoles: ["admin"], blockingCategories: [] } })).some((e) =>
      e.includes("redaction.reviewerRoles must not include admin"),
    ),
  );
});

test("validateRule: consent and redaction sub-objects", () => {
  assert.ok(validateRule(rule({ consent: "yes" })).some((e) => e.includes("consent must be an object")));
  assert.ok(validateRule(rule({ consent: { required: "yes", mustCoverRecipient: false } })).some((e) => e.includes("consent.required must be a boolean")));
  assert.ok(validateRule(rule({ consent: { required: true, mustCoverRecipient: "yes" } })).some((e) => e.includes("mustCoverRecipient must be a boolean")));
  assert.ok(
    validateRule(rule({ consent: { required: false, mustCoverRecipient: true } })).some((e) => e.includes("mustCoverRecipient requires consent.required")),
  );
  assert.deepEqual(validateRule(rule({ consent: { required: true, mustCoverRecipient: true } })), []);

  assert.ok(validateRule(rule({ redaction: 7 })).some((e) => e.includes("redaction must be an object")));
  assert.ok(
    validateRule(rule({ redaction: { reviewRequired: "yes", reviewerRoles: ["reviewer"], blockingCategories: [] } })).some((e) =>
      e.includes("reviewRequired must be a boolean"),
    ),
  );
  assert.ok(
    validateRule(rule({ redaction: { reviewRequired: true, reviewerRoles: [], blockingCategories: [] } })).some((e) =>
      e.includes("redaction.reviewerRoles must not be empty"),
    ),
  );
  // No review required: an empty reviewer list is acceptable.
  assert.deepEqual(validateRule(rule({ redaction: { reviewRequired: false, reviewerRoles: [], blockingCategories: [] } })), []);
  assert.ok(
    validateRule(rule({ redaction: { reviewRequired: true, reviewerRoles: ["reviewer"], blockingCategories: ["passport"] } })).some((e) =>
      e.includes("unknown value"),
    ),
  );
  assert.ok(
    validateRule(rule({ redaction: { reviewRequired: true, reviewerRoles: ["reviewer"], blockingCategories: ["ssn", "ssn"] } })).some((e) =>
      e.includes("duplicate"),
    ),
  );
  assert.ok(validateRule(rule({ allowedRecipientKinds: [] })).some((e) => e.includes("must not be empty")));
  assert.ok(validateRule(rule({ allowedRecipientKinds: ["everyone"] })).some((e) => e.includes("unknown value")));
});

test("validatePolicyDefinition: non-objects, schema, name/description bounds, actionRules", () => {
  assert.deepEqual(validatePolicyDefinition(null), { ok: false, errors: ["policy must be a JSON object"] });
  assert.deepEqual(validatePolicyDefinition("x").ok, false);
  const wrongSchema = { ...defaultPolicyDefinition(), schema: "aletheia.policy/v2" };
  assert.equal(validatePolicyDefinition(wrongSchema).ok, false);
  const noName = { ...defaultPolicyDefinition(), name: "   " };
  assert.equal(validatePolicyDefinition(noName).ok, false);
  const longName = { ...defaultPolicyDefinition(), name: "x".repeat(201) };
  assert.equal(validatePolicyDefinition(longName).ok, false);
  assert.equal(validatePolicyDefinition({ ...defaultPolicyDefinition(), name: "x".repeat(200) }).ok, true);
  const longDesc = { ...defaultPolicyDefinition(), description: "x".repeat(2001) };
  assert.equal(validatePolicyDefinition(longDesc).ok, false);
  assert.equal(validatePolicyDefinition({ ...defaultPolicyDefinition(), description: 5 }).ok, false);

  const noRules = { ...defaultPolicyDefinition(), actionRules: "none" };
  assert.equal(validatePolicyDefinition(noRules).ok, false);
  const emptyRules = { ...defaultPolicyDefinition(), actionRules: {} };
  const emptyRes = validatePolicyDefinition(emptyRules);
  assert.equal(emptyRes.ok, false);
  assert.ok(!emptyRes.ok && emptyRes.errors.some((e) => e.includes("at least one action type")));
  const unknownType = defaultPolicyDefinition() as unknown as Record<string, unknown>;
  (unknownType["actionRules"] as Record<string, unknown>)["wire_funds"] = (unknownType["actionRules"] as Record<string, Record<string, unknown>>)["send_client_notice"];
  const unknownRes = validatePolicyDefinition(unknownType);
  assert.equal(unknownRes.ok, false);
  assert.ok(!unknownRes.ok && unknownRes.errors.some((e) => e.includes("not a known action type")));
  const badRule = defaultPolicyDefinition() as unknown as Record<string, unknown>;
  ((badRule["actionRules"] as Record<string, Record<string, unknown>>)["send_client_notice"] as Record<string, unknown>)["requiredApprovals"] = 0;
  const badRes = validatePolicyDefinition(badRule);
  assert.equal(badRes.ok, false);
  assert.ok(!badRes.ok && badRes.errors.some((e) => e.includes("requiredApprovals")));

  assert.equal(validatePolicyDefinition(defaultPolicyDefinition()).ok, true);
});
