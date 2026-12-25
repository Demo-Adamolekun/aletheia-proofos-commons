// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Bulk import for the Section 10 synthetic financial workflow
// (spec §5.1): one loader shared by the import route and the
// seed-financial-demo CLI, so both paths materialize identical bytes
// from the same seed. The loader writes the dataset row, the full
// transaction table, and — only for generator-produced datasets —
// the ground-truth labels into their isolated table; then it
// materializes the organizational model and the policy-governed
// subset into the Integrity Graph.
//
// Label isolation (spec §3.4) is enforced here, at the boundary:
// a submitted payload that carries label fields anywhere in its
// records is rejected outright, and payload imports record
// labelsSource "none" — no labels exist for them, and the evaluation
// harness has nothing to join. Labels from the generator path are
// written only to financial_ground_truth, never into transaction
// fields or graph attributes.

import type { Store } from "../db/store.js";
import { newId } from "../util.js";
import { createEdge, createNode, getNode, listEdges, type GraphNode } from "./integrity-graph.js";
import {
  FINANCIAL_DATASET_SCHEMA,
  FINANCIAL_DEPARTMENTS,
  FINANCIAL_GENERATOR_VERSION,
  FINANCIAL_INSTITUTION,
  FINANCIAL_ORG_KEY,
  FINANCIAL_POLICY_VERSIONS,
  SUPERVISOR_ROLE_KEY,
  financialDatasetHash,
  type FinancialDataset,
  type FinancialDatasetManifest,
  type FinancialEmployee,
  type FinancialSplit,
  type FinancialTransaction,
} from "./financial-dataset.js";
import { FINANCIAL_FACTS_SCHEMA } from "./aoca.js";

export class FinancialImportError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "FinancialImportError";
    this.code = code;
  }
}

export interface FinancialDatasetRow {
  id: string;
  tenantId: string;
  split: FinancialSplit;
  seed: number;
  generatorVersion: string;
  datasetHash: string;
  manifest: FinancialDatasetManifest;
  matterId: string | null;
  outcomeForDatasetId: string | null;
  executionOrderId: string | null;
  recordCount: number;
  createdBy: string;
  createdAt: string;
}

interface DatasetDbRow {
  id: string;
  tenant_id: string;
  split: string;
  seed: number;
  generator_version: string;
  dataset_hash: string;
  manifest_json: string;
  matter_id: string | null;
  outcome_for_dataset_id: string | null;
  execution_order_id: string | null;
  record_count: number;
  created_by: string;
  created_at: string;
}

