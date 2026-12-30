// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// baseline-comparison.mjs — the Milestone 18 baseline comparison
// behind docs/validation/BASELINE_COMPARISON.md: AOCA and AODA each
// run against a simpler computational baseline over fixed synthetic
// corpora, and the divergences are counted, not narrated.
//
//   AOCA — the corpus is the financial evaluation dataset (seed 1,
//   evaluation split, 10,000 synthetic records) with generator-held
//   ground truth. The baseline is the simplest count rule: flag a
//   governed transaction iff the number of recorded approvals is
//   below the required number (2). It reads the approvals array's
//   length and nothing else — no timing, identity, authority,
//   exception, or evidence field. AOCA's side is the production
//   detector's recorded run over the same import, scored both by
//   the project's own evaluation harness (transaction, rule) pairs
//   and at transaction level by the derivation stated in the
//   artefact.
//
//   AODA — the corpus is the ten fixed evaluation cases in this
//   file. The baseline is a plain weighted-sum ranking over every
//   candidate's recorded criterion values (the same weights and
//   values AODA receives), with no constraint filter, no evidence
//   exclusion, no Pareto comparison, and no sensitivity analysis;
//   ties break by candidate key. AODA's side is computeAodaResult
//   over the identical inputs.
//
// Run after a build:  npm run build && node scripts/baseline-comparison.mjs [--seed 1] [--out evidence/baseline-comparison]
//
// Every figure in the output reproduces from this command. The
// corpora are synthetic and fixed; nothing here is a measurement of
// a real institution, and no figure here is a scientific validation
// of the underlying models (see docs/validation/SCIENTIFIC_VALIDITY.md).

import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const seedArg = args.indexOf("--seed");
const seed = seedArg >= 0 ? Number(args[seedArg + 1]) : 1;
const outArg = args.indexOf("--out");
const outDir = outArg >= 0 ? join(root, args[outArg + 1]) : join(root, "evidence", "baseline-comparison");

const { Database, migrate } = await import(join(root, "dist", "src", "server", "db", "database.js"));
const { SqliteStore } = await import(join(root, "dist", "src", "server", "db", "store.js"));
const { generateFinancialDataset } = await import(join(root, "dist", "src", "server", "domain", "financial-dataset.js"));
const { importFinancialDataset } = await import(join(root, "dist", "src", "server", "domain", "financial-import.js"));
const { runAocaDetection } = await import(join(root, "dist", "src", "server", "domain", "aoca.js"));
const { evaluateFinancialDataset } = await import(join(root, "dist", "src", "server", "domain", "financial-evaluation.js"));
const { listNodes } = await import(join(root, "dist", "src", "server", "domain", "integrity-graph.js"));
const { computeAodaResult, AODA_POSITIVE_CRITERIA } = await import(join(root, "dist", "src", "server", "domain", "aoda.js"));

const ratio = (n, d) => (d === 0 ? 1 : n / d);
const round6 = (x) => Math.round(x * 1e6) / 1e6;

// ---------------------------------------------------------------------------
// AOCA vs the count-rule baseline
// ---------------------------------------------------------------------------

const VIOLATION_LABELS = [
  "missing_approval",
  "insufficient_approvals",
  "late_approval",
  "duplicate_approver",
  "self_approval",
  "unauthorized_approver",
  "retroactive_exception",
  "incomplete_evidence",
];
const VIOLATION_RULES = ["approval_requirement", "approval_sequence", "role_conflict", "approver_authority", "evidence_completeness"];

const nowIso = "2026-07-02T00:00:00.000Z";
const db = new Database(":memory:");
migrate(db, join(root, "migrations"), nowIso);
const store = new SqliteStore(db);
const tenantId = "benchmark";

const dataset = generateFinancialDataset({ split: "evaluation", seed });
const imported = await importFinancialDataset(store, { tenantId, createdBy: "benchmark", nowIso, dataset, matterId: null });
const run = await runAocaDetection(store, { tenantId, createdBy: "benchmark", nowIso });
const evaluation = await evaluateFinancialDataset(store, { tenantId, datasetId: imported.dataset.id, nowIso });

// Ground truth and the governed population, from the generator's own
// records (the same labels the evaluation harness joins from the
// isolated ground-truth store).
const labelsByTxn = new Map(dataset.labels.map((entry) => [entry.transactionId, entry.labels]));
const governedTxns = dataset.transactions.filter((txn) => txn.governed);
const truthPositive = (txnId) => (labelsByTxn.get(txnId) ?? []).some((label) => VIOLATION_LABELS.includes(label));

