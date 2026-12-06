// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Privacy-Preserving Learning Signals (RFC-046) — the record-to-report
// pipeline. Aggregate learning computed over matters and processes only:
// recurring gate-denial patterns, correction clusters, advisor-overreach
// patterns, and distribution-only benchmarks, under a hard minimum-cohort
// rule. There is no person key anywhere in the output: reviewer identities
// are read only to count distinct contributors inside the pipeline and are
// never retained in a cell, a report, or a stored snapshot.
//
// Relationship to RFC-035/057's post-release learning module (PR #27): that
// module's buildLearningReport is the same report builder over
// artefact-derived cells. This module implements the identical discipline
// (same series-minimum cohort, same suppression and person-key rules, a
// field-compatible cell shape) over operational records — gate evaluations,
// approvals, redaction reviews, recommendations — so the two record sources
// converge on one report shape. When PR #27 merges, a follow-on refactor
// replaces this module's builder body with that module's and keeps the
// collector, API, persistence, and view built here. See
// docs/build-specs/learning-signals-build-spec.md.
//
// Advisory-never-authority: a signal recommends an action to a process
// owner and executes none of them. Nothing here writes to any table other
// than the learning-report snapshots (learning-reports.ts), and nothing
// here can change a gate outcome, a record, or another matter's state.

import { recordHash } from "../crypto/hash.js";
import type { Store } from "../db/store.js";

export class LearningSignalsError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "LearningSignalsError";
    this.code = code;
  }
}

function refuse(code: string, message: string): never {
  throw new LearningSignalsError(code, message);
}

export const LEARNING_REPORT_SCHEMA = "aletheia.institutional-learning-report/v1" as const;

/** The closed signal-type set (RFC-046). Types the collector cannot yet
 *  compute from recorded data are listed in DEFERRED_SIGNAL_TYPES with the
 *  record source each awaits; they are never approximated. */
export const SIGNAL_TYPES = [
  "recurring_contradiction",
  "planner_overreach_pattern",
  "correction_cluster",
  "low_confidence_cluster",
  "engagement_quality_gap",
  "source_quality_issue",
  "policy_gap",
  "gate_false_positive",
  "gate_false_negative",
  "replay_drift_pattern",
] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

/** Signal types with no defensible source in the records that exist today.
 *  Named here so the absence is a recorded decision, not an omission. */
export const DEFERRED_SIGNAL_TYPES: Readonly<Record<string, string>> = Object.freeze({
  recurring_contradiction: "Awaits first-class contradiction records (Package 1 / Clause Integrity Graph build).",
  low_confidence_cluster: "No confidence value is recorded anywhere in the system, by design; the type computes nothing.",
  engagement_quality_gap: "No defensible proxy exists in current records; not approximated.",
  gate_false_positive: "Permitted only from recorded later outcomes (RFC-046); awaits RFC-035 supersession records.",
  gate_false_negative: "Permitted only from recorded later outcomes (RFC-046); awaits RFC-035 supersession records.",
  replay_drift_pattern: "Awaits RFC-045 (Supervision Quality Replay & Attestation).",
});

/** Series minimum cohort floor. A profile may set a higher floor, never a
 *  lower one — identical to the post-release learning module's constant. */
export const SERIES_MINIMUM_COHORT = { minMatters: 5, minContributors: 3 } as const;

const RECOMMENDED_ACTIONS: Record<SignalType, string> = {
  recurring_contradiction: "Review the contradiction class with the process owner and amend the checklist or source guidance that lets it recur.",
  planner_overreach_pattern: "Re-register the advisory scope for the suggestion class that is repeatedly corrected, through the normal configuration path.",
  correction_cluster: "Inspect the artefact class or clause type where corrections concentrate and consider a governed memory delta (RFC-057).",
  low_confidence_cluster: "Review the domain where low-confidence paths concentrate and record whether guidance, sources, or intake need work.",
  engagement_quality_gap: "Process owners may infer training themes for the question class answered thinly across the cohort; no individual is identified.",
  source_quality_issue: "Repair or replace the source integration whose class repeatedly fails integrity or adequacy checks.",
  policy_gap: "Place the undescribed act on the agenda for a profile amendment through its own lifecycle.",
  gate_false_positive: "Review the recorded outcomes behind this signal at the next phase review; the signal itself changes no gate setting.",
  gate_false_negative: "Review the recorded outcomes behind this signal at the next phase review; the signal itself changes no gate setting.",
  replay_drift_pattern: "Investigate the recurring replay drift cause as a process defect, with the drift records as evidence.",
};

