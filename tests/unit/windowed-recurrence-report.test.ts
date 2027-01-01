// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Windowed predicted-vs-observed recurrence report (R-09a; Milestone
// 11 part (a)). Pins: per-window and overall predicted-vs-observed
// figures against hand-computed values; forecast error stated from
// the same records; canonical ordering (the same records in any
// order produce the same report); the input is never mutated; and
// unusable records are refused rather than silently dropped.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  buildWindowedRecurrenceReport,
  verifyWindowedRecurrenceReport,
  type ForecastRecord,
} from "../../src/server/learning/learning-reports.js";
import { LearningSignalsError } from "../../src/server/learning/learning-signals.js";

const RECORDS: ForecastRecord[] = [
  { windowId: "w2", predictedProbability: 0.9, observed: 1 },
  { windowId: "w1", predictedProbability: 0.5, observed: 1 },
  { windowId: "w2", predictedProbability: 0.1, observed: 0 },
  { windowId: "w1", predictedProbability: 0.5, observed: 0 },
];

// Report figures are integer micro-units (value x 1,000,000).

describe("windowed recurrence report", () => {
  test("per-window and overall figures match hand-computed values", () => {
    const report = buildWindowedRecurrenceReport({ tenantId: "tenant-a", records: RECORDS });
    assert.equal(report.schema, "aletheia.windowed-recurrence-report/v1");
    assert.equal(report.function, "recurrence");
    assert.deepEqual(
      report.windows.map((w) => w.windowId),
      ["w1", "w2"],
    );
    const [w1, w2] = report.windows;
    // w1: predictions 0.5, 0.5 against outcomes 1, 0.
    assert.equal(w1!.forecasts, 2);
    assert.equal(w1!.meanPredictedMicro, 500_000);
    assert.equal(w1!.observedRateMicro, 500_000);
    assert.equal(w1!.brierScoreMicro, 250_000);
    assert.equal(w1!.meanAbsoluteErrorMicro, 500_000);
    assert.equal(w1!.calibrationGapMicro, 0);
    // w2: predictions 0.9, 0.1 against outcomes 1, 0.
    assert.equal(w2!.forecasts, 2);
    assert.equal(w2!.meanPredictedMicro, 500_000);
    assert.equal(w2!.observedRateMicro, 500_000);
    assert.equal(w2!.brierScoreMicro, 10_000);
    assert.equal(w2!.meanAbsoluteErrorMicro, 100_000);
    assert.equal(w2!.calibrationGapMicro, 0);
    // Overall: the four records pooled.
    assert.equal(report.overall.forecasts, 4);
    assert.equal(report.overall.meanPredictedMicro, 500_000);
    assert.equal(report.overall.observedRateMicro, 500_000);
    assert.equal(report.overall.brierScoreMicro, 130_000);
    assert.equal(report.overall.meanAbsoluteErrorMicro, 300_000);
    assert.equal(report.forecastError.brierScoreMicro, 130_000);
    assert.equal(report.forecastError.meanAbsoluteErrorMicro, 300_000);
  });

  test("calibration gap carries its sign (over-prediction reads positive)", () => {
    const report = buildWindowedRecurrenceReport({
      tenantId: "tenant-a",
      records: [{ windowId: "w1", predictedProbability: 0.8, observed: 0 }],
    });
    assert.equal(report.windows[0]!.calibrationGapMicro, 800_000);
    assert.equal(report.overall.calibrationGapMicro, 800_000);
  });

  test("the same records in any order produce the same report", () => {
    const forward = buildWindowedRecurrenceReport({ tenantId: "tenant-a", records: RECORDS });
    const reversed = buildWindowedRecurrenceReport({ tenantId: "tenant-a", records: [...RECORDS].reverse() });
    assert.equal(reversed.reportId, forward.reportId);
    assert.equal(reversed.contentHash, forward.contentHash);
    assert.deepEqual(reversed, forward);
  });

  test("the input records are not mutated", () => {
    const records = RECORDS.map((r) => ({ ...r }));
    const before = JSON.stringify(records);
    buildWindowedRecurrenceReport({ tenantId: "tenant-a", records });
    assert.equal(JSON.stringify(records), before);
  });

  test("boolean observed values are read as 1 and 0", () => {
    const report = buildWindowedRecurrenceReport({
      tenantId: "tenant-a",
      records: [
        { windowId: "w1", predictedProbability: 0.25, observed: true },
        { windowId: "w1", predictedProbability: 0.25, observed: false },
      ],
    });
    assert.equal(report.overall.observedRateMicro, 500_000);
  });

  test("unusable input is refused, never silently dropped", () => {
    const code = (fn: () => unknown): string => {
      try {
        fn();
      } catch (err) {
        assert.ok(err instanceof LearningSignalsError, `expected LearningSignalsError, got ${String(err)}`);
        return err.code;
      }
      assert.fail("expected the call to be refused");
    };
    assert.equal(code(() => buildWindowedRecurrenceReport({ tenantId: "tenant-a", records: [] })), "WINDOWED_REPORT_EMPTY");
    assert.equal(
      code(() => buildWindowedRecurrenceReport({ tenantId: "tenant-a", records: [{ windowId: "w1", predictedProbability: 1.5, observed: 1 }] })),
      "WINDOWED_REPORT_INVALID_RECORD",
    );
    assert.equal(
      code(() => buildWindowedRecurrenceReport({ tenantId: "tenant-a", records: [{ windowId: "w1", predictedProbability: Number.NaN, observed: 1 }] })),
      "WINDOWED_REPORT_INVALID_RECORD",
    );
    assert.equal(
      code(
        () =>
          buildWindowedRecurrenceReport({
            tenantId: "tenant-a",
            records: [{ windowId: "w1", predictedProbability: 0.5, observed: 2 as unknown as 0 }],
          }),
      ),
      "WINDOWED_REPORT_INVALID_RECORD",
    );
    assert.equal(
      code(() => buildWindowedRecurrenceReport({ tenantId: " ", records: RECORDS })),
      "WINDOWED_REPORT_TENANT",
    );
  });

  test("content hash verifies, and tampering with a window breaks it", () => {
    const report = buildWindowedRecurrenceReport({ tenantId: "tenant-a", records: RECORDS });
    assert.equal(verifyWindowedRecurrenceReport(report), true);
    const tampered = {
      ...report,
      windows: report.windows.map((w, i) => (i === 0 ? { ...w, observedRateMicro: 990_000 } : w)),
    };
    assert.equal(verifyWindowedRecurrenceReport(tampered), false);
  });
});
