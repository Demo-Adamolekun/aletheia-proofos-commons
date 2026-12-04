// Unit tests for the proof-object gate checks (WP1: A1 ContradictionRecord,
// A2 ManualPathSelection, A3 dissent/override fields).
//
// The two checks — "contradictions" and "manual.path" — are CONDITIONAL:
// they are emitted only when the snapshot carries the corresponding field.
// A snapshot recorded before these objects existed has neither field and
// must replay byte-identically (11 checks, same reasons), which is what
// keeps every previously recorded evaluation verifiable by both offline
// verifiers. Each test below starts from a PERMIT snapshot and changes
// exactly one fact.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decide,
  CHECK_IDS,
  type GateSnapshot,
  type SnapshotContradiction,
  type SnapshotContradictionDisposition,
} from "../../core/gate-decision.js";
import { defaultPolicyDefinition } from "../../core/policy.js";

const T0 = "2026-11-20T15:00:00.000Z";
const LATER = "2026-11-21T15:00:00.000Z";
const policy = defaultPolicyDefinition();

type SnapshotWithProofObjects = GateSnapshot;

function base(): SnapshotWithProofObjects {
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

function contradiction(overrides: Partial<SnapshotContradiction> = {}): SnapshotContradiction {
  return {
    id: "con_1",
    recordHash: "3".repeat(64),
    integrity: { recordHashValid: true, chainEventPresent: true },
    matterId: "mat_1",
    actionId: null,
    kind: "chronology_conflict",
    materiality: "material",
    status: "open",
    disposition: null,
    ...overrides,
  };
}

function disposition(overrides: Partial<SnapshotContradictionDisposition> = {}): SnapshotContradictionDisposition {
  return {
    recordHash: "4".repeat(64),
    integrity: { recordHashValid: true, chainEventPresent: true },
    decidedBy: "usr_rv",
    rationale: "The receipt timestamp governs; the letter date is a clerical error.",
    dissentPreserved: true,
    ...overrides,
  };
}

function decideWith(mutate: (s: SnapshotWithProofObjects) => void) {
  const s = base();
  mutate(s);
  return decide(s as GateSnapshot, policy);
}

test("legacy snapshot without proof-object fields replays with exactly the 11 base checks", () => {
  const r = decideWith(() => {});
  assert.equal(r.decision, "PERMIT");
  assert.deepEqual(
    r.checks.map((c) => c.id),
    [...CHECK_IDS],
  );
});

test("empty proof-object fields add the two conditional checks and still PERMIT", () => {
  const r = decideWith((s) => {
    s.contradictions = [];
    s.manualPath = { selections: [] };
  });
  assert.equal(r.decision, "PERMIT");
  assert.deepEqual(
    r.checks.map((c) => c.id),
    [...CHECK_IDS, "contradictions", "manual.path"],
  );
});

test("only the contradictions field present adds exactly one check", () => {
  const r = decideWith((s) => {
    s.contradictions = [];
  });
  assert.equal(r.decision, "PERMIT");
  assert.deepEqual(
    r.checks.map((c) => c.id),
    [...CHECK_IDS, "contradictions"],
  );
});

test("a material undisposed contradiction blocks release (A1)", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction()];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_UNDISPOSED"), `reasons: ${r.reasons.join(",")}`);
  const check = r.checks.find((c) => c.id === "contradictions");
  assert.equal(check?.passed, false);
});

test("a minor undisposed contradiction does not block release", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ materiality: "minor" })];
  });
  assert.equal(r.decision, "PERMIT");
});

test("a material contradiction resolved with a recorded disposition does not block", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ status: "resolved", disposition: disposition() })];
  });
  assert.equal(r.decision, "PERMIT");
});

test("a material contradiction preserved as dissent does not block", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ status: "preserved_as_dissent", disposition: disposition() })];
  });
  assert.equal(r.decision, "PERMIT");
});

test("an overridden material contradiction with rationale and preserved dissent does not block (A3)", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ status: "overridden", disposition: disposition() })];
  });
  assert.equal(r.decision, "PERMIT");
});