const PERSON_KEY_NAMES = ["reviewer", "reviewerid", "userid", "actorid", "person", "personid", "staff", "employee", "name", "email"];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertNoPersonKeys(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((child, i) => assertNoPersonKeys(child, `${path}[${i}]`));
    return;
  }
  if (isPlainRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
      if (PERSON_KEY_NAMES.includes(normalized)) {
        refuse("PERSON_KEY_FORBIDDEN", `Learning inputs and outputs carry no person key (found "${key}" at ${path}). Aggregation is over matters and processes, never over people.`);
      }
      assertNoPersonKeys(child, `${path}.${key}`);
    }
  }
}

export interface LearningCell {
  signalType: SignalType;
  /** Distinct matters behind this cell. */
  matterCount: number;
  /** Distinct contributors behind this cell, as a count only — computed
   *  inside the pipeline, never retained per person. */
  contributorCount: number;
  sourceCounts: { matters: number; editorialOperations: number; editDeltas: number; lowConfidencePaths: number; blockedExports: number };
  /** Band -> count distributions contributed by this cell. Counts and
   *  states only; never a computed score or index. */
  bandDistributions?: Record<string, Record<string, number>>;
}

export interface LearningSignal {
  signalType: SignalType;
  severity: "watch" | "material";
  signalSummary: string;
  sourceCounts: LearningCell["sourceCounts"];
  recommendedAction: string;
  surfacedTo: ("supervisor" | "auditor" | "admin")[];
}

export interface InstitutionalLearningReport {
  schema: typeof LEARNING_REPORT_SCHEMA;
  reportId: string;
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  cohortFloor: { minMatters: number; minContributors: number };
  signals: LearningSignal[];
  /** Distributions only: band group -> band -> count. There is deliberately
   *  no single-figure summary of institutional quality. */
  benchmarks: { bandDistributions: Record<string, Record<string, number>> };
  /** Cells withheld for cohort size, named by type only — never by content,
   *  never with partial counts. */
  suppressedCells: string[];
  generatedAt: string;
  internalOnly: true;
  /** Hash of the canonical report content (everything except reportId,
   *  generatedAt, and this field). Identical records and configuration
   *  yield an identical report, id, and hash. */
  contentHash: string;
}

export interface CohortFloor {
  minMatters: number;
  minContributors: number;
}

export function assertCohortFloor(floor: CohortFloor): void {
  if (!Number.isInteger(floor.minMatters) || !Number.isInteger(floor.minContributors) || floor.minMatters < SERIES_MINIMUM_COHORT.minMatters || floor.minContributors < SERIES_MINIMUM_COHORT.minContributors) {
    refuse(
      "COHORT_FLOOR_BELOW_SERIES_MINIMUM",
      `Cohort floors have a series minimum of ${SERIES_MINIMUM_COHORT.minMatters} matters and ${SERIES_MINIMUM_COHORT.minContributors} contributors; a lower floor would let an "aggregate" name a person.`,
    );
  }
}

/**
 * Build one learning report from aggregate cells. Pure and deterministic:
 * identical cells and configuration yield an identical report (including
 * its id and hash). `benchmarkCohort` is the period-wide cohort the
 * benchmark distributions were computed over; benchmarks are withheld —
 * and named in suppressedCells — when that cohort is below the floor.
 */
