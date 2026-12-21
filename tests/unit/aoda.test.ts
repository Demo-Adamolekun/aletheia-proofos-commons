// AODA evaluation records (directive §12, Slice 4 of the
// compliance-engine build) — the pure layer: the input validation
// every writer passes through (including the interventions-only
// guardrail), the state machine, the version seal, and the whole of
// the computation — constraint filtering, evidence adequacy and
// abstention, the weighted utility with its decomposition, Pareto
// comparison, and weight sensitivity.
//
// The governing rules under test: a candidate is an intervention or
// the record refuses it — no shape here scores a person or an
// organization; every number in a result decomposes into the
// recorded weights and values; an excluded candidate is never
// scored; an evaluation with nothing scoreable abstains or records
// the exclusions, but never invents a recommendation.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AodaError,
  aodaVersionHash,
  assertAodaTransition,
  computeAodaResult,
  validateCandidates,
  validateWeights,
  type AodaCandidate,
  type AodaHashFields,
  type AodaWeights,
} from "../../src/server/domain/aoda.js";

const weights: AodaWeights = { benefit: 1, effectiveness: 1, fairness: 1, reversibility: 1, learning: 1, cost: 1, risk: 1, uncertainty: 1 };

function candidate(overrides: Partial<AodaCandidate> & { candidateKey: string }): AodaCandidate {
  return {
    subjectKind: "intervention",
    title: `Candidate ${overrides.candidateKey}`,
    summary: null,
    permitted: true,
    constraint: null,
    values: { benefit: 50, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 50, risk: 50, uncertainty: 50 },
    evidenceRefs: ["proof:pkt-1"],
    ...overrides,
  };
}

function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => error instanceof AodaError && error.code === code);
}

test("validateWeights: the full criterion set, at least one positive weight", () => {
  assert.deepEqual(validateWeights({ ...weights }), weights);
  expectCode(() => validateWeights({ ...weights, reputation: 1 }), "AODA_CRITERION_UNKNOWN");
  const missing: Record<string, number> = { ...weights };
  delete missing["risk"];
  expectCode(() => validateWeights(missing), "AODA_WEIGHT_MISSING");
  expectCode(() => validateWeights({ benefit: 0, effectiveness: 0, fairness: 0, reversibility: 0, learning: 0, cost: 0, risk: 0, uncertainty: 0 }), "AODA_WEIGHTS_EMPTY");
  expectCode(() => validateWeights({ ...weights, risk: -1 }), "AODA_WEIGHT_INVALID");
  expectCode(() => validateWeights(null), "AODA_WEIGHTS_INVALID");
});

test("the guardrail: a candidate is an intervention or it is refused", () => {
  const base = {
    candidateKey: "intervention:retrain",
    subjectKind: "intervention",
    title: "Retrain the approvers",
    permitted: true,
    values: { benefit: 50, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 50, risk: 50, uncertainty: 50 },
    evidenceRefs: ["proof:pkt-1"],
  };
  assert.equal(validateCandidates([base]).length, 1);
  expectCode(() => validateCandidates([{ ...base, subjectKind: "person" }]), "AODA_SUBJECT_NOT_INTERVENTION");
  expectCode(() => validateCandidates([{ ...base, subjectKind: "organization" }]), "AODA_SUBJECT_NOT_INTERVENTION");
  expectCode(() => validateCandidates([{ ...base, subjectKind: undefined }]), "AODA_SUBJECT_NOT_INTERVENTION");
  expectCode(() => validateCandidates([{ ...base, personId: "actor:co-1" }]), "AODA_CANDIDATE_FIELD_UNKNOWN");
  expectCode(() => validateCandidates([{ ...base, organizationScore: 0.4 }]), "AODA_CANDIDATE_FIELD_UNKNOWN");
});

