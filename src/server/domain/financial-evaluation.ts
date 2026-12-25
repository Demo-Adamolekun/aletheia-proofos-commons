// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The evaluation harness for the Section 10 workflow (spec §7.3):
// the only component that joins ground-truth labels to findings. It
// runs as an evaluation action behind the financial.evaluate
// permission, never as an analyst action, and it reads the labels
// from the isolated ground-truth store at the moment of the join —
// the detector never sees them (spec §3.4).
//
// Metrics are exact counts over labels. A (transaction, rule) pair
// is the unit: each violation-class label expects a named set of
// finding rules, each finding is a predicted pair, and precision /
// recall are computed over the pairs. Recurrence findings are
// aggregate records, not per-transaction predictions; they are
// reported separately, including whether the generator's designated
// recurring groups were found. Evidence completeness is accounted
// separately from the approval-family classes, as the spec's class
// table prescribes.

import type { Store } from "../db/store.js";
import { listNodes } from "./integrity-graph.js";
import { getFinancialDataset, getFinancialGroundTruth } from "./financial-import.js";

export class FinancialEvaluationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "FinancialEvaluationError";
    this.code = code;
  }
}

/** The finding rules each ground-truth label class expects. This map
 * is the contract the acceptance floors are measured against; it is
 * fixed by the spec's class table (§3.3) and the detector design
 * (§5.2: an authority shortfall is reported as its own class, not
 * folded into the approval requirement). */
export const LABEL_EXPECTED_RULES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  compliant: [],
  compliant_below_threshold: [],
  approved_exception: ["exception_classification"],
  missing_approval: ["approval_requirement"],
  insufficient_approvals: ["approval_requirement"],
  self_approval: ["role_conflict"],
  // A duplicate approver is recorded once in the graph, so the
  // approval requirement is also unmet on the recorded approvals;
  // the independence failure itself is the role_conflict finding.
  duplicate_approver: ["role_conflict", "approval_requirement"],
  unauthorized_approver: ["approver_authority"],
  late_approval: ["approval_sequence"],
  retroactive_exception: ["exception_classification", "approval_requirement"],
  incomplete_evidence: ["evidence_completeness"],
  recurring_failure: [],
  structuring_pattern: [],
});

export interface ClassMetrics {
  label: string;
  expectedPairs: number;
  predictedPairs: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
}

export interface FinancialEvaluation {
  datasetId: string;
  split: string;
  seed: number;
  generatorVersion: string;
  transactions: number;
  governedTransactions: number;
  overall: {
    expectedPairs: number;
    predictedPairs: number;
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    precision: number;
    recall: number;
    /** Transactions with no expected finding that received one, over all such transactions. */
    falsePositiveRate: number;
    cleanTransactions: number;
    cleanTransactionsWithFindings: number;
  };
  perClass: ClassMetrics[];
  completeness: {
    expectedIncomplete: number;
    predictedIncomplete: number;
    truePositives: number;
    precision: number;
    recall: number;
  };
  recurrence: {
    findings: number;
    designatedGroups: number;
    designatedGroupsFound: number;
  };
  evaluatedAt: string;
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 1 : numerator / denominator;
}

