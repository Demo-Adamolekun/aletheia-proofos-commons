// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-075 conformance vectors: kind, counterargument, adoption, boundary
// and completeness — against the pure rules in core/legal-analysis.js.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore - plain-JS core module
import { adoptElementInIssues, assertNotAnalysisBoundaryInput, completenessReport, deriveSupportState, draftProvenanceCitation, normalizeAnalysisInput, renderAnalysis } from "../../core/legal-analysis.js";

function sampleInput() {
  return {
    issues: [{
      type: "statutory_claim",
      question: "Is the element made out?",
      assertedBasis: "The statute and the file.",
      reviewerStatus: "examined",
      reviewedBy: "actor_reviewer",
      claims: [{
        statement: "The claim succeeds on its elements.",
        elements: [
          { elementId: "element_supported", proposition: "A signed agreement exists", kind: "fact", supportLinks: ["record_1"], supportState: "supported", adoptedBy: "actor_reviewer" },
          { elementId: "element_unadopted", proposition: "Adviser-suggested inference", kind: "inference", supportLinks: ["record_2"], contributedBy: "adviser_template", adoptedBy: null },
        ],
        counterarguments: [{ argument: "The agreement was superseded", supportLinks: ["record_3"], response: null, respondedBy: null }],
      }],
      openQuestions: ["Which version of the agreement governs?"],
    }],
    remedy: { requested: "Correction of the record", scopeLimitations: ["No monetary relief"] },
    preservationDuties: [{ duty: "Retain the agreement file", ownerRef: "actor_reviewer", state: "open" }],
  };
}

describe("RFC-075 kind vectors", () => {
  test("a fact element with links derives a supported state", () => {
    assert.equal(deriveSupportState({ kind: "fact", supportLinks: ["record_1"] }), "supported");
  });
  test("a fact element with no links presented as supported reads unsupported — the state cannot be talked up", () => {
    assert.equal(deriveSupportState({ kind: "fact", supportLinks: [], supportState: "supported" }), "unsupported");
    const normalized = normalizeAnalysisInput({ issues: [{ type: "standing", question: "Standing?", assertedBasis: "Basis", claims: [{ statement: "S", elements: [{ proposition: "P", kind: "fact", supportLinks: [], supportState: "supported" }], counterarguments: [] }], openQuestions: [] }] });
    assert.equal(normalized.issues[0]!.claims[0]!.elements[0]!.supportState, "unsupported");
  });
  test("disputed links and disputed kind derive the disputed state; partial stays partial", () => {
    assert.equal(deriveSupportState({ kind: "fact", supportLinks: ["record_9"] }, ["record_9"]), "disputed");
    assert.equal(deriveSupportState({ kind: "disputed", supportLinks: ["record_1"] }), "disputed");
    assert.equal(deriveSupportState({ kind: "inference", supportLinks: ["record_1"], partialSupport: true }), "partially_supported");
  });
  test("an assumption keeps its kind — it is never rendered as a fact", () => {
    const normalized = normalizeAnalysisInput({ issues: [{ type: "procedural", question: "Q?", assertedBasis: "B", claims: [{ statement: "S", elements: [{ proposition: "Assumed filing date", kind: "assumption", supportLinks: [] }], counterarguments: [] }], openQuestions: [] }] });
    const el = normalized.issues[0].claims[0].elements[0];
    assert.equal(el.kind, "assumption");
    const rendered = renderAnalysis({ matterId: "matter_1", analysisId: "analysis_1", version: 1, issues: normalized.issues });
    assert.equal(rendered.issues[0].claims[0].elements[0].kind, "assumption");
  });
  test("score fields are forbidden anywhere in the record (RFC-026, M0 quarantine)", () => {
    assert.throws(() => normalizeAnalysisInput({ issues: [], score: 9 }), /scores, grades and percentages are not permitted/);
    assert.throws(() => normalizeAnalysisInput({ issues: [{ type: "remedy", question: "Q?", assertedBasis: "B", claims: [{ statement: "S", elements: [{ proposition: "P", kind: "fact", supportLinks: [], winProbability: 0.5 }], counterarguments: [] }], openQuestions: [] }] }), /not permitted/);
  });
});

describe("RFC-075 counterargument vectors", () => {
  test("an unanswered counterargument renders UNANSWERED in every view", () => {
    const normalized = normalizeAnalysisInput(sampleInput());
    const rendered = renderAnalysis({ matterId: "matter_1", analysisId: "analysis_1", version: 1, issues: normalized.issues });
    const counter = rendered.issues[0].claims[0].counterarguments[0];
    assert.equal(counter.unanswered, true);
    assert.equal(counter.displayResponse, "UNANSWERED");
    const report = completenessReport({ matterId: "matter_1", analysisId: "analysis_1", version: 1, issues: normalized.issues });
    assert.ok(report.lines.join("\n").includes("UNANSWERED"));
  });
});

