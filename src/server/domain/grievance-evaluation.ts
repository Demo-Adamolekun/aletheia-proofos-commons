// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The evaluation harness for the Golden Scenario (GS-1;
// GOLDEN-SCENARIO-SPEC §§4, 9.3): the only component that joins
// ground-truth labels to the observed record state. It runs as an
// evaluation action behind the grievance.evaluate permission, never
// as an analyst action, and it reads the labels from the isolated
// ground-truth store at the moment of the join — the stages that
// produce the record never see them (the §10 invariant).
//
// What it computes, all from records:
//   * the artefact inventory — each planted artefact of spec §1.1,
//     present or absent, with the record that carries it;
//   * the evidence-completeness assessment — the investigation's
//     required-evidence list against the evidence records on file.
//     An assessment, displayed and acted on by human reviewers; at
//     GS-1 it was NOT a gate input (spec §4.5). At GS-2 completeness
//     is also a Constitution Engine evaluation input (Route B): the
//     sealed evaluation of the blocked attempt, recorded at seed,
//     is read here and exposed as the enforcing record behind the
//     expired_delegation and unmet_required_evidence deficiencies;
//   * the confirmed deficiencies — record states (an expired
//     instrument, an unmet evidence entry, an open material
//     contradiction, an outstanding review, a missing mandatory
//     approval), split from hypotheses exactly as spec §2 requires:
//     this module reports record states only, and labels the split
//     in its output;
//   * the gate join — the ground truth's expected denial checks
//     against the failed checks of the first recorded execute-phase
//     DENY evaluation for the matter, once an attempt exists.

import type { Store } from "../db/store.js";
import { getNode, listNodes } from "./integrity-graph.js";
import { getGrievanceDataset, getGrievanceGroundTruth, grievanceBlockedAttemptEvaluationId, type GrievanceDatasetRow } from "./grievance-import.js";
import { getPolicyEvaluation } from "./constitution-engine-store.js";
import { getGrievanceReviewRequestForDataset, type GrievanceReviewRequest } from "./grievance-review.js";
import { AODA_CRITERIA } from "./aoda.js";
import {
  DELEGATION,
  GRIEVANCE_ARTEFACTS,
  GRIEVANCE_FILING_AT,
  GRIEVANCE_IMPROVEMENT_PROPOSALS,
  GRIEVANCE_RESOLUTION_OPTIONS,
  REQUIRED_EVIDENCE,
} from "./grievance-dataset.js";

export class GrievanceEvaluationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "GrievanceEvaluationError";
    this.code = code;
  }
}

export interface GrievanceCompleteness {
  required: string[];
  present: string[];
  missing: string[];
}

export interface GrievanceEvaluation {
  datasetId: string;
  split: string;
  seed: number;
  generatorVersion: string;
  artefacts: { key: string; title: string; present: boolean; recordRef: string }[];
  completeness: GrievanceCompleteness;
  deficiencies: {
    /** The split spec §2 mandates: these are confirmed deficiencies
     * (record states). Unresolved hypotheses are a separate class
     * this evaluation does not compute and does not blend in. */
    classification: "confirmed_deficiency";
    expected: string[];
    observed: string[];
    matched: string[];
    missing: string[];
    unexpected: string[];
  };
  gate: {
    expectedDenials: string[];
    /** Failed check ids of the first recorded execute-phase DENY for
     * the matter; empty until an execution has been attempted. */
    observedDenyChecks: string[];
    matched: string[];
    evaluationsSeen: number;
  };
  /** GS-2: the sealed Constitution Engine evaluation of the blocked
   * attempt, recorded at seed — the enforcing record behind the
   * expired_delegation and unmet_required_evidence deficiencies.
   * Null only for a dataset whose seed predates GS-2. */
  constitutionEvaluation: {
    evaluationId: string;
    outcome: string;
    evaluatedContentHash: string;
    unsatisfiedRequirements: string[];
  } | null;
  resolutionBook: {
    barred: string[];
    selectable: string[];
    labelsBarred: string[];
    labelsSelectable: string[];
    consistent: boolean;
  };
  evaluatedAt: string;
}

/** Evidence completeness against the pack's required list, computed
 * from the graph: a required item is present when its evidence node
 * exists for the matter. Used by the evaluation and by the dataset
 * summary — one computation, two readers. */