export function buildLearningReport(input: {
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  cohortFloor: CohortFloor;
  cells: readonly LearningCell[];
  benchmarkDistributions?: Record<string, Record<string, number>>;
  benchmarkCohort?: { matterCount: number; contributorCount: number };
  generatedAt: string;
}): InstitutionalLearningReport {
  assertCohortFloor(input.cohortFloor);
  assertNoPersonKeys(input.cells, "cells");
  const signals: LearningSignal[] = [];
  const suppressedCells: string[] = [];
  const bandDistributions: Record<string, Record<string, number>> = {};
  for (const cell of input.cells) {
    if (!SIGNAL_TYPES.includes(cell.signalType)) refuse("UNKNOWN_SIGNAL_TYPE", `Unknown signal type "${String(cell.signalType)}".`);
    const belowFloor = cell.matterCount < input.cohortFloor.minMatters || cell.contributorCount < input.cohortFloor.minContributors;
    if (belowFloor) {
      if (!suppressedCells.includes(cell.signalType)) suppressedCells.push(cell.signalType);
      continue;
    }
    signals.push({
      signalType: cell.signalType,
      severity: cell.matterCount >= input.cohortFloor.minMatters * 2 ? "material" : "watch",
      signalSummary: `${cell.signalType.replace(/_/g, " ")} observed across ${cell.matterCount} matters in the period ${input.periodStart} to ${input.periodEnd}.`,
      sourceCounts: { ...cell.sourceCounts },
      recommendedAction: RECOMMENDED_ACTIONS[cell.signalType],
      surfacedTo: ["supervisor", "auditor"],
    });
    for (const [bandGroup, bands] of Object.entries(cell.bandDistributions ?? {})) {
      const target = (bandDistributions[bandGroup] ??= {});
      for (const [band, count] of Object.entries(bands)) target[band] = (target[band] ?? 0) + count;
    }
  }
  if (input.benchmarkDistributions && Object.keys(input.benchmarkDistributions).length > 0) {
    const cohort = input.benchmarkCohort ?? { matterCount: 0, contributorCount: 0 };
    if (cohort.matterCount < input.cohortFloor.minMatters || cohort.contributorCount < input.cohortFloor.minContributors) {
      if (!suppressedCells.includes("benchmarks")) suppressedCells.push("benchmarks");
    } else {
      for (const [bandGroup, bands] of Object.entries(input.benchmarkDistributions)) {
        const target = (bandDistributions[bandGroup] ??= {});
        for (const [band, count] of Object.entries(bands)) target[band] = (target[band] ?? 0) + count;
      }
    }
  }
  const content = {
    schema: LEARNING_REPORT_SCHEMA,
    tenantId: input.tenantId,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    cohortFloor: { ...input.cohortFloor },
    signals,
    benchmarks: { bandDistributions },
    suppressedCells,
    internalOnly: true as const,
  };
  const contentHash = recordHash(content);
  const report: InstitutionalLearningReport = {
    ...content,
    reportId: `ilr_${contentHash.slice(0, 32)}`,
    generatedAt: input.generatedAt,
    contentHash,
  };
  assertNoPersonKeys(report, "report");
  return report;
}

/** Recompute a report's content hash from a parsed body (snapshot reads). */
export function verifyReportContentHash(report: InstitutionalLearningReport): boolean {
  const { reportId: _reportId, generatedAt: _generatedAt, contentHash, ...rest } = report;
  void _reportId;
  void _generatedAt;
  const content = {
    schema: rest.schema,
    tenantId: rest.tenantId,
    periodStart: rest.periodStart,
    periodEnd: rest.periodEnd,
    cohortFloor: rest.cohortFloor,
    signals: rest.signals,
    benchmarks: rest.benchmarks,
    suppressedCells: rest.suppressedCells,
    internalOnly: true as const,
  };
  return recordHash(content) === contentHash && report.reportId === `ilr_${contentHash.slice(0, 32)}`;
}

// ---------------------------------------------------------------------------
// Collector — operational records -> cells. Reads through the async store,
// scoped to one tenant's matters. Reviewer ids are selected only so the
// pipeline can count distinct contributors; they never leave this function.
// ---------------------------------------------------------------------------

const POLICY_GAP_REASONS = new Set(["ACTION_TYPE_NOT_PERMITTED", "POLICY_RULE_INVALID", "POLICY_NOT_ACTIVE"]);
const SOURCE_QUALITY_REASONS = new Set(["ACTION_PAYLOAD_INTEGRITY_FAILURE", "POLICY_INTEGRITY_FAILURE"]);

interface DenialRow {
  actionId: string;
  matterId: string;
  envelopeJson: string;
}

function envelopeReasons(envelopeJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(envelopeJson);
    if (isPlainRecord(parsed)) {
      if (Array.isArray(parsed.reasons)) return parsed.reasons.filter((r): r is string => typeof r === "string");
      if (isPlainRecord(parsed.payload) && Array.isArray(parsed.payload.reasons)) return parsed.payload.reasons.filter((r): r is string => typeof r === "string");
    }
  } catch {
    // An unparseable envelope contributes no reasons; the evaluation itself
    // remains on its own record. The collector never invents a reason.
  }
  return [];
}

export interface CollectedLearning {
  cells: LearningCell[];
  benchmarkDistributions: Record<string, Record<string, number>>;
  benchmarkCohort: { matterCount: number; contributorCount: number };
}

