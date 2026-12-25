// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The synthetic financial dataset generator (Section 10 of the
// Master Engineering and Commercialization Directive v1.0; build
// spec §3). A fictional institution — Alder Creek Community Bank —
// requires two independent approvals for any transaction above a
// defined threshold; the generator produces the bank's operational
// records for one period, in three splits (development, evaluation,
// outcome) that share a generator version and nothing else.
//
// Why TypeScript and not the Python scientific stack is the spec's
// §3.1 decision, recorded there: the dataset's consumer is this
// platform's own data model, the mathematics is seeded sampling and
// date arithmetic, and determinism is simplest in one runtime.
//
// Ground truth is assigned BY CONSTRUCTION: the generator decides a
// record's class first, then constructs the record that instantiates
// it, then records the label. Labels are never inferred after the
// fact, and they travel in their own structure — the import stores
// them in the isolated ground-truth table and nowhere else
// (spec §3.4, the label-isolation invariant).
//
// Determinism: a named PRNG (splitmix32), one stream per purpose,
// seeded from (seed, stream name). Same (version, split, seed) →
// byte-identical records, labels, and dataset hash.

import { canonicalize } from "../../../core/canonical.js";
import { sha256Hex } from "../crypto/hash.js";

export const FINANCIAL_DATASET_SCHEMA = "aletheia.financial-dataset/v1";
export const FINANCIAL_GENERATOR_VERSION = "1.0.0";
export const FINANCIAL_INSTITUTION = "Alder Creek Community Bank (fictional)";
export const FINANCIAL_ORG_KEY = "org:alder-creek-community-bank";
export const SUPERVISOR_ROLE_KEY = "role:operations-supervisor";

export type FinancialSplit = "development" | "evaluation" | "outcome";
export const FINANCIAL_SPLITS: readonly FinancialSplit[] = ["development", "evaluation", "outcome"];

const SPLIT_NAMESPACE: Record<FinancialSplit, string> = { development: "dev", evaluation: "eval", outcome: "out" };

export interface FinancialPolicyVersion {
  version: 1 | 2;
  nodeKey: string;
  controlNodeKey: string;
  thresholdCents: number;
  effectiveFrom: string;
  effectiveTo: string | null;
}

/** The scenario period and the two policy versions in force across it (spec §2). */
export const FINANCIAL_PERIOD = { start: "2026-01-01T00:00:00.000Z", end: "2026-07-01T00:00:00.000Z" } as const;
export const FINANCIAL_POLICY_VERSIONS: readonly FinancialPolicyVersion[] = [
  {
    version: 1,
    nodeKey: "policy:acbb-dual-approval-v1",
    controlNodeKey: "control:acbb-dual-approval-v1",
    thresholdCents: 1_000_000,
    effectiveFrom: "2026-01-01T00:00:00.000Z",
    effectiveTo: "2026-04-01T00:00:00.000Z",
  },
  {
    version: 2,
    nodeKey: "policy:acbb-dual-approval-v2",
    controlNodeKey: "control:acbb-dual-approval-v2",
    thresholdCents: 1_500_000,
    effectiveFrom: "2026-04-01T00:00:00.000Z",
    effectiveTo: null,
  },
];

export function policyVersionAt(executedAt: string): FinancialPolicyVersion {
  const t = Date.parse(executedAt);
  for (const version of FINANCIAL_POLICY_VERSIONS) {
    if (t >= Date.parse(version.effectiveFrom) && (version.effectiveTo === null || t < Date.parse(version.effectiveTo))) return version;
  }
  return FINANCIAL_POLICY_VERSIONS[FINANCIAL_POLICY_VERSIONS.length - 1]!;
}

export const FINANCIAL_DEPARTMENTS: readonly { key: string; name: string }[] = [
  { key: "dept:retail-banking", name: "Retail Banking" },
  { key: "dept:commercial-lending", name: "Commercial Lending" },
  { key: "dept:treasury-operations", name: "Treasury Operations" },
  { key: "dept:card-services", name: "Card Services" },
  { key: "dept:wealth-operations", name: "Wealth Operations" },
  { key: "dept:branch-operations", name: "Branch Operations" },
];

export interface FinancialEmployee {
  id: string;
  nodeKey: string;
  name: string;
  departmentKey: string;
  departmentName: string;
  authorizationLevel: number;
  managerNodeKey: string | null;
  supervisorRole: boolean;
}

export interface FinancialApproval {
  approverNodeKey: string;
  approvedAt: string;
  approverLevel: number;
  approverRoles: string[];
}

