// V19 unit tests for core/gate-decision.js branches the earlier suite did not
// reach: the dispatch phase, every redaction-review status, every consent
// status, multi-status generic reason codes, and decide()'s fail-closed
// behaviour on garbage input. No server, no database.

import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, CHECK_IDS, type GateSnapshot } from "../../core/gate-decision.js";
import { defaultPolicyDefinition } from "../../core/policy.js";
import { scanText, applyRedactions } from "../../core/redaction-scan.js";

const T0 = "2026-11-20T15:00:00.000Z";
const LATER = "2026-11-21T15:00:00.000Z";
const policy = defaultPolicyDefinition();

function base(): GateSnapshot {
  return {
    schema: "aletheia.gate-input/v1",
    phase: "execute",
    evaluatedAt: T0,
    requester: { userId: "usr_cw", active: true, roles: ["caseworker"] },
    matter: { id: "mat_1", status: "open" },
    action: {
      id: "act_1",
      type: "send_client_notice",
      status: "submitted",
      revision: 2,
      payloadHash: "a".repeat(64),
      payloadIntact: true,
      recipient: { kind: "client", name: "Client", address: "client@example.invalid" },
      proposedBy: "usr_cw",
    },
    policy: { policyId: "release-policy", version: 1, definitionHash: "f".repeat(64), active: true, integrityVerified: true, activatedAt: "2026-11-01T00:00:00.000Z" },
    approvals: [
      {
        id: "apr_1",
        recordHash: "1".repeat(64),
        integrity: { recordHashValid: true, chainEventPresent: true },
        actionId: "act_1",
        actionRevision: 2,
        payloadHash: "a".repeat(64),
        policyId: "release-policy",
        policyVersion: 1,
        reviewerId: "usr_rv",
        reviewerActive: true,
        reviewerRoles: ["reviewer"],
        decision: "approve",
        createdAt: "2026-11-20T14:00:00.000Z",
        expiresAt: LATER,
        revoked: false,
      },
    ],
    consents: [],
    redaction: {
      findings: [{ category: "phone", fingerprint: "phone#1" }],
      reviews: [
        {
          id: "rdr_1",
          recordHash: "2".repeat(64),
          integrity: { recordHashValid: true, chainEventPresent: true },
          actionId: "act_1",
          actionRevision: 2,
          payloadHash: "a".repeat(64),
          reviewerId: "usr_rv",
          reviewerActive: true,
          reviewerRoles: ["reviewer"],
          decision: "cleared",
          acknowledgedFingerprints: ["phone#1"],
          createdAt: "2026-11-20T14:00:00.000Z",
        },
      ],
    },
    execution: { executionId: null, status: null },
  };
}

function reasons(mutate: (s: GateSnapshot) => void, def: unknown = policy): string[] {
  const s = base();
  mutate(s);
  const r = decide(s, def);
  if (r.decision === "PERMIT") assert.deepEqual(r.reasons, []);
  return r.reasons;
}

test("dispatch phase: executed + pending_dispatch permits; anything else denies", () => {
  const dispatched = base();
  dispatched.phase = "dispatch";
  dispatched.action.status = "executed";
  dispatched.execution = { executionId: "exe_1", status: "pending_dispatch" };
  const r = decide(dispatched, policy);
  assert.equal(r.decision, "PERMIT", JSON.stringify(r.reasons));
  assert.deepEqual(r.checks.map((c) => c.id), [...CHECK_IDS]);

  assert.ok(reasons((s) => { s.phase = "dispatch"; }).includes("DISPATCH_STATE_INVALID"), "execute-state snapshot is not dispatchable");
  assert.ok(
    reasons((s) => {
      s.phase = "dispatch";
      s.action.status = "executed";
      s.execution = { executionId: null, status: null };
    }).includes("DISPATCH_STATE_INVALID"),
  );
  assert.ok(
    reasons((s) => {
      s.phase = "dispatch";
      s.action.status = "executed";
      s.execution = { executionId: "exe_1", status: "delivered" };
    }).includes("DISPATCH_STATE_INVALID"),
  );
});

