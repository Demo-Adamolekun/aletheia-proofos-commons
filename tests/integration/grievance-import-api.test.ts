// SPDX-License-Identifier: MPL-2.0
// The GS-1 Golden Scenario import route (GOLDEN-SCENARIO-SPEC §§1,
// 10): generator imports seed the whole scenario through the
// substrate's own domain paths; duplicate identities are refused;
// label-bearing payloads are rejected at the boundary; the summary
// an analyst reads carries the artefact inventory, the completeness
// assessment, and the Resolution Book — and no label data; the
// ground-truth store is joined to the record only by the
// evaluation, behind grievance.evaluate (held by the auditor, not
// by the caseworker who imports).

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { listNodes } from "../../src/server/domain/integrity-graph.js";
import { generateGrievanceDataset } from "../../src/server/domain/grievance-dataset.js";

test("grievance import: seed import loads the scenario, duplicates are refused, the summary is label-free", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const imported = await cw.post("/api/v1/grievance/import", { split: "development", seed: 1 });
    assert.equal(imported.status, 201, imported.text);
    const dataset = imported.body.dataset;
    assert.equal(dataset.split, "development");
    assert.equal(dataset.seed, 1);
    assert.equal(dataset.manifest.labelsSource, "generator");
    assert.ok(dataset.matterId, "the import creates the scenario matter");
    assert.ok(imported.body.historicalMatterId, "the import creates the prior-decision matter");
    assert.ok(imported.body.reviewRequestId, "the import records the outstanding review request");

    const duplicate = await cw.post("/api/v1/grievance/import", { split: "development", seed: 1 });
    assert.equal(duplicate.status, 409, duplicate.text);

    const listed = await cw.get("/api/v1/grievance/datasets");
    assert.equal(listed.status, 200, listed.text);
    assert.equal(listed.body.datasets.length, 1);
    assert.ok(!JSON.stringify(listed.body).includes('"labels":'), "analyst dataset payloads carry no labels field");
    assert.ok(!JSON.stringify(listed.body).includes("expectedDeficiencies"), "analyst dataset payloads carry no label content");

    const detail = await cw.get(`/api/v1/grievance/datasets/${dataset.id}`);
    assert.equal(detail.status, 200, detail.text);
    const summary = detail.body.summary;
    assert.equal(summary.artefacts.length, 10, "the ten planted artefacts of spec §1.1");
    assert.ok(
      summary.artefacts.every((a: { present: boolean }) => a.present),
      `every artefact is present after seeding: ${JSON.stringify(summary.artefacts.filter((a: { present: boolean }) => !a.present))}`,
    );
    assert.deepEqual(summary.completeness.missing, ["second-witness-interview"], "the one unmet required-evidence entry");
    assert.equal(summary.resolutionOptions.length, 4);
    assert.equal(Object.keys(summary.weights).length, 8, "the Resolution Book's weights name AODA's eight criteria");
    assert.equal(summary.improvementProposals.length, 6, "the six improvement proposals of spec §12");
    assert.ok(!JSON.stringify(detail.body).includes("expectedDeficiencies"), "the dataset detail carries no label content");
  } finally {
    await env.close();
  }
});

test("grievance import: a payload carrying label fields is rejected at the boundary", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const generated = generateGrievanceDataset({ split: "development", seed: 55 });
    const rejected = await cw.post("/api/v1/grievance/import", { dataset: generated });
    assert.equal(rejected.status, 400, rejected.text);
    assert.match(rejected.text, /GRIEVANCE_LABELS_REJECTED/);

    const { labels: _labels, manifest: _manifest, ...payload } = generated;
    const imported = await cw.post("/api/v1/grievance/import", { dataset: payload });
    assert.equal(imported.status, 201, imported.text);
    assert.equal(imported.body.dataset.manifest.labelsSource, "none");

    const auditor = await env.as("auditor");
    const evaluation = await auditor.post(`/api/v1/grievance/datasets/${imported.body.dataset.id}/evaluate`, {});
    assert.equal(evaluation.status, 400, evaluation.text);
    assert.match(evaluation.text, /GRIEVANCE_NO_GROUND_TRUTH/);
  } finally {
    await env.close();
  }
});

test("grievance evaluation: the caseworker who imports cannot evaluate; the auditor can, and finds the record as seeded", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const imported = await cw.post("/api/v1/grievance/import", { split: "development", seed: 77 });
    assert.equal(imported.status, 201, imported.text);
    const datasetId = imported.body.dataset.id as string;

    const forbidden = await cw.post(`/api/v1/grievance/datasets/${datasetId}/evaluate`, {});
    assert.equal(forbidden.status, 403, forbidden.text);

    // The ground truth exists — in its own table, behind the
    // evaluation permission (three labelled subjects).
    const truthRows = await env.app.context.store.all<{ n: number }>(
      "SELECT COUNT(*) AS n FROM grievance_ground_truth WHERE dataset_id = ?",
      datasetId,
    );
    assert.equal(Number(truthRows[0]!.n), 3);

    const auditor = await env.as("auditor");
    const evaluation = await auditor.post(`/api/v1/grievance/datasets/${datasetId}/evaluate`, {});
    assert.equal(evaluation.status, 200, evaluation.text);
    const ev = evaluation.body.evaluation;
    assert.equal(ev.datasetId, datasetId);
    assert.deepEqual(ev.deficiencies.matched, ev.deficiencies.expected, "every expected deficiency is observed in the seeded record");
    assert.deepEqual(ev.deficiencies.missing, []);
    assert.deepEqual(ev.deficiencies.unexpected, []);
    assert.equal(ev.deficiencies.classification, "confirmed_deficiency");
    assert.deepEqual(ev.completeness.missing, ["second-witness-interview"]);
    assert.equal(ev.gate.evaluationsSeen, 0, "no execution has been attempted yet");
    assert.deepEqual(ev.gate.matched, []);
    assert.equal(ev.resolutionBook.consistent, true);
    assert.deepEqual(ev.resolutionBook.barred, ["option-a", "option-d"]);
  } finally {
    await env.close();
  }
});

test("grievance label isolation: the seeded graph contains no label data", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const imported = await cw.post("/api/v1/grievance/import", { split: "development", seed: 88 });
    assert.equal(imported.status, 201, imported.text);

    const labelNames = [
      "expired_delegation",
      "unmet_required_evidence",
      "open_material_contradiction_witness",
      "open_material_contradiction_policy",
      "outstanding_independent_review",
      "missing_mandatory_approval",
      "expectedDeficiencies",
      "expectedGateDenials",
    ];
    const kinds = ["organization", "department", "actor", "role", "regulation", "policy", "control", "evidence", "contradiction", "hypothesis", "decision", "approval", "execution", "outcome", "proof"] as const;
    for (const kind of kinds) {
      const nodes = await listNodes(env.app.context.store, "default", { kind });
      for (const node of nodes) {
        const serialized = JSON.stringify(node.attributes);
        assert.ok(!serialized.includes('"labels"'), `node ${node.nodeKey} carries a labels field`);
        for (const label of labelNames) {
          assert.ok(!serialized.includes(`"${label}"`), `node ${node.nodeKey} carries label ${label}`);
        }
      }
    }
  } finally {
    await env.close();
  }
});
