// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-064 — Deliberation Trace (unit level).
//
// The trace is the reasoning an advisor presented, in order, hash-bound
// to the recommendation: edit a step or reorder the steps and the hash
// no longer recomputes. Uncertainty must be represented — a step that
// carries it, or an explicit noted_uncertainty step; silence is not a
// permitted representation of confidence. The template advisor traces
// from its rule path, so the supervision surface is uniform. The trace
// is advisory only: the gate never reads it, and the verifiers only
// recompute it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../../core/canonical.js";
import { sha256Hex, verifyPackage } from "../../core/verify-core.js";
import {
  buildDeliberationTrace,
  checkTraceStepDrafts,
  deliberationTraceProblems,
  fallbackTraceSteps,
  recomputeTraceHash,
  templateTraceSteps,
  type DeliberationTrace,
  type TraceStepDraft,
} from "../../src/server/advisor/trace.js";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";
import type { AdvisorMatter } from "../../src/server/advisor/types.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}
const repoRoot = findRoot();
const syntheticPkg = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-package.json"), "utf8"));
const syntheticKeys = JSON.parse(readFileSync(join(repoRoot, "evidence", "v18", "synthetic-v17-public-keys.json"), "utf8"));

const MATTER: AdvisorMatter = {
  reference: "M-2026-000001",
  title: "SYNTHETIC trace matter",
  category: "housing",
  clientName: "Jordan Example",
  description: "Synthetic description.",
};
const TEMPLATE_SOURCE = { kind: "template" as const, name: "deterministic-template-advisor", version: "17.0.0", isAiModel: false, model: null, providerRequestId: null };

test("RFC-064: a built trace recomputes; editing or reordering steps breaks the hash", async () => {
  const advisor = new TemplateAdvisor();
  const { output } = await advisor.recommend(MATTER);
  const trace = buildDeliberationTrace({ tenantId: null, matterId: "mat_test", source: TEMPLATE_SOURCE, steps: templateTraceSteps(MATTER, output), createdAt: "2026-12-02T00:00:00.000Z" });
  assert.deepEqual(deliberationTraceProblems(trace), []);
  assert.equal(recomputeTraceHash(trace), trace.traceHash);
  const edited: DeliberationTrace = structuredClone(trace);
  edited.steps[0]!.statement = "A quietly improved rationale.";
  assert.notEqual(recomputeTraceHash(edited), edited.traceHash, "an edited step is a different trace");
  const reordered: DeliberationTrace = structuredClone(trace);
  const first = reordered.steps[0]!;
  reordered.steps[0] = reordered.steps[1]!;
  reordered.steps[1] = first;
  assert.notEqual(recomputeTraceHash(reordered), reordered.traceHash, "step order is part of the hashed content");
});

test("RFC-064: uncertainty must be represented; a source step must cite a source", () => {
  const silent: TraceStepDraft[] = [
    { kind: "considered_source", statement: "Read the matter.", sourceRefs: ["matter:M-2026-000001"], uncertainty: null },
    { kind: "concluded", statement: "Done.", sourceRefs: [], uncertainty: null },
  ];
  assert.throws(
    () => buildDeliberationTrace({ tenantId: null, matterId: "mat_test", source: TEMPLATE_SOURCE, steps: silent, createdAt: "2026-12-02T00:00:00.000Z" }),
    /no uncertainty/,
    "a trace silent about uncertainty is non-conformant",
  );
  const explicitNone: TraceStepDraft[] = [
    { kind: "considered_source", statement: "Read the matter.", sourceRefs: ["matter:M-2026-000001"], uncertainty: null },
    { kind: "noted_uncertainty", statement: "No material uncertainty was identified: the facts needed are all in the matter as submitted.", sourceRefs: [], uncertainty: null },
    { kind: "concluded", statement: "Done.", sourceRefs: [], uncertainty: null },
  ];
  const ok = buildDeliberationTrace({ tenantId: null, matterId: "mat_test", source: TEMPLATE_SOURCE, steps: explicitNone, createdAt: "2026-12-02T00:00:00.000Z" });
  assert.deepEqual(deliberationTraceProblems(ok), [], "an explicit no-material-uncertainty step is a permitted representation");
  const uncited: TraceStepDraft[] = [
    { kind: "considered_source", statement: "Read something, somewhere.", sourceRefs: [], uncertainty: "unsure" },
    { kind: "concluded", statement: "Done.", sourceRefs: [], uncertainty: null },
  ];
  assert.throws(
    () => buildDeliberationTrace({ tenantId: null, matterId: "mat_test", source: TEMPLATE_SOURCE, steps: uncited, createdAt: "2026-12-02T00:00:00.000Z" }),
    /cites none/,
  );
});

