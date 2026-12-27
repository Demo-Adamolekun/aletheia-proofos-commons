// OII research programme (directive §15, Stage 4) — the pure layer:
// synthetic-subject validation, evidence coverage, abstention, the
// weighted score with its decomposition, and the uncertainty that
// must accompany any score.
//
// The governing rules under test: the subject is a synthetic
// organization or the record refuses it — a person is refused
// outright; no result carries a score without its coverage and
// uncertainty beside it; below the coverage threshold the
// computation abstains and produces no score; validationStatus and
// claimScope are constants, so no output presents itself as
// validated or as establishing creditworthiness.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OiiError,
  computeOiiAssessment,
  validateResearchClaimText,
  type OiiAssessmentInput,
} from "../../src/server/domain/research/oii.js";

function fullInput(): OiiAssessmentInput {
  const dim = { value: 60, evidenceObserved: 10, evidenceExpected: 10 };
  return {
    subjectKind: "synthetic_organization",
    subjectId: "synth-org-001",
    subjectLabel: "Synthetic Organization 001",
    dimensions: {
      governanceAccountability: { ...dim },
      compliancePerformance: { ...dim },
      controlEffectiveness: { ...dim },
      evidenceReliability: { ...dim },
      incentiveAlignment: { ...dim },
      remediationEffectiveness: { ...dim },
      organizationalAdaptability: { ...dim },
    },
  };
}

test("a fully evidenced synthetic assessment scores, decomposably", () => {
  const result = computeOiiAssessment(fullInput());
  assert.equal(result.outcome, "scored");
  assert.equal(result.score, 60);
  assert.equal(result.evidenceCoverage.overallPermille, 1000);
  // Every dimension contributes value × weight; the score re-derives.
  const numerator = result.evidenceCoverage.perDimension.reduce(
    (acc, d) => acc + d.contribution,
    0,
  );
  const weightSum = result.evidenceCoverage.perDimension.reduce(
    (acc, d) => acc + d.weight,
    0,
  );
  assert.equal(Math.round(numerator / weightSum), result.score);
});

test("coverage and uncertainty are sibling fields of any score", () => {
  const result = computeOiiAssessment(fullInput());
  assert.ok("evidenceCoverage" in result && "uncertainty" in result);
  assert.equal(result.uncertainty.halfWidth, 5);
  assert.deepEqual(result.uncertainty.interval, [55, 65]);
  assert.equal(result.validationStatus, "unvalidated");
  assert.equal(result.claimScope, "research_only");
});

test("below the coverage threshold the assessment abstains, with coverage reported", () => {
  const input = fullInput();
  for (const d of Object.values(input.dimensions)) {
    if (d) d.evidenceObserved = 4; // 400 permille < 500
  }
  const result = computeOiiAssessment(input);
  assert.equal(result.outcome, "abstained_evidence_inadequate");
  assert.equal(result.score, null);
  assert.equal(result.uncertainty.interval, null);
  assert.equal(result.evidenceCoverage.overallPermille, 400);
});

test("a person subject is refused outright; a non-synthetic organization is refused", () => {
  const person = { ...fullInput(), subjectKind: "person" };
  assert.throws(
    () => computeOiiAssessment(person),
    (e: unknown) => e instanceof OiiError && e.code === "OII_SUBJECT_FORBIDDEN",
  );
  const real = { ...fullInput(), subjectKind: "organization" };
  assert.throws(
    () => computeOiiAssessment(real),
    (e: unknown) => e instanceof OiiError && e.code === "OII_SUBJECT_NOT_SYNTHETIC",
  );
});

test("unknown fields and out-of-range values are refused", () => {
  const extra = { ...fullInput(), creditScore: 700 } as unknown as OiiAssessmentInput;
  assert.throws(
    () => computeOiiAssessment(extra),
    (e: unknown) => e instanceof OiiError && e.code === "OII_FIELD_UNKNOWN",
  );
  const bad = fullInput();
  bad.dimensions.governanceAccountability = {
    value: 101,
    evidenceObserved: 1,
    evidenceExpected: 1,
  };
  assert.throws(
    () => computeOiiAssessment(bad),
    (e: unknown) => e instanceof OiiError && e.code === "OII_VALUE_INVALID",
  );
});

test("claim text asserting creditworthiness or worth is refused; neutral text passes", () => {
  assert.throws(() => validateResearchClaimText("This establishes the creditworthiness of the institution."));
  assert.throws(() => validateResearchClaimText("The score reflects the moral worth of the institution."));
  assert.doesNotThrow(() =>
    validateResearchClaimText("Research result, unvalidated, coverage 800 permille, uncertainty ±12."),
  );
});

test("no exported result key names a quarantined construct", () => {
  const result = computeOiiAssessment(fullInput());
  const keys = JSON.stringify(Object.keys(result)).toLowerCase();
  for (const banned of ["patternintegrity", "complianceload", "fractal"]) {
    assert.ok(!keys.includes(banned), `quarantined construct leaked: ${banned}`);
  }
});
