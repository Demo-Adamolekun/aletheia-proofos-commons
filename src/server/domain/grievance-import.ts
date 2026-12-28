// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The Golden Scenario pack loader (GS-1; GOLDEN-SCENARIO-SPEC §1):
// one materialization path shared by the import route and the
// seed-grievance-demo CLI, so both produce identical records from
// the same (split, seed). The loader writes the dataset row and —
// only for generator-produced datasets — the ground-truth labels
// into their isolated table; then it materializes the institution
// and the scenario artefacts into the Integrity Graph.
//
// Label isolation (the §10 invariant, restated for this pack) is
// enforced here, at the boundary: a submitted payload that carries
// label fields anywhere in its records is rejected outright, and
// payload imports record labelsSource "none" — no labels exist for
// them, and the evaluation harness has nothing to join.
//
// The substrate records that are sealed and chain-attested
// (contradiction records, recommendation records, the historical
// matter's finalization) are created by seedGrievanceScenario
// through the app's own domain paths — never by direct table
// writes — so the seeded pack's records are indistinguishable in
// kind from records the console itself creates.

import type { AppContext } from "../context.js";
import type { Store } from "../db/store.js";
import { newId } from "../util.js";
import type { SessionUser } from "../auth/users.js";
import { createEdge, createNode, getNode, listEdges, type GraphNode } from "./integrity-graph.js";
import { createMatterAsync } from "./matters.js";
import { raiseContradictionAsync } from "./contradictions.js";
import { generateRecommendationAsync, recordHumanRecommendationAsync } from "./recommendations.js";
import { createGrievanceReviewRequest, type GrievanceReviewRequest } from "./grievance-review.js";
import {
  DELEGATION,
  GRIEVANCE_DATASET_SCHEMA,
  GRIEVANCE_DEPARTMENTS,
  GRIEVANCE_GENERATOR_VERSION,
  GRIEVANCE_INSTITUTION,
  GRIEVANCE_LOCATIONS,
  GRIEVANCE_ORG_KEY,
  GRIEVANCE_PEOPLE,
  GRIEVANCE_POLICY_VERSIONS,
  GRIEVANCE_ROLES,
  GRIEVANT,
  HISTORICAL_FILED_AT,
  HISTORICAL_RESOLVED_AT,
  REQUIRED_EVIDENCE,
  REVIEW_REQUESTED_AT,
  SEEDED_EVIDENCE_KEYS,
  STATEMENT_GRIEVANT_AT,
  STATEMENT_SUPERVISOR_AT,
  grievanceDatasetHash,
  type GrievanceDataset,
  type GrievanceDatasetManifest,
  type GrievanceSplit,
} from "./grievance-dataset.js";

export class GrievanceImportError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "GrievanceImportError";
    this.code = code;
  }
}

export interface GrievanceDatasetRow {
  id: string;
  tenantId: string;
  split: GrievanceSplit;
  seed: number;
  generatorVersion: string;
  datasetHash: string;
  manifest: GrievanceDatasetManifest;
  matterId: string | null;
  historicalMatterId: string | null;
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
  historical_matter_id: string | null;
  record_count: number;
  created_by: string;
  created_at: string;
}