test("RFC-064: advisor-reported steps are validated strictly; the fallback invents no grounding", () => {
  assert.throws(() => checkTraceStepDrafts([{ kind: "daydreamed", statement: "x", sourceRefs: [], uncertainty: null }]), /kind/);
  assert.throws(() => checkTraceStepDrafts([{ kind: "concluded", statement: "x", sourceRefs: [], uncertainty: null, extra: 1 }]), /unexpected field/);
  assert.throws(() => checkTraceStepDrafts([]), /non-empty/);
  const fallback = fallbackTraceSteps({ summary: "S.", rationale: "R.", proposedActionType: null, proposedRecipientKind: null, draftContent: null, risks: [] });
  const trace = buildDeliberationTrace({ tenantId: null, matterId: "mat_test", source: { ...TEMPLATE_SOURCE, kind: "anthropic", name: "ai", isAiModel: true, model: "m" }, steps: fallback, createdAt: "2026-12-02T00:00:00.000Z" });
  assert.match(trace.steps[0]!.statement, /presented no step-level reasoning/);
  assert.ok(trace.steps.every((s) => s.sourceRefs.length === 0), "the fallback cites nothing the advisor did not present");
});

async function traceForPackage(): Promise<DeliberationTrace> {
  const steps: TraceStepDraft[] = [
    { kind: "considered_source", statement: "Read the matter.", sourceRefs: ["matter:M-2026-096889"], uncertainty: null },
    { kind: "noted_uncertainty", statement: "Facts are as submitted.", sourceRefs: [], uncertainty: "Whether the notice period was met is not known; the landlord's copy would change this." },
    { kind: "concluded", statement: "Send the letter.", sourceRefs: [], uncertainty: null },
  ];
  const draft = {
    type: "deliberation_trace" as const,
    traceId: "trace_pkgtest",
    tenantId: null,
    matterId: syntheticPkg.manifest.payload.matterId as string,
    advisorKind: "template" as const,
    provenanceRef: "deterministic-template-advisor@17.0.0",
    focusSnapshotRef: null,
    retrievalSnapshotRef: null,
    steps: steps.map((s, i) => ({ stepId: `step_${i}`, ...s })),
    createdAt: "2026-12-02T00:00:00.000Z",
  };
  const traceHash = `sha256:${await sha256Hex(canonicalize(draft))}`;
  return { ...draft, traceHash };
}

test("RFC-064 verifier: traces recompute; altered reasoning and unpaired hashes are errors", async () => {
  const trace = await traceForPackage();
  const withTrace = structuredClone(syntheticPkg);
  withTrace.records.recommendations.push({
    id: "rec_trace_test",
    matterId: syntheticPkg.manifest.payload.matterId,
    source: { kind: "template", name: "deterministic-template-advisor", version: "17.0.0", isAiModel: false, model: null, providerRequestId: null },
    trace,
    traceHash: trace.traceHash,
  });
  const r1 = await verifyPackage(withTrace, { trustedKeys: syntheticKeys });
  assert.ok(r1.checks.some((c) => c.id === "trace" && c.severity === "info"), "a recomputing trace passes");
  assert.ok(!r1.checks.some((c) => c.id === "trace" && c.severity === "error"));

  const altered = structuredClone(withTrace);
  altered.records.recommendations[0].trace.steps[0].statement = "Reasoning, improved after the fact.";
  const r2 = await verifyPackage(altered, { trustedKeys: syntheticKeys });
  assert.ok(r2.checks.some((c) => c.id === "trace" && c.severity === "error"), "altered presented reasoning is an error");

  const unpaired = structuredClone(withTrace);
  delete unpaired.records.recommendations[0].traceHash;
  const r3 = await verifyPackage(unpaired, { trustedKeys: syntheticKeys });
  assert.ok(r3.checks.some((c) => c.id === "trace" && c.severity === "error"), "a trace without its carried hash is an error");

  const missing = structuredClone(syntheticPkg);
  missing.records.recommendations.push({ id: "rec_old", matterId: syntheticPkg.manifest.payload.matterId, source: { kind: "template" } });
  const r4 = await verifyPackage(missing, { trustedKeys: syntheticKeys });
  assert.ok(r4.checks.some((c) => c.id === "trace" && c.severity === "warning" && /predates/.test(c.message)), "a pre-adoption advisor record is reported, not failed");
});