// Column aliases in this module's SELECTs are double-quoted on purpose:
// PostgreSQL folds unquoted identifiers to lowercase, so AS tenantId
// returns the key "tenantid" and every camelCase field reads back
// undefined (SQLite preserves the case, which hid this until PG).
export async function collectLearningCells(store: Store, tenantId: string, periodStart: string, periodEnd: string): Promise<CollectedLearning> {
  const cells: LearningCell[] = [];
  const mattersTouched = new Set<string>();
  const contributors = new Set<string>();

  // --- Gate-denial cells (policy gap / source quality) ---------------------
  const denials = await store.all<DenialRow>(
    `SELECT ge.action_id AS "actionId", ge.matter_id AS "matterId", ge.envelope_json AS "envelopeJson"
       FROM gate_evaluations ge JOIN matters m ON m.id = ge.matter_id
      WHERE m.tenant_id = ? AND ge.decision = 'DENY' AND ge.evaluated_at >= ? AND ge.evaluated_at < ?`,
    tenantId,
    periodStart,
    periodEnd,
  );
  const denialActions = new Map<SignalType, { matters: Set<string>; actions: Set<string>; evaluations: number }>();
  for (const row of denials) {
    const reasons = envelopeReasons(row.envelopeJson);
    const targets: SignalType[] = [];
    if (reasons.some((r) => POLICY_GAP_REASONS.has(r))) targets.push("policy_gap");
    if (reasons.some((r) => SOURCE_QUALITY_REASONS.has(r))) targets.push("source_quality_issue");
    for (const target of targets) {
      const bucket = denialActions.get(target) ?? { matters: new Set<string>(), actions: new Set<string>(), evaluations: 0 };
      bucket.matters.add(row.matterId);
      bucket.actions.add(row.actionId);
      bucket.evaluations += 1;
      denialActions.set(target, bucket);
      mattersTouched.add(row.matterId);
    }
  }
  if (denialActions.size > 0) {
    const actionIds = [...new Set([...denialActions.values()].flatMap((b) => [...b.actions]))];
    const reviewersByAction = new Map<string, Set<string>>();
    if (actionIds.length > 0) {
      const approvalRows = await store.all<{ actionId: string; reviewerId: string }>(
        `SELECT action_id AS "actionId", reviewer_id AS "reviewerId" FROM approvals WHERE action_id IN (${actionIds.map(() => "?").join(", ")})`,
        ...actionIds,
      );
      for (const row of approvalRows) {
        const set = reviewersByAction.get(row.actionId) ?? new Set<string>();
        set.add(row.reviewerId);
        reviewersByAction.set(row.actionId, set);
      }
    }
    for (const [signalType, bucket] of denialActions) {
      const cellContributors = new Set<string>();
      for (const actionId of bucket.actions) for (const reviewer of reviewersByAction.get(actionId) ?? []) cellContributors.add(reviewer);
      for (const reviewer of cellContributors) contributors.add(reviewer);
      cells.push({
        signalType,
        matterCount: bucket.matters.size,
        contributorCount: cellContributors.size,
        sourceCounts: { matters: bucket.matters.size, editorialOperations: 0, editDeltas: 0, lowConfidencePaths: 0, blockedExports: bucket.evaluations },
      });
    }
  }

  // --- Correction cluster ---------------------------------------------------
  const correctionRows = await store.all<{ matterId: string; reviewerId: string }>(
    `SELECT rr.matter_id AS "matterId", rr.reviewer_id AS "reviewerId"
       FROM redaction_reviews rr JOIN matters m ON m.id = rr.matter_id
      WHERE m.tenant_id = ? AND rr.decision = 'changes_required' AND rr.created_at >= ? AND rr.created_at < ?`,
    tenantId,
    periodStart,
    periodEnd,
  );
  if (correctionRows.length > 0) {
    const matters = new Set(correctionRows.map((r) => r.matterId));
    const cellContributors = new Set(correctionRows.map((r) => r.reviewerId));
    for (const m of matters) mattersTouched.add(m);
    for (const c of cellContributors) contributors.add(c);
    const totalReviews = await store.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM redaction_reviews rr JOIN matters m ON m.id = rr.matter_id
        WHERE m.tenant_id = ? AND rr.created_at >= ? AND rr.created_at < ?`,
      tenantId,
      periodStart,
      periodEnd,
    );
    cells.push({
      signalType: "correction_cluster",
      matterCount: matters.size,
      contributorCount: cellContributors.size,
      sourceCounts: { matters: matters.size, editorialOperations: Number(totalReviews?.n ?? 0), editDeltas: correctionRows.length, lowConfidencePaths: 0, blockedExports: 0 },
    });
  }

  // --- Planner overreach: reviewers rejecting advisor-originated actions ---
  const rejectionRows = await store.all<{ matterId: string; reviewerId: string }>(
    `SELECT a.matter_id AS "matterId", ap.reviewer_id AS "reviewerId"
       FROM approvals ap
       JOIN actions a ON a.id = ap.action_id
       JOIN matters m ON m.id = a.matter_id
      WHERE m.tenant_id = ? AND ap.decision = 'reject' AND a.recommendation_id IS NOT NULL
        AND ap.created_at >= ? AND ap.created_at < ?`,
    tenantId,
    periodStart,
    periodEnd,
  );
  if (rejectionRows.length > 0) {
    const matters = new Set(rejectionRows.map((r) => r.matterId));
    const cellContributors = new Set(rejectionRows.map((r) => r.reviewerId));
    for (const m of matters) mattersTouched.add(m);
    for (const c of cellContributors) contributors.add(c);
    cells.push({
      signalType: "planner_overreach_pattern",
      matterCount: matters.size,
      contributorCount: cellContributors.size,
      sourceCounts: { matters: matters.size, editorialOperations: rejectionRows.length, editDeltas: 0, lowConfidencePaths: 0, blockedExports: 0 },
    });
  }

  // --- Benchmarks: distributions only --------------------------------------
  const bandDistributions: Record<string, Record<string, number>> = {};
  const verdictRows = await store.all<{ band: string; n: number }>(
    `SELECT ge.decision AS band, COUNT(*) AS n
       FROM gate_evaluations ge JOIN matters m ON m.id = ge.matter_id
      WHERE m.tenant_id = ? AND ge.evaluated_at >= ? AND ge.evaluated_at < ?
      GROUP BY ge.decision`,
    tenantId,
    periodStart,
    periodEnd,
  );
  if (verdictRows.length > 0) bandDistributions.verdict_outcomes = Object.fromEntries(verdictRows.map((r) => [r.band, Number(r.n)]));
  const matterStatusRows = await store.all<{ band: string; n: number }>(
    `SELECT status AS band, COUNT(*) AS n FROM matters WHERE tenant_id = ? GROUP BY status`,
    tenantId,
  );
  if (matterStatusRows.length > 0) bandDistributions.matter_status = Object.fromEntries(matterStatusRows.map((r) => [r.band, Number(r.n)]));
  const actionStatusRows = await store.all<{ band: string; n: number }>(
    `SELECT a.status AS band, COUNT(*) AS n
       FROM actions a JOIN matters m ON m.id = a.matter_id
      WHERE m.tenant_id = ? GROUP BY a.status`,
    tenantId,
  );
  if (actionStatusRows.length > 0) bandDistributions.action_status = Object.fromEntries(actionStatusRows.map((r) => [r.band, Number(r.n)]));

  // The benchmark cohort also counts matters whose only period activity is
  // an approval or review, so the floor judges the period's real cohort.
  const activityRows = await store.all<{ matterId: string }>(
    `SELECT DISTINCT a.matter_id AS "matterId"
       FROM approvals ap JOIN actions a ON a.id = ap.action_id JOIN matters m ON m.id = a.matter_id
      WHERE m.tenant_id = ? AND ap.created_at >= ? AND ap.created_at < ?`,
    tenantId,
    periodStart,
    periodEnd,
  );
  for (const row of activityRows) mattersTouched.add(row.matterId);

  return {
    cells,
    benchmarkDistributions: bandDistributions,
    benchmarkCohort: { matterCount: mattersTouched.size, contributorCount: contributors.size },
  };
}

/** Compute the live report for a tenant + period (no persistence). */
export async function computeLearningReport(
  store: Store,
  input: { tenantId: string; periodStart: string; periodEnd: string; cohortFloor: CohortFloor; generatedAt: string },
): Promise<InstitutionalLearningReport> {
  const collected = await collectLearningCells(store, input.tenantId, input.periodStart, input.periodEnd);
  return buildLearningReport({
    tenantId: input.tenantId,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    cohortFloor: input.cohortFloor,
    cells: collected.cells,
    benchmarkDistributions: collected.benchmarkDistributions,
    benchmarkCohort: collected.benchmarkCohort,
    generatedAt: input.generatedAt,
  });
}