test("an override without a rationale blocks: the override is incomplete (A3)", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ status: "overridden", disposition: disposition({ rationale: "" }) })];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_OVERRIDE_INCOMPLETE"), `reasons: ${r.reasons.join(",")}`);
});

test("an override that does not preserve the dissent verbatim blocks (A3)", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ status: "overridden", disposition: disposition({ dissentPreserved: false }) })];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_OVERRIDE_INCOMPLETE"), `reasons: ${r.reasons.join(",")}`);
});

test("an override with no named human blocks (A3)", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ status: "overridden", disposition: disposition({ decidedBy: "" }) })];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_OVERRIDE_INCOMPLETE"), `reasons: ${r.reasons.join(",")}`);
});

test("a disposed status with no disposition record blocks", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ status: "resolved", disposition: null })];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_DISPOSITION_MISSING"), `reasons: ${r.reasons.join(",")}`);
});

test("a contradiction record that fails its integrity check blocks even when minor", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ materiality: "minor", integrity: { recordHashValid: false, chainEventPresent: true } })];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_INTEGRITY_FAILURE"), `reasons: ${r.reasons.join(",")}`);
});

test("a disposition record that fails its integrity check blocks", () => {
  const r = decideWith((s) => {
    s.contradictions = [
      contradiction({ status: "resolved", disposition: disposition({ integrity: { recordHashValid: true, chainEventPresent: false } }) }),
    ];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_INTEGRITY_FAILURE"), `reasons: ${r.reasons.join(",")}`);
});

test("a contradiction belonging to another matter blocks (fail closed)", () => {
  const r = decideWith((s) => {
    s.contradictions = [contradiction({ matterId: "mat_other" })];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_WRONG_MATTER"), `reasons: ${r.reasons.join(",")}`);
});

test("a manual path selection with source references passes (A2)", () => {
  const r = decideWith((s) => {
    s.manualPath = {
      selections: [
        {
          id: "mps_1",
          recordHash: "5".repeat(64),
          integrity: { recordHashValid: true, chainEventPresent: true },
          matterId: "mat_1",
          rationale: "Advisor service unavailable; proceeding on staff review.",
          sourceReferences: [{ kind: "document", ref: "intake-form.pdf" }],
        },
      ],
    };
  });
  assert.equal(r.decision, "PERMIT");
});

test("a manual path without source references fails (A2, canon Appendix C #16)", () => {
  const r = decideWith((s) => {
    s.manualPath = {
      selections: [
        {
          id: "mps_1",
          recordHash: "5".repeat(64),
          integrity: { recordHashValid: true, chainEventPresent: true },
          matterId: "mat_1",
          rationale: "Advisor service unavailable; proceeding on staff review.",
          sourceReferences: [],
        },
      ],
    };
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("MANUAL_PATH_NO_SOURCE_REFERENCES"), `reasons: ${r.reasons.join(",")}`);
});

test("a manual path selection that fails its integrity check blocks", () => {
  const r = decideWith((s) => {
    s.manualPath = {
      selections: [
        {
          id: "mps_1",
          recordHash: "5".repeat(64),
          integrity: { recordHashValid: false, chainEventPresent: true },
          matterId: "mat_1",
          rationale: "Advisor service unavailable.",
          sourceReferences: [{ kind: "document", ref: "intake-form.pdf" }],
        },
      ],
    };
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("MANUAL_PATH_INTEGRITY_FAILURE"), `reasons: ${r.reasons.join(",")}`);
});

test("proof-object checks apply in the dispatch phase too", () => {
  const r = decideWith((s) => {
    s.phase = "dispatch";
    s.action.status = "executed";
    s.execution = { executionId: "exe_1", status: "pending_dispatch" };
    s.contradictions = [contradiction()];
  });
  assert.equal(r.decision, "DENY");
  assert.ok(r.reasons.includes("CONTRADICTION_UNDISPOSED"), `reasons: ${r.reasons.join(",")}`);
});