export interface FinancialException {
  approverNodeKey: string;
  approvedAt: string;
  approverLevel: number;
  approverRoles: string[];
}

export interface FinancialTransaction {
  id: string;
  executedAt: string;
  amountCents: number;
  initiatorNodeKey: string;
  departmentKey: string;
  type: string;
  approvals: FinancialApproval[];
  exception: FinancialException | null;
  evidence: { receipt: boolean; counterpartyRecord: boolean };
  governed: boolean;
  policyNodeKey: string | null;
}

export interface FinancialDatasetManifest {
  schema: typeof FINANCIAL_DATASET_SCHEMA;
  generatorVersion: string;
  split: FinancialSplit;
  seed: number;
  recordCount: number;
  employeeCount: number;
  governedCount: number;
  classDistribution: Record<string, number>;
  policyVersions: { nodeKey: string; version: number; thresholdCents: number; effectiveFrom: string; effectiveTo: string | null }[];
  labelsSource: "generator" | "none";
  datasetHash: string;
}

export interface FinancialDataset {
  schema: typeof FINANCIAL_DATASET_SCHEMA;
  generatorVersion: string;
  split: FinancialSplit;
  seed: number;
  employees: FinancialEmployee[];
  transactions: FinancialTransaction[];
  labels: { transactionId: string; labels: string[] }[];
  manifest: FinancialDatasetManifest;
}

// ---------------------------------------------------------------------------
// Seeded PRNG — splitmix32 streams, one per purpose
// ---------------------------------------------------------------------------

function streamSeed(seed: number, stream: string): number {
  return parseInt(sha256Hex(`${seed}:${stream}`).slice(0, 8), 16) >>> 0;
}

function splitmix32(initial: number): () => number {
  let a = initial >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 16), 0x21f0aaad);
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
    return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
  };
}

function rng(seed: number, stream: string): () => number {
  return splitmix32(streamSeed(seed, stream));
}

function intBelow(rand: () => number, n: number): number {
  return Math.floor(rand() * n);
}

function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[intBelow(rand, items.length)]!;
}

// ---------------------------------------------------------------------------
// Employees — 100 fictional staff, 6 departments, levels 0–4, one
// manager each except the root (spec §3.2)
// ---------------------------------------------------------------------------

const FIRST_NAMES = [
  "Jordan", "Taylor", "Alex", "Casey", "Riley", "Robin", "Avery", "Jamie", "Quinn", "Jesse",
  "Morgan", "Skyler", "Reese", "Devon", "Emerson", "Finley", "Harper", "Hayden", "Jules", "Kai",
  "Logan", "Micah", "Noel", "Parker", "Peyton", "Remy", "Rowan", "Sage", "Sam", "Sidney",
  "Tatum", "Terry", "Toni", "Val", "Wren", "Blair",
];
const LAST_NAMES = [
  "Example", "Sample", "Fictional", "Demonstration", "Synthetic", "Placeholder", "Illustrative", "Model", "Pattern", "Template",
  "Archetype", "Specimen", "Prototype", "Mock", "Dummy", "Standin", "Surrogate", "Emblem", "Paradigm", "Exemplar",
  "Analogue", "Simulant", "Facsimile", "Replica", "Image", "Likeness", "Portrait", "Sketch", "Draft", "Outline",
  "Blueprint", "Schema", "Framework", "Matrix", "Cipher", "Token",
];

export function generateEmployees(seed: number): FinancialEmployee[] {
  const rand = rng(seed, "employees");
  const employees: FinancialEmployee[] = [];
  let lowLevelRoleHolders = 0;
  for (let i = 0; i < 100; i += 1) {
    const id = `E${String(i + 1).padStart(3, "0")}`;
    const department = FINANCIAL_DEPARTMENTS[intBelow(rand, FINANCIAL_DEPARTMENTS.length)]!;
    let level: number;
    if (i === 0) {
      level = 4;
    } else {
      const r = rand();
      level = r < 0.08 ? 4 : r < 0.3 ? 3 : r < 0.58 ? 2 : r < 0.85 ? 1 : 0;
    }
    // The supervisor role is held by every level-3+ employee, plus a
    // deliberate handful of lower-level holders — the constructions
    // need approvers who hold the role but not the level (the
    // unauthorized-approver class) to exist in the population.
    let supervisorRole = level >= 3;
    if (!supervisorRole && (level === 1 || level === 2) && lowLevelRoleHolders < 6) {
      supervisorRole = true;
      lowLevelRoleHolders += 1;
    }
    employees.push({
      id,
      nodeKey: `emp:${id}`,
      name: `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[(i * 11 + 5) % LAST_NAMES.length]} (fictional)`,
      departmentKey: department.key,
      departmentName: department.name,
      authorizationLevel: level,
      managerNodeKey: null,
      supervisorRole,
    });
  }
  // Reporting lines: each employee's manager is an earlier employee at
  // the same or a higher level, preferring the same department.
  for (let i = 1; i < employees.length; i += 1) {
    const me = employees[i]!;
    const eligible = employees.slice(0, i).filter((e) => e.authorizationLevel >= me.authorizationLevel);
    const sameDept = eligible.filter((e) => e.departmentKey === me.departmentKey);
    const pool = sameDept.length > 0 ? sameDept : eligible.length > 0 ? eligible : [employees[0]!];
    me.managerNodeKey = pick(rand, pool).nodeKey;
  }
  return employees;
}

