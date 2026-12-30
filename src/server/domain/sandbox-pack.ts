// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The Institutional Sandbox pack format (SB-1; SANDBOX-SPEC §§1, 5, 6).
// A pack is a versioned, seeded content set in the same form as the
// Section 10 financial dataset: a generator, a manifest, and a seed,
// loadable into an isolated sandbox session and resettable to its
// initialized state. The sandbox is scenario packs on the existing
// demo substrate — not a second platform — so this module adds the
// pack machinery only; sessions live in sandbox-session.ts.
//
// Determinism follows financial-dataset.ts exactly: splitmix32, one
// stream per purpose, seeded from (seed, stream name). Same (pack
// version, seed) → byte-identical initial state and pack hash.
//
// Ground truth (which historical decisions are deficient, and how) is
// assigned BY CONSTRUCTION in the pack definition and returned in its
// own structure, isolated from the operational records — the Section
// 10 label-isolation invariant. Labels never travel in the records a
// session operates on.
//
// Binding rules enforced at validation: every participant is
// fictional and carries the synthetic marking; baseline metrics are
// counts computed from the pack's own records, never authored
// figures; the M0-quarantine field names (Pattern Integrity Score,
// Compliance Load Index, "fractal indexing") are refused at
// validation, so no pack can carry them into a session.

import { canonicalize } from "../../../core/canonical.js";
import { sha256Hex } from "../crypto/hash.js";

export const SANDBOX_PACK_SCHEMA = "aletheia.sandbox-pack/v1";
export const SANDBOX_PACK_GENERATOR_VERSION = "1.0.0";

// ---------------------------------------------------------------------------
// Pack definition — the authored content set
// ---------------------------------------------------------------------------

export interface SandboxDepartment {
  key: string;
  name: string;
}

export interface SandboxPersonnel {
  name: string;
  role: string;
  /** Must be true; validation refuses any entry without the marking. */
  synthetic: boolean;
}

export interface SandboxAuthority {
  propose: string[];
  approve: string[];
  execute: string[];
  review: string[];
  note?: string;
}

export interface SandboxPolicyVersion {
  version: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  superseded: boolean;
  note?: string;
}

export interface SandboxPolicy {
  id: string;
  versions: SandboxPolicyVersion[];
}

export interface SandboxProcedure {
  id: string;
  title: string;
}

export interface SandboxHistoricalDecision {
  id: string;
  title: string;
  policyId: string;
  policyVersion: string;
  decidedAt: string;
  summary: string;
}

/** Ground truth for one historical decision, assigned by construction
 * in the definition and kept isolated from the operational records. */
export interface SandboxGroundTruth {
  decisionId: string;
  deficient: boolean;
  deficiencyClass: string | null;
  note: string;
}

export interface SandboxEvidenceItem {
  id: string;
  title: string;
  relatedDecisionId: string | null;
}

export interface SandboxChallenge {
  id: string;
  title: string;
  description: string;
}

/** The record collections a baseline metric may count over. A metric
 * defined over anything else is not a count over pack records and is
 * refused at validation. */
export const SANDBOX_RECORD_COLLECTIONS = [
  "departments",
  "personnel",
  "policies",
  "policyVersions",
  "procedures",
  "historicalDecisions",
  "evidence",
  "challenges",
] as const;
export type SandboxRecordCollection = (typeof SANDBOX_RECORD_COLLECTIONS)[number];

export interface SandboxBaselineMetricDefinition {
  id: string;
  label: string;
  /** Only "count" is a baseline metric; anything else is refused. */
  kind: string;
  collection: string;
  whereField?: string;
  whereEquals?: string;
}

/** Set when a pack wraps an existing dataset instead of authoring one
 * (the Alder Creek wrap of the Section 10 dataset, SANDBOX-SPEC §1). */
export interface SandboxDatasetWrap {
  datasetSchema: string;
  generatorVersion: string;
  institution: string;
  orgKey: string;
}

export interface SandboxPackDefinition {
  packId: string;
  /** Labelled fictional, e.g. "Meridian State University (fictional)". */
  displayName: string;
  version: string;
  synthetic: true;
  departments: SandboxDepartment[];
  personnel: SandboxPersonnel[];
  authority: SandboxAuthority;
  policies: SandboxPolicy[];
  procedures: SandboxProcedure[];
  historicalDecisions: SandboxHistoricalDecision[];
  groundTruth: SandboxGroundTruth[];
  evidence: SandboxEvidenceItem[];
  challenges: SandboxChallenge[];
  baselineMetricDefinitions: SandboxBaselineMetricDefinition[];
  datasetWrap?: SandboxDatasetWrap;
}