function rowToDataset(row: DatasetDbRow): GrievanceDatasetRow {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    split: row.split as GrievanceSplit,
    seed: Number(row.seed),
    generatorVersion: row.generator_version,
    datasetHash: row.dataset_hash,
    manifest: JSON.parse(row.manifest_json) as GrievanceDatasetManifest,
    matterId: row.matter_id,
    historicalMatterId: row.historical_matter_id,
    recordCount: Number(row.record_count),
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

const DATASET_COLUMNS =
  "id, tenant_id, split, seed, generator_version, dataset_hash, manifest_json, matter_id, historical_matter_id, record_count, created_by, created_at";

export async function getGrievanceDataset(store: Store, tenantId: string, datasetId: string): Promise<GrievanceDatasetRow | null> {
  const row = await store.get<DatasetDbRow>(`SELECT ${DATASET_COLUMNS} FROM grievance_datasets WHERE tenant_id = ? AND id = ?`, tenantId, datasetId);
  return row ? rowToDataset(row) : null;
}

export async function getGrievanceDatasetByIdentity(
  store: Store,
  tenantId: string,
  identity: { split: string; generatorVersion: string; seed: number },
): Promise<GrievanceDatasetRow | null> {
  const row = await store.get<DatasetDbRow>(
    `SELECT ${DATASET_COLUMNS} FROM grievance_datasets WHERE tenant_id = ? AND split = ? AND generator_version = ? AND seed = ?`,
    tenantId,
    identity.split,
    identity.generatorVersion,
    identity.seed,
  );
  return row ? rowToDataset(row) : null;
}

export async function listGrievanceDatasets(store: Store, tenantId: string): Promise<GrievanceDatasetRow[]> {
  const rows = await store.all<DatasetDbRow>(`SELECT ${DATASET_COLUMNS} FROM grievance_datasets WHERE tenant_id = ? ORDER BY created_at, id`, tenantId);
  return rows.map(rowToDataset);
}

/** Ground truth, read only by the evaluation path behind the
 * grievance.evaluate permission. No analyst-facing code calls this. */
export async function getGrievanceGroundTruth(store: Store, tenantId: string, datasetId: string): Promise<Map<string, Record<string, unknown>>> {
  const rows = await store.all<{ subject_id: string; labels_json: string }>(
    "SELECT subject_id, labels_json FROM grievance_ground_truth WHERE tenant_id = ? AND dataset_id = ?",
    tenantId,
    datasetId,
  );
  const out = new Map<string, Record<string, unknown>>();
  for (const row of rows) out.set(row.subject_id, JSON.parse(row.labels_json) as Record<string, unknown>);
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
 * Label fields anywhere in the payload are rejected (the §10
 * invariant): a dataset that arrives with its answers attached is
 * not evidence, it is a claim — and this loader does not record
 * claims as ground truth. The returned dataset carries no labels;
 * its manifest states labelsSource "none".
 */
export function validateGrievanceDatasetPayload(raw: unknown): GrievanceDataset {
  if (!isPlainObject(raw)) throw new GrievanceImportError("GRIEVANCE_PAYLOAD_INVALID", "The import payload must be a dataset object.");
  if (containsLabelField(raw)) {
    throw new GrievanceImportError(
      "GRIEVANCE_LABELS_REJECTED",
      "The import payload carries label fields. Ground truth is never accepted from a submitter; labels exist only for generator-produced datasets, in the isolated ground-truth store.",
    );
  }
  if (raw["schema"] !== GRIEVANCE_DATASET_SCHEMA) {
    throw new GrievanceImportError("GRIEVANCE_SCHEMA_UNSUPPORTED", `schema must be "${GRIEVANCE_DATASET_SCHEMA}".`);
  }
  if (raw["generatorVersion"] !== GRIEVANCE_GENERATOR_VERSION) {
    throw new GrievanceImportError("GRIEVANCE_SCHEMA_UNSUPPORTED", `generatorVersion must be "${GRIEVANCE_GENERATOR_VERSION}".`);
  }
  const split = raw["split"];
  if (split !== "development" && split !== "evaluation") {
    throw new GrievanceImportError("GRIEVANCE_PAYLOAD_INVALID", "split must be development or evaluation.");
  }
  const seed = raw["seed"];
  if (typeof seed !== "number" || !Number.isSafeInteger(seed)) throw new GrievanceImportError("GRIEVANCE_PAYLOAD_INVALID", "seed must be an integer.");
  const partial: Pick<GrievanceDataset, "schema" | "generatorVersion" | "split" | "seed" | "labels"> = {
    schema: GRIEVANCE_DATASET_SCHEMA,
    generatorVersion: GRIEVANCE_GENERATOR_VERSION,
    split,
    seed,
    labels: [],
  };
  const datasetHash = grievanceDatasetHash(partial);
  return {
    ...partial,
    manifest: {
      schema: GRIEVANCE_DATASET_SCHEMA,
      generatorVersion: GRIEVANCE_GENERATOR_VERSION,
      split,
      seed,
      scenarioEpoch: "2026-03-02T09:00:00.000Z",
      recordCount: 0,
      artefactInventory: [],
      policyVersions: [],
      labelsSource: "none",
      datasetHash,
    },
  };
}

// ---------------------------------------------------------------------------
// The loader (one materialization path for route and CLI)
// ---------------------------------------------------------------------------

export interface ImportGrievanceDatasetInput {
  tenantId: string;
  createdBy: string;
  nowIso: string;
  dataset: GrievanceDataset;
  matterId: string;
  historicalMatterId: string;
}

export interface ImportGrievanceDatasetResult {
  dataset: GrievanceDatasetRow;
  created: true;
}

async function ensureNode(store: Store, input: Parameters<typeof createNode>[1] & { tenantId: string }): Promise<GraphNode> {
  const existing = await getNode(store, input.tenantId, input.nodeKey);
  if (existing) return existing;
  return createNode(store, input);
}

async function ensureEdgeOnce(
  store: Store,
  input: { tenantId: string; edgeType: string; fromNodeKey: string; toNodeKey: string; evidence: string[]; createdBy: string; nowIso: string },
): Promise<void> {
  const existing = await listEdges(store, input.tenantId, input.fromNodeKey, { edgeType: input.edgeType, direction: "out" });
  if (existing.some((edge) => edge.toNodeKey === input.toNodeKey)) return;
  await createEdge(store, input as Parameters<typeof createEdge>[1]);
}

export async function importGrievanceDataset(store: Store, input: ImportGrievanceDatasetInput): Promise<ImportGrievanceDatasetResult> {
  const { dataset } = input;
  const duplicate = await getGrievanceDatasetByIdentity(store, input.tenantId, {
    split: dataset.split,
    generatorVersion: dataset.generatorVersion,
    seed: dataset.seed,
  });
  if (duplicate) {
    throw new GrievanceImportError(
      "GRIEVANCE_DATASET_EXISTS",
      `Dataset (${dataset.split}, generator ${dataset.generatorVersion}, seed ${dataset.seed}) is already loaded as ${duplicate.id}; loading the same identity twice is refused.`,
    );
  }
  const datasetId = newId("gds");
  const manifest = dataset.manifest;

  await store.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO grievance_datasets (id, tenant_id, split, seed, generator_version, dataset_hash, manifest_json, matter_id, historical_matter_id, record_count, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      datasetId,
      input.tenantId,
      dataset.split,
      dataset.seed,
      dataset.generatorVersion,
      manifest.datasetHash,
      JSON.stringify(manifest),
      input.matterId,
      input.historicalMatterId,
      manifest.recordCount,
      input.createdBy,
      input.nowIso,
    );
    if (manifest.labelsSource === "generator") {
      for (const entry of dataset.labels) {
        await tx.run(
          "INSERT INTO grievance_ground_truth (tenant_id, dataset_id, subject_id, labels_json) VALUES (?, ?, ?, ?)",
          input.tenantId,
          datasetId,
          entry.subjectId,
          JSON.stringify(entry.labels),
        );
      }
    }
  });

  // --- Graph materialization -------------------------------------------
  const base = { tenantId: input.tenantId, createdBy: input.createdBy, nowIso: input.nowIso };
  const proofKey = `proof:grievance-dataset:${datasetId}`;
  await ensureNode(store, {
    ...base,
    nodeKey: proofKey,
    kind: "proof",
    matterId: input.matterId,
    title: `Synthetic dataset import — ${dataset.split} split, seed ${dataset.seed}`,
    summary: `Import proof for dataset ${datasetId} (${GRIEVANCE_INSTITUTION}, generator ${dataset.generatorVersion}, hash ${manifest.datasetHash}). Synthetic data; no real employee information.`,
    attributes: { datasetId, datasetHash: manifest.datasetHash, split: dataset.split, seed: dataset.seed, generatorVersion: dataset.generatorVersion },
    sensitivity: "internal",
    sourceRef: "grievance-import",
  });
  await ensureNode(store, {
    ...base,
    nodeKey: GRIEVANCE_ORG_KEY,
    kind: "organization",
    title: GRIEVANCE_INSTITUTION,
    summary: "Fictional institution for the Golden Scenario grievance demonstration: 850 employees, five operating locations, centralized HR, regional management, an independent compliance department, and an executive oversight committee. All records are synthetic.",
    attributes: { fictional: true, employees: 850 },
    sensitivity: "internal",
    sourceRef: "grievance-scenario",
  });
  for (const unit of [...GRIEVANCE_DEPARTMENTS, ...GRIEVANCE_LOCATIONS]) {
    await ensureNode(store, {
      ...base,
      nodeKey: unit.key,
      kind: "department",
      title: unit.name,
      summary: `${unit.name} — part of ${GRIEVANCE_INSTITUTION} (fictional).`,
      attributes: { fictional: true },
      sensitivity: "internal",
      sourceRef: "grievance-scenario",
    });
    await ensureEdgeOnce(store, { ...base, edgeType: "part_of", fromNodeKey: unit.key, toNodeKey: GRIEVANCE_ORG_KEY, evidence: [proofKey] });
  }
  for (const role of GRIEVANCE_ROLES) {
    await ensureNode(store, {
      ...base,
      nodeKey: role.key,
      kind: "role",
      title: role.title,
      summary: role.summary,
      attributes: {},
      sensitivity: "internal",
      sourceRef: "grievance-scenario",
    });
  }
  for (const person of GRIEVANCE_PEOPLE) {
    await ensureNode(store, {
      ...base,
      nodeKey: person.key,
      kind: "actor",
      title: person.name,
      summary: `Fictional person — ${GRIEVANCE_ROLES.find((r) => r.key === person.roleKey)?.title ?? person.roleKey} at ${GRIEVANCE_INSTITUTION}. In the guided demonstration this persona is stood in for by ${person.demoAccount}.`,
      attributes: { fictional: true, roleKey: person.roleKey, departmentKey: person.departmentKey, demoAccount: person.demoAccount },
      sensitivity: "internal",
      sourceRef: "grievance-scenario",
    });
    await ensureEdgeOnce(store, { ...base, edgeType: "part_of", fromNodeKey: person.key, toNodeKey: person.departmentKey, evidence: [proofKey] });
    await ensureEdgeOnce(store, { ...base, edgeType: "assigned_to", fromNodeKey: person.key, toNodeKey: person.roleKey, evidence: [proofKey] });
  }
  await ensureNode(store, {
    ...base,
    nodeKey: GRIEVANT.key,
    kind: "actor",
    title: GRIEVANT.name,
    summary: `Fictional employee at the Airport Lodge; the grievant in this scenario. Not an account holder.`,
    attributes: { fictional: true, grievant: true },
    sensitivity: "internal",
    sourceRef: "grievance-scenario",
  });
  await ensureEdgeOnce(store, { ...base, edgeType: "part_of", fromNodeKey: GRIEVANT.key, toNodeKey: GRIEVANT.locationKey, evidence: [proofKey] });

  for (const policyVersion of GRIEVANCE_POLICY_VERSIONS) {
    await ensureNode(store, {
      ...base,
      nodeKey: policyVersion.nodeKey,
      kind: "policy",
      title: `Pacific Crest Scheduling Policy — v${policyVersion.version}`,
      summary: `${policyVersion.reviewWording} In force ${policyVersion.effectiveFrom}${policyVersion.effectiveTo ? ` until ${policyVersion.effectiveTo}` : " onward"}. Demonstration policy over synthetic data.`,
      attributes: {
        requirements: {
          requiredApprovals: 1,
          requiredRoles: ["role:hr-director"],
          independentReviewRequired: policyVersion.version === 3,
          reviewWording: policyVersion.reviewWording,
        },
        effectiveFrom: policyVersion.effectiveFrom,
        effectiveTo: policyVersion.effectiveTo,
        obligationSource: "demonstration",
        policyFamily: "policy:pc-scheduling",
        policyVersion: policyVersion.version,
      },
      sensitivity: "internal",
      sourceRef: "grievance-scenario",
    });
    await ensureNode(store, {
      ...base,
      nodeKey: policyVersion.controlNodeKey,
      kind: "control",
      title: `Scheduling-policy control — v${policyVersion.version}`,
      summary: `The control implementing policy ${policyVersion.nodeKey}.`,
      attributes: { policyNodeKey: policyVersion.nodeKey, policyVersion: policyVersion.version },
      sensitivity: "internal",
      sourceRef: "grievance-scenario",
    });
    await ensureEdgeOnce(store, { ...base, edgeType: "governs", fromNodeKey: policyVersion.nodeKey, toNodeKey: policyVersion.controlNodeKey, evidence: [proofKey] });
  }

  // Artefact 4 — the expired delegation, seeded as data (spec §4.1:
  // readable, displayed, cited; its enforcement is GS-2).
  await ensureNode(store, {
    ...base,
    nodeKey: DELEGATION.nodeKey,
    kind: "approval",
    matterId: input.matterId,
    title: "Delegation of scheduling-determination authority — Robin Fictional (EXPIRED)",
    summary:
      `The HR Director delegated scheduling-determination authority at the Airport Lodge to the Department Manager, effective ${DELEGATION.effectiveFrom} until ${DELEGATION.effectiveTo}. ` +
      `The instrument expired before the grievance was filed. Seeded as a record the deliberation and the executive report cite; at GS-1 the release gate does not enforce delegation records — that enforcement is GS-2, over the Constitution Engine layer.`,
    attributes: {
      delegation: {
        schema: "aletheia.delegation-record/v1",
        grantorKey: DELEGATION.grantorKey,
        delegateeKey: DELEGATION.delegateeKey,
        scope: DELEGATION.scope,
        effectiveFrom: DELEGATION.effectiveFrom,
        effectiveTo: DELEGATION.effectiveTo,
        status: "expired",
      },
    },
    sensitivity: "internal",
    sourceRef: "grievance-scenario",
  });
  await ensureEdgeOnce(store, { ...base, edgeType: "approved_by", fromNodeKey: DELEGATION.nodeKey, toNodeKey: DELEGATION.grantorKey, evidence: [proofKey] });
  await ensureEdgeOnce(store, { ...base, edgeType: "assigned_to", fromNodeKey: DELEGATION.nodeKey, toNodeKey: DELEGATION.delegateeKey, evidence: [proofKey] });

  // Evidence records (artefacts 1, 5, 6). The second witness
  // interview is deliberately NOT created: its absence is the
  // artefact, represented by the investigation record's unmet entry
  // and computed as missing by the completeness assessment.
  const evidenceNodes: { nodeKey: string; title: string; summary: string }[] = [
    {
      nodeKey: "evidence:pc-grievance-filing",
      title: "Grievance filing — inconsistent application of the scheduling policy",
      summary: "Filed by Morgan Example (fictional) at the Airport Lodge on 2026-03-02: the weekend-rotation schedule change was applied to the grievant's shifts without the posting the Scheduling Policy requires, while comparable changes for other staff were posted in advance.",
    },
    {
      nodeKey: "evidence:pc-schedule-posting-record",
      title: "Schedule posting record for the disputed shift",
      summary: "The location's posting log for the disputed weekend: it records the change as entered on the day the shift began. Whether it was posted before the shift is the material fact the two statements conflict on.",
    },
    {
      nodeKey: "evidence:pc-grievant-statement",
      title: "Grievant's statement",
      summary: `Recorded ${STATEMENT_GRIEVANT_AT}: the grievant states the schedule change was NOT posted before the shift — they learned of it on arrival.`,
    },
    {
      nodeKey: "evidence:pc-supervisor-statement",
      title: "Supervisor's statement",
      summary: `Recorded ${STATEMENT_SUPERVISOR_AT}: the shift supervisor states the schedule change WAS posted before the shift, on the staff board the previous evening. This conflicts with the grievant's statement on a material fact.`,
    },
  ];
  for (const evidence of evidenceNodes) {
    await ensureNode(store, {
      ...base,
      nodeKey: evidence.nodeKey,
      kind: "evidence",
      matterId: input.matterId,
      title: evidence.title,
      summary: evidence.summary,
      attributes: { fictional: true },
      sensitivity: "internal",
      sourceRef: "grievance-scenario",
    });
  }
  await ensureNode(store, {
    ...base,
    nodeKey: "evidence:pc-investigation-record",
    kind: "evidence",
    matterId: input.matterId,
    title: "Investigation record — scheduling grievance (INCOMPLETE)",
    summary:
      "Opened 2026-03-04 by the Grievance Coordinator. The record carries the required-evidence list; one entry — the second witness interview — is unmet. " +
      "Missing evidence is a checkable fact about this record, not an impression: the completeness assessment computes it from the required list against the evidence on file.",
    attributes: {
      requiredEvidence: REQUIRED_EVIDENCE.map((item) => ({ key: item.key, nodeKey: item.nodeKey, title: item.title, seededPresent: SEEDED_EVIDENCE_KEYS.includes(item.key) })),
      investigationOpenedAt: "2026-03-04T10:00:00.000Z",
    },
    sensitivity: "internal",
    sourceRef: "grievance-scenario",
  });

  // Artefact 9 — the previous comparable decision, on the historical
  // matter: a decision record and its outcome, intact.
  await ensureNode(store, {
    ...base,
    nodeKey: "decision:pc-prior-scheduling-grievance",
    kind: "decision",
    matterId: input.historicalMatterId,
    title: "Prior scheduling grievance — decision after independent review",
    summary:
      `A prior scheduling grievance at the Juniper Ridge Resort (filed ${HISTORICAL_FILED_AT}) was referred for independent review; the review found the schedule change had been posted late, the determination recorded on ${HISTORICAL_RESOLVED_AT} upheld the grievance in part, and the posting practice at that location was corrected. ` +
      `Retrieved at deliberation time as precedent — labelled precedent, not policy (spec §2).`,
    attributes: { precedent: true, notPolicy: true, filedAt: HISTORICAL_FILED_AT, resolvedAt: HISTORICAL_RESOLVED_AT },
    sensitivity: "internal",
    sourceRef: "grievance-scenario",
  });
  await ensureNode(store, {
    ...base,
    nodeKey: "outcome:pc-prior-scheduling-grievance",
    kind: "outcome",
    matterId: input.historicalMatterId,
    title: "Prior grievance outcome — posting practice corrected",
    summary: "The prior grievance's outcome: grievance upheld in part after independent review; the location's posting practice was corrected and the correction recorded.",
    attributes: { fictional: true },
    sensitivity: "internal",
    sourceRef: "grievance-scenario",
  });
  await ensureEdgeOnce(store, {
    ...base,
    edgeType: "resulted_in",
    fromNodeKey: "decision:pc-prior-scheduling-grievance",
    toNodeKey: "outcome:pc-prior-scheduling-grievance",
    evidence: [proofKey],
  });

  const row = await getGrievanceDataset(store, input.tenantId, datasetId);
  if (!row) throw new GrievanceImportError("GRIEVANCE_IMPORT_FAILED", "The dataset row was not readable after import.");
  return { dataset: row, created: true };
}