// AOCA's per-transaction predicted rules, derived from the recorded
// findings exactly as financial-evaluation.ts derives its predicted
// pairs (contradiction and decision nodes carrying detection "aoca";
// the aggregate recurring_failure rule is not a per-transaction
// prediction and is reported from the harness output instead).
const predictedByTxn = new Map();
const addPrediction = (txnId, rule) => {
  const set = predictedByTxn.get(txnId) ?? new Set();
  set.add(rule);
  predictedByTxn.set(txnId, set);
};
const governedIds = new Set(governedTxns.map((txn) => txn.id));
for (const node of await listNodes(store, tenantId, { kind: "contradiction" })) {
  if (node.attributes["detection"] !== "aoca") continue;
  const rule = node.attributes["rule"];
  if (typeof rule !== "string" || rule === "recurring_failure") continue;
  const executionNodeKey = node.attributes["executionNodeKey"];
  const transactionId = node.attributes["transactionId"];
  const txnId = governedIds.has(executionNodeKey) ? executionNodeKey : transactionId;
  if (typeof txnId === "string" && governedIds.has(txnId)) addPrediction(txnId, rule);
}
for (const node of await listNodes(store, tenantId, { kind: "decision" })) {
  if (node.attributes["detection"] !== "aoca" || node.attributes["rule"] !== "exception_classification") continue;
  const executionNodeKey = node.attributes["executionNodeKey"];
  if (typeof executionNodeKey === "string" && governedIds.has(executionNodeKey)) addPrediction(executionNodeKey, "exception_classification");
}
// A transaction counts as flagged by AOCA when it carries a finding
// under a violation rule, or an exception classification on a
// transaction the generator did not label an approved exception (a
// classification on an approved-exception transaction is the correct
// disposition of a legitimate exception, not a violation finding).
const aocaFlagged = (txnId) => {
  const predicted = predictedByTxn.get(txnId) ?? new Set();
  for (const rule of predicted) if (VIOLATION_RULES.includes(rule)) return true;
  if (predicted.has("exception_classification") && !(labelsByTxn.get(txnId) ?? []).includes("approved_exception")) return true;
  return false;
};

// The baseline: one clause over one field.
const REQUIRED_APPROVALS = 2;
const baselineFlagged = (txn) => txn.approvals.length < REQUIRED_APPROVALS;

function binaryMetrics(flaggedFn) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const txn of governedTxns) {
    const flagged = flaggedFn(txn);
    const positive = truthPositive(txn.id);
    if (flagged && positive) tp += 1;
    else if (flagged) fp += 1;
    else if (positive) fn += 1;
    else tn += 1;
  }
  return {
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
    trueNegatives: tn,
    precision: round6(ratio(tp, tp + fp)),
    recall: round6(ratio(tp, tp + fn)),
    falsePositiveRate: round6(ratio(fp, fp + tn)),
  };
}

function perClassRecall(flaggedFn) {
  const out = {};
  for (const label of VIOLATION_LABELS) {
    const members = governedTxns.filter((txn) => (labelsByTxn.get(txn.id) ?? []).includes(label));
    const caught = members.filter((txn) => flaggedFn(txn)).length;
    out[label] = { transactions: members.length, flagged: caught, recall: round6(ratio(caught, members.length)) };
  }
  return out;
}

const aocaComparison = {
  corpus: {
    dataset: "aletheia.financial-dataset/v1",
    split: "evaluation",
    seed,
    records: dataset.transactions.length,
    governedTransactions: governedTxns.length,
    groundTruthViolationTransactions: governedTxns.filter((txn) => truthPositive(txn.id)).length,
    datasetHash: dataset.manifest.datasetHash,
  },
  baseline: {
    rule: `flag a governed transaction iff its recorded approvals count is below the required number (${REQUIRED_APPROVALS}); the rule reads the approvals array's length and no other field`,
    transactionLevel: binaryMetrics((txn) => baselineFlagged(txn)),
    perClassRecall: perClassRecall((txn) => baselineFlagged(txn)),
  },
  aoca: {
    transactionLevel: binaryMetrics((txn) => aocaFlagged(txn.id)),
    perClassRecall: perClassRecall((txn) => aocaFlagged(txn.id)),
    pairLevel: {
      source: "evaluateFinancialDataset over the same import (the project's own evaluation harness)",
      precision: evaluation.overall.precision,
      recall: evaluation.overall.recall,
      falsePositiveRate: evaluation.overall.falsePositiveRate,
      truePositives: evaluation.overall.truePositives,
      falsePositives: evaluation.overall.falsePositives,
      falseNegatives: evaluation.overall.falseNegatives,
      cleanTransactions: evaluation.overall.cleanTransactions,
      cleanTransactionsWithFindings: evaluation.overall.cleanTransactionsWithFindings,
      perClass: evaluation.perClass,
    },
    detections: run.detections.length,
    classifications: run.classifications.length,
    recurrence: evaluation.recurrence,
  },
};