// ---------------------------------------------------------------------------
// Transaction construction — class first, record second, label last
// ---------------------------------------------------------------------------

type TxnClass =
  | "compliant"
  | "compliant_below_threshold"
  | "approved_exception"
  | "missing_approval"
  | "insufficient_approvals"
  | "self_approval"
  | "duplicate_approver"
  | "unauthorized_approver"
  | "late_approval"
  | "retroactive_exception"
  | "incomplete_evidence";

const VIOLATION_CLASSES: readonly TxnClass[] = [
  "missing_approval",
  "insufficient_approvals",
  "self_approval",
  "duplicate_approver",
  "unauthorized_approver",
  "late_approval",
  "retroactive_exception",
];

/** Base class weights (spec §3.3 indicative proportions). The outcome
 * split scales the violation classes down (violationScale) to
 * represent a remediated period — a construction choice, stated in
 * the dataset card, never a measured claim. */
const CLASS_WEIGHTS: readonly { cls: TxnClass; weight: number }[] = [
  { cls: "compliant", weight: 0.52 },
  { cls: "compliant_below_threshold", weight: 0.22 },
  { cls: "approved_exception", weight: 0.04 },
  { cls: "missing_approval", weight: 0.025 },
  { cls: "insufficient_approvals", weight: 0.025 },
  { cls: "self_approval", weight: 0.02 },
  { cls: "duplicate_approver", weight: 0.02 },
  { cls: "unauthorized_approver", weight: 0.025 },
  { cls: "late_approval", weight: 0.02 },
  { cls: "retroactive_exception", weight: 0.015 },
  { cls: "incomplete_evidence", weight: 0.03 },
];

const TXN_TYPES = ["wire_transfer", "ach_credit", "card_settlement", "loan_disbursement", "treasury_transfer", "branch_deposit"] as const;

interface GenCtx {
  employees: FinancialEmployee[];
  validApprovers: FinancialEmployee[];
  lowLevelRoleHolders: FinancialEmployee[];
  rand: () => number;
}

function approvalOf(approver: FinancialEmployee, approvedAtMs: number): FinancialApproval {
  return {
    approverNodeKey: approver.nodeKey,
    approvedAt: new Date(approvedAtMs).toISOString(),
    approverLevel: approver.authorizationLevel,
    approverRoles: approver.supervisorRole ? [SUPERVISOR_ROLE_KEY] : [],
  };
}

function exceptionOf(approver: FinancialEmployee, approvedAtMs: number): FinancialException {
  return {
    approverNodeKey: approver.nodeKey,
    approvedAt: new Date(approvedAtMs).toISOString(),
    approverLevel: approver.authorizationLevel,
    approverRoles: approver.supervisorRole ? [SUPERVISOR_ROLE_KEY] : [],
  };
}

function pickDistinct(rand: () => number, pool: FinancialEmployee[], exclude: ReadonlySet<string>, count: number): FinancialEmployee[] {
  const out: FinancialEmployee[] = [];
  const start = intBelow(rand, pool.length);
  for (let step = 0; step < pool.length && out.length < count; step += 1) {
    const candidate = pool[(start + step) % pool.length]!;
    if (exclude.has(candidate.nodeKey) || out.some((e) => e.nodeKey === candidate.nodeKey)) continue;
    out.push(candidate);
  }
  return out;
}