// ---------------------------------------------------------------------------
// Generated pack — operational records, isolated ground truth, manifest
// ---------------------------------------------------------------------------

export interface SandboxPackRecords {
  departments: SandboxDepartment[];
  personnel: (SandboxPersonnel & { id: string })[];
  authority: SandboxAuthority;
  policies: SandboxPolicy[];
  policyVersions: (SandboxPolicyVersion & { policyId: string })[];
  procedures: SandboxProcedure[];
  historicalDecisions: (SandboxHistoricalDecision & { recordedAt: string })[];
  evidence: (SandboxEvidenceItem & { recordedAt: string })[];
  challenges: SandboxChallenge[];
}

export interface SandboxBaselineMetric {
  id: string;
  label: string;
  value: number;
}

export interface SandboxPackManifest {
  schema: typeof SANDBOX_PACK_SCHEMA;
  generatorVersion: string;
  packId: string;
  packVersion: string;
  seed: number;
  isSyntheticData: true;
  recordCounts: Record<string, number>;
  baselineMetrics: SandboxBaselineMetric[];
  packHash: string;
}

export interface SandboxPack {
  schema: typeof SANDBOX_PACK_SCHEMA;
  generatorVersion: string;
  packId: string;
  packVersion: string;
  seed: number;
  records: SandboxPackRecords;
  /** Isolated from `records` by construction; never merged into them. */
  groundTruth: SandboxGroundTruth[];
  manifest: SandboxPackManifest;
}

// ---------------------------------------------------------------------------
// Seeded PRNG — splitmix32 streams, one per purpose (as financial-dataset.ts)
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

// ---------------------------------------------------------------------------
// Validation — structural refusals (SANDBOX-SPEC §§1, 5)
// ---------------------------------------------------------------------------

/** M0-quarantine field names, normalized (lowercase, alphanumerics
 * only) so hyphenated or spaced spellings are caught as well. */
const M0_QUARANTINE_KEYS = ["patternintegrity", "complianceload", "fractalindexing"];

function findQuarantinedKeys(value: unknown, path: string, problems: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => findQuarantinedKeys(item, `${path}[${i}]`, problems));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (M0_QUARANTINE_KEYS.some((q) => normalized.includes(q))) {
        problems.push(`field name "${key}" at ${path} is an M0-quarantine artefact and is refused`);
      }
      findQuarantinedKeys(child, `${path}.${key}`, problems);
    }
  }
}

/** Structural validation of a pack definition. Returns the list of
 * problems (empty when the definition is loadable). generatePack
 * refuses any definition with problems. */
export function validatePackDefinition(definition: SandboxPackDefinition): string[] {
  const problems: string[] = [];
  if (!definition.packId) problems.push("packId is required");
  if (!definition.displayName) problems.push("displayName is required");
  if (definition.displayName && !definition.displayName.includes("(fictional)")) {
    problems.push(`displayName "${definition.displayName}" is not labelled fictional`);
  }
  if (!definition.version) problems.push("version is required");
  if (definition.synthetic !== true) problems.push("the pack definition itself must carry the synthetic marking");

  for (const person of definition.personnel) {
    if (person.synthetic !== true) {
      problems.push(`personnel entry "${person.name}" lacks the synthetic marking`);
    }
  }

  for (const metric of definition.baselineMetricDefinitions) {
    if (metric.kind !== "count" || !(SANDBOX_RECORD_COLLECTIONS as readonly string[]).includes(metric.collection)) {
      problems.push(`baseline metric "${metric.id}" is not defined as a count over pack records`);
    }
  }

  const supersededVersions = new Set<string>();
  for (const policy of definition.policies) {
    for (const version of policy.versions) {
      if (version.superseded) supersededVersions.add(`${policy.id}@${version.version}`);
    }
  }
  if (definition.policies.length > 0 && supersededVersions.size === 0) {
    problems.push("the pack carries no superseded policy version");
  }

  if (definition.historicalDecisions.length > 0) {
    const underSuperseded = definition.historicalDecisions.some((d) => supersededVersions.has(`${d.policyId}@${d.policyVersion}`));
    if (!underSuperseded) {
      problems.push("no historical decision was decided under a superseded policy version");
    }
    const decisionIds = new Set(definition.historicalDecisions.map((d) => d.id));
    for (const truth of definition.groundTruth) {
      if (!decisionIds.has(truth.decisionId)) {
        problems.push(`ground truth names unknown historical decision "${truth.decisionId}"`);
      }
    }
    for (const decision of definition.historicalDecisions) {
      if (!definition.groundTruth.some((t) => t.decisionId === decision.id)) {
        problems.push(`historical decision "${decision.id}" has no ground-truth assignment`);
      }
    }
  }

  findQuarantinedKeys(definition, "definition", problems);
  return problems;
}