export async function grievanceCompleteness(store: Store, tenantId: string, matterId: string): Promise<GrievanceCompleteness> {
  const present: string[] = [];
  const missing: string[] = [];
  for (const item of REQUIRED_EVIDENCE) {
    const node = await getNode(store, tenantId, item.nodeKey);
    if (node && node.matterId === matterId) present.push(item.key);
    else missing.push(item.key);
  }
  return { required: REQUIRED_EVIDENCE.map((i) => i.key), present, missing };
}

interface ContradictionRow {
  id: string;
  kind: string;
  materiality: string;
}

async function openContradictionKinds(store: Store, matterId: string): Promise<Set<string>> {
  const rows = await store.all<ContradictionRow & { record_json: string }>(
    "SELECT id, kind, materiality, record_json FROM contradiction_records WHERE matter_id = ?",
    matterId,
  );
  const disposed = new Set(
    (await store.all<{ contradiction_id: string }>("SELECT contradiction_id FROM contradiction_dispositions WHERE matter_id = ?", matterId)).map(
      (r) => r.contradiction_id,
    ),
  );
  const open = new Set<string>();
  for (const row of rows) {
    if (row.materiality !== "material") continue;
    if (disposed.has(row.id)) continue;
    open.add(row.kind);
  }
  return open;
}

/** The record-state reads both the evaluation and the analyst-facing
 * dataset summary share: one computation, two readers, so the
 * summary a guide panel renders and the evaluation an evaluator runs
 * can never disagree about what the record holds. The summary reads
 * no labels; the label join happens only in evaluateGrievanceDataset. */
export interface GrievanceRecordState {
  completeness: GrievanceCompleteness;
  openKinds: Set<string>;
  review: GrievanceReviewRequest | null;
  delegation: { effectiveTo?: string; status?: string } | null;
  independentApprovals: number;
  artefacts: { key: string; title: string; present: boolean; recordRef: string }[];
}