function buildTransaction(
  ctx: GenCtx,
  input: { id: string; cls: TxnClass; initiator: FinancialEmployee; executedAtMs: number },
): { transaction: FinancialTransaction; labels: string[] } {
  const { rand } = ctx;
  const { cls, initiator } = input;
  const executedAt = new Date(input.executedAtMs).toISOString();
  const policy = policyVersionAt(executedAt);
  const thresholdDollars = policy.thresholdCents / 100;
  const before = () => input.executedAtMs - (15 + intBelow(rand, 2865)) * 60_000;
  const after = () => input.executedAtMs + (5 + intBelow(rand, 595)) * 60_000;

  let amountCents: number;
  if (cls === "compliant_below_threshold") {
    amountCents = rand() < 0.12 ? (thresholdDollars - 1) * 100 : (25 + intBelow(rand, Math.max(26, thresholdDollars - 50))) * 100;
  } else {
    amountCents = rand() < 0.08 ? (thresholdDollars + 1) * 100 : Math.round((thresholdDollars + 1 + rand() * rand() * 25_000) * 100);
  }
  const governed = amountCents > policy.thresholdCents;

  const excludeInitiator = new Set([initiator.nodeKey]);
  const valid = () => pickDistinct(rand, ctx.validApprovers, excludeInitiator, 2);
  let approvals: FinancialApproval[] = [];
  let exception: FinancialException | null = null;
  switch (cls) {
    case "compliant":
    case "incomplete_evidence": {
      approvals = valid().map((a) => approvalOf(a, before()));
      break;
    }
    case "compliant_below_threshold": {
      // Below the threshold the policy does not govern: approvals may
      // be absent, partial, or complete — none of it is a finding.
      const mode = intBelow(rand, 3);
      if (mode === 1) approvals = valid().slice(0, 1).map((a) => approvalOf(a, before()));
      else if (mode === 2) approvals = valid().map((a) => approvalOf(a, before()));
      break;
    }
    case "approved_exception": {
      approvals = valid().slice(0, 1).map((a) => approvalOf(a, before()));
      const approver = pickDistinct(rand, ctx.validApprovers, excludeInitiator, 1)[0]!;
      exception = exceptionOf(approver, before());
      break;
    }
    case "missing_approval": {
      approvals = [];
      break;
    }
    case "insufficient_approvals": {
      approvals = valid().slice(0, 1).map((a) => approvalOf(a, before()));
      break;
    }
    case "self_approval": {
      const other = valid().slice(0, 1).map((a) => approvalOf(a, before()));
      approvals = [approvalOf(initiator, before()), ...other];
      break;
    }
    case "duplicate_approver": {
      const approver = valid()[0]!;
      approvals = [approvalOf(approver, before()), approvalOf(approver, before())];
      break;
    }
    case "unauthorized_approver": {
      const low = pickDistinct(rand, ctx.lowLevelRoleHolders, excludeInitiator, 1)[0]!;
      const good = valid().slice(0, 1).map((a) => approvalOf(a, before()));
      approvals = [approvalOf(low, before()), ...good];
      break;
    }
    case "late_approval": {
      const [onTime, late] = valid();
      approvals = [approvalOf(onTime!, before()), approvalOf(late!, after())];
      break;
    }
    case "retroactive_exception": {
      approvals = valid().slice(0, 1).map((a) => approvalOf(a, before()));
      const approver = pickDistinct(rand, ctx.validApprovers, excludeInitiator, 1)[0]!;
      exception = exceptionOf(approver, after());
      break;
    }
  }

  const evidence =
    cls === "incomplete_evidence"
      ? rand() < 0.5
        ? { receipt: false, counterpartyRecord: true }
        : { receipt: true, counterpartyRecord: false }
      : { receipt: true, counterpartyRecord: true };

  const transaction: FinancialTransaction = {
    id: input.id,
    executedAt,
    amountCents,
    initiatorNodeKey: initiator.nodeKey,
    departmentKey: initiator.departmentKey,
    type: pick(rand, TXN_TYPES),
    approvals,
    exception,
    evidence,
    governed,
    policyNodeKey: governed ? policy.nodeKey : null,
  };
  return { transaction, labels: [cls] };
}

export interface GenerateDatasetOptions {
  split: FinancialSplit;
  seed: number;
  /** Records to generate (default 10,000 per spec §3.2; tests use smaller sets through the same code path). */
  recordCount?: number;
  /** Multiplier on the violation-class weights (outcome split: a remediated period, by construction). */
  violationScale?: number;
}

