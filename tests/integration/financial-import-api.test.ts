// SPDX-License-Identifier: MPL-2.0
// The Section 10 import route: generator-parameter imports and
// full-payload imports share one loader; duplicate identities are
// refused; label-bearing payloads are rejected at the boundary; the
// ground-truth store is readable only through the evaluation action
// (financial.evaluate — held by admin and auditor, not by the
// caseworker who imports); and the detector's input — the recorded
// graph — provably contains no label data (spec §3.4).

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { listNodes } from "../../src/server/domain/integrity-graph.js";
import { generateFinancialDataset } from "../../src/server/domain/financial-dataset.js";

test("financial import: seed import loads, duplicates are refused, and the manifest is returned", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const imported = await cw.post("/api/v1/financial/import", { split: "development", seed: 123, recordCount: 300 });
    assert.equal(imported.status, 201, imported.text);
    const dataset = imported.body.dataset;
    assert.equal(dataset.split, "development");
    assert.equal(dataset.seed, 123);
    assert.equal(dataset.recordCount, 300);
    assert.equal(dataset.manifest.labelsSource, "generator");
    assert.ok(dataset.matterId, "the import creates the scenario matter");
    assert.match(dataset.manifest.datasetHash, /^[0-9a-f]{64}$/);

    const duplicate = await cw.post("/api/v1/financial/import", { split: "development", seed: 123, recordCount: 300 });
    assert.equal(duplicate.status, 409, duplicate.text);

    const listed = await cw.get("/api/v1/financial/datasets");
    assert.equal(listed.status, 200, listed.text);
    assert.equal(listed.body.datasets.length, 1);
    assert.ok(!JSON.stringify(listed.body).includes('"labels":'), "analyst dataset payloads carry no labels field");

    const transactions = await cw.get(`/api/v1/financial/datasets/${dataset.id}/transactions?limit=5`);
    assert.equal(transactions.status, 200, transactions.text);
    assert.equal(transactions.body.transactions.length, 5);
    for (const txn of transactions.body.transactions) {
      assert.ok(!("labels" in txn), "transaction payloads carry no labels");
    }
  } finally {
    await env.close();
  }
});

test("financial import: a payload carrying label fields is rejected at the boundary", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const generated = generateFinancialDataset({ split: "development", seed: 55, recordCount: 50 });
    const withLabels = { ...generated, transactions: generated.transactions.map((t, i) => ({ ...t, labels: generated.labels[i]!.labels })) };
    const rejected = await cw.post("/api/v1/financial/import", { dataset: withLabels });
    assert.equal(rejected.status, 400, rejected.text);
    assert.match(rejected.text, /FINANCIAL_LABELS_REJECTED/);

    const unknownSchema = await cw.post("/api/v1/financial/import", { dataset: { ...generated, schema: "aletheia.financial-dataset/v99" } });
    assert.equal(unknownSchema.status, 400, unknownSchema.text);
  } finally {
    await env.close();
  }
});

test("financial import: a label-free payload imports with labelsSource none and cannot be evaluated", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const generated = generateFinancialDataset({ split: "evaluation", seed: 56, recordCount: 50 });
    const { labels: _labels, manifest: _manifest, ...payload } = generated;
    const imported = await cw.post("/api/v1/financial/import", { dataset: payload });
    assert.equal(imported.status, 201, imported.text);
    assert.equal(imported.body.dataset.manifest.labelsSource, "none");

    const auditor = await env.as("auditor");
    const evaluation = await auditor.post(`/api/v1/financial/datasets/${imported.body.dataset.id}/evaluate`, {});
    assert.equal(evaluation.status, 400, evaluation.text);
    assert.match(evaluation.text, /FINANCIAL_NO_GROUND_TRUTH/);
  } finally {
    await env.close();
  }
});

test("financial evaluation: the caseworker who imports cannot evaluate; the auditor can", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const imported = await cw.post("/api/v1/financial/import", { split: "development", seed: 77, recordCount: 300 });
    assert.equal(imported.status, 201, imported.text);
    const datasetId = imported.body.dataset.id;

    const forbidden = await cw.post(`/api/v1/financial/datasets/${datasetId}/evaluate`, {});
    assert.equal(forbidden.status, 403, forbidden.text);

    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);

    const auditor = await env.as("auditor");
    const evaluation = await auditor.post(`/api/v1/financial/datasets/${datasetId}/evaluate`, {});
    assert.equal(evaluation.status, 200, evaluation.text);
    assert.equal(evaluation.body.evaluation.datasetId, datasetId);
    assert.ok(evaluation.body.evaluation.overall.precision >= 0.9, `precision ${evaluation.body.evaluation.overall.precision}`);
    assert.ok(evaluation.body.evaluation.overall.recall >= 0.95, `recall ${evaluation.body.evaluation.overall.recall}`);
  } finally {
    await env.close();
  }
});

test("label isolation: the detector's input graph contains no label data", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const imported = await cw.post("/api/v1/financial/import", { split: "development", seed: 88, recordCount: 300 });
    assert.equal(imported.status, 201, imported.text);
    const run = await cw.post("/api/v1/graph/detections", {});
    assert.equal(run.status, 201, run.text);

    // The ground truth exists — in its own table, behind the
    // evaluation permission.
    const truthRows = await env.app.context.store.all<{ n: number }>(
      "SELECT COUNT(*) AS n FROM financial_ground_truth WHERE dataset_id = ?",
      imported.body.dataset.id,
    );
    assert.equal(Number(truthRows[0]!.n), 300);

    // Everything the detector reads as INPUT — the materialized
    // graph, before and beneath its own output records — serializes
    // without a single label class name or labels field. (Findings
    // are the detector's output; their own reason vocabulary is not
    // input, and the invariant is about what detection consumes.)
    const kinds = ["organization", "department", "actor", "role", "policy", "control", "execution", "proof"] as const;
    const labelNames = ["missing_approval", "insufficient_approvals", "self_approval", "duplicate_approver", "unauthorized_approver", "late_approval", "retroactive_exception", "recurring_failure", "structuring_pattern"];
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
