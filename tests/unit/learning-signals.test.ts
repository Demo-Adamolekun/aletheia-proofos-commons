// Privacy-Preserving Learning Signals (RFC-046) — builder discipline.
// The cohort floor, the suppression rule, the person-key refusal, and
// determinism are the feature: a report that leaks a small cohort or a
// person key is not a weaker report, it is a different (forbidden) product.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  buildLearningReport,
  verifyReportContentHash,
  SERIES_MINIMUM_COHORT,
  DEFERRED_SIGNAL_TYPES,
  SIGNAL_TYPES,
  type LearningCell,
} from "../../src/server/learning/learning-signals.js";

const FLOOR = { ...SERIES_MINIMUM_COHORT };
const BASE = {
  tenantId: "default",
  periodStart: "2026-01-01T00:00:00.000Z",
  periodEnd: "2026-04-01T00:00:00.000Z",
  cohortFloor: FLOOR,
  generatedAt: "2026-04-01T00:00:00.000Z",
};

function cell(overrides: Partial<LearningCell>): LearningCell {
  return {
    signalType: "policy_gap",
    matterCount: 5,
    contributorCount: 3,
    sourceCounts: { matters: 5, editorialOperations: 0, editDeltas: 0, lowConfidencePaths: 0, blockedExports: 7 },
    ...overrides,
  };
}

describe("learning report builder (RFC-046)", () => {
  test("a floor below the series minimum is refused", () => {
    assert.throws(
      () => buildLearningReport({ ...BASE, cohortFloor: { minMatters: 4, minContributors: 3 }, cells: [] }),
      /COHORT_FLOOR_BELOW_SERIES_MINIMUM|series minimum/,
    );
    assert.throws(
      () => buildLearningReport({ ...BASE, cohortFloor: { minMatters: 5, minContributors: 2 }, cells: [] }),
      /series minimum/,
    );
  });

  test("a cell below the floor is suppressed by type, with no partial counts anywhere", () => {
    const report = buildLearningReport({ ...BASE, cells: [cell({ matterCount: 4, contributorCount: 9, sourceCounts: { matters: 4, editorialOperations: 0, editDeltas: 0, lowConfidencePaths: 0, blockedExports: 11 } })] });
    assert.deepEqual(report.signals, []);
    assert.deepEqual(report.suppressedCells, ["policy_gap"]);
    const serialized = JSON.stringify(report);
    assert.ok(!serialized.includes("blockedExports"), "the suppressed cell's counts must not leak into the report");
  });

  test("a cell short on contributors is suppressed even with enough matters", () => {
    const report = buildLearningReport({ ...BASE, cells: [cell({ matterCount: 40, contributorCount: 2 })] });
    assert.deepEqual(report.signals, []);
    assert.deepEqual(report.suppressedCells, ["policy_gap"]);
  });

  test("a cell exactly at the floor computes, with watch severity; at twice the floor, material", () => {
    const atFloor = buildLearningReport({ ...BASE, cells: [cell({})] });
    assert.equal(atFloor.signals.length, 1);
    assert.equal(atFloor.signals[0]!.severity, "watch");
    assert.equal(atFloor.signals[0]!.sourceCounts.blockedExports, 7);
    const atDouble = buildLearningReport({ ...BASE, cells: [cell({ matterCount: 10, sourceCounts: { matters: 10, editorialOperations: 0, editDeltas: 0, lowConfidencePaths: 0, blockedExports: 3 } })] });
    assert.equal(atDouble.signals[0]!.severity, "material");
  });

  test("identical input yields the identical report, id, and hash — generatedAt is not content", () => {
    const a = buildLearningReport({ ...BASE, cells: [cell({})] });
    const b = buildLearningReport({ ...BASE, generatedAt: "2026-05-01T00:00:00.000Z", cells: [cell({})] });
    assert.equal(a.reportId, b.reportId);
    assert.equal(a.contentHash, b.contentHash);
    assert.ok(verifyReportContentHash(a));
    const tampered = { ...a, signals: [] };
    assert.equal(verifyReportContentHash(tampered), false);
  });

  test("a person key anywhere in a cell is refused, at any depth", () => {
    const bad = cell({}) as unknown as Record<string, unknown>;
    bad["reviewerId"] = "usr_123";
    assert.throws(() => buildLearningReport({ ...BASE, cells: [bad as never] }), /PERSON_KEY_FORBIDDEN|no person key/);
    const nested = cell({ bandDistributions: { x: { y: 1 } } }) as unknown as Record<string, unknown>;
    (nested["bandDistributions"] as Record<string, unknown>)["userId"] = "usr_123";
    assert.throws(() => buildLearningReport({ ...BASE, cells: [nested as never] }), /no person key/);
  });

  test("benchmarks are distributions only, and are withheld below the cohort floor", () => {
    const distributions = { verdict_outcomes: { PERMIT: 9, DENY: 4 } };
    const withheld = buildLearningReport({ ...BASE, cells: [], benchmarkDistributions: distributions, benchmarkCohort: { matterCount: 3, contributorCount: 3 } });
    assert.deepEqual(withheld.benchmarks.bandDistributions, {});
    assert.deepEqual(withheld.suppressedCells, ["benchmarks"]);
    const shown = buildLearningReport({ ...BASE, cells: [], benchmarkDistributions: distributions, benchmarkCohort: { matterCount: 6, contributorCount: 3 } });
    assert.deepEqual(shown.benchmarks.bandDistributions, distributions);
    assert.deepEqual(shown.suppressedCells, []);
  });

  test("an unknown signal type is refused, and every deferred type is in the closed set", () => {
    assert.throws(() => buildLearningReport({ ...BASE, cells: [cell({ signalType: "nonsense" as never })] }), /UNKNOWN_SIGNAL_TYPE|Unknown signal type/);
    for (const type of Object.keys(DEFERRED_SIGNAL_TYPES)) assert.ok((SIGNAL_TYPES as readonly string[]).includes(type), `${type} must be a member of the closed set`);
  });

  test("the report carries no single-figure summary and is internal-only", () => {
    const report = buildLearningReport({ ...BASE, cells: [cell({})] });
    assert.equal(report.internalOnly, true);
    assert.equal(report.schema, "aletheia.institutional-learning-report/v1");
    assert.ok(!("score" in report) && !("index" in report));
  });
});