// ---------------------------------------------------------------------------
// AODA vs the plain weighted-sum baseline
// ---------------------------------------------------------------------------

const V = (benefit, effectiveness, fairness, reversibility, learning, cost, risk, uncertainty) =>
  ({ benefit, effectiveness, fairness, reversibility, learning, cost, risk, uncertainty });
const W1 = { benefit: 1, effectiveness: 1, fairness: 1, reversibility: 1, learning: 1, cost: 1, risk: 1, uncertainty: 1 };
const cand = (candidateKey, values, extra = {}) => ({
  candidateKey,
  subjectKind: "intervention",
  title: candidateKey,
  summary: null,
  permitted: true,
  constraint: null,
  values,
  evidenceRefs: ["proof:fixture"],
  ...extra,
});

const RETRAIN = () => cand("intervention:retrain", V(80, 70, 90, 90, 80, 30, 20, 30));
const REVERSE = () => cand("intervention:reverse", V(60, 80, 40, 20, 50, 70, 60, 50));
const PROHIBITED = () =>
  cand("intervention:remove-approval-control", V(100, 100, 100, 100, 100, 0, 0, 0), {
    permitted: false,
    constraint: "Control-removal prohibition: the dual-approval control may not be removed by internal decision.",
  });
const UNEVIDENCED = () => cand("intervention:vendor-promise", V(100, 95, 90, 90, 90, 10, 10, 10), { evidenceRefs: [] });

const AODA_CASES = [
  { id: "clean-ranking", weights: W1, candidates: [RETRAIN(), REVERSE(), cand("intervention:status-quo-plus", V(50, 50, 50, 50, 50, 50, 50, 50))] },
  { id: "barred-highest", weights: W1, candidates: [PROHIBITED(), cand("intervention:training-trial", V(70, 60, 80, 90, 70, 40, 30, 40)), cand("intervention:control-change", V(75, 75, 70, 60, 65, 50, 35, 35))] },
  { id: "unevidenced-highest", weights: W1, candidates: [UNEVIDENCED(), RETRAIN()] },
  { id: "dominated", weights: W1, candidates: [cand("intervention:strong", V(90, 90, 90, 90, 90, 10, 10, 10)), cand("intervention:weak", V(50, 50, 50, 50, 50, 50, 50, 50))] },
  { id: "tie", weights: W1, candidates: [cand("intervention:alpha-plan", V(60, 60, 60, 60, 60, 40, 40, 40)), cand("intervention:beta-plan", V(60, 60, 60, 60, 60, 40, 40, 40))] },
  {
    id: "sensitivity-flip",
    weights: { benefit: 1, effectiveness: 0, fairness: 0, reversibility: 0, learning: 0, cost: 1, risk: 0, uncertainty: 0 },
    candidates: [cand("intervention:cheap", V(40, 50, 50, 50, 50, 0, 50, 50)), cand("intervention:costly", V(100, 50, 50, 50, 50, 50, 50, 50))],
  },
  {
    id: "all-barred",
    weights: W1,
    candidates: [
      PROHIBITED(),
      cand("intervention:retroactive-waiver", V(90, 90, 90, 90, 90, 10, 10, 10), {
        permitted: false,
        constraint: "Retroactive approval is not a lawful substitute for approval before execution.",
      }),
    ],
  },
  {
    id: "all-unevidenced",
    weights: W1,
    candidates: [UNEVIDENCED(), cand("intervention:unrecorded-practice", V(70, 70, 70, 70, 70, 30, 30, 30), { evidenceRefs: [] })],
  },
  { id: "mixed", weights: W1, candidates: [PROHIBITED(), UNEVIDENCED(), RETRAIN(), REVERSE()] },
  { id: "single-scored", weights: W1, candidates: [cand("intervention:alpha-plan", V(60, 60, 60, 60, 60, 40, 40, 40))] },
];

function baselineRank(weights, candidates) {
  const scored = candidates
    .filter((c) => c.values)
    .map((c) => {
      let utility = 0;
      for (const criterion of Object.keys(weights)) {
        utility += (AODA_POSITIVE_CRITERIA.includes(criterion) ? 1 : -1) * weights[criterion] * c.values[criterion];
      }
      return { candidateKey: c.candidateKey, utility };
    })
    .sort((a, b) => b.utility - a.utility || a.candidateKey.localeCompare(b.candidateKey));
  return scored;
}

