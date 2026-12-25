// SPDX-License-Identifier: MPL-2.0
// The Section 10 measurement module (spec §5.4, D-6 minimum): over a
// pre-intervention dataset and its outcome dataset, measurement
// states both counts and both rates per rule class, the labelled
// violation rates with both counts shown, and the recurrence group
// counts — and its language is observational: a change in rate is
// reported as a change in rate, never as a caused effect. These
// tests run the real import → detection → measurement path over
// small generated datasets.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { generateFinancialDataset } from "../../src/server/domain/financial-dataset.js";
import { importFinancialDataset } from "../../src/server/domain/financial-import.js";
import { runAocaDetection } from "../../src/server/domain/aoca.js";
import { measureRemediation, summarizeDatasetFindings } from "../../src/server/domain/financial-measurement.js";

test("measurement: pre vs outcome windows state both counts and the rate change", async () => {
  const env = await startTestEnv();
  try {
    const store = env.app.context.store;
    const tenantId = "default";
    const createdBy = env.users.caseworker.id;
    const nowIso = "2026-07-02T00:00:00.000Z";

    const pre = generateFinancialDataset({ split: "development", seed: 31, recordCount: 600 });
    const preImported = await importFinancialDataset(store, { tenantId, createdBy, nowIso, dataset: pre, matterId: null });
    const outcome = generateFinancialDataset({ split: "outcome", seed: 31, recordCount: 600 });
    const outcomeImported = await importFinancialDataset(store, {
      tenantId,
      createdBy,
      nowIso,
      dataset: outcome,
      matterId: null,
      outcomeForDatasetId: preImported.dataset.id,
    });

    const run = await runAocaDetection(store, { tenantId, createdBy, nowIso });
    assert.ok(run.detections.length > 0, "detection records findings over the scenario");
    assert.ok(run.completeness !== null && run.completeness.governed > 0, "the run reports a completeness summary");

    const summary = await summarizeDatasetFindings(store, tenantId, preImported.dataset);
    assert.equal(summary.recordsEvaluated, 600);
    assert.ok(summary.governedTransactions > 0);
    assert.ok((summary.findingsByRule["approval_requirement"] ?? 0) > 0, "approval findings are counted by rule");

    const measurement = await measureRemediation(store, {
      tenantId,
      preDatasetId: preImported.dataset.id,
      outcomeDatasetId: outcomeImported.dataset.id,
      nowIso,
    });
    assert.ok(measurement.labelled.preGoverned > 0);
    assert.ok(measurement.labelled.outcomeGoverned > 0);
    assert.ok(measurement.labelled.preViolations > 0, "the pre window carries labelled violations");
    // The outcome split is constructed with a lower violation rate;
    // measurement states the change, with both counts shown.
    assert.ok(
      measurement.labelled.outcomeRatePer1000 < measurement.labelled.preRatePer1000,
      `outcome rate ${measurement.labelled.outcomeRatePer1000} should be below pre rate ${measurement.labelled.preRatePer1000}`,
    );
    assert.equal(measurement.labelled.rateChangePer1000, measurement.labelled.outcomeRatePer1000 - measurement.labelled.preRatePer1000);
    assert.ok(measurement.byRule.length > 0);
    for (const row of measurement.byRule) {
      assert.equal(row.rateChangePer1000, row.outcomeRatePer1000 - row.preRatePer1000);
    }
    assert.ok(measurement.recurrence.preGroups >= 0 && measurement.recurrence.outcomeGroups >= 0);
  } finally {
    await env.close();
  }
});

test("measurement: an unknown dataset is refused by name", async () => {
  const env = await startTestEnv();
  try {
    await assert.rejects(
      () =>
        measureRemediation(env.app.context.store, {
          tenantId: "default",
          preDatasetId: "fds_missing",
          outcomeDatasetId: "fds_missing",
          nowIso: "2026-07-02T00:00:00.000Z",
        }),
      /No dataset "fds_missing" exists/,
    );
  } finally {
    await env.close();
  }
});
