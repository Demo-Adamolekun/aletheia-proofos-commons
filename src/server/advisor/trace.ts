// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Deliberation Trace (RFC-064).
//
// Every advisory run that produces a recommendation also produces a
// trace: the ordered steps of reasoning the advisor *presented* — the
// sources it considered, the options it weighed, the risks it identified,
// the uncertainty it states, what it drafted, and what it concluded. The
// trace is canonical JSON, hashed, and the hash is carried in the
// recommendation record, so the presented reasoning cannot later be
// quietly improved: edit a step and the hash no longer recomputes.
//
// The trace is advisory all the way down. It is not a gate input, not
// evidence, and not a quality score, and it is not a readout of any
// model's internal process: it is the reasoning the advisor presented,
// and reviewers judge it as presented reasoning, exactly as they judge
// the recommendation. The gate never reads traces.
//
// Interface note (RFC-067): the trace's input-side twin is the Retrieval
// Snapshot being built in parallel. Until that lands, focusSnapshotRef
// and retrievalSnapshotRef are null — the fields exist so the snapshot's
// citation has a defined home when it arrives.

import { createHash } from "node:crypto";
import { canonicalize } from "../../../core/canonical.js";
import { newId } from "../util.js";
import type { AdvisorMatter, AdvisorOutput, AdvisorSource } from "./types.js";

export const TRACE_STEP_KINDS = ["considered_source", "weighed_options", "identified_risk", "noted_uncertainty", "drafted", "concluded"] as const;
export type TraceStepKind = (typeof TRACE_STEP_KINDS)[number];

export interface DeliberationStep {
  stepId: string;
  kind: TraceStepKind;
  statement: string;
  sourceRefs: string[];
  /** What is not known, and what would change this step's conclusion. Null when the step carries no uncertainty. */
  uncertainty: string | null;
}

/** A step as an advisor reports it, before ids and hashing are assigned. */
export interface TraceStepDraft {
  kind: TraceStepKind;
  statement: string;
  sourceRefs: string[];
  uncertainty: string | null;
}

export interface DeliberationTrace {
  type: "deliberation_trace";
  traceId: string;
  tenantId: string | null;
  matterId: string;
  advisorKind: AdvisorSource["kind"];
  /** The RFC-011 provenance reference for the run: advisor name@version, plus the provider request id where there is one. */
  provenanceRef: string;
  focusSnapshotRef: string | null;
  retrievalSnapshotRef: string | null;
  steps: DeliberationStep[];
  traceHash: string;
  createdAt: string;
}

const MAX_STEPS = 50;
const MAX_STATEMENT = 2000;
const MAX_UNCERTAINTY = 2000;
const MAX_SOURCE_REFS = 20;
const MAX_SOURCE_REF_LENGTH = 200;

/** Validate untrusted step drafts (an advisor's reported trace). Throws on the first problem. */
export function checkTraceStepDrafts(value: unknown): TraceStepDraft[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STEPS) throw new Error("advisor trace must be a non-empty array of at most 50 steps");
  const out: TraceStepDraft[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("advisor trace step must be an object");
    const s = raw as Record<string, unknown>;
    const allowed = ["kind", "statement", "sourceRefs", "uncertainty"];
    for (const key of Object.keys(s)) if (!allowed.includes(key)) throw new Error(`advisor trace step has unexpected field ${key}`);
    if (!TRACE_STEP_KINDS.includes(s["kind"] as TraceStepKind)) throw new Error(`advisor trace step kind is invalid: ${String(s["kind"])}`);
    if (typeof s["statement"] !== "string" || s["statement"].trim().length === 0 || s["statement"].length > MAX_STATEMENT) throw new Error("advisor trace step statement is invalid");
    if (!Array.isArray(s["sourceRefs"]) || s["sourceRefs"].length > MAX_SOURCE_REFS || s["sourceRefs"].some((r) => typeof r !== "string" || r.length === 0 || r.length > MAX_SOURCE_REF_LENGTH)) {
      throw new Error("advisor trace step sourceRefs is invalid");
    }
    if (s["uncertainty"] !== null && (typeof s["uncertainty"] !== "string" || s["uncertainty"].length === 0 || s["uncertainty"].length > MAX_UNCERTAINTY)) {
      throw new Error("advisor trace step uncertainty is invalid");
    }
    out.push({ kind: s["kind"] as TraceStepKind, statement: s["statement"].trim(), sourceRefs: [...(s["sourceRefs"] as string[])], uncertainty: s["uncertainty"] as string | null });
  }
  return out;
}

/**
 * Conformance of a finished trace, independent of its hash: ordered steps
 * of known kinds; every considered_source step cites at least one source;
 * and uncertainty is represented — at least one step carries an explicit
 * uncertainty statement, or the trace contains a noted_uncertainty step
 * (which is where an advisor states that no material uncertainty was
 * identified, and why). Silence about uncertainty is not conformant.
 */
export function deliberationTraceProblems(trace: DeliberationTrace): string[] {
  const problems: string[] = [];
  if (!Array.isArray(trace.steps) || trace.steps.length === 0) return ["trace has no steps"];
  if (trace.steps.length > MAX_STEPS) problems.push("trace has too many steps");
  for (const step of trace.steps) {
    if (!TRACE_STEP_KINDS.includes(step.kind)) problems.push(`step ${step.stepId} has unknown kind ${String(step.kind)}`);
    if (typeof step.statement !== "string" || step.statement.trim().length === 0) problems.push(`step ${step.stepId} has an empty statement`);
    if (step.kind === "considered_source" && (!Array.isArray(step.sourceRefs) || step.sourceRefs.length === 0)) {
      problems.push(`step ${step.stepId} considers a source but cites none`);
    }
  }
  const uncertaintyRepresented = trace.steps.some((s) => typeof s.uncertainty === "string" && s.uncertainty.length > 0) || trace.steps.some((s) => s.kind === "noted_uncertainty");
  if (!uncertaintyRepresented) problems.push("trace represents no uncertainty: no step carries an uncertainty statement and there is no noted_uncertainty step");
  return problems;
}