function rowToDataset(row: DatasetDbRow): FinancialDatasetRow {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    split: row.split as FinancialSplit,
    seed: Number(row.seed),
    generatorVersion: row.generator_version,
    datasetHash: row.dataset_hash,
    manifest: JSON.parse(row.manifest_json) as FinancialDatasetManifest,
    matterId: row.matter_id,
    outcomeForDatasetId: row.outcome_for_dataset_id,
    executionOrderId: row.execution_order_id,
    recordCount: Number(row.record_count),
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

const DATASET_COLUMNS =
  "id, tenant_id, split, seed, generator_version, dataset_hash, manifest_json, matter_id, outcome_for_dataset_id, execution_order_id, record_count, created_by, created_at";

export async function getFinancialDataset(store: Store, tenantId: string, datasetId: string): Promise<FinancialDatasetRow | null> {
  const row = await store.get<DatasetDbRow>(`SELECT ${DATASET_COLUMNS} FROM financial_datasets WHERE tenant_id = ? AND id = ?`, tenantId, datasetId);
  return row ? rowToDataset(row) : null;
}

export async function getFinancialDatasetByIdentity(
  store: Store,
  tenantId: string,
  identity: { split: string; generatorVersion: string; seed: number },
): Promise<FinancialDatasetRow | null> {
  const row = await store.get<DatasetDbRow>(
    `SELECT ${DATASET_COLUMNS} FROM financial_datasets WHERE tenant_id = ? AND split = ? AND generator_version = ? AND seed = ?`,
    tenantId,
    identity.split,
    identity.generatorVersion,
    identity.seed,
  );
  return row ? rowToDataset(row) : null;
}

export async function listFinancialDatasets(store: Store, tenantId: string): Promise<FinancialDatasetRow[]> {
  const rows = await store.all<DatasetDbRow>(`SELECT ${DATASET_COLUMNS} FROM financial_datasets WHERE tenant_id = ? ORDER BY created_at, id`, tenantId);
  return rows.map(rowToDataset);
}

export interface FinancialTransactionRow {
  id: string;
  executedAt: string;
  amountCents: number;
  initiatorKey: string;
  departmentKey: string;
  type: string;
  approvals: FinancialTransaction["approvals"];
  exception: FinancialTransaction["exception"];
  evidence: FinancialTransaction["evidence"];
  governed: boolean;
  policyNodeKey: string | null;
}

interface TransactionDbRow {
  id: string;
  executed_at: string;
  amount_cents: number;
  initiator_key: string;
  department_key: string;
  type: string;
  approvals_json: string;
  exception_json: string | null;
  evidence_json: string;
  governed: number;
  policy_node_key: string | null;
}

export async function listFinancialTransactions(
  store: Store,
  tenantId: string,
  datasetId: string,
  options: { limit?: number; offset?: number } = {},
): Promise<FinancialTransactionRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 1000);
  const offset = Math.max(options.offset ?? 0, 0);
  const rows = await store.all<TransactionDbRow>(
    `SELECT id, executed_at, amount_cents, initiator_key, department_key, type, approvals_json, exception_json, evidence_json, governed, policy_node_key
     FROM financial_transactions WHERE tenant_id = ? AND dataset_id = ? ORDER BY executed_at, id LIMIT ? OFFSET ?`,
    tenantId,
    datasetId,
    limit,
    offset,
  );
  return rows.map((row) => ({
    id: row.id,
    executedAt: row.executed_at,
    amountCents: Number(row.amount_cents),
    initiatorKey: row.initiator_key,
    departmentKey: row.department_key,
    type: row.type,
    approvals: JSON.parse(row.approvals_json) as FinancialTransaction["approvals"],
    exception: row.exception_json ? (JSON.parse(row.exception_json) as FinancialTransaction["exception"]) : null,
    evidence: JSON.parse(row.evidence_json) as FinancialTransaction["evidence"],
    governed: Number(row.governed) === 1,
    policyNodeKey: row.policy_node_key,
  }));
}

/** Ground truth, read only by the evaluation and measurement paths
 * behind the financial.evaluate permission. No analyst-facing code
 * calls this. */
export async function getFinancialGroundTruth(store: Store, tenantId: string, datasetId: string): Promise<Map<string, string[]>> {
  const rows = await store.all<{ transaction_id: string; labels_json: string }>(
    "SELECT transaction_id, labels_json FROM financial_ground_truth WHERE tenant_id = ? AND dataset_id = ?",
    tenantId,
    datasetId,
  );
  const out = new Map<string, string[]>();
  for (const row of rows) out.set(row.transaction_id, JSON.parse(row.labels_json) as string[]);
  return out;
}

// ---------------------------------------------------------------------------
// Payload validation (the route's full-payload path)
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function containsLabelField(value: unknown, depth = 0): boolean {
  if (depth > 6 || typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) return value.some((entry) => containsLabelField(entry, depth + 1));
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === "labels" || key === "label" || key === "groundTruth" || key === "ground_truth") return true;
    if (containsLabelField(entry, depth + 1)) return true;
  }
  return false;
}

/**
 * Validate a full dataset payload submitted to the import route.
 * Label fields anywhere in the payload are rejected (spec §3.4/§5.1):
 * a dataset that arrives with its answers attached is not evidence,
 * it is a claim — and this loader does not record claims as ground
 * truth. The returned dataset carries no labels; its manifest states
 * labelsSource "none".
 */