test("validateCandidates: the constraint filter and the value record are enforced", () => {
  expectCode(() => validateCandidates([]), "AODA_CANDIDATES_REQUIRED");
  expectCode(
    () => validateCandidates([{ candidateKey: "intervention:x", subjectKind: "intervention", title: "X", permitted: false, evidenceRefs: [] }]),
    "AODA_CONSTRAINT_REQUIRED",
  );
  expectCode(
    () => validateCandidates([{ candidateKey: "intervention:x", subjectKind: "intervention", title: "X", permitted: true, evidenceRefs: [] }]),
    "AODA_VALUES_REQUIRED",
  );
  expectCode(
    () =>
      validateCandidates([
        {
          candidateKey: "intervention:x",
          subjectKind: "intervention",
          title: "X",
          permitted: true,
          values: { benefit: 50, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 50, risk: 50 },
          evidenceRefs: [],
        },
      ]),
    "AODA_VALUE_MISSING",
  );
  expectCode(
    () =>
      validateCandidates([
        {
          candidateKey: "intervention:x",
          subjectKind: "intervention",
          title: "X",
          permitted: true,
          values: { benefit: 150, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 50, risk: 50, uncertainty: 50 },
          evidenceRefs: [],
        },
      ]),
    "AODA_VALUE_INVALID",
  );
  const one = candidate({ candidateKey: "intervention:dup" });
  expectCode(() => validateCandidates([one, one]), "AODA_CANDIDATE_DUPLICATE");
});

test("computeAodaResult: filtering, utility with decomposition, Pareto, ranking", () => {
  const retrain = candidate({
    candidateKey: "intervention:retrain",
    values: { benefit: 80, effectiveness: 70, fairness: 90, reversibility: 90, learning: 80, cost: 30, risk: 20, uncertainty: 30 },
  });
  const reverse = candidate({
    candidateKey: "intervention:reverse",
    values: { benefit: 60, effectiveness: 80, fairness: 40, reversibility: 20, learning: 50, cost: 70, risk: 60, uncertainty: 50 },
  });
  const barred = candidate({
    candidateKey: "intervention:barred",
    permitted: false,
    constraint: "Settlement finality rule: a settled transaction may not be reversed by internal decision.",
    values: null,
  });
  const unevidenced = candidate({ candidateKey: "intervention:unevidenced", evidenceRefs: [] });

  const result = computeAodaResult(weights, [retrain, reverse, barred, unevidenced]);
  assert.equal(result.outcome, "recommended");
  assert.equal(result.recommendedCandidateKey, "intervention:retrain");

  const byKey = new Map(result.candidates.map((entry) => [entry.candidateKey, entry]));
  const a = byKey.get("intervention:retrain")!;
  assert.equal(a.status, "scored");
  assert.equal(a.utility, 330, "utility is the signed sum of the recorded weights and values");
  assert.equal(a.contributions?.benefit, 80);
  assert.equal(a.contributions?.risk, -20);
  assert.equal(a.rank, 1);
  const b = byKey.get("intervention:reverse")!;
  assert.equal(b.utility, 70);
  assert.equal(b.rank, 2);
  // Neither dominates the other (retrain is fairer and safer; reversal is more effective), so both stand on the frontier.
  assert.deepEqual(result.paretoFrontier, ["intervention:retrain", "intervention:reverse"]);
  assert.equal(a.paretoOptimal, true);
  assert.equal(b.paretoOptimal, true);

  const excluded = byKey.get("intervention:barred")!;
  assert.equal(excluded.status, "excluded_constraint");
  assert.equal(excluded.utility, null, "an excluded candidate is never scored");
  assert.match(excluded.exclusionReason ?? "", /Settlement finality/);
  const noEvidence = byKey.get("intervention:unevidenced")!;
  assert.equal(noEvidence.status, "excluded_evidence");
  assert.equal(noEvidence.utility, null);

  assert.equal(result.sensitivity.length, 16, "every positive weight is halved and doubled in turn");
  assert.equal(result.sensitivityStable, true);
  assert.match(result.explanation, /intervention:retrain/);
  assert.match(result.explanation, /330/);
});

test("computeAodaResult: a dominated candidate is named as dominated, and by whom", () => {
  const strong = candidate({
    candidateKey: "intervention:strong",
    values: { benefit: 90, effectiveness: 90, fairness: 90, reversibility: 90, learning: 90, cost: 10, risk: 10, uncertainty: 10 },
  });
  const weak = candidate({
    candidateKey: "intervention:weak",
    values: { benefit: 50, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 50, risk: 50, uncertainty: 50 },
  });
  const result = computeAodaResult(weights, [strong, weak]);
  const weakResult = result.candidates.find((entry) => entry.candidateKey === "intervention:weak")!;
  assert.equal(weakResult.paretoOptimal, false);
  assert.deepEqual(weakResult.dominatedBy, ["intervention:strong"]);
  assert.deepEqual(result.paretoFrontier, ["intervention:strong"]);
});

