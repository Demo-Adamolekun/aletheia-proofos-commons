// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-064 — end to end over HTTP: a template-advisor recommendation is
// stored with a deliberation trace built from its rule path; the trace
// route serves it; a human-authored recommendation carries the visible
// exemption instead; an exported package's trace passes the independent
// verifier's recomputation check.

import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyPackage } from "../../core/verify-core.js";
import { startTestEnv } from "../helpers/harness.js";

test("RFC-064: template recommendations carry a rule-path trace; human entries carry the exemption", async () => {
  const env = await startTestEnv();
  try {
    const cw = await env.as("caseworker");
    const auditor = await env.as("auditor");
    const matter = await cw.post("/api/matters", {
      title: "SYNTHETIC trace matter",
      category: "housing",
      clientName: "Jordan Example",
      description: "Synthetic RFC-064 matter.",
      isSynthetic: true,
    });
    assert.equal(matter.status, 201);
    const matterId = matter.body.matter.id as string;

    const rec = await cw.post(`/api/matters/${matterId}/recommendations/generate`, { advisor: "template" });
    assert.equal(rec.status, 201, JSON.stringify(rec.body));
    const record = rec.body.recommendation;
    assert.ok(record.trace, "the recommendation carries a trace");
    assert.equal(record.traceHash, record.trace.traceHash);
    assert.equal(record.trace.advisorKind, "template");
    assert.equal(record.trace.focusSnapshotRef, null, "RFC-067 interface point: no retrieval snapshot exists yet");
    assert.equal(record.trace.retrievalSnapshotRef, null);
    const kinds = record.trace.steps.map((s: { kind: string }) => s.kind);
    assert.ok(kinds.includes("considered_source"), "the rule path records what it read");
    assert.ok(kinds.includes("identified_risk"), "the template's standing risks are traced");
    assert.ok(kinds.includes("noted_uncertainty"), "the template's not-analysed-the-facts limit is stated, not silent");
    const sourceStep = record.trace.steps.find((s: { kind: string }) => s.kind === "considered_source");
    assert.deepEqual(sourceStep.sourceRefs, [`matter:${matter.body.matter.reference}`]);
    const uncertaintyStep = record.trace.steps.find((s: { kind: string }) => s.kind === "noted_uncertainty");
    assert.ok(typeof uncertaintyStep.uncertainty === "string" && uncertaintyStep.uncertainty.length > 20);

    const served = await cw.get(`/api/matters/${matterId}/recommendations/${record.id}/trace`);
    assert.equal(served.status, 200);
    assert.equal(served.body.trace.traceHash, record.traceHash);
    assert.equal(served.body.traceExemption, null);

    const human = await cw.post(`/api/matters/${matterId}/recommendations`, {
      summary: "Staff-entered suggestion.",
      rationale: "Written by a staff member directly.",
      proposedActionType: null,
      proposedRecipientKind: null,
      draftContent: null,
      risks: [],
    });
    assert.equal(human.status, 201, JSON.stringify(human.body));
    assert.equal(human.body.recommendation.trace, null);
    assert.equal(human.body.recommendation.traceHash, null);
    assert.equal(human.body.recommendation.traceExemption, "human_authored", "the exemption is visible in the record");
    const humanTrace = await cw.get(`/api/matters/${matterId}/recommendations/${human.body.recommendation.id}/trace`);
    assert.equal(humanTrace.status, 200);
    assert.equal(humanTrace.body.trace, null);
    assert.equal(humanTrace.body.traceExemption, "human_authored");

    const pkg = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
    assert.equal(pkg.status, 200);
    const trusted = (await auditor.get("/api/keys/trusted")).body;
    const report = await verifyPackage(pkg.body, { trustedKeys: trusted });
    assert.equal(report.valid, true, JSON.stringify(report.checks.filter((c) => c.severity === "error")));
    assert.ok(report.checks.some((c) => c.id === "trace" && c.severity === "info"), "the verifier recomputes the exported trace");
  } finally {
    await env.close();
  }
});