/**
 * SHA-256 of the canonical JSON form of a value — the same value
 * recordHash computes in server/crypto/hash.ts, and the value the
 * standalone verifiers recompute from core. It is computed here from
 * node:crypto and the shared canonicaliser because advisor code must not
 * import the server crypto module (advisor boundary, invariant B):
 * hashing the reasoning it presented needs no key material and confers
 * no authority, so the hash is taken from the platform primitive and
 * the shared canonical form, never from the privileged module.
 */
function traceHashHex(value: unknown): string {
  return createHash("sha256").update(canonicalize(value)).digest("hex");
}

/** The hash commits to the whole trace except its traceHash. Order of steps is part of the content. */
export function computeTraceHash(trace: Omit<DeliberationTrace, "traceHash">): string {
  return `sha256:${traceHashHex(trace)}`;
}

/** Recompute a finished trace's hash from its own contents. */
export function recomputeTraceHash(trace: DeliberationTrace): string {
  const { traceHash: _ignored, ...rest } = trace;
  return computeTraceHash(rest as Omit<DeliberationTrace, "traceHash">);
}

export function provenanceRefFor(source: AdvisorSource): string {
  return source.providerRequestId ? `${source.name}@${source.version} (${source.providerRequestId})` : `${source.name}@${source.version}`;
}

/** Assemble and hash a trace from step drafts. Throws when the result is non-conformant. */
export function buildDeliberationTrace(args: {
  tenantId: string | null;
  matterId: string;
  source: AdvisorSource;
  steps: TraceStepDraft[];
  createdAt: string;
}): DeliberationTrace {
  const steps: DeliberationStep[] = args.steps.map((s) => ({ stepId: newId("step"), ...s }));
  const draft: Omit<DeliberationTrace, "traceHash"> = {
    type: "deliberation_trace",
    traceId: newId("trace"),
    tenantId: args.tenantId,
    matterId: args.matterId,
    advisorKind: args.source.kind,
    provenanceRef: provenanceRefFor(args.source),
    focusSnapshotRef: null,
    retrievalSnapshotRef: null,
    steps,
    createdAt: args.createdAt,
  };
  const trace: DeliberationTrace = { ...draft, traceHash: computeTraceHash(draft) };
  const problems = deliberationTraceProblems(trace);
  if (problems.length > 0) throw new Error(`deliberation trace is non-conformant: ${problems[0]}`);
  return trace;
}

/**
 * The template advisor's trace, built from its own rule path: the matter
 * it read, the category template it matched, the standing risks its
 * output carries, and the honesty note its rationale already states —
 * the template has not analysed the facts, and says so as an explicit
 * uncertainty rather than leaving silence to imply confidence.
 */
export function templateTraceSteps(matter: AdvisorMatter, output: AdvisorOutput): TraceStepDraft[] {
  const steps: TraceStepDraft[] = [
    {
      kind: "considered_source",
      statement: `Read the matter as submitted: "${matter.title}" (category ${matter.category}), reference ${matter.reference}, and the description provided by staff.`,
      sourceRefs: [`matter:${matter.reference}`],
      uncertainty: null,
    },
    {
      kind: "weighed_options",
      statement: `Matched the matter category to the ${matter.category} template; the template for the matter's own category is the only one applied.`,
      sourceRefs: [],
      uncertainty: null,
    },
  ];
  for (const risk of output.risks) {
    steps.push({ kind: "identified_risk", statement: risk, sourceRefs: [], uncertainty: null });
  }
  steps.push(
    {
      kind: "noted_uncertainty",
      statement: "This suggestion is template-based and has not analysed the facts of the matter.",
      sourceRefs: [],
      uncertainty: "What is not known: whether the template fits this matter's facts, and whether deadlines and legal standards in the draft are current. A staff member verifying the facts and the draft would change — or withdraw — this suggestion.",
    },
    {
      kind: "drafted",
      statement: output.draftContent
        ? `Drafted the proposed ${output.proposedActionType ?? "action"} from the ${matter.category} template.`
        : "No draft document was produced for this suggestion.",
      sourceRefs: [],
      uncertainty: null,
    },
    { kind: "concluded", statement: output.summary, sourceRefs: [], uncertainty: null },
  );
  return steps;
}

/**
 * The fallback trace for an advisor run that presented no step-level
 * reasoning of its own. It does not invent grounding the advisor did not
 * present: it records the summary it concluded with, and states the
 * absence of presented reasoning as the trace's explicit uncertainty.
 */
export function fallbackTraceSteps(output: AdvisorOutput): TraceStepDraft[] {
  return [
    {
      kind: "noted_uncertainty",
      statement: "The advisor presented no step-level reasoning for this recommendation.",
      sourceRefs: [],
      uncertainty: "What is not known: which sources the advisor weighed, which options it set aside, and what it was unsure of — none of that was presented. A reviewer must judge the recommendation on its summary and rationale alone, and an advisor run that presents its steps would replace this trace.",
    },
    { kind: "concluded", statement: output.summary, sourceRefs: [], uncertainty: null },
  ];
}