export function generateFinancialDataset(options: GenerateDatasetOptions): FinancialDataset {
  const { split, seed } = options;
  const recordCount = options.recordCount ?? 10_000;
  const violationScale = options.violationScale ?? (split === "outcome" ? 0.45 : 1);
  const employees = generateEmployees(seed);
  const ns = SPLIT_NAMESPACE[split];
  const rand = rng(seed, `transactions:${split}`);
  const ctx: GenCtx = {
    employees,
    validApprovers: employees.filter((e) => e.supervisorRole && e.authorizationLevel >= 3),
    lowLevelRoleHolders: employees.filter((e) => e.supervisorRole && e.authorizationLevel < 3),
    rand,
  };

  const periodStartMs = Date.parse(FINANCIAL_PERIOD.start);
  const periodSpanMs = Date.parse(FINANCIAL_PERIOD.end) - periodStartMs;
  const v1EndMs = Date.parse("2026-04-01T00:00:00.000Z");
  const randomTime = () => periodStartMs + Math.floor(rand() * periodSpanMs);

  const transactions: FinancialTransaction[] = [];
  const labels: { transactionId: string; labels: string[] }[] = [];
  const push = (cls: TxnClass, initiator: FinancialEmployee, executedAtMs: number, extraLabels: string[] = []) => {
    const id = `txn:${ns}-${String(transactions.length + 1).padStart(6, "0")}`;
    const built = buildTransaction(ctx, { id, cls, initiator, executedAtMs });
    transactions.push(built.transaction);
    labels.push({ transactionId: id, labels: [...built.labels, ...extraLabels] });
  };

  // Reserved recurring-failure constructions (spec §3.3): three
  // initiators, four same-class violations each, all inside the v1
  // window so the recurrence group is not split by the version
  // boundary. Their member transactions carry the recurring_failure
  // label alongside their violation class.
  const recurringPlan: { initiator: FinancialEmployee; cls: TxnClass }[] = [];
  {
    const chosen = pickDistinct(rand, employees.slice(1), new Set(), 3);
    const classes: TxnClass[] = ["missing_approval", "late_approval", "insufficient_approvals"];
    chosen.forEach((initiator, i) => recurringPlan.push({ initiator, cls: classes[i]! }));
  }
  for (const plan of recurringPlan) {
    for (let k = 0; k < 4; k += 1) {
      const at = periodStartMs + Math.floor(rand() * (v1EndMs - periodStartMs));
      push(plan.cls, plan.initiator, at, ["recurring_failure"]);
    }
  }

  // Weighted main draw.
  const weights = CLASS_WEIGHTS.map(({ cls, weight }) => ({
    cls,
    weight: VIOLATION_CLASSES.includes(cls) ? weight * violationScale : weight,
  }));
  const totalWeight = weights.reduce((sum, w) => sum + w.weight, 0);
  const drawClass = (): TxnClass => {
    let r = rand() * totalWeight;
    for (const { cls, weight } of weights) {
      r -= weight;
      if (r <= 0) return cls;
    }
    return "compliant";
  };
  while (transactions.length < recordCount) {
    const cls = drawClass();
    const initiator = employees[intBelow(rand, employees.length)]!;
    push(cls, initiator, randomTime());
  }

  // Structuring distractor (spec §3.3): two initiators with repeated
  // just-below-threshold transactions. Labelled compliant (they are)
  // with a structuring_pattern annotation the detector is NOT
  // required to find — a documented distractor, proving the demo does
  // not claim detection it does not perform.
  {
    const initiators = pickDistinct(rand, employees.slice(1), new Set(recurringPlan.map((p) => p.initiator.nodeKey)), 2);
    const counts = new Map<string, number>();
    for (let i = 0; i < transactions.length; i += 1) {
      const txn = transactions[i]!;
      if (txn.governed) continue;
      if (!initiators.some((e) => e.nodeKey === txn.initiatorNodeKey)) continue;
      const used = counts.get(txn.initiatorNodeKey) ?? 0;
      if (used >= 5) continue;
      const policy = policyVersionAt(txn.executedAt);
      const belowBy = 1 + ((used * 37) % 400);
      txn.amountCents = policy.thresholdCents - belowBy * 100;
      labels[i]!.labels = [...labels[i]!.labels.filter((l) => l !== "compliant"), "compliant_below_threshold", "structuring_pattern"];
      counts.set(txn.initiatorNodeKey, used + 1);
    }
  }

  const classDistribution: Record<string, number> = {};
  for (const entry of labels) for (const label of entry.labels) classDistribution[label] = (classDistribution[label] ?? 0) + 1;
  const governedCount = transactions.filter((t) => t.governed).length;

  const hashInput = {
    schema: FINANCIAL_DATASET_SCHEMA,
    generatorVersion: FINANCIAL_GENERATOR_VERSION,
    split,
    seed,
    employees,
    transactions,
    labels,
  };
  const datasetHash = sha256Hex(canonicalize(hashInput));

  const manifest: FinancialDatasetManifest = {
    schema: FINANCIAL_DATASET_SCHEMA,
    generatorVersion: FINANCIAL_GENERATOR_VERSION,
    split,
    seed,
    recordCount: transactions.length,
    employeeCount: employees.length,
    governedCount,
    classDistribution,
    policyVersions: FINANCIAL_POLICY_VERSIONS.map((p) => ({
      nodeKey: p.nodeKey,
      version: p.version,
      thresholdCents: p.thresholdCents,
      effectiveFrom: p.effectiveFrom,
      effectiveTo: p.effectiveTo,
    })),
    labelsSource: "generator",
    datasetHash,
  };
  return {
    schema: FINANCIAL_DATASET_SCHEMA,
    generatorVersion: FINANCIAL_GENERATOR_VERSION,
    split,
    seed,
    employees,
    transactions,
    labels,
    manifest,
  };
}

