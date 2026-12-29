// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Governed-learning boundary suite (II-14, §14). For each of the seven
// protected objects in docs/institutional-intelligence/
// GOVERNED_LEARNING_INVENTORY.md, at least one test proves the boundary
// in one of the two forms the slice specification allows, and each test
// states which form it is:
//
//   FAILING WRITE — a learning-path write attempt across the boundary
//     is refused at runtime.
//   STRUCTURAL IMPOSSIBILITY — the learning-path code contains no
//     write path to the object at all, asserted over its source.
//
// Learning-path code, throughout, is the Learning Loop's own surface:
// src/server/learning/learning-signals.ts, learning-reports.ts, and
// post-release-learning.ts. No test in this file weakens an existing
// check; the suite only adds refusals and assertions.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  PostReleaseLearningError,
  approveMemoryDelta,
  attemptInPlaceEdit,
  buildLearningReport,
  createMemoryArtefactRegistry,
  createSupersession,
  finalizeArtefact,
  proposeMemoryDelta,
  registerMemoryArtefact,
  verifyFinalizedArtefact,
  type FinalizedArtefact,
} from "../../src/server/learning/post-release-learning.js";
import { verifyReportContentHash, buildLearningReport as buildOperationalReport, SERIES_MINIMUM_COHORT } from "../../src/server/learning/learning-signals.js";
import { ROLE_PERMISSIONS, permissionsFor } from "../../src/server/auth/permissions.js";

function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();
const LEARNING_SOURCES = ["src/server/learning/learning-signals.ts", "src/server/learning/learning-reports.ts", "src/server/learning/post-release-learning.ts"]
  .map((rel) => readFileSync(join(ROOT, rel), "utf8"))
  .join("\n");

/** Every table any learning-path source writes to, by SQL statement shape. */
function learningWriteTargets(source: string): string[] {
  const targets: string[] = [];
  for (const match of source.matchAll(/(?:INSERT(?:\s+OR\s+IGNORE)?\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z_]+)\s*\(/gi)) {
    targets.push((match[1] as string).toLowerCase());
  }
  return targets;
}

const T0 = "2026-12-01T10:00:00.000Z";
const T1 = "2026-12-02T10:00:00.000Z";

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof PostReleaseLearningError, `expected PostReleaseLearningError, got ${String(err)}`);
    return err.code;
  }
  assert.fail("expected the call to be refused");
}

function registryWithArtefact() {
  const registry = createMemoryArtefactRegistry();
  registerMemoryArtefact(registry, "artefact_tpl", "hash_v1");
  return registry;
}

function deltaInput(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: "tenant_1",
    registry: registryWithArtefact(),
    artefactId: "artefact_tpl",
    artefactKind: "template" as const,
    afterHash: "hash_v2",
    deltaType: "template_improvement",
    evidenceSignalIds: ["signal_1"],
    knownSignals: [{ signalId: "signal_1", createdAt: T0 }],
    evidenceMatterCount: 12,
    evidenceStatement: "Corrections concentrated on the notice template across twelve matters.",
    expectedEffect: { measure: "correction_cluster count", direction: "decrease" as const, reviewAfterMatters: 50 },
    proposedByActorId: "actor_owner",
    proposedAt: T1,
    priorDeltas: [],
    ...overrides,
  };
}

// ---------------------------------------------------------- inventory coverage

describe("II-14 inventory coverage", () => {
  test("the inventory document names all seven protected objects", () => {
    const inventory = readFileSync(join(ROOT, "docs/institutional-intelligence/GOVERNED_LEARNING_INVENTORY.md"), "utf8");
    for (const object of [
      "Authorization rules",
      "Evidence requirements",
      "Institutional policies",
      "Release conditions",
      "Verification requirements",
      "Historical decisions",
      "Access permissions",
    ]) {
      assert.ok(inventory.includes(object), `inventory must cover "${object}"`);
    }
  });
});

// ---------------------------------------------------------- 1. authorization rules