export function validateFinancialDatasetPayload(raw: unknown): FinancialDataset {
  if (!isPlainObject(raw)) throw new FinancialImportError("FINANCIAL_PAYLOAD_INVALID", "The import payload must be a dataset object.");
  if (containsLabelField(raw)) {
    throw new FinancialImportError("FINANCIAL_LABELS_REJECTED", "The import payload carries label fields. Ground truth is never accepted from a submitter; labels exist only for generator-produced datasets, in the isolated ground-truth store.");
  }
  if (raw["schema"] !== FINANCIAL_DATASET_SCHEMA) {
    throw new FinancialImportError("FINANCIAL_SCHEMA_UNSUPPORTED", `schema must be "${FINANCIAL_DATASET_SCHEMA}".`);
  }
  if (raw["generatorVersion"] !== FINANCIAL_GENERATOR_VERSION) {
    throw new FinancialImportError("FINANCIAL_SCHEMA_UNSUPPORTED", `generatorVersion must be "${FINANCIAL_GENERATOR_VERSION}".`);
  }
  const split = raw["split"];
  if (split !== "development" && split !== "evaluation" && split !== "outcome") {
    throw new FinancialImportError("FINANCIAL_PAYLOAD_INVALID", "split must be development, evaluation, or outcome.");
  }
  const seed = raw["seed"];
  if (typeof seed !== "number" || !Number.isSafeInteger(seed)) throw new FinancialImportError("FINANCIAL_PAYLOAD_INVALID", "seed must be an integer.");
  if (!Array.isArray(raw["employees"]) || raw["employees"].length === 0) throw new FinancialImportError("FINANCIAL_PAYLOAD_INVALID", "employees must be a non-empty array.");
  if (!Array.isArray(raw["transactions"]) || raw["transactions"].length === 0) throw new FinancialImportError("FINANCIAL_PAYLOAD_INVALID", "transactions must be a non-empty array.");
  const employees = raw["employees"] as FinancialEmployee[];
  const transactions = raw["transactions"] as FinancialTransaction[];
  for (const employee of employees) {
    if (!isPlainObject(employee) || typeof employee.nodeKey !== "string" || typeof employee.departmentKey !== "string" || typeof employee.authorizationLevel !== "number") {
      throw new FinancialImportError("FINANCIAL_PAYLOAD_INVALID", "Every employee must state nodeKey, departmentKey and authorizationLevel.");
    }
  }
  for (const txn of transactions) {
    if (!isPlainObject(txn) || typeof txn.id !== "string" || typeof txn.amountCents !== "number" || typeof txn.executedAt !== "string" || !Array.isArray(txn.approvals) || !isPlainObject(txn.evidence)) {
      throw new FinancialImportError("FINANCIAL_PAYLOAD_INVALID", "Every transaction must state id, amountCents, executedAt, approvals and evidence.");
    }
  }
  const partial: Omit<FinancialDataset, "manifest"> = {
    schema: FINANCIAL_DATASET_SCHEMA,
    generatorVersion: FINANCIAL_GENERATOR_VERSION,
    split,
    seed,
    employees,
    transactions,
    labels: [],
  };
  const datasetHash = financialDatasetHash(partial);
  const governedCount = transactions.filter((t) => t.governed).length;
  return {
    ...partial,
    manifest: {
      schema: FINANCIAL_DATASET_SCHEMA,
      generatorVersion: FINANCIAL_GENERATOR_VERSION,
      split,
      seed,
      recordCount: transactions.length,
      employeeCount: employees.length,
      governedCount,
      classDistribution: {},
      policyVersions: FINANCIAL_POLICY_VERSIONS.map((p) => ({
        nodeKey: p.nodeKey,
        version: p.version,
        thresholdCents: p.thresholdCents,
        effectiveFrom: p.effectiveFrom,
        effectiveTo: p.effectiveTo,
      })),
      labelsSource: "none",
      datasetHash,
    },
  };
}

// ---------------------------------------------------------------------------
// The loader (one materialization path for route and CLI)
// ---------------------------------------------------------------------------

