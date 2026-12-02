// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-075 integration: the versioned Legal Analysis Record over HTTP —
// PUT creates a new version, support states are derived by rule, adoption
// by a named reviewer creates a new version, and the completeness check
// reports in words. The record never reaches a gate, manifest, evidence
// package or verifier (the boundary vectors live in the unit tests).

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

const ANALYSIS = {
  issues: [{
    type: "statutory_claim",
    question: "Is the element made out?",
    assertedBasis: "The statute and the file.",
    reviewerStatus: "examined",
    claims: [{
      statement: "The claim succeeds on its elements.",
      elements: [
        { proposition: "A signed agreement exists", kind: "fact", supportLinks: ["record_example"], supportState: "supported", adoptedBy: "placeholder" },
        { proposition: "No support was recorded for this", kind: "fact", supportLinks: [], supportState: "supported" },
        { proposition: "Adviser-suggested inference", kind: "inference", supportLinks: ["record_example"], contributedBy: "adviser_template", adoptedBy: null },
      ],
      counterarguments: [{ argument: "The agreement was superseded", supportLinks: [], response: null, respondedBy: null }],
    }],
    openQuestions: ["Which version governs?"],
  }],
  remedy: { requested: "Correction of the record", scopeLimitations: ["No monetary relief"] },
  preservationDuties: [{ duty: "Retain the agreement file", ownerRef: "team", state: "open" }],
};

describe("RFC-075 legal analysis record", () => {
  test("PUT versions the record, states are derived by rule, adoption and check work over HTTP", async () => {
    const env = await startTestEnv();
    try {
      const cw = await env.as("caseworker");
      const reviewer = await env.as("reviewer1");
      const m = await cw.post("/api/matters", { title: "SYNTHETIC analysis matter", category: "housing", clientName: "Jordan Example", description: "Synthetic.", isSynthetic: true });
      assert.equal(m.status, 201, m.text);
      const matterId = m.body.matter.id as string;

      const missing = await cw.get(`/api/matters/${matterId}/analysis`);
      assert.equal(missing.status, 404, missing.text);

      const put = await (cw as unknown as { request: (method: string, path: string, body: unknown) => Promise<{ status: number; body: any; text: string }> }).request("PUT", `/api/matters/${matterId}/analysis`, ANALYSIS);
      assert.equal(put.status, 200, put.text);
      assert.equal(put.body.analysis.version, 1);
      const elements = put.body.analysis.issues[0].claims[0].elements;
      // Talked-up state corrected by rule: no links means unsupported.
      assert.equal(elements[1].supportState, "unsupported");
      assert.equal(elements[0].supportState, "supported");
      // Unanswered counterargument renders UNANSWERED.
      assert.equal(put.body.analysis.issues[0].claims[0].counterarguments[0].displayResponse, "UNANSWERED");
      const unadoptedId = elements[2].elementId as string;
      assert.ok(unadoptedId.length > 0);
      assert.equal(elements[2].visuallyDistinct, true);

      const check1 = await cw.get(`/api/matters/${matterId}/analysis/check`);
      assert.equal(check1.status, 200, check1.text);
      const reportText = (check1.body.report.lines as string[]).join("\n");
      assert.ok(reportText.includes("UNANSWERED"));
      assert.ok(reportText.includes("Not counted (unadopted)"));
      assert.ok(!/%/.test(reportText));

      const adopt = await reviewer.post(`/api/matters/${matterId}/analysis/elements/${unadoptedId}/adopt`, {});
      assert.equal(adopt.status, 200, adopt.text);
      assert.equal(adopt.body.analysis.version, 2);
      assert.equal(adopt.body.analysis.issues[0].claims[0].elements[2].adoptedBy, env.users.reviewer1.id);

      const got = await cw.get(`/api/matters/${matterId}/analysis`);
      assert.equal(got.status, 200, got.text);
      assert.equal(got.body.analysis.version, 2);
      assert.equal(got.body.versions.length, 2);

      // A score field in a PUT is refused.
      const scored = await (cw as unknown as { request: (method: string, path: string, body: unknown) => Promise<{ status: number; text: string }> }).request("PUT", `/api/matters/${matterId}/analysis`, { ...ANALYSIS, score: 10 });
      assert.equal(scored.status, 400, scored.text);
    } finally {
      await env.close();
    }
  });
});