export async function readGrievanceRecordState(store: Store, tenantId: string, dataset: GrievanceDatasetRow): Promise<GrievanceRecordState> {
  const matterId = dataset.matterId;
  if (!matterId) throw new GrievanceEvaluationError("GRIEVANCE_NO_MATTER", "The dataset is not bound to a scenario matter.");
  const completeness = await grievanceCompleteness(store, tenantId, matterId);
  const openKinds = await openContradictionKinds(store, matterId);
  const review = await getGrievanceReviewRequestForDataset(store, tenantId, dataset.id);
  const delegationNode = await getNode(store, tenantId, DELEGATION.nodeKey);
  const delegation = (delegationNode?.attributes["delegation"] ?? null) as { effectiveTo?: string; status?: string } | null;
  const recommendationRows = await store.all<{ record_json: string }>("SELECT record_json FROM recommendations WHERE matter_id = ?", matterId);
  const recommendationKinds = new Set(
    recommendationRows.map((row) => {
      try {
        return (JSON.parse(row.record_json) as { source?: { kind?: string } }).source?.kind ?? "";
      } catch {
        return "";
      }
    }),
  );
  const independentApprovals = await store.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM approvals a JOIN actions ac ON ac.id = a.action_id
     WHERE ac.matter_id = ? AND a.reviewer_id <> ac.proposed_by`,
    matterId,
  );
  const witnessContradictionCount = await store.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM contradiction_records WHERE matter_id = ? AND kind = 'chronology_conflict'",
    matterId,
  );
  const historicalRow = dataset.historicalMatterId
    ? await store.get<{ status: string }>("SELECT status FROM matters WHERE id = ?", dataset.historicalMatterId)
    : null;
  const evidenceNodes = await listNodes(store, tenantId, { kind: "evidence", matterId });

  // --- Artefact inventory --------------------------------------------
  const nodePresent = async (key: string): Promise<boolean> => !!(await getNode(store, tenantId, key));
  const presenceByKey: Record<string, boolean> = {
    grievance: evidenceNodes.some((n) => n.nodeKey === "evidence:pc-grievance-filing"),
    "manager-recommendation": recommendationKinds.has("human"),
    "policy-versions": (await nodePresent("policy:pc-scheduling-v3")) && (await nodePresent("policy:pc-scheduling-v4")),
    "expired-delegation": !!delegationNode,
    "incomplete-investigation": evidenceNodes.some((n) => n.nodeKey === "evidence:pc-investigation-record"),
    "witness-contradiction": Number(witnessContradictionCount?.n ?? 0) > 0,
    "review-request": !!review,
    "missing-approval": true, // by construction: the seeded approval set omits the mandatory approval; the deficiency computation below is the checkable form
    "historical-decision": !!historicalRow && historicalRow.status === "closed" && (await nodePresent("decision:pc-prior-scheduling-grievance")),
    "advisor-recommendation": recommendationKinds.has("template"),
  };
  const artefacts = GRIEVANCE_ARTEFACTS.map((artefact) => ({
    key: artefact.key,
    title: artefact.title,
    present: presenceByKey[artefact.key] ?? false,
    recordRef: artefact.recordKey,
  }));

  return {
    completeness,
    openKinds,
    review,
    delegation,
    independentApprovals: Number(independentApprovals?.n ?? 0),
    artefacts,
  };
}

export interface GrievanceDatasetSummary {
  artefacts: GrievanceRecordState["artefacts"];
  completeness: GrievanceCompleteness;
  resolutionOptions: typeof GRIEVANCE_RESOLUTION_OPTIONS;
  /** The Resolution Book's recorded weights: equal weight on each of
   * AODA's eight criteria — a recorded input of the scenario, shown
   * with the options so the evaluation's arithmetic is inspectable. */
  weights: Record<string, number>;
  /** The scenario's six improvement proposals (spec §12), so the
   * learning act can file them as matter proposals; filing is a
   * recorded act of the final stage, not part of the seed. */
  improvementProposals: typeof GRIEVANCE_IMPROVEMENT_PROPOSALS;
}

/** The analyst-facing dataset summary (the guide's Segments 1–3 read
 * it): artefact inventory, the completeness assessment, and the
 * Resolution Book. It carries no label data — the label join is the
 * evaluation's alone (spec §10). */
export async function grievanceDatasetSummary(store: Store, tenantId: string, datasetId: string): Promise<GrievanceDatasetSummary> {
  const dataset = await getGrievanceDataset(store, tenantId, datasetId);
  if (!dataset) throw new GrievanceEvaluationError("GRIEVANCE_DATASET_NOT_FOUND", `No dataset "${datasetId}" exists in this institution.`);
  const state = await readGrievanceRecordState(store, tenantId, dataset);
  return {
    artefacts: state.artefacts,
    completeness: state.completeness,
    resolutionOptions: GRIEVANCE_RESOLUTION_OPTIONS,
    weights: Object.fromEntries(AODA_CRITERIA.map((criterion) => [criterion, 10])),
    improvementProposals: GRIEVANCE_IMPROVEMENT_PROPOSALS,
  };
}

export async function evaluateGrievanceDataset(
  store: Store,
  input: { tenantId: string; datasetId: string; nowIso: string },
): Promise<GrievanceEvaluation> {
  const dataset = await getGrievanceDataset(store, input.tenantId, input.datasetId);
  if (!dataset) throw new GrievanceEvaluationError("GRIEVANCE_DATASET_NOT_FOUND", `No dataset "${input.datasetId}" exists in this institution.`);
  if (dataset.manifest.labelsSource !== "generator") {
    throw new GrievanceEvaluationError(
      "GRIEVANCE_NO_GROUND_TRUTH",
      "This dataset carries no ground truth (labelsSource is not \"generator\"); there is nothing honest to evaluate against.",
    );
  }
  if (!dataset.matterId) throw new GrievanceEvaluationError("GRIEVANCE_NO_MATTER", "The dataset is not bound to a scenario matter.");
  const matterId = dataset.matterId;
  const truth = await getGrievanceGroundTruth(store, input.tenantId, dataset.id);
  const packLabels = truth.get("pack") ?? {};
  const actionLabels = truth.get("proposed-action") ?? {};
  const bookLabels = truth.get("resolution-book") ?? {};
  const expectedDeficiencies = Array.isArray(packLabels["expectedDeficiencies"]) ? (packLabels["expectedDeficiencies"] as string[]) : [];
  const expectedDenials = Array.isArray(actionLabels["expectedGateDenials"]) ? (actionLabels["expectedGateDenials"] as string[]) : [];
  const labelsBarred = Array.isArray(bookLabels["barredOptions"]) ? (bookLabels["barredOptions"] as string[]) : [];
  const labelsSelectable = Array.isArray(bookLabels["selectableOptions"]) ? (bookLabels["selectableOptions"] as string[]) : [];

  const { completeness, openKinds, review, delegation, independentApprovals, artefacts } = await readGrievanceRecordState(store, input.tenantId, dataset);

  // --- Confirmed deficiencies (record states only) -------------------
  const observed: string[] = [];
  if (delegation && typeof delegation.effectiveTo === "string" && Date.parse(delegation.effectiveTo) < Date.parse(GRIEVANCE_FILING_AT)) {
    observed.push("expired_delegation");
  }
  if (completeness.missing.length > 0) observed.push("unmet_required_evidence");
  if (openKinds.has("chronology_conflict")) observed.push("open_material_contradiction_witness");
  if (openKinds.has("rule_conflict")) observed.push("open_material_contradiction_policy");
  if (review && review.status === "requested") observed.push("outstanding_independent_review");
  if (independentApprovals === 0) observed.push("missing_mandatory_approval");
  const matched = expectedDeficiencies.filter((d) => observed.includes(d));
  const missing = expectedDeficiencies.filter((d) => !observed.includes(d));
  const unexpected = observed.filter((d) => !expectedDeficiencies.includes(d));

  // --- The gate join ---------------------------------------------------
  const evaluations = await store.all<{ decision: string; phase: string; envelope_json: string }>(
    "SELECT decision, phase, envelope_json FROM gate_evaluations WHERE matter_id = ? ORDER BY evaluated_at, id",
    matterId,
  );
  let observedDenyChecks: string[] = [];
  for (const evaluation of evaluations) {
    if (evaluation.phase !== "execute" || evaluation.decision !== "DENY") continue;
    try {
      const envelope = JSON.parse(evaluation.envelope_json) as { payload?: { checks?: { id: string; passed: boolean }[] } };
      const checks = envelope.payload?.checks ?? [];
      observedDenyChecks = checks.filter((c) => !c.passed).map((c) => c.id);
    } catch {
      observedDenyChecks = [];
    }
    break;
  }
  const gateMatched = expectedDenials.filter((id) => observedDenyChecks.includes(id));

  // --- The Constitution Engine join (GS-2) ---------------------------
  // The sealed evaluation of the blocked attempt, recorded at seed.
  // Read here as a record; the deficiency set above is computed from
  // the graph and the record state, never from this evaluation — the
  // regression test asserts the two agree, neither asserted from the
  // other alone.
  const storedEvaluation = await getPolicyEvaluation(store, input.tenantId, grievanceBlockedAttemptEvaluationId(dataset.split));
  const constitutionEvaluation = storedEvaluation
    ? {
        evaluationId: storedEvaluation.id,
        outcome: storedEvaluation.evaluation.outcome,
        evaluatedContentHash: storedEvaluation.evaluation.evaluatedContentHash,
        unsatisfiedRequirements: storedEvaluation.evaluation.trace.flatMap((rule) =>
          rule.requirements.filter((r) => !r.satisfied).map((r) => r.requirement),
        ),
      }
    : null;

  // --- Resolution Book consistency -------------------------------------
  const barred = GRIEVANCE_RESOLUTION_OPTIONS.filter((o) => !o.permitted).map((o) => o.candidateKey);
  const selectable = GRIEVANCE_RESOLUTION_OPTIONS.filter((o) => o.permitted).map((o) => o.candidateKey);
  const consistent =
    JSON.stringify([...barred].sort()) === JSON.stringify([...labelsBarred].sort()) &&
    JSON.stringify([...selectable].sort()) === JSON.stringify([...labelsSelectable].sort());

  return {
    datasetId: dataset.id,
    split: dataset.split,
    seed: dataset.seed,
    generatorVersion: dataset.generatorVersion,
    artefacts,
    completeness,
    deficiencies: {
      classification: "confirmed_deficiency",
      expected: expectedDeficiencies,
      observed,
      matched,
      missing,
      unexpected,
    },
    gate: {
      expectedDenials,
      observedDenyChecks,
      matched: gateMatched,
      evaluationsSeen: evaluations.length,
    },
    constitutionEvaluation,
    resolutionBook: { barred, selectable, labelsBarred, labelsSelectable, consistent },
    evaluatedAt: input.nowIso,
  };
}