// Seeded PRNG (mulberry32) so the permutation runs reproduce exactly.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const PERMUTATIONS = 25;

const aodaCaseResults = [];
for (const testCase of AODA_CASES) {
  const result = computeAodaResult(testCase.weights, testCase.candidates);
  const baseline = baselineRank(testCase.weights, testCase.candidates);
  const baselineTop = baseline[0]?.candidateKey ?? null;
  const byKey = new Map(result.candidates.map((entry) => [entry.candidateKey, entry]));
  const baselineTopEntry = baselineTop ? byKey.get(baselineTop) : undefined;
  let category;
  if (result.recommendedCandidateKey !== null && result.recommendedCandidateKey === baselineTop) category = "agree";
  else if (result.recommendedCandidateKey === null) category = "baseline-recommends-aoda-none";
  else if (baselineTopEntry?.status === "excluded_constraint") category = "baseline-top-excluded-constraint";
  else if (baselineTopEntry?.status === "excluded_evidence") category = "baseline-top-excluded-evidence";
  else category = "diverge-other";

  const rand = mulberry32(0xA0DA + testCase.id.length * 131 + testCase.id.charCodeAt(0));
  let aodaInvariant = 0;
  let baselineInvariant = 0;
  for (let i = 0; i < PERMUTATIONS; i += 1) {
    const shuffled = [...testCase.candidates];
    for (let j = shuffled.length - 1; j > 0; j -= 1) {
      const k = Math.floor(rand() * (j + 1));
      [shuffled[j], shuffled[k]] = [shuffled[k], shuffled[j]];
    }
    if (computeAodaResult(testCase.weights, shuffled).recommendedCandidateKey === result.recommendedCandidateKey) aodaInvariant += 1;
    if ((baselineRank(testCase.weights, shuffled)[0]?.candidateKey ?? null) === baselineTop) baselineInvariant += 1;
  }

  aodaCaseResults.push({
    id: testCase.id,
    aodaOutcome: result.outcome,
    aodaRecommendation: result.recommendedCandidateKey,
    baselineTop,
    baselineTopUtility: baseline[0]?.utility ?? null,
    category,
    baselineTopParetoOptimal: baselineTopEntry ? baselineTopEntry.paretoOptimal : null,
    aodaSensitivityStable: result.sensitivityStable,
    permutations: { runs: PERMUTATIONS, aodaRecommendationInvariant: aodaInvariant, baselineTopInvariant: baselineInvariant },
  });
}

const countCategory = (name) => aodaCaseResults.filter((r) => r.category === name).length;
const aodaComparison = {
  corpus: {
    cases: AODA_CASES.length,
    source: "the ten fixed cases in scripts/baseline-comparison.mjs (synthetic fixtures; criterion values are human-supplied recorded inputs, as AODA requires)",
    permutationsPerCase: PERMUTATIONS,
  },
  baseline: {
    rule: "rank every candidate by the plain weighted sum of its recorded criterion values under the case's weights (goods added, burdens subtracted); no constraint filter, no evidence exclusion, no Pareto comparison, no sensitivity analysis; ties break by candidate key",
  },
  summary: {
    agree: countCategory("agree"),
    baselineTopExcludedConstraint: countCategory("baseline-top-excluded-constraint"),
    baselineTopExcludedEvidence: countCategory("baseline-top-excluded-evidence"),
    baselineRecommendsAodaNone: countCategory("baseline-recommends-aoda-none"),
    divergeOther: countCategory("diverge-other"),
    baselineTopNotParetoOptimal: aodaCaseResults.filter((r) => r.baselineTopParetoOptimal === false).length,
    aodaPermutationInvariantCases: aodaCaseResults.filter((r) => r.permutations.aodaRecommendationInvariant === PERMUTATIONS).length,
    baselinePermutationInvariantCases: aodaCaseResults.filter((r) => r.permutations.baselineTopInvariant === PERMUTATIONS).length,
  },
  cases: aodaCaseResults,
};

const results = {
  artefact: "aletheia.baseline-comparison/v1",
  item: "R-08 (Milestone 18 remainder): AODA and AOCA against simpler computational baselines",
  aoca: aocaComparison,
  aoda: aodaComparison,
  hardware: {
    cpu: cpus()[0]?.model ?? "unknown",
    cpuCount: cpus().length,
    totalMemoryGiB: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
    platform: `${platform()} ${release()}`,
    node: process.version,
  },
  recordedAt: new Date().toISOString(),
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results, null, 2));
await store.close();
