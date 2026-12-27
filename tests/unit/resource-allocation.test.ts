// SPDX-License-Identifier: MPL-2.0
// Resource allocation exercises (RL-9, backlog 18A) — the pure
// layer: the input validation every writer passes through
// (including the interventions-only guardrail AODA's discipline
// carries), the mandatory-first subtraction, hard/soft constraint
// management, the opportunity cost computed against the feasible
// set, and the AODA feasible-set extension — plus the sealed-record
// round trip through a test store and the §8 synthetic
// demonstration, feasible and deliberately infeasible variants.
//
// The governing rules under test: mandatory obligations are
// subtracted first and shown as committed, never as available
// capacity; a hard constraint is surfaced, never silently relaxed —
// an infeasible exercise names its binding constraints; a soft
// trade is named with its cost; AODA's weighted evaluation runs
// over the feasible candidates only; and no shape here scores a
// person or an organization.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore } from "../../src/server/db/store.js";
import {
  ResourceAllocationError,
  allocationVersionHash,
  assertAllocationTransition,
  computeAllocation,
  createExercise,
  getExercise,
  listExerciseVersions,
  validateAllocationInputs,
  validateConstraints,
  validateInterventions,
  validateResourceModel,
  type AllocationExercise,
} from "../../src/server/domain/resource-allocation.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const WEIGHTS = { benefit: 3, effectiveness: 2, fairness: 2, reversibility: 1, learning: 1, cost: 2, risk: 3, uncertainty: 1 };
const VALUES = { benefit: 50, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 50, risk: 50, uncertainty: 50 };

function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => error instanceof ResourceAllocationError && error.code === code);
}

async function expectCodeAsync(fn: () => Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(fn, (error: unknown) => error instanceof ResourceAllocationError && error.code === code);
}

function demoFixture(): {
  synthetic: boolean;
  label: string;
  organization: { departments: string[]; matters: unknown[] };
  weights: typeof WEIGHTS;
  feasibleExercise: { title: string; rationale: string; model: unknown; interventions: unknown; constraints: unknown };
  infeasibleExercise: { title: string; rationale: string; model: unknown; interventions: unknown; constraints: unknown };
} {
  return JSON.parse(readFileSync(join(findRoot(), "tests/fixtures/resource-allocation-demo.json"), "utf8"));
}

test("the guardrail: a requirement is an intervention or it is refused; personnel name roles, never individuals", () => {
  const base = {
    interventionKey: "intervention:x",
    subjectKind: "intervention",
    title: "X",
    cost: 10,
    personnel: [{ department: "Intake", role: "Analyst", hours: 5 }],
    completionDays: 5,
    expectedBenefit: 50,
    uncertainty: 50,
    reversibilityClass: "reversible",
    values: VALUES,
    evidenceRefs: ["synthetic:basis"],
  };
  assert.equal(validateInterventions([base]).length, 1);
  expectCode(() => validateInterventions([{ ...base, subjectKind: "person" }]), "RA_SUBJECT_NOT_INTERVENTION");
  expectCode(() => validateInterventions([{ ...base, subjectKind: "organization" }]), "RA_SUBJECT_NOT_INTERVENTION");
  expectCode(() => validateInterventions([{ ...base, personScore: 42 }]), "RA_FIELD_UNKNOWN");
  expectCode(() => validateInterventions([{ ...base, personnel: [{ department: "Intake", role: "Analyst", hours: 5, personName: "A Person" }] }]), "RA_FIELD_UNKNOWN");
  expectCode(() => validateInterventions([]), "RA_INTERVENTIONS_REQUIRED");
  expectCode(() => validateInterventions([base, base]), "RA_INTERVENTION_DUPLICATE");
});

test("validation: the model and the constraints are closed, declared records", () => {
  expectCode(() => validateResourceModel({ budget: 100, organizationScore: 1 }), "RA_FIELD_UNKNOWN");
  expectCode(() => validateResourceModel({ budget: -1 }), "RA_BUDGET_INVALID");
  expectCode(() => validateConstraints([{ constraintKey: "c:1", kind: "budget_limit", hardness: "implicit", description: "x" }]), "RA_CONSTRAINT_HARDNESS_INVALID");
  expectCode(() => validateConstraints([{ constraintKey: "c:1", kind: "weather", hardness: "hard", description: "x" }]), "RA_CONSTRAINT_KIND_INVALID");
  expectCode(() => validateAllocationInputs({ title: "T", rationale: "Because recorded.", model: { budget: 100 }, interventions: [], constraints: [], weights: WEIGHTS }), "RA_INTERVENTIONS_REQUIRED");
});

