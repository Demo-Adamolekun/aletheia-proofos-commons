// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Measurement for the Section 10 workflow (spec §5.4, ruling D-6
// minimum): outcome recording plus recurrence and remediation
// measurement over recorded findings. Per control and per rule
// class, the module states the violation rate in the
// pre-intervention window and in the outcome window, the recurrence
// group counts in both, and the change in labelled violation rate
// with both counts shown. It makes no causal claim: a rate that fell
// after an intervention window opened is reported as a rate that
// fell, with the numbers it rests on — never as an effect the
// intervention caused. Control effectiveness lives here, computed
// from findings before and after an intervention; it is not a
// detector class.

import type { Store } from "../db/store.js";
import { listNodes, type GraphNode } from "./integrity-graph.js";
import { getFinancialDataset, getFinancialGroundTruth, type FinancialDatasetRow } from "./financial-import.js";

export class FinancialMeasurementError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "FinancialMeasurementError";
    this.code = code;
  }
}

export interface DatasetFindingSummary {
  datasetId: string;
  recordsEvaluated: number;
  governedTransactions: number;
  /** Findings by rule class (contradiction nodes AOCA recorded). */
  findingsByRule: Record<string, number>;
  /** Executions carrying at least one finding, per rule class. */
  executionsByRule: Record<string, number>;
  legitimateExceptions: number;
  recurringFailureFindings: number;
  /** Governed executions with complete required evidence, and the rate. */
  evidenceComplete: number;
  evidenceCompletenessRate: number;
}

interface FindingIndex {
  byExecution: Map<string, { rule: string; node: GraphNode }[]>;
  classifications: Map<string, GraphNode>;
  recurrenceNodes: GraphNode[];
}

/** Index the tenant's AOCA financial records by execution node key. */
async function indexFindings(store: Store, tenantId: string): Promise<FindingIndex> {
  const byExecution = new Map<string, { rule: string; node: GraphNode }[]>();
  const classifications = new Map<string, GraphNode>();
  const recurrenceNodes: GraphNode[] = [];
  const contradictions = await listNodes(store, tenantId, { kind: "contradiction" });
  for (const node of contradictions) {
    if (node.attributes["detection"] !== "aoca") continue;
    const rule = node.attributes["rule"];
    if (typeof rule !== "string") continue;
    if (rule === "recurring_failure") {
      recurrenceNodes.push(node);
      continue;
    }
    const executionNodeKey = node.attributes["executionNodeKey"];
    if (typeof executionNodeKey !== "string") continue;
    const list = byExecution.get(executionNodeKey) ?? [];
    list.push({ rule, node });
    byExecution.set(executionNodeKey, list);
  }
  const decisions = await listNodes(store, tenantId, { kind: "decision" });
  for (const node of decisions) {
    if (node.attributes["detection"] !== "aoca" || node.attributes["rule"] !== "exception_classification") continue;
    const executionNodeKey = node.attributes["executionNodeKey"];
    if (typeof executionNodeKey === "string") classifications.set(executionNodeKey, node);
  }
  return { byExecution, classifications, recurrenceNodes };
}

export async function summarizeDatasetFindings(store: Store, tenantId: string, dataset: FinancialDatasetRow): Promise<DatasetFindingSummary> {
  const index = await indexFindings(store, tenantId);
  const rows = await store.all<{ id: string; governed: number }>(
    "SELECT id, governed FROM financial_transactions WHERE tenant_id = ? AND dataset_id = ?",
    tenantId,
    dataset.id,
  );
  const findingsByRule: Record<string, number> = {};
  const executionsByRule: Record<string, number> = {};
  let legitimateExceptions = 0;
  let evidenceComplete = 0;
  let governedTransactions = 0;
  for (const row of rows) {
    const governed = Number(row.governed) === 1;
    if (governed) governedTransactions += 1;
    const findings = index.byExecution.get(row.id) ?? [];
    const rulesSeen = new Set<string>();
    for (const finding of findings) {
      findingsByRule[finding.rule] = (findingsByRule[finding.rule] ?? 0) + 1;
      rulesSeen.add(finding.rule);
    }
    for (const rule of rulesSeen) executionsByRule[rule] = (executionsByRule[rule] ?? 0) + 1;
    if (index.classifications.has(row.id)) legitimateExceptions += 1;
    if (governed && !findings.some((f) => f.rule === "evidence_completeness")) evidenceComplete += 1;
  }
  const recurringFailureFindings = index.recurrenceNodes.filter((node) => {
    const members = node.attributes["memberExecutionKeys"];
    return Array.isArray(members) && members.some((key) => typeof key === "string" && rows.some((r) => r.id === key));
  }).length;
  return {
    datasetId: dataset.id,
    recordsEvaluated: rows.length,
    governedTransactions,
    findingsByRule,
    executionsByRule,
    legitimateExceptions,
    recurringFailureFindings,
    evidenceComplete,
    evidenceCompletenessRate: governedTransactions === 0 ? 1 : evidenceComplete / governedTransactions,
  };
}