describe("RFC-075 adoption vectors", () => {
  test("an unadopted adviser element is excluded from completeness and visually distinct", () => {
    const normalized = normalizeAnalysisInput(sampleInput());
    const rendered = renderAnalysis({ matterId: "matter_1", analysisId: "analysis_1", version: 1, issues: normalized.issues });
    assert.equal(rendered.issues[0].claims[0].elements[1].visuallyDistinct, true);
    const report = completenessReport({ matterId: "matter_1", analysisId: "analysis_1", version: 1, issues: normalized.issues });
    assert.ok(report.issues[0].unadopted.length === 1);
    assert.ok(report.lines.join("\n").includes("Not counted (unadopted)"));
  });
  test("adoption by a named human reviewer gives the element standing", () => {
    const normalized = normalizeAnalysisInput(sampleInput());
    const next = adoptElementInIssues(normalized.issues, "element_unadopted", { kind: "human", id: "actor_reviewer" });
    assert.equal(next[0]!.claims[0]!.elements[1]!.adoptedBy, "actor_reviewer");
  });
  test("adoption by the adviser itself is refused — no such operation exists", () => {
    const normalized = normalizeAnalysisInput(sampleInput());
    assert.throws(() => adoptElementInIssues(normalized.issues, "element_unadopted", { kind: "adviser", id: "adviser_template" }), /adviser cannot adopt/);
    assert.throws(() => adoptElementInIssues(normalized.issues, "element_unadopted", { kind: "human", id: "" }), /named human reviewer/);
  });
});

describe("RFC-075 boundary vectors", () => {
  const record = { type: "legal_analysis", analysisId: "analysis_1", matterId: "matter_1", version: 2, analysisHash: "sha256:abc", issues: [] };
  for (const target of ["gate", "manifest", "evidence_package", "verifier"] as const) {
    test(`the analysis record presented to the ${target} is refused`, () => {
      assert.throws(() => assertNotAnalysisBoundaryInput(target, record), /refused as an input/);
      assert.throws(() => assertNotAnalysisBoundaryInput(target, { nested: [record] }), /refused as an input/);
      assert.equal(assertNotAnalysisBoundaryInput(target, { unrelated: true }), true);
    });
  }
  test("the analysis hash cited from a draft's provenance is accepted — citation of formation only", () => {
    const citation = draftProvenanceCitation(record);
    assert.deepEqual(citation, { analysisId: "analysis_1", analysisVersion: 2, analysisHash: "sha256:abc" });
    assert.equal("issues" in citation, false);
  });
  test("no gate, manifest, export or verifier module imports the analysis code", () => {
    const root = [join(import.meta.dirname, "..", "..", ".."), join(import.meta.dirname, "..", "..")].find((d) => existsSync(join(d, "verifier", "aletheia-verify.mjs"))) ?? join(import.meta.dirname, "..", "..");
    for (const file of ["core/gate-decision.js", "core/verify-core.js", "verifier/aletheia-verify.mjs", "src/server/proofspine/export-v2.ts", "src/server/proofspine/snapshot.ts"]) {
      const text = readFileSync(join(root, file), "utf8");
      assert.ok(!text.includes("legal-analysis"), `${file} must not import legal analysis`);
      assert.ok(!text.includes("legal_analyses"), `${file} must not read the legal_analyses table`);
    }
  });
});

describe("RFC-075 completeness vectors", () => {
  test("an issue with basis, linked support and answered counterarguments is reported complete in structure, in words", () => {
    const input = sampleInput();
    (input.issues[0]!.claims[0]!.counterarguments[0] as { response: string | null }).response = "The later document preserves the agreement.";
    input.issues[0]!.openQuestions = [];
    input.issues[0]!.claims[0]!.elements = [input.issues[0]!.claims[0]!.elements[0]!];
    const normalized = normalizeAnalysisInput(input);
    const report = completenessReport({ matterId: "matter_1", analysisId: "analysis_1", version: 1, issues: normalized.issues });
    assert.equal(report.issues[0]!.structurallyComplete, true);
    const text = report.lines.join("\n");
    assert.ok(text.includes("complete in structure"));
    assert.ok(!/%/.test(text) && !/score:\s*\d/i.test(text) && !/grade:\s/i.test(text), "the report carries no percentage, grade or score value");
  });
  test("open questions are never removed from the view", () => {
    const normalized = normalizeAnalysisInput(sampleInput());
    const report = completenessReport({ matterId: "matter_1", analysisId: "analysis_1", version: 1, issues: normalized.issues });
    assert.ok(report.lines.join("\n").includes("Which version of the agreement governs?"));
    assert.equal(report.issues[0]!.structurallyComplete, false);
  });
});