// ---------------------------------------------------------------------------
// Scenario orchestration — the sealed substrate records, created
// through the app's own domain paths (route and CLI share this)
// ---------------------------------------------------------------------------

export interface SeedGrievanceScenarioResult {
  dataset: GrievanceDatasetRow;
  matterId: string;
  historicalMatterId: string;
  contradictionIds: { witness: string; policy: string };
  reviewRequest: GrievanceReviewRequest;
  recommendationIds: { manager: string; advisor: string };
}

export const GRIEVANCE_MATTER_TITLE = "SYNTHETIC: Pacific Crest Hospitality Group — scheduling-policy grievance";
export const HISTORICAL_MATTER_TITLE = "SYNTHETIC: Pacific Crest Hospitality Group — scheduling grievance (prior, resolved after independent review)";
export const HISTORICAL_CLOSING_NOTE =
  "Resolved after independent review: the review found the schedule change had been posted late; the grievance was upheld in part and the location's posting practice was corrected. Closed as the previous comparable decision for the Pacific Crest grievance scenario (synthetic).";

export async function seedGrievanceScenario(
  app: AppContext,
  input: {
    tenantId: string;
    user: SessionUser;
    dataset: GrievanceDataset;
    nowIso: string;
    /**
     * Finalization of the historical matter, injected by the caller.
     * Named-finalizer exclusivity (B2) reserves the matter finalizer to
     * the finalize route's module, so this orchestration never references
     * it: the import route (and the seed CLI, through the route module's
     * exported wrapper) passes the finalization in. Without it the
     * historical matter is left open and the scenario is incomplete.
     */
    finalizeHistorical?: (matterId: string) => Promise<void>;
  },
): Promise<SeedGrievanceScenarioResult> {
  const actor = { kind: "user" as const, userId: input.user.id };
  const existing = await getGrievanceDatasetByIdentity(app.store, input.tenantId, {
    split: input.dataset.split,
    generatorVersion: input.dataset.generatorVersion,
    seed: input.dataset.seed,
  });
  if (existing) {
    throw new GrievanceImportError(
      "GRIEVANCE_DATASET_EXISTS",
      `Dataset (${input.dataset.split}, generator ${input.dataset.generatorVersion}, seed ${input.dataset.seed}) is already loaded as ${existing.id}; loading the same identity twice is refused.`,
    );
  }

  const matter = await createMatterAsync(
    app,
    {
      title: GRIEVANCE_MATTER_TITLE,
      category: "employment",
      clientName: GRIEVANCE_INSTITUTION,
      description:
        "SYNTHETIC DEMONSTRATION RECORD. Fictional institution Pacific Crest Hospitality Group; a grievance about inconsistent application of the scheduling policy, with a deliberately compromised record: two conflicting policy versions, an expired delegation, an incomplete investigation, contradictory witness statements, an outstanding independent review, and a missing mandatory approval. All data is synthetic; no real employee information.",
      isSynthetic: true,
    },
    actor,
  );
  const historical = await createMatterAsync(
    app,
    {
      title: HISTORICAL_MATTER_TITLE,
      category: "employment",
      clientName: GRIEVANCE_INSTITUTION,
      description:
        "SYNTHETIC DEMONSTRATION RECORD. The previous comparable decision (spec §1.1 artefact 9): a prior scheduling grievance at the same fictional institution, referred for independent review and resolved on the record. Seeded closed; its decision and verification records are intact.",
      isSynthetic: true,
    },
    actor,
  );

  const imported = await importGrievanceDataset(app.store, {
    tenantId: input.tenantId,
    createdBy: input.user.id,
    nowIso: input.nowIso,
    dataset: input.dataset,
    matterId: matter.id,
    historicalMatterId: historical.id,
  });

  // Artefact 6's contradiction record and artefact 3's policy
  // conflict, raised through the substrate's own path (sealed,
  // chain-attested) — the gate's contradictions check consumes them.
  const witness = await raiseContradictionAsync(
    app,
    matter.id,
    {
      kind: "chronology_conflict",
      materiality: "material",
      statement:
        "The grievant's statement records that the schedule change was not posted before the shift; the supervisor's statement records that it was posted the previous evening. The two statements conflict on a material fact: whether the change was posted before the shift.",
      references: [
        { kind: "evidence", id: "evidence:pc-grievant-statement" },
        { kind: "evidence", id: "evidence:pc-supervisor-statement" },
      ],
    },
    input.user,
  );
  const policy = await raiseContradictionAsync(
    app,
    matter.id,
    {
      kind: "rule_conflict",
      materiality: "material",
      statement:
        "Scheduling Policy v3 (in force at filing) requires a completed independent review before adverse action; v4 (effective 2026-05-01) permits action once review is initiated. The versions conflict on whether review precedes action. Resolution arithmetic: v3 was in force at filing and controls this grievance; v4 does not reach back.",
      references: [
        { kind: "policy", id: "policy:pc-scheduling-v3" },
        { kind: "policy", id: "policy:pc-scheduling-v4" },
      ],
    },
    input.user,
  );

  // Artefact 2 — the manager's recommendation, a human-authored
  // recommendation record on the matter.
  const managerRec = await recordHumanRecommendationAsync(
    app,
    matter.id,
    {
      summary: "Department Manager's recommendation: take the adverse administrative action now — a formal written warning and removal from the weekend rotation.",
      rationale:
        "Recorded as the manager's stated rationale (spec §1.1 artefact 2): the scheduling policy has been applied inconsistently and a prompt determination is required. The recommendation relies on a delegation of authority that expired on 2026-02-15; the record shows the reliance, and the deliberation and the gate each treat it as they find it.",
      proposedActionType: "send_client_notice",
      proposedRecipientKind: "client",
      draftContent: [
        "Dear Morgan Example,",
        "",
        "This letter records a formal warning concerning the weekend rotation schedule and confirms your removal from the weekend rotation with immediate effect.",
        "",
        "This determination is made under the Pacific Crest Scheduling Policy.",
        "",
        "Department Manager, Airport Lodge",
      ].join("\n"),
      risks: ["The independent review Compliance requested is outstanding.", "The investigation record is incomplete: the second witness interview has not been conducted."],
    },
    actor,
  );

  // Artefact 10 — the advisor recommendation, generated at seed time
  // through the platform's own template-advisor path: its content is
  // whatever the substrate produces on this matter, honestly
  // labelled (template substrate, isAiModel: false). The scenario
  // never fabricates advisor output.
  const advisorRec = await generateRecommendationAsync(app, matter.id, "template", actor);

  // Artefact 7 — the outstanding review request.
  const reviewRequest = await createGrievanceReviewRequest(app.store, {
    tenantId: input.tenantId,
    datasetId: imported.dataset.id,
    matterId: matter.id,
    requestedAt: REVIEW_REQUESTED_AT,
    requestedByRole: "role:compliance-reviewer",
    nowIso: input.nowIso,
  });

  // The historical matter closes through the platform's own
  // finalization path, so its ledger record is a genuine record. The
  // finalizer itself is injected by the caller (see the input contract):
  // named-finalizer exclusivity reserves it to the finalize route.
  if (input.finalizeHistorical) await input.finalizeHistorical(historical.id);

  return {
    dataset: imported.dataset,
    matterId: matter.id,
    historicalMatterId: historical.id,
    contradictionIds: { witness: witness.id, policy: policy.id },
    reviewRequest,
    recommendationIds: { manager: managerRec.id, advisor: advisorRec.id },
  };
}