test("computeAodaResult: abstention when the evidence is inadequate, all_excluded when the filter bars everything", () => {
  const unevidenced = candidate({ candidateKey: "intervention:unevidenced", evidenceRefs: [] });
  const abstained = computeAodaResult(weights, [unevidenced]);
  assert.equal(abstained.outcome, "abstained");
  assert.equal(abstained.recommendedCandidateKey, null);
  assert.match(abstained.explanation, /abstains/);

  const barred = candidate({
    candidateKey: "intervention:barred",
    permitted: false,
    constraint: "Outside the institution's authority.",
    values: null,
  });
  const allExcluded = computeAodaResult(weights, [barred]);
  assert.equal(allExcluded.outcome, "all_excluded");
  assert.equal(allExcluded.recommendedCandidateKey, null);
});

test("computeAodaResult: a recommendation that a single weight change overturns is recorded as sensitive", () => {
  const flipWeights: AodaWeights = { benefit: 1, effectiveness: 0, fairness: 0, reversibility: 0, learning: 0, cost: 1, risk: 0, uncertainty: 0 };
  const cheap = candidate({
    candidateKey: "intervention:cheap",
    values: { benefit: 40, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 0, risk: 50, uncertainty: 50 },
  });
  const costly = candidate({
    candidateKey: "intervention:costly",
    values: { benefit: 100, effectiveness: 50, fairness: 50, reversibility: 50, learning: 50, cost: 50, risk: 50, uncertainty: 50 },
  });
  const result = computeAodaResult(flipWeights, [cheap, costly]);
  assert.equal(result.recommendedCandidateKey, "intervention:costly", "utility 50 against 40 under the recorded weights");
  assert.equal(result.sensitivityStable, false);
  const flip = result.sensitivity.find((entry) => entry.criterion === "cost" && entry.direction === "doubled");
  assert.equal(flip?.flipped, true);
  assert.equal(flip?.topCandidateKey, "intervention:cheap");
  assert.match(result.explanation, /sensitive/);
});

test("assertAodaTransition: operations are acts on a recorded evaluation", () => {
  for (const action of ["amend", "withdraw"] as const) {
    assert.doesNotThrow(() => assertAodaTransition("recorded", action));
    expectCode(() => assertAodaTransition("withdrawn", action), "AODA_NOT_RECORDED");
  }
  expectCode(() => assertAodaTransition("closed", "amend"), "AODA_STATE_INVALID");
});

const hashFields: AodaHashFields = {
  tenantId: "default",
  evaluationKey: "aoda:txn-101",
  version: 1,
  lineageParentId: null,
  matterId: "matter:txn-review",
  title: "Choose the remediation for transaction 101",
  rationale: "The finding stands; the institution records how the remediations compare.",
  state: "recorded",
  contradictionNodeKey: "aoca:policy:p:execution:e",
  contradictionVersion: 1,
  contradictionRecordHash: "a".repeat(64),
  resolutionKey: "resolution:txn-101",
  resolutionVersion: 1,
  resolutionRecordHash: "b".repeat(64),
  weights,
  candidates: [candidate({ candidateKey: "intervention:retrain" })],
  result: computeAodaResult(weights, [candidate({ candidateKey: "intervention:retrain" })]),
  operation: { kind: "created", note: null, decidedBy: "user-1", decidedAt: "2026-12-17T12:00:00.000Z" },
};

test("aodaVersionHash: deterministic, and sensitive to inputs and computed result alike", () => {
  const hash = aodaVersionHash(hashFields);
  assert.equal(aodaVersionHash({ ...hashFields }), hash);
  assert.equal(aodaVersionHash(JSON.parse(JSON.stringify(hashFields)) as AodaHashFields), hash, "the seal survives a store round-trip");
  for (const changed of [
    { ...hashFields, title: "A different title" },
    { ...hashFields, state: "withdrawn" },
    { ...hashFields, version: 2 },
    { ...hashFields, weights: { ...weights, risk: 2 } },
    { ...hashFields, result: { ...hashFields.result, recommendedCandidateKey: "intervention:other" } },
    { ...hashFields, operation: { ...hashFields.operation, kind: "amended" as const } },
  ]) {
    assert.notEqual(aodaVersionHash(changed), hash);
  }
});