test("mandatory-first: obligations are subtracted first and shown as committed, never as capacity", () => {
  const fixture = demoFixture();
  const inputs = validateAllocationInputs({ ...fixture.feasibleExercise, weights: fixture.weights });
  const result = computeAllocation(inputs.model, inputs.interventions, inputs.constraints, inputs.weights);
  assert.equal(result.committed.cost, 150000);
  assert.equal(result.remaining.budget, 330000);
  const coordinator = result.remaining.staffCapacity.find((entry) => entry.department === "Hearings" && entry.role === "Coordinator");
  assert.equal(coordinator?.hours, 100);
  assert.equal(result.committed.administrativeHours, 60);
  assert.equal(result.remaining.administrativeHours, 160);
  // The weekend blitz needs 120 coordinator hours; only the 100 that
  // remain after the standing calendar is committed are visible to it.
  const blitz = result.interventions.find((entry) => entry.interventionKey === "intervention:weekend-hearings-blitz");
  assert.equal(blitz?.status, "excluded_constraint");
  assert.ok(blitz?.exclusionReasons.some((reason) => reason.includes("100 remain")));
});

test("feasible-set extension: AODA's weighted evaluation runs over the feasible candidates only", () => {
  const fixture = demoFixture();
  const inputs = validateAllocationInputs({ ...fixture.feasibleExercise, weights: fixture.weights });
  const result = computeAllocation(inputs.model, inputs.interventions, inputs.constraints, inputs.weights);
  assert.equal(result.outcome, "feasible");
  assert.deepEqual(
    [...result.feasibleInterventionKeys].sort(),
    [
      "intervention:admin-automation-pilot",
      "intervention:expedite-intake-triage",
      "intervention:external-case-management-purchase",
      "intervention:hearing-prep-support",
      "intervention:records-digitization",
      "intervention:review-queue-rebalancing",
    ],
  );
  assert.ok(result.aodaEvaluation);
  // The AODA result contains exactly the feasible candidates — the
  // excluded interventions were never scored.
  assert.deepEqual(
    result.aodaEvaluation.candidates.map((candidate) => candidate.candidateKey).sort(),
    [...result.feasibleInterventionKeys].sort(),
  );
  assert.equal(result.aodaEvaluation.recommendedCandidateKey, "intervention:review-queue-rebalancing");
  const top = result.interventions.find((entry) => entry.interventionKey === "intervention:review-queue-rebalancing");
  assert.equal(top?.rank, 1);
  assert.equal(top?.utility, 520);
  const unrecorded = result.interventions.find((entry) => entry.interventionKey === "intervention:unrecorded-initiative");
  assert.equal(unrecorded?.status, "excluded_evidence");
  assert.equal(unrecorded?.utility, null);
});

test("soft trades are named with their cost; approval requirements flag the path, not the analysis", () => {
  const fixture = demoFixture();
  const inputs = validateAllocationInputs({ ...fixture.feasibleExercise, weights: fixture.weights });
  const result = computeAllocation(inputs.model, inputs.interventions, inputs.constraints, inputs.weights);
  const trade = result.softTrades.find((entry) => entry.constraintKey === "constraint:soft-spending-preference");
  assert.ok(trade);
  assert.equal(trade.cost, 95000);
  assert.equal(trade.unit, "currency");
  const flag = result.approvalFlags.find((entry) => entry.constraintKey === "constraint:vendor-purchase-approval");
  assert.ok(flag);
  assert.equal(flag.interventionKey, "intervention:external-case-management-purchase");
  assert.ok(flag.note.includes("Feasible as analysis only"));
});

test("opportunity cost is computed against the feasible set — the best excluded alternative, or none", () => {
  const fixture = demoFixture();
  const inputs = validateAllocationInputs({ ...fixture.feasibleExercise, weights: fixture.weights });
  const result = computeAllocation(inputs.model, inputs.interventions, inputs.constraints, inputs.weights);
  assert.equal(result.opportunityCost.alternativeKey, "intervention:weekend-hearings-blitz");
  assert.equal(result.opportunityCost.utility, 440);

  const noneExcluded = validateAllocationInputs({
    title: "T",
    rationale: "Because recorded.",
    model: { budget: 1000, staffCapacity: [], administrativeHours: 10, mandatoryObligations: [] },
    interventions: [
      {
        interventionKey: "intervention:only",
        subjectKind: "intervention",
        title: "Only",
        cost: 10,
        personnel: [],
        completionDays: 1,
        expectedBenefit: 50,
        uncertainty: 50,
        reversibilityClass: "reversible",
        values: VALUES,
        evidenceRefs: ["synthetic:basis"],
      },
    ],
    constraints: [],
    weights: WEIGHTS,
  });
  const noneResult = computeAllocation(noneExcluded.model, noneExcluded.interventions, noneExcluded.constraints, noneExcluded.weights);
  assert.equal(noneResult.opportunityCost.alternativeKey, null);
  assert.equal(noneResult.opportunityCost.statement, "no feasible alternative in this exercise");
});