test("redaction reviews: every non-valid status denies with its specific code", () => {
  const cases: [string, (s: GateSnapshot) => void, string][] = [
    ["self-review", (s) => { (s.redaction.reviews[0] as any).reviewerId = "usr_cw"; }, "REDACTION_SELF_REVIEW"],
    ["findings unacknowledged", (s) => { (s.redaction.reviews[0] as any).acknowledgedFingerprints = []; }, "REDACTION_FINDINGS_UNACKNOWLEDGED"],
    ["changes required", (s) => { (s.redaction.reviews[0] as any).decision = "changes_required"; }, "REDACTION_CHANGES_REQUIRED"],
    ["reviewer inactive", (s) => { (s.redaction.reviews[0] as any).reviewerActive = false; }, "REDACTION_REVIEWER_INACTIVE"],
    ["reviewer without role", (s) => { (s.redaction.reviews[0] as any).reviewerRoles = ["caseworker"]; }, "REDACTION_REVIEWER_NOT_AUTHORIZED"],
    ["stale revision", (s) => { (s.redaction.reviews[0] as any).actionRevision = 1; }, "REDACTION_REVIEW_STALE"],
    ["wrong action", (s) => { (s.redaction.reviews[0] as any).actionId = "act_2"; }, "REDACTION_REVIEW_WRONG_ACTION"],
    ["integrity failure", (s) => { (s.redaction.reviews[0] as any).integrity.recordHashValid = false; }, "REDACTION_REVIEW_INTEGRITY_FAILURE"],
    ["missing review", (s) => { s.redaction.reviews = []; }, "REDACTION_REVIEW_MISSING"],
  ];
  for (const [name, mutate, code] of cases) assert.ok(reasons(mutate).includes(code), `${name}: expected ${code}, got ${reasons(mutate)}`);
});

test("redaction: blocking findings deny even with a valid review; review-not-required passes without one", () => {
  assert.ok(reasons((s) => { s.redaction.findings = [{ category: "ssn", fingerprint: "ssn#1" }]; }).includes("REDACTION_BLOCKING_FINDINGS"));
  const def = structuredClone(policy) as unknown as Record<string, unknown>;
  const rules = def["actionRules"] as Record<string, Record<string, Record<string, unknown>>>;
  rules["send_client_notice"]!["redaction"] = { reviewRequired: false, reviewerRoles: [], blockingCategories: [] };
  const s = base();
  s.redaction.reviews = [];
  s.redaction.findings = [];
  assert.equal(decide(s, def).decision, "PERMIT");
});

test("consent: every non-valid status denies with its specific code (consent-required rule)", () => {
  const def = structuredClone(policy) as unknown as Record<string, unknown>;
  const rules = def["actionRules"] as Record<string, Record<string, Record<string, unknown>>>;
  rules["send_client_notice"]!["consent"] = { required: true, mustCoverRecipient: true };
  const consent = () => ({
    id: "con_1",
    recordHash: "3".repeat(64),
    integrity: { recordHashValid: true, chainEventPresent: true },
    matterId: "mat_1",
    scope: ["send_client_notice"],
    recipient: { kind: "client", name: "Client", address: "client@example.invalid" },
    grantedAt: "2026-11-20T14:00:00.000Z",
    expiresAt: null as string | null,
    revoked: false,
  });
  const withConsent = (mutate: (c: ReturnType<typeof consent>) => void) => {
    const s = base();
    const c = consent();
    mutate(c);
    (s as unknown as Record<string, unknown>)["consents"] = [c];
    return decide(s, def);
  };
  assert.equal(withConsent(() => {}).decision, "PERMIT", "valid consent permits");
  const cases: [string, (c: ReturnType<typeof consent>) => void, string][] = [
    ["missing", () => {}, "CONSENT_MISSING"],
    ["wrong matter", (c) => { c.matterId = "mat_2"; }, "CONSENT_WRONG_MATTER"],
    ["revoked", (c) => { c.revoked = true; }, "CONSENT_REVOKED"],
    ["expired", (c) => { c.expiresAt = T0; }, "CONSENT_EXPIRED"],
    ["scope mismatch", (c) => { c.scope = ["submit_agency_filing"]; }, "CONSENT_SCOPE_MISMATCH"],
    ["recipient mismatch", (c) => { c.recipient = { kind: "client", name: "Client", address: "other@example.invalid" }; }, "CONSENT_RECIPIENT_MISMATCH"],
    ["not yet valid", (c) => { c.grantedAt = LATER; }, "CONSENT_NOT_YET_VALID"],
    ["integrity failure", (c) => { c.integrity.recordHashValid = false; }, "CONSENT_INTEGRITY_FAILURE"],
  ];
  for (const [name, mutate, code] of cases) {
    if (name === "missing") {
      assert.ok(reasons(() => {}, def).includes(code), name);
      continue;
    }
    const r = withConsent(mutate);
    assert.ok(r.reasons.includes(code), `${name}: expected ${code}, got ${JSON.stringify(r.reasons)}`);
  }
});