export interface RuleMeasurement {
  rule: string;
  preFindings: number;
  preGoverned: number;
  /** Findings per 1,000 governed transactions in the pre window. */
  preRatePer1000: number;
  outcomeFindings: number;
  outcomeGoverned: number;
  outcomeRatePer1000: number;
  /** outcomeRatePer1000 − preRatePer1000; stated as a change in rate, never as a caused effect. */
  rateChangePer1000: number;
}

export interface FinancialMeasurement {
  preDatasetId: string;
  outcomeDatasetId: string;
  /** Labelled violation rates from ground truth, both counts shown. */
  labelled: {
    preViolations: number;
    preGoverned: number;
    preRatePer1000: number;
    outcomeViolations: number;
    outcomeGoverned: number;
    outcomeRatePer1000: number;
    rateChangePer1000: number;
  };
  byRule: RuleMeasurement[];
  recurrence: { preGroups: number; outcomeGroups: number };
  completeness: { preRate: number; outcomeRate: number };
  measuredAt: string;
}

const VIOLATION_LABELS = new Set([
  "missing_approval",
  "insufficient_approvals",
  "self_approval",
  "duplicate_approver",
  "unauthorized_approver",
  "late_approval",
  "retroactive_exception",
]);

function ratePer1000(count: number, governed: number): number {
  return governed === 0 ? 0 : (count / governed) * 1000;
}

/**
 * Measure recurrence and remediation between a pre-intervention
 * dataset and its outcome dataset (spec §5.4). Both datasets' counts
 * are shown alongside every rate; the language of the result is the
 * language of observation, not causation.
 */
export async function measureRemediation(
  store: Store,
  input: { tenantId: string; preDatasetId: string; outcomeDatasetId: string; nowIso: string },
): Promise<FinancialMeasurement> {
  const pre = await getFinancialDataset(store, input.tenantId, input.preDatasetId);
  if (!pre) throw new FinancialMeasurementError("FINANCIAL_DATASET_NOT_FOUND", `No dataset "${input.preDatasetId}" exists in this institution.`);
  const outcome = await getFinancialDataset(store, input.tenantId, input.outcomeDatasetId);
  if (!outcome) throw new FinancialMeasurementError("FINANCIAL_DATASET_NOT_FOUND", `No dataset "${input.outcomeDatasetId}" exists in this institution.`);

  const [preSummary, outcomeSummary] = await Promise.all([
    summarizeDatasetFindings(store, input.tenantId, pre),
    summarizeDatasetFindings(store, input.tenantId, outcome),
  ]);

  const labelledFor = async (datasetId: string): Promise<{ violations: number; governed: number }> => {
    const truth = await getFinancialGroundTruth(store, input.tenantId, datasetId);
    const governedRows = await store.all<{ id: string; governed: number }>(
      "SELECT id, governed FROM financial_transactions WHERE tenant_id = ? AND dataset_id = ?",
      input.tenantId,
      datasetId,
    );
    let violations = 0;
    let governed = 0;
    for (const row of governedRows) {
      if (Number(row.governed) !== 1) continue;
      governed += 1;
      const labels = truth.get(row.id) ?? [];
      if (labels.some((label) => VIOLATION_LABELS.has(label))) violations += 1;
    }
    return { violations, governed };
  };
  const [preLabelled, outcomeLabelled] = await Promise.all([labelledFor(pre.id), labelledFor(outcome.id)]);

  const rules = [...new Set([...Object.keys(preSummary.executionsByRule), ...Object.keys(outcomeSummary.executionsByRule)])].sort();
  const byRule: RuleMeasurement[] = rules.map((rule) => {
    const preFindings = preSummary.executionsByRule[rule] ?? 0;
    const outcomeFindings = outcomeSummary.executionsByRule[rule] ?? 0;
    return {
      rule,
      preFindings,
      preGoverned: preSummary.governedTransactions,
      preRatePer1000: ratePer1000(preFindings, preSummary.governedTransactions),
      outcomeFindings,
      outcomeGoverned: outcomeSummary.governedTransactions,
      outcomeRatePer1000: ratePer1000(outcomeFindings, outcomeSummary.governedTransactions),
      rateChangePer1000: ratePer1000(outcomeFindings, outcomeSummary.governedTransactions) - ratePer1000(preFindings, preSummary.governedTransactions),
    };
  });

  return {
    preDatasetId: pre.id,
    outcomeDatasetId: outcome.id,
    labelled: {
      preViolations: preLabelled.violations,
      preGoverned: preLabelled.governed,
      preRatePer1000: ratePer1000(preLabelled.violations, preLabelled.governed),
      outcomeViolations: outcomeLabelled.violations,
      outcomeGoverned: outcomeLabelled.governed,
      outcomeRatePer1000: ratePer1000(outcomeLabelled.violations, outcomeLabelled.governed),
      rateChangePer1000: ratePer1000(outcomeLabelled.violations, outcomeLabelled.governed) - ratePer1000(preLabelled.violations, preLabelled.governed),
    },
    byRule,
    recurrence: { preGroups: preSummary.recurringFailureFindings, outcomeGroups: outcomeSummary.recurringFailureFindings },
    completeness: { preRate: preSummary.evidenceCompletenessRate, outcomeRate: outcomeSummary.evidenceCompletenessRate },
    measuredAt: input.nowIso,
  };
}