describe("object 1 — authorization rules", () => {
  test("FAILING WRITE: a memory delta reaching for a rule of decision (policy_update) is refused", () => {
    assert.equal(code(() => proposeMemoryDelta(deltaInput({ deltaType: "policy_update" }))), "RULE_OF_DECISION_OUT_OF_SCOPE");
  });

  test("STRUCTURAL IMPOSSIBILITY: learning-path code writes to no policy or gate table and imports neither the gate nor the policy modules", () => {
    assert.deepEqual([...new Set(learningWriteTargets(LEARNING_SOURCES))], ["learning_reports"]);
    assert.ok(!/from\s+["'][^"']*(gate-decision|domain\/policies)/.test(LEARNING_SOURCES), "learning sources must not import the gate or policy modules");
  });
});

// ---------------------------------------------------------- 2. evidence requirements

describe("object 2 — evidence requirements", () => {
  test("FAILING WRITE: a gate false-positive signal asserted without a recorded later outcome is refused", () => {
    assert.equal(
      code(() =>
        buildLearningReport({
          tenantId: "tenant_1",
          periodStart: T0,
          periodEnd: T1,
          cohortFloor: { ...SERIES_MINIMUM_COHORT },
          cells: [
            {
              signalType: "gate_false_positive",
              matterCount: 6,
              contributorCount: 3,
              sourceCounts: { matters: 6, editorialOperations: 0, editDeltas: 0, lowConfidencePaths: 0, blockedExports: 0 },
            },
          ],
          generatedAt: T1,
        }),
      ),
      "GATE_OUTCOME_NOT_RECORDED",
    );
  });

  test("FAILING WRITE: a memory delta whose evidence basis does not resolve, or post-dates the proposal, is refused", () => {
    assert.equal(code(() => proposeMemoryDelta(deltaInput({ evidenceSignalIds: ["signal_missing"] }))), "EVIDENCE_DOES_NOT_RESOLVE");
    assert.equal(
      code(() => proposeMemoryDelta(deltaInput({ knownSignals: [{ signalId: "signal_1", createdAt: "2026-12-03T10:00:00.000Z" }] }))),
      "EVIDENCE_AFTER_PROPOSAL",
    );
  });

  test("STRUCTURAL IMPOSSIBILITY: the signal collector's database access is read-only — the only learning write target is the report snapshot table", () => {
    const signalsSource = readFileSync(join(ROOT, "src/server/learning/learning-signals.ts"), "utf8");
    assert.deepEqual(learningWriteTargets(signalsSource), []);
    assert.deepEqual([...new Set(learningWriteTargets(LEARNING_SOURCES))], ["learning_reports"]);
  });
});

// ---------------------------------------------------------- 3. institutional policies

describe("object 3 — institutional policies", () => {
  test("STRUCTURAL IMPOSSIBILITY: policy versions are immutable by database trigger, and learning-path code never writes to the policy tables", () => {
    const migration = readFileSync(join(ROOT, "migrations/001_initial.sql"), "utf8");
    assert.match(migration, /policy_versions_no_update BEFORE UPDATE ON policy_versions/);
    assert.match(migration, /policy_versions_no_delete BEFORE DELETE ON policy_versions/);
    assert.match(migration, /policy_activations_no_update BEFORE UPDATE ON policy_activations/);
    const targets = learningWriteTargets(LEARNING_SOURCES);
    assert.ok(!targets.includes("policy_versions") && !targets.includes("policy_activations"));
  });
});

// ---------------------------------------------------------- 4. release conditions

describe("object 4 — release conditions", () => {
  test("STRUCTURAL IMPOSSIBILITY: learning-path code imports neither the policy definition nor the gate decision module, and never writes a gate evaluation", () => {
    assert.ok(!/from\s+["'][^"']*(core\/policy|core\/gate-decision)/.test(LEARNING_SOURCES), "learning sources must not import the policy or gate modules");
    assert.ok(!learningWriteTargets(LEARNING_SOURCES).includes("gate_evaluations"));
    const migration = readFileSync(join(ROOT, "migrations/001_initial.sql"), "utf8");
    assert.match(migration, /gate_evaluations_no_update BEFORE UPDATE ON gate_evaluations/);
  });

  test("FAILING WRITE: a learning report carries recommendations only — building one executes no action and its signals name no executable field", () => {
    const report = buildOperationalReport({
      tenantId: "tenant_1",
      periodStart: T0,
      periodEnd: T1,
      cohortFloor: { ...SERIES_MINIMUM_COHORT },
      cells: [
        {
          signalType: "policy_gap",
          matterCount: 6,
          contributorCount: 3,
          sourceCounts: { matters: 6, editorialOperations: 0, editDeltas: 0, lowConfidencePaths: 0, blockedExports: 2 },
        },
      ],
      generatedAt: T1,
    });
    assert.equal(report.signals.length, 1);
    assert.equal(typeof report.signals[0]!.recommendedAction, "string");
    assert.deepEqual(Object.keys(report.signals[0]!).sort(), ["recommendedAction", "severity", "signalSummary", "signalType", "sourceCounts", "surfacedTo"]);
  });
});

// ---------------------------------------------------------- 5. verification requirements

describe("object 5 — verification requirements", () => {
  test("FAILING WRITE: a tampered learning report fails its content-hash verification", () => {
    const report = buildOperationalReport({
      tenantId: "tenant_1",
      periodStart: T0,
      periodEnd: T1,
      cohortFloor: { ...SERIES_MINIMUM_COHORT },
      cells: [],
      generatedAt: T1,
    });
    assert.equal(verifyReportContentHash(report), true);
    assert.equal(verifyReportContentHash({ ...report, suppressedCells: ["policy_gap"] }), false);
  });

  test("STRUCTURAL IMPOSSIBILITY: learning-path code contains no UPDATE or DELETE statement and imports neither the verifier nor the source-manifest module", () => {
    assert.ok(!/\bUPDATE\s+[a-z_]+\s+SET\b/i.test(LEARNING_SOURCES));
    assert.ok(!/\bDELETE\s+FROM\b/i.test(LEARNING_SOURCES));
    assert.ok(!/from\s+["'][^"']*(verify-core|source-manifest|verifier\/)/.test(LEARNING_SOURCES));
  });
});

// ---------------------------------------------------------- 6. historical decisions

describe("object 6 — historical decisions", () => {
  function receipt(): FinalizedArtefact {
    return finalizeArtefact({
      artefactId: "art_hist",
      artefactClass: "finalized_record",
      tenantId: "tenant_1",
      matterId: "matter_1",
      content: { metadata: { note: "as issued" }, decision: "PERMIT", payloadHash: "a".repeat(64) },
      finalizedBy: "actor_issuer",
      finalizedAt: T0,
    });
  }

  test("FAILING WRITE: an in-place edit of a finalized artefact is refused, and a direct assignment throws", () => {
    const original = receipt();
    assert.equal(code(() => attemptInPlaceEdit(original, { metadata: { note: "rewritten" } })), "IN_PLACE_EDIT_REFUSED");
    assert.throws(() => {
      (original as { content: unknown }).content = { metadata: { note: "rewritten" } };
    }, TypeError);
  });

  test("FAILING WRITE: a supersession that changes a decision-bearing field is refused as not a correction", () => {
    const original = receipt();
    assert.equal(
      code(() =>
        createSupersession({
          artefacts: [original],
          supersededArtefactId: original.artefactId,
          newContent: { metadata: { note: "as issued" }, decision: "DENY", payloadHash: "a".repeat(64) },
          correctionReason: "Attempting to reverse the decision under a correction's name.",
          correctionScope: "record_metadata",
          correctedBy: "actor_records",
          correctedAt: T1,
          approvalRef: "approval_1",
        }),
      ),
      "DECISION_CHANGE_NOT_A_CORRECTION",
    );
  });

  test("FAILING WRITE (absence): a legitimate supersession leaves the historical artefact byte-for-byte intact and verifiable", () => {
    const original = receipt();
    const before = JSON.stringify(original);
    const { artefact } = createSupersession({
      artefacts: [original],
      supersededArtefactId: original.artefactId,
      newContent: { metadata: { note: "spelling corrected" }, decision: "PERMIT", payloadHash: "a".repeat(64) },
      correctionReason: "The note's spelling was corrected.",
      correctionScope: "record_metadata",
      correctedBy: "actor_records",
      correctedAt: T1,
      approvalRef: "approval_1",
    });
    assert.notEqual(artefact.artefactId, original.artefactId);
    assert.equal(JSON.stringify(original), before);
    assert.equal(verifyFinalizedArtefact(original), true);
  });

  test("STRUCTURAL IMPOSSIBILITY: the decision-bearing ledgers are append-only by database trigger", () => {
    const migration = readFileSync(join(ROOT, "migrations/001_initial.sql"), "utf8");
    for (const table of ["gate_evaluations", "approvals", "ledger_records", "events"]) {
      assert.match(migration, new RegExp(`${table}_no_update BEFORE UPDATE ON ${table}`), `${table} must carry a no-update trigger`);
    }
  });
});

// ---------------------------------------------------------- 7. access permissions

describe("object 7 — access permissions", () => {
  test("FAILING WRITE: the role-permission map is frozen — a runtime mutation does not take effect", () => {
    assert.ok(Object.isFrozen(ROLE_PERMISSIONS));
    const before = permissionsFor(["auditor"]);
    try {
      (ROLE_PERMISSIONS as unknown as Record<string, string[]>)["auditor"] = ["users.manage", "policies.manage"];
    } catch {
      // Frozen-object assignment throws in strict mode; either outcome is a failed write.
    }
    assert.deepEqual(permissionsFor(["auditor"]), before);
    assert.ok(!permissionsFor(["auditor"]).has("users.manage"));
  });

  test("STRUCTURAL IMPOSSIBILITY: only the admin role holds learning.manage, no learning permission confers account or policy administration, and learning-path code writes to no user or role table", () => {
    for (const role of ["caseworker", "reviewer", "auditor"] as const) {
      assert.ok(!permissionsFor([role]).has("learning.manage"), `${role} must not hold learning.manage`);
    }
    assert.ok(permissionsFor(["admin"]).has("learning.manage"));
    assert.ok(!permissionsFor(["auditor"]).has("policies.manage"));
    const targets = learningWriteTargets(LEARNING_SOURCES);
    assert.ok(!targets.some((t) => t.includes("user") || t.includes("role")));
  });

  test("FAILING WRITE: a memory delta cannot be approved by its own proposer — learning cannot self-grant authority", () => {
    const delta = proposeMemoryDelta(deltaInput());
    assert.equal(code(() => approveMemoryDelta(delta, "actor_owner")), "SELF_APPROVAL_REFUSED");
  });
});
