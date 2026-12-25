// SPDX-License-Identifier: MPL-2.0
// The Section 10 evaluation harness over a generated split: the
// harness joins ground truth to findings (the only component that
// does), and the acceptance floors of spec §7.3 are asserted as
// measured — overall precision ≥ 0.90, overall recall ≥ 0.95, and
// recall = 1.0 on missing_approval and insufficient_approvals. The
// floors are met by the detector and the generator's constructions,
// never by editing labels or floors.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

test("financial evaluation: generated split meets the acceptance floors as measured", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const imported = await cw.post("/api/v1/financial/import", { split: "evaluation", seed: 2026, recordCount: 2000 });
    assert.equal(imported.status, 201, imported.text);
    const datasetId = imported.body.dataset.id;

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);

    const auditor = await env.as("auditor");
    const evaluated = await auditor.post(`/api/v1/financial/datasets/${datasetId}/evaluate`, {});
    assert.equal(evaluated.status, 200, evaluated.text);
    const evaluation = evaluated.body.evaluation;

    assert.equal(evaluation.transactions, 2000);
    assert.ok(evaluation.governedTransactions > 0);
    assert.ok(
      evaluation.overall.precision >= 0.9,
      `overall precision ${evaluation.overall.precision} below the 0.90 floor (tp=${evaluation.overall.truePositives}, fp=${evaluation.overall.falsePositives})`,
    );
    assert.ok(
      evaluation.overall.recall >= 0.95,
      `overall recall ${evaluation.overall.recall} below the 0.95 floor (tp=${evaluation.overall.truePositives}, fn=${evaluation.overall.falseNegatives})`,
    );
    const perClass = new Map<string, { label: string; recall: number }>(
      evaluation.perClass.map((m: { label: string; recall: number }) => [m.label, m] as [string, { label: string; recall: number }]),
    );
    assert.equal(perClass.get("missing_approval")?.recall, 1, "missing_approval recall must be 1.0");
    assert.equal(perClass.get("insufficient_approvals")?.recall, 1, "insufficient_approvals recall must be 1.0");
    assert.equal(evaluation.completeness.recall, 1, "evidence completeness recall must be 1.0 on generated data");
    assert.equal(evaluation.recurrence.designatedGroups, 3);
    assert.equal(evaluation.recurrence.designatedGroupsFound, 3, "all designated recurring groups must be found");
  } finally {
    await env.close();
  }
});