test("generic reason codes: several different approval failures collapse to the generic code", () => {
  const r = decide(
    (() => {
      const s = base();
      (s.approvals[0] as any).expiresAt = T0;
      s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2", actionRevision: 1, expiresAt: LATER });
      return s;
    })(),
    policy,
  );
  assert.ok(r.reasons.includes("INSUFFICIENT_VALID_APPROVALS"), JSON.stringify(r.reasons));
  // Two approvals failing the same way keep the specific code.
  assert.ok(
    reasons((s) => {
      (s.approvals[0] as any).expiresAt = T0;
      s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2" });
    }).includes("APPROVAL_EXPIRED"),
  );
});

test("redaction: overlapping findings of the same category merge into one marker", () => {
  const text = "SSN 123-45-6789 and SSN 123-45-6789 again";
  const findings = scanText(text);
  assert.equal(findings.filter((f) => f.category === "ssn").length, 2);
  const redacted = applyRedactions(text, findings);
  assert.equal(scanText(redacted).length, 0);
  assert.match(redacted, /\[REDACTED:ssn\]/);
  // Two overlapping spans of the same category collapse to a single marker.
  const overlapping = [
    { category: "phone", fingerprint: "phone#1", start: 0, end: 12 },
    { category: "phone", fingerprint: "phone#2", start: 5, end: 15 },
    { category: "email", fingerprint: "email#1", start: 10, end: 30 },
  ];
  const merged = applyRedactions("0123456789abcdefghij0123456789", overlapping);
  assert.equal(merged, "[REDACTED:phone+email]");
});

test("decide() fails closed on garbage input and invalid policy, never throwing", () => {
  for (const bad of [null, undefined, "x", 3, [], {}, { schema: "wrong", phase: "execute" }]) {
    const r = decide(bad as unknown as GateSnapshot, policy);
    assert.equal(r.decision, "DENY", JSON.stringify(bad));
    assert.ok(r.reasons.length > 0);
  }
  const badTime = base();
  badTime.evaluatedAt = "not-a-timestamp";
  assert.deepEqual(decide(badTime, policy).reasons, ["POLICY_EVALUATION_ERROR"]);
  const badSchema = base();
  badSchema.schema = "aletheia.gate-input/v2";
  assert.ok(decide(badSchema, policy).reasons.includes("SNAPSHOT_UNSUPPORTED"));
  const badPhase = base();
  (badPhase as unknown as Record<string, unknown>)["phase"] = "sneak";
  assert.ok(decide(badPhase, policy).reasons.includes("SNAPSHOT_UNSUPPORTED"));
  assert.ok(decide(base(), null).reasons.includes("ACTION_TYPE_NOT_PERMITTED"));
  const invalidRule = structuredClone(policy) as unknown as Record<string, unknown>;
  const rules = invalidRule["actionRules"] as Record<string, Record<string, unknown>>;
  rules["send_client_notice"]!["requiredApprovals"] = 0;
  assert.ok(decide(base(), invalidRule).reasons.includes("POLICY_RULE_INVALID"));
  // Unknown recipient kind denies even when everything else permits.
  assert.ok(reasons((s) => { s.action.recipient.kind = "everyone"; }).includes("RECIPIENT_NOT_PERMITTED"));
  // A rejection that lost its role still blocks: objections do not lapse.
  assert.ok(
    reasons((s) => {
      s.approvals.push({ ...(s.approvals[0] as any), id: "apr_2", reviewerId: "usr_rv2", decision: "reject", reviewerRoles: ["caseworker"] });
    }).includes("APPROVAL_REJECTED"),
  );
});