export async function evaluateFinancialDataset(
  store: Store,
  input: { tenantId: string; datasetId: string; nowIso: string },
): Promise<FinancialEvaluation> {
  const dataset = await getFinancialDataset(store, input.tenantId, input.datasetId);
  if (!dataset) throw new FinancialEvaluationError("FINANCIAL_DATASET_NOT_FOUND", `No dataset "${input.datasetId}" exists in this institution.`);
  if (dataset.manifest.labelsSource !== "generator") {
    throw new FinancialEvaluationError("FINANCIAL_NO_GROUND_TRUTH", "This dataset carries no ground truth (labelsSource is not \"generator\"); there is nothing honest to evaluate against.");
  }
  const truth = await getFinancialGroundTruth(store, input.tenantId, input.datasetId);
  const txnRows = await store.all<{ id: string; governed: number }>(
    "SELECT id, governed FROM financial_transactions WHERE tenant_id = ? AND dataset_id = ?",
    input.tenantId,
    input.datasetId,
  );
  const governedById = new Map(txnRows.map((row) => [row.id, Number(row.governed) === 1]));

  // Predicted pairs from the recorded findings and classifications.
  const predictedByTxn = new Map<string, Set<string>>();
  const addPrediction = (txnId: string, rule: string): void => {
    const set = predictedByTxn.get(txnId) ?? new Set<string>();
    set.add(rule);
    predictedByTxn.set(txnId, set);
  };
  const recurrenceMemberGroups: { initiatorNodeKey: unknown; memberRule: unknown; memberExecutionKeys: unknown }[] = [];
  const contradictions = await listNodes(store, input.tenantId, { kind: "contradiction" });
  for (const node of contradictions) {
    if (node.attributes["detection"] !== "aoca") continue;
    const rule = node.attributes["rule"];
    if (rule === "recurring_failure") {
      recurrenceMemberGroups.push({
        initiatorNodeKey: node.attributes["groupKind"] === "initiator" ? node.attributes["groupKey"] : null,
        memberRule: node.attributes["memberRule"],
        memberExecutionKeys: node.attributes["memberExecutionKeys"],
      });
      continue;
    }
    const executionNodeKey = node.attributes["executionNodeKey"];
    const transactionId = node.attributes["transactionId"];
    if (typeof rule !== "string" || typeof executionNodeKey !== "string") continue;
    if (!governedById.has(executionNodeKey) && typeof transactionId !== "string") continue;
    const txnId = governedById.has(executionNodeKey) ? executionNodeKey : (transactionId as string);
    if (governedById.has(txnId)) addPrediction(txnId, rule);
  }
  const decisions = await listNodes(store, input.tenantId, { kind: "decision" });
  for (const node of decisions) {
    if (node.attributes["detection"] !== "aoca" || node.attributes["rule"] !== "exception_classification") continue;
    const executionNodeKey = node.attributes["executionNodeKey"];
    if (typeof executionNodeKey === "string" && governedById.has(executionNodeKey)) addPrediction(executionNodeKey, "exception_classification");
  }

  // Expected pairs from the labels.
  const expectedByTxn = new Map<string, Set<string>>();
  const labelsByTxn = new Map<string, string[]>();
  for (const [txnId, labels] of truth) {
    labelsByTxn.set(txnId, labels);
    const expected = new Set<string>();
    for (const label of labels) for (const rule of LABEL_EXPECTED_RULES[label] ?? []) expected.add(rule);
    expectedByTxn.set(txnId, expected);
  }

  const perClassMap = new Map<string, ClassMetrics>();
  const classOf = (label: string): ClassMetrics => {
    let metrics = perClassMap.get(label);
    if (!metrics) {
      metrics = { label, expectedPairs: 0, predictedPairs: 0, truePositives: 0, falsePositives: 0, falseNegatives: 0, precision: 1, recall: 1 };
      perClassMap.set(label, metrics);
    }
    return metrics;
  };

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let cleanTransactions = 0;
  let cleanTransactionsWithFindings = 0;
  for (const txnId of governedById.keys()) {
    const expected = expectedByTxn.get(txnId) ?? new Set<string>();
    const predicted = predictedByTxn.get(txnId) ?? new Set<string>();
    const labels = labelsByTxn.get(txnId) ?? [];
    for (const rule of predicted) {
      if (expected.has(rule)) tp += 1;
      else fp += 1;
    }
    for (const rule of expected) {
      if (!predicted.has(rule)) fn += 1;
    }
    if (expected.size === 0) {
      cleanTransactions += 1;
      if (predicted.size > 0) cleanTransactionsWithFindings += 1;
    }
    // Per-class accounting: a pair belongs to the class whose label
    // expected it; false positives are charged to every violation
    // class the transaction does NOT carry only through the overall
    // count — per-class FP counts predictions of that class's rules
    // on transactions not labelled with the class.
    for (const label of Object.keys(LABEL_EXPECTED_RULES)) {
      const metrics = classOf(label);
      const classRules = LABEL_EXPECTED_RULES[label]!;
      const carries = labels.includes(label);
      for (const rule of classRules) {
        if (carries) {
          metrics.expectedPairs += 1;
          if (predicted.has(rule)) metrics.truePositives += 1;
          else metrics.falseNegatives += 1;
        } else if (predicted.has(rule) && !(labels.some((l) => (LABEL_EXPECTED_RULES[l] ?? []).includes(rule)))) {
          metrics.falsePositives += 1;
        }
        if (predicted.has(rule) && (carries || !(labels.some((l) => (LABEL_EXPECTED_RULES[l] ?? []).includes(rule))))) metrics.predictedPairs += 1;
      }
    }
  }
  const perClass = [...perClassMap.values()]
    .filter((m) => m.expectedPairs > 0 || m.predictedPairs > 0)
    .sort((a, b) => (a.label < b.label ? -1 : 1));
  for (const metrics of perClass) {
    metrics.precision = ratio(metrics.truePositives, metrics.truePositives + metrics.falsePositives);
    metrics.recall = ratio(metrics.truePositives, metrics.truePositives + metrics.falseNegatives);
  }

  // Completeness accounting (its own class, per the spec).
  let expectedIncomplete = 0;
  let predictedIncomplete = 0;
  let completenessTp = 0;
  for (const txnId of governedById.keys()) {
    const expected = (labelsByTxn.get(txnId) ?? []).includes("incomplete_evidence");
    const predicted = (predictedByTxn.get(txnId) ?? new Set<string>()).has("evidence_completeness");
    if (expected) expectedIncomplete += 1;
    if (predicted) predictedIncomplete += 1;
    if (expected && predicted) completenessTp += 1;
  }

  // Recurrence: the designated groups are the (initiator, rule)
  // groups the generator reserved. A group counts as found when a
  // recurrence finding names that initiator with a member rule whose
  // expected class matches one of the initiator's labelled recurring
  // transactions.
  const designated = new Map<string, Set<string>>();
  for (const [txnId, labels] of labelsByTxn) {
    if (!labels.includes("recurring_failure")) continue;
    const row = await store.get<{ initiator_key: string }>(
      "SELECT initiator_key FROM financial_transactions WHERE tenant_id = ? AND dataset_id = ? AND id = ?",
      input.tenantId,
      input.datasetId,
      txnId,
    );
    if (!row) continue;
    const rules = designated.get(row.initiator_key) ?? new Set<string>();
    for (const label of labels) for (const rule of LABEL_EXPECTED_RULES[label] ?? []) rules.add(rule);
    designated.set(row.initiator_key, rules);
  }
  let designatedGroupsFound = 0;
  for (const [initiator, rules] of designated) {
    const found = recurrenceMemberGroups.some(
      (group) => group.initiatorNodeKey === initiator && typeof group.memberRule === "string" && rules.has(group.memberRule),
    );
    if (found) designatedGroupsFound += 1;
  }

  const governedTransactions = [...governedById.values()].filter(Boolean).length;
  return {
    datasetId: dataset.id,
    split: dataset.split,
    seed: dataset.seed,
    generatorVersion: dataset.generatorVersion,
    transactions: txnRows.length,
    governedTransactions,
    overall: {
      expectedPairs: tp + fn,
      predictedPairs: tp + fp,
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      precision: ratio(tp, tp + fp),
      recall: ratio(tp, tp + fn),
      falsePositiveRate: ratio(cleanTransactionsWithFindings, cleanTransactions),
      cleanTransactions,
      cleanTransactionsWithFindings,
    },
    perClass,
    completeness: {
      expectedIncomplete,
      predictedIncomplete,
      truePositives: completenessTp,
      precision: ratio(completenessTp, predictedIncomplete),
      recall: ratio(completenessTp, expectedIncomplete),
    },
    recurrence: {
      findings: recurrenceMemberGroups.length,
      designatedGroups: designated.size,
      designatedGroupsFound,
    },
    evaluatedAt: input.nowIso,
  };
}