test("hard constraints are surfaced, never relaxed: the deliberately infeasible variant names its binding constraints", () => {
  const fixture = demoFixture();
  assert.equal(fixture.synthetic, true);
  assert.equal(fixture.organization.departments.length, 5);
  assert.equal(fixture.organization.matters.length, 20);
  const inputs = validateAllocationInputs({ ...fixture.infeasibleExercise, weights: fixture.weights });
  const result = computeAllocation(inputs.model, inputs.interventions, inputs.constraints, inputs.weights);
  assert.equal(result.outcome, "infeasible");
  assert.ok(result.bindingConstraints.length > 0);
  assert.ok(result.bindingConstraints.some((entry) => entry.includes("mandatory obligations commit 150000 of a budget of 120000")));
  assert.ok(result.explanation.includes("never silently relaxed"));
});

test("a hard minimum service level the feasible set cannot meet binds the exercise into infeasibility", () => {
  const inputs = validateAllocationInputs({
    title: "T",
    rationale: "Because recorded.",
    model: { budget: 1000, staffCapacity: [], administrativeHours: 10, mandatoryObligations: [] },
    interventions: [
      {
        interventionKey: "intervention:only",
        subjectKind: "intervention",
        title: "Only",
        cost: 10,
        personnel: [],
        completionDays: 1,
        servesDepartments: ["Intake"],
        expectedBenefit: 50,
        uncertainty: 50,
        reversibilityClass: "reversible",
        values: VALUES,
        evidenceRefs: ["synthetic:basis"],
      },
    ],
    constraints: [
      { constraintKey: "constraint:records-minimum", kind: "minimum_service_level", hardness: "hard", description: "Records must be served.", department: "Records", minInterventions: 1 },
    ],
    weights: WEIGHTS,
  });
  const result = computeAllocation(inputs.model, inputs.interventions, inputs.constraints, inputs.weights);
  assert.equal(result.outcome, "infeasible");
  assert.ok(result.bindingConstraints.some((entry) => entry.includes("constraint:records-minimum")));
});

test("the state machine: a withdrawn exercise is terminal", () => {
  assertAllocationTransition("recorded", "amend");
  expectCode(() => assertAllocationTransition("withdrawn", "amend"), "RA_NOT_RECORDED");
  expectCode(() => assertAllocationTransition("unknown", "withdraw"), "RA_STATE_INVALID");
});

test("the sealed record: an exercise round-trips through the store, verifies, and supersedes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-rl9-"));
  const db = new Database(join(dir, "test.db"), 2000);
  migrate(db, join(findRoot(), "migrations"), "2026-12-27T00:00:00.000Z");
  const store = new SqliteStore(db);
  const fixture = demoFixture();
  const created: AllocationExercise = await createExercise(store, {
    tenantId: "tenant:synthetic-demo",
    exerciseKey: "exercise:synthetic-demo",
    title: fixture.feasibleExercise.title,
    rationale: fixture.feasibleExercise.rationale,
    model: fixture.feasibleExercise.model,
    interventions: fixture.feasibleExercise.interventions,
    constraints: fixture.feasibleExercise.constraints,
    weights: fixture.weights,
    createdBy: "user:demo-author",
    nowIso: "2026-12-27T00:00:00.000Z",
  });
  assert.equal(created.version, 1);
  assert.equal(created.result.outcome, "feasible");
  assert.equal(allocationVersionHash(created), created.recordHash);
  const read = await getExercise(store, "tenant:synthetic-demo", "exercise:synthetic-demo");
  assert.deepEqual(read, created);
  await expectCodeAsync(
    () =>
      createExercise(store, {
        tenantId: "tenant:synthetic-demo",
        exerciseKey: "exercise:synthetic-demo",
        title: "Again",
        rationale: "Because recorded.",
        model: fixture.feasibleExercise.model,
        interventions: fixture.feasibleExercise.interventions,
        constraints: fixture.feasibleExercise.constraints,
        weights: fixture.weights,
        createdBy: "user:demo-author",
        nowIso: "2026-12-27T00:01:00.000Z",
      }),
    "RA_KEY_EXISTS",
  );
  const versions = await listExerciseVersions(store, "tenant:synthetic-demo", "exercise:synthetic-demo");
  assert.equal(versions.length, 1);
});