export interface ImportFinancialDatasetInput {
  tenantId: string;
  createdBy: string;
  nowIso: string;
  dataset: FinancialDataset;
  /** The scenario matter the governed executions belong to. */
  matterId?: string | null;
  /** For outcome datasets: the dataset they are the outcome of, and
   * the Governed Execution order whose intervention they follow. */
  outcomeForDatasetId?: string | null;
  executionOrderId?: string | null;
}

export interface ImportFinancialDatasetResult {
  dataset: FinancialDatasetRow;
  created: true;
}

async function ensureNode(
  store: Store,
  input: Parameters<typeof createNode>[1] & { tenantId: string },
): Promise<GraphNode> {
  const existing = await getNode(store, input.tenantId, input.nodeKey);
  if (existing) return existing;
  return createNode(store, input);
}

export async function importFinancialDataset(store: Store, input: ImportFinancialDatasetInput): Promise<ImportFinancialDatasetResult> {
  const { dataset } = input;
  const duplicate = await getFinancialDatasetByIdentity(store, input.tenantId, {
    split: dataset.split,
    generatorVersion: dataset.generatorVersion,
    seed: dataset.seed,
  });
  if (duplicate) {
    throw new FinancialImportError(
      "FINANCIAL_DATASET_EXISTS",
      `Dataset (${dataset.split}, generator ${dataset.generatorVersion}, seed ${dataset.seed}) is already loaded as ${duplicate.id}; loading the same identity twice is refused.`,
    );
  }
  const datasetId = newId("fds");
  const manifest: FinancialDatasetManifest = { ...dataset.manifest, datasetHash: dataset.manifest.datasetHash };

  await store.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO financial_datasets (id, tenant_id, split, seed, generator_version, dataset_hash, manifest_json, matter_id, outcome_for_dataset_id, execution_order_id, record_count, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      datasetId,
      input.tenantId,
      dataset.split,
      dataset.seed,
      dataset.generatorVersion,
      manifest.datasetHash,
      JSON.stringify(manifest),
      input.matterId ?? null,
      input.outcomeForDatasetId ?? null,
      input.executionOrderId ?? null,
      dataset.transactions.length,
      input.createdBy,
      input.nowIso,
    );
    for (const txn of dataset.transactions) {
      await tx.run(
        `INSERT INTO financial_transactions (tenant_id, dataset_id, id, executed_at, amount_cents, initiator_key, department_key, type, approvals_json, exception_json, evidence_json, governed, policy_node_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.tenantId,
        datasetId,
        txn.id,
        txn.executedAt,
        txn.amountCents,
        txn.initiatorNodeKey,
        txn.departmentKey,
        txn.type,
        JSON.stringify(txn.approvals),
        txn.exception ? JSON.stringify(txn.exception) : null,
        JSON.stringify(txn.evidence),
        txn.governed ? 1 : 0,
        txn.policyNodeKey,
      );
    }
    if (manifest.labelsSource === "generator") {
      for (const entry of dataset.labels) {
        await tx.run(
          "INSERT INTO financial_ground_truth (tenant_id, dataset_id, transaction_id, labels_json) VALUES (?, ?, ?, ?)",
          input.tenantId,
          datasetId,
          entry.transactionId,
          JSON.stringify(entry.labels),
        );
      }
    }
  });

  // --- Graph materialization -------------------------------------------
  // Organizational model once per tenant; scenario policies and
  // controls once per tenant; execution nodes per governed
  // transaction. The edge vocabulary is the platform's closed set:
  // membership is part_of, initiation is executed_by, and reporting
  // lines are recorded as the managerNodeKey attribute on actor
  // nodes (no honest edge type exists for them in the closed set).
  const base = { tenantId: input.tenantId, createdBy: input.createdBy, nowIso: input.nowIso };
  const proofKey = `proof:financial-dataset:${datasetId}`;
  await ensureNode(store, {
    ...base,
    nodeKey: proofKey,
    kind: "proof",
    matterId: input.matterId ?? null,
    title: `Synthetic dataset import — ${dataset.split} split, seed ${dataset.seed}`,
    summary: `Import proof for dataset ${datasetId} (${FINANCIAL_INSTITUTION}, generator ${dataset.generatorVersion}, hash ${manifest.datasetHash}). Synthetic data; no real customer information.`,
    attributes: { datasetId, datasetHash: manifest.datasetHash, split: dataset.split, seed: dataset.seed, generatorVersion: dataset.generatorVersion },
    sensitivity: "internal",
    sourceRef: "financial-import",
  });
  await ensureNode(store, {
    ...base,
    nodeKey: FINANCIAL_ORG_KEY,
    kind: "organization",
    title: FINANCIAL_INSTITUTION,
    summary: "Fictional institution for the synthetic financial compliance demonstration. All records are synthetic.",
    attributes: { fictional: true },
    sensitivity: "internal",
    sourceRef: "financial-scenario",
  });
  for (const department of FINANCIAL_DEPARTMENTS) {
    await ensureNode(store, {
      ...base,
      nodeKey: department.key,
      kind: "department",
      title: department.name,
      summary: `Department of ${FINANCIAL_INSTITUTION} (fictional).`,
      attributes: { fictional: true },
      sensitivity: "internal",
      sourceRef: "financial-scenario",
    });
    await ensureEdgeOnce(store, { ...base, edgeType: "part_of", fromNodeKey: department.key, toNodeKey: FINANCIAL_ORG_KEY, evidence: [proofKey] });
  }
  await ensureNode(store, {
    ...base,
    nodeKey: SUPERVISOR_ROLE_KEY,
    kind: "role",
    title: "Operations Supervisor",
    summary: "The role the dual-approval policy requires approvers to hold.",
    attributes: {},
    sensitivity: "internal",
    sourceRef: "financial-scenario",
  });
  for (let level = 0; level <= 4; level += 1) {
    await ensureNode(store, {
      ...base,
      nodeKey: `role:authorization-level-${level}`,
      kind: "role",
      title: `Authorization level ${level}`,
      summary: `Authorization level ${level} in the scenario's scale of 0–4.`,
      attributes: { authorizationLevel: level },
      sensitivity: "internal",
      sourceRef: "financial-scenario",
    });
  }
  const employeeByKey = new Map(dataset.employees.map((e) => [e.nodeKey, e]));
  for (const employee of dataset.employees) {
    await ensureNode(store, {
      ...base,
      nodeKey: employee.nodeKey,
      kind: "actor",
      title: employee.name,
      summary: `Fictional employee ${employee.id} of ${FINANCIAL_INSTITUTION}.`,
      attributes: {
        employeeId: employee.id,
        authorizationLevel: employee.authorizationLevel,
        departmentKey: employee.departmentKey,
        managerNodeKey: employee.managerNodeKey,
        supervisorRole: employee.supervisorRole,
      },
      sensitivity: "internal",
      sourceRef: "financial-scenario",
    });
    await ensureEdgeOnce(store, { ...base, edgeType: "part_of", fromNodeKey: employee.nodeKey, toNodeKey: employee.departmentKey, evidence: [proofKey] });
    await ensureEdgeOnce(store, { ...base, edgeType: "assigned_to", fromNodeKey: employee.nodeKey, toNodeKey: `role:authorization-level-${employee.authorizationLevel}`, evidence: [proofKey] });
    if (employee.supervisorRole) {
      await ensureEdgeOnce(store, { ...base, edgeType: "assigned_to", fromNodeKey: employee.nodeKey, toNodeKey: SUPERVISOR_ROLE_KEY, evidence: [proofKey] });
    }
  }

  for (const policyVersion of FINANCIAL_POLICY_VERSIONS) {
    await ensureNode(store, {
      ...base,
      nodeKey: policyVersion.nodeKey,
      kind: "policy",
      title: `Dual approval above $${(policyVersion.thresholdCents / 100).toLocaleString("en-US")} — policy v${policyVersion.version}`,
      summary:
        `Transactions above $${(policyVersion.thresholdCents / 100).toLocaleString("en-US")} require two independent approvals from operations supervisors at authorization level 3 or above. ` +
        `In force ${policyVersion.effectiveFrom}${policyVersion.effectiveTo ? ` until ${policyVersion.effectiveTo}` : " onward"}. Demonstration policy over synthetic data.`,
      attributes: {
        requirements: {
          requiredApprovals: 2,
          requiredRoles: [SUPERVISOR_ROLE_KEY],
          minAuthorizationLevel: 3,
          independenceRequired: true,
          recurrenceThreshold: 3,
          requiredEvidence: ["receipt", "counterpartyRecord"],
        },
        threshold: policyVersion.thresholdCents,
        effectiveFrom: policyVersion.effectiveFrom,
        effectiveTo: policyVersion.effectiveTo,
        obligationSource: "demonstration",
        policyFamily: "policy:acbb-dual-approval",
        policyVersion: policyVersion.version,
      },
      sensitivity: "internal",
      sourceRef: "financial-scenario",
    });
    await ensureNode(store, {
      ...base,
      nodeKey: policyVersion.controlNodeKey,
      kind: "control",
      title: `Dual-approval control — policy v${policyVersion.version}`,
      summary: `The control implementing policy ${policyVersion.nodeKey}.`,
      attributes: { policyNodeKey: policyVersion.nodeKey, policyVersion: policyVersion.version },
      sensitivity: "internal",
      sourceRef: "financial-scenario",
    });
    await ensureEdgeOnce(store, { ...base, edgeType: "governs", fromNodeKey: policyVersion.nodeKey, toNodeKey: policyVersion.controlNodeKey, evidence: [proofKey] });
  }

  for (const txn of dataset.transactions) {
    if (!txn.governed || !txn.policyNodeKey) continue;
    const policyVersion = FINANCIAL_POLICY_VERSIONS.find((p) => p.nodeKey === txn.policyNodeKey)!;
    const initiator = employeeByKey.get(txn.initiatorNodeKey);
    await ensureNode(store, {
      ...base,
      nodeKey: txn.id,
      kind: "execution",
      matterId: input.matterId ?? null,
      title: `Transaction ${txn.id} — ${txn.type.replace(/_/g, " ")} of $${(txn.amountCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`,
      summary: `Synthetic transaction executed ${txn.executedAt} by ${initiator?.name ?? txn.initiatorNodeKey} (${txn.departmentKey}).`,
      attributes: {
        financial: {
          schema: FINANCIAL_FACTS_SCHEMA,
          transactionId: txn.id,
          datasetId,
          amount: txn.amountCents,
          executedAt: txn.executedAt,
          initiatorNodeKey: txn.initiatorNodeKey,
          approvals: txn.approvals,
          exception: txn.exception,
          evidence: txn.evidence,
        },
      },
      sensitivity: "internal",
      sourceRef: "financial-import",
    });
    await ensureEdgeOnce(store, { ...base, edgeType: "implements", fromNodeKey: txn.id, toNodeKey: policyVersion.controlNodeKey, evidence: [proofKey] });
    await ensureEdgeOnce(store, { ...base, edgeType: "executed_by", fromNodeKey: txn.id, toNodeKey: txn.initiatorNodeKey, evidence: [proofKey] });
    const approvers = [...new Set(txn.approvals.map((a) => a.approverNodeKey))];
    for (const approverKey of approvers) {
      await ensureEdgeOnce(store, { ...base, edgeType: "approved_by", fromNodeKey: txn.id, toNodeKey: approverKey, evidence: [proofKey] });
    }
  }

  const row = await getFinancialDataset(store, input.tenantId, datasetId);
  if (!row) throw new FinancialImportError("FINANCIAL_IMPORT_FAILED", "The dataset row was not readable after import.");
  return { dataset: row, created: true };
}

async function ensureEdgeOnce(
  store: Store,
  input: { tenantId: string; edgeType: string; fromNodeKey: string; toNodeKey: string; evidence: string[]; createdBy: string; nowIso: string },
): Promise<void> {
  const existing = await listEdges(store, input.tenantId, input.fromNodeKey, { edgeType: input.edgeType, direction: "out" });
  if (existing.some((edge) => edge.toNodeKey === input.toNodeKey)) return;
  await createEdge(store, input as Parameters<typeof createEdge>[1]);
}