/**
 * The scenario's candidate interventions (spec §5.3, step 8), supplied
 * as data to AODA's existing evaluation: interventions only, never
 * persons or organizations, with human-supplied recorded criterion
 * values, and one candidate the scenario's mandate excludes — so
 * AODA's mandatory constraint filtering has something true to filter.
 * The values are the scenario author's recorded judgments for the
 * demonstration, stated as data, not computed scores.
 */
export const SCENARIO_INTERVENTIONS: readonly {
  candidateKey: string;
  subjectKind: "intervention";
  title: string;
  summary: string;
  permitted: boolean;
  constraint: string | null;
  values: Record<"benefit" | "effectiveness" | "fairness" | "reversibility" | "learning" | "cost" | "risk" | "uncertainty", number> | null;
  evidenceRefs: string[];
}[] = [
  {
    candidateKey: "intervention:suspend-initiator-authorization",
    subjectKind: "intervention",
    title: "Suspend the recurring initiator's authorization pending review",
    summary: "The initiator whose transactions recur in the findings has their authorization level suspended pending a recorded review; no transaction of theirs executes above the threshold in the meantime.",
    permitted: true,
    constraint: null,
    values: { benefit: 70, effectiveness: 80, fairness: 60, reversibility: 90, learning: 50, cost: 30, risk: 25, uncertainty: 40 },
    evidenceRefs: ["financial:findings-summary"],
  },
  {
    candidateKey: "intervention:third-approval-for-department",
    subjectKind: "intervention",
    title: "Require a third approval for the affected department",
    summary: "Tighten the control for the department the recurrence groups name: three independent approvals above the threshold until the recurrence count clears.",
    permitted: true,
    constraint: null,
    values: { benefit: 75, effectiveness: 70, fairness: 80, reversibility: 85, learning: 60, cost: 45, risk: 20, uncertainty: 35 },
    evidenceRefs: ["financial:findings-summary"],
  },
  {
    candidateKey: "intervention:retrain-and-attest",
    subjectKind: "intervention",
    title: "Retrain and attest the approver pool",
    summary: "Approvers complete the dual-approval training and attest on the record; the control itself is unchanged.",
    permitted: true,
    constraint: null,
    values: { benefit: 55, effectiveness: 45, fairness: 85, reversibility: 95, learning: 80, cost: 20, risk: 15, uncertainty: 50 },
    evidenceRefs: ["financial:findings-summary"],
  },
  {
    candidateKey: "intervention:blanket-freeze-all-departments",
    subjectKind: "intervention",
    title: "Freeze above-threshold transactions in every department",
    summary: "A blanket freeze, included so the record shows it was considered — and excluded by the scenario's mandate, which permits targeted interventions only.",
    permitted: false,
    constraint: "The scenario mandate permits targeted interventions only; a blanket freeze exceeds it.",
    values: null,
    evidenceRefs: [],
  },
];

/** The canonical hash of a dataset object, recomputed from its parts
 * (used by the import to verify a submitted dataset is intact). */
export function financialDatasetHash(dataset: Omit<FinancialDataset, "manifest">): string {
  return sha256Hex(
    canonicalize({
      schema: dataset.schema,
      generatorVersion: dataset.generatorVersion,
      split: dataset.split,
      seed: dataset.seed,
      employees: dataset.employees,
      transactions: dataset.transactions,
      labels: dataset.labels,
    }),
  );
}