// ---------------------------------------------------------------------------
// Generation — records first, ground truth isolated, manifest last
// ---------------------------------------------------------------------------

function countOver(records: SandboxPackRecords, metric: SandboxBaselineMetricDefinition): number {
  const collection = records[metric.collection as SandboxRecordCollection] as unknown as Record<string, unknown>[];
  if (!metric.whereField) return collection.length;
  return collection.filter((record) => String(record[metric.whereField as string]) === metric.whereEquals).length;
}

export function generatePack(definition: SandboxPackDefinition, seed: number): SandboxPack {
  const problems = validatePackDefinition(definition);
  if (problems.length > 0) {
    throw new Error(`sandbox pack "${definition.packId}" failed validation: ${problems.join("; ")}`);
  }
  const rand = rng(seed, `sandbox-pack:${definition.packId}`);
  const baseMs = Date.parse("2026-01-01T00:00:00.000Z");
  const dayMs = 24 * 60 * 60 * 1000;
  const recordedAt = () => new Date(baseMs + intBelow(rand, 150) * dayMs + intBelow(rand, 24) * 60 * 60 * 1000).toISOString();

  const records: SandboxPackRecords = {
    departments: definition.departments.map((d) => ({ ...d })),
    personnel: definition.personnel.map((p, i) => ({ ...p, id: `person:${definition.packId}-${String(i + 1).padStart(3, "0")}` })),
    authority: {
      propose: [...definition.authority.propose],
      approve: [...definition.authority.approve],
      execute: [...definition.authority.execute],
      review: [...definition.authority.review],
      ...(definition.authority.note ? { note: definition.authority.note } : {}),
    },
    policies: definition.policies.map((p) => ({ id: p.id, versions: p.versions.map((v) => ({ ...v })) })),
    policyVersions: definition.policies.flatMap((p) => p.versions.map((v) => ({ ...v, policyId: p.id }))),
    procedures: definition.procedures.map((p) => ({ ...p })),
    historicalDecisions: definition.historicalDecisions.map((d) => ({ ...d, recordedAt: recordedAt() })),
    evidence: definition.evidence.map((e) => ({ ...e, recordedAt: recordedAt() })),
    challenges: definition.challenges.map((c) => ({ ...c })),
  };

  const baselineMetrics: SandboxBaselineMetric[] = definition.baselineMetricDefinitions.map((metric) => ({
    id: metric.id,
    label: metric.label,
    value: countOver(records, metric),
  }));

  const recordCounts: Record<string, number> = {};
  for (const collection of SANDBOX_RECORD_COLLECTIONS) {
    recordCounts[collection] = (records[collection] as unknown[]).length;
  }
  recordCounts["authority"] = 1;

  const groundTruth = definition.groundTruth.map((t) => ({ ...t }));
  const packHash = sha256Hex(
    canonicalize({
      schema: SANDBOX_PACK_SCHEMA,
      generatorVersion: SANDBOX_PACK_GENERATOR_VERSION,
      packId: definition.packId,
      packVersion: definition.version,
      seed,
      records,
      groundTruth,
      baselineMetrics,
    }),
  );

  const manifest: SandboxPackManifest = {
    schema: SANDBOX_PACK_SCHEMA,
    generatorVersion: SANDBOX_PACK_GENERATOR_VERSION,
    packId: definition.packId,
    packVersion: definition.version,
    seed,
    isSyntheticData: true,
    recordCounts,
    baselineMetrics,
    packHash,
  };
  return {
    schema: SANDBOX_PACK_SCHEMA,
    generatorVersion: SANDBOX_PACK_GENERATOR_VERSION,
    packId: definition.packId,
    packVersion: definition.version,
    seed,
    records,
    groundTruth,
    manifest,
  };
}
