// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Control Libraries and Evidence Coverage Mapping (RFC-098).
//
// A control is a promise the institution makes about itself — "redaction
// is reviewed before any release", "the final decision is ledgered". This
// module keeps the library of those promises and, per matter, *computes*
// which of them are actually evidenced by objects in the matter's record
// and which are missing.
//
// Computation only (the RFC's central invariant): coverage is derived from
// the matter's own record tables at read time. It is never stored, and
// there is no write path anywhere — in this module, in the routes, or in
// the schema — that marks a control satisfied. A control whose evidence
// object types have no objects in the matter is missing by construction.
//
// Framework references: each control may carry mapping references to
// external frameworks (EU AI Act articles, NIST AI RMF functions and
// categories, ISO/IEC 42001 clauses). A mapping reference is a pointer a
// reviewer can follow; it is not a certification, a conformity finding,
// or a claim that the control satisfies the referenced provision. Every
// coverage projection carries that statement verbatim (COVERAGE_NOTICE).
//
// Definitions are append-only: the table refuses UPDATE/DELETE in the
// database (migrations 026 / pg 032), this module exposes no update or
// delete, and a control is corrected by adding a new control key.
//
// Sequencing note: RFC-098 was originally sequenced with the credibility
// framework's resumption. Demo's later orders — "integrate all" for the
// RFC-076–110 tranche (2026-12-05) and the product-completeness directive
// (2026-12-06) — supersede that hold; the former hold is flagged here and
// in INTEGRATION-STATE.md, as recorded.

import type { Store } from "../db/store.js";
import { recordHash, sha256Hex } from "../crypto/hash.js";
import { newId } from "../util.js";

/** The standing statement every coverage view carries (RFC-098 honest-labelling rule). */
export const COVERAGE_NOTICE =
  "Coverage is computed from this matter's own records. It is not certification, endorsement, or a review finding, and a framework reference on a control is a mapping pointer, not a claim that the control satisfies that provision.";

export interface ControlFrameworkRef {
  framework: string;
  reference: string;
}

export interface ControlDefinition {
  controlId: string;
  tenantId: string;
  controlKey: string;
  name: string;
  description: string;
  evidenceObjectTypes: string[];
  frameworkRefs: ControlFrameworkRef[];
  origin: "standard" | "institution";
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

export interface ControlEvidence {
  objectType: string;
  objectId: string;
  evidenceHash: string;
}

export interface SatisfiedControl {
  controlId: string;
  controlKey: string;
  evidence: ControlEvidence[];
  evidenceCount: number;
}

export interface MissingControl {
  controlId: string;
  controlKey: string;
  /** The record types that would evidence this control — the worklist entry. */
  evidenceObjectTypes: string[];
}

export interface MatterControlCoverage {
  matterId: string;
  tenantId: string;
  requiredControlIds: string[];
  satisfied: SatisfiedControl[];
  missing: MissingControl[];
  computedAt: string;
  notice: string;
}

export class ControlLibraryError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ControlLibraryError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Evidence object types: the closed set of matter-record types a control
// may name. Each entry knows the table that holds the records and the
// column carrying the record's own hash. Three types carry no stored hash
// column; their evidence hash is computed deterministically at coverage
// time from the record's stored fields (see COMPUTED_HASH_TYPES).
// ---------------------------------------------------------------------------

interface EvidenceSource {
  table: string;
  hashColumn: string | null;
  /** Timestamp column for newest-first ordering; not every record table calls it created_at. */
  orderColumn?: string;
  /** Extra columns folded into the computed hash for hash-less types. */
  hashParts?: readonly string[];
}

export const EVIDENCE_SOURCES: Readonly<Record<string, EvidenceSource>> = Object.freeze({
  approval: { table: "approvals", hashColumn: "record_hash" },
  consent: { table: "consents", hashColumn: "record_hash" },
  redaction_review: { table: "redaction_reviews", hashColumn: "record_hash" },
  gate_evaluation: { table: "gate_evaluations", hashColumn: "envelope_hash", orderColumn: "evaluated_at" },
  export_receipt: { table: "export_receipts", hashColumn: "envelope_hash" },
  ledger_record: { table: "ledger_records", hashColumn: "envelope_hash" },
  verification_manifest: { table: "manifests", hashColumn: "envelope_hash" },
  replay_verification: { table: "replay_verifications", hashColumn: "envelope_hash" },
  recommendation: { table: "recommendations", hashColumn: "record_hash" },
  retrieval_snapshot: { table: "retrieval_snapshots", hashColumn: "record_hash" },
  contradiction_record: { table: "contradiction_records", hashColumn: "record_hash" },
  contradiction_disposition: { table: "contradiction_dispositions", hashColumn: "record_hash" },
  manual_path_selection: { table: "manual_path_selections", hashColumn: "record_hash" },
  dissent_override: { table: "dissent_overrides", hashColumn: "record_hash" },
  legal_analysis: { table: "legal_analyses", hashColumn: "record_hash" },
  release_preflight: { table: "release_preflights", hashColumn: "evaluated_snapshot_hash" },
  action_proposal: { table: "action_proposals", hashColumn: null, hashParts: ["proposed_action", "status", "created_at"] },
  refused_action_record: { table: "refused_action_records", hashColumn: null, hashParts: ["attempted_action", "reasons", "occurred_at"] },
});

export const EVIDENCE_OBJECT_TYPES: readonly string[] = Object.freeze(Object.keys(EVIDENCE_SOURCES));

const MAX_EVIDENCE_PER_CONTROL = 25;

// ---------------------------------------------------------------------------
// The standard library: the controls every institution starts with. Each
// is evidenced only by record types the Proof Spine actually produces.
// Framework references are mapping pointers (see the header note).
// ---------------------------------------------------------------------------

interface StandardControl {
  controlKey: string;
  name: string;
  description: string;
  evidenceObjectTypes: string[];
  frameworkRefs: ControlFrameworkRef[];
}

export const STANDARD_CONTROLS: readonly StandardControl[] = Object.freeze([
  {
    controlKey: "named-human-approval",
    name: "Named human approval recorded",
    description: "A release may proceed only on approvals recorded by named human reviewers; the approval records are part of the matter's evidence.",
    evidenceObjectTypes: ["approval"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 14 — Human oversight" },
      { framework: "NIST AI RMF", reference: "GOVERN 2.1 — Roles and responsibilities" },
      { framework: "ISO/IEC 42001", reference: "Clause 5.3 — Organizational roles, responsibilities and authorities" },
    ],
  },
  {
    controlKey: "consent-basis-recorded",
    name: "Consent basis recorded",
    description: "The consent basis for handling the matter is recorded as a sealed record before release is considered.",
    evidenceObjectTypes: ["consent"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 26 — Obligations of deployers" },
      { framework: "ISO/IEC 42001", reference: "Clause 7.5 — Documented information" },
    ],
  },
  {
    controlKey: "redaction-reviewed",
    name: "Redaction reviewed before release",
    description: "A redaction review of the exact release payload is recorded by a reviewer other than the proposer.",
    evidenceObjectTypes: ["redaction_review"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 13 — Transparency and provision of information to deployers" },
      { framework: "ISO/IEC 42001", reference: "Clause 7.5 — Documented information" },
    ],
  },
  {
    controlKey: "gate-evaluation-on-record",
    name: "Gate evaluation on record",
    description: "Every release decision is a recorded gate evaluation: the deterministic gate's checks, reasons, and outcome, signed and stored.",
    evidenceObjectTypes: ["gate_evaluation"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 9 — Risk management system" },
      { framework: "NIST AI RMF", reference: "MEASURE 2.6 — AI system performance or assurance criteria are measured" },
      { framework: "ISO/IEC 42001", reference: "Clause 8.2 — AI system impact assessment" },
    ],
  },
  {
    controlKey: "decision-replayable",
    name: "Decision replayable from its record",
    description: "A recorded gate decision can be re-run from its stored inputs and the replay itself is recorded, so the decision can be checked long after the fact.",
    evidenceObjectTypes: ["replay_verification"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 12 — Record-keeping" },
      { framework: "EU AI Act", reference: "Article 19 — Logs" },
      { framework: "ISO/IEC 42001", reference: "Clause 7.5 — Documented information" },
    ],
  },
  {
    controlKey: "release-evidence-packaged",
    name: "Release evidence packaged and receipted",
    description: "What left the institution is fixed in a verification manifest and an export receipt, so the released package can be verified offline.",
    evidenceObjectTypes: ["export_receipt", "verification_manifest"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 12 — Record-keeping" },
      { framework: "NIST AI RMF", reference: "GOVERN 1.1 — Legal and regulatory requirements are understood, managed and documented" },
      { framework: "ISO/IEC 42001", reference: "Clause 9.1 — Monitoring, measurement, analysis and evaluation" },
    ],
  },
  {
    controlKey: "final-decision-ledgered",
    name: "Final decision entered in the signed ledger",
    description: "The matter's final decision is written to the signed ledger chain, binding the decision to the records it rests on.",
    evidenceObjectTypes: ["ledger_record"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 19 — Logs" },
      { framework: "ISO/IEC 42001", reference: "Clause 7.5 — Documented information" },
    ],
  },
  {
    controlKey: "advice-provenance-kept",
    name: "Advice provenance kept",
    description: "Every recommendation records which advisor produced it and the exact retrieval set it was given, so advice can be weighed rather than trusted.",
    evidenceObjectTypes: ["recommendation", "retrieval_snapshot"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 13 — Transparency and provision of information to deployers" },
      { framework: "NIST AI RMF", reference: "MAP — Context and provenance of AI outputs" },
    ],
  },
  {
    controlKey: "contradictions-dispositioned",
    name: "Material contradictions dispositioned",
    description: "A material contradiction is raised as a record and carries a recorded disposition — resolved, preserved as dissent, or overridden with the original wording kept.",
    evidenceObjectTypes: ["contradiction_record", "contradiction_disposition"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 9 — Risk management system" },
      { framework: "NIST AI RMF", reference: "MANAGE 4.1 — Post-deployment monitoring and incident response" },
      { framework: "ISO/IEC 42001", reference: "Clause 10.2 — Nonconformity and corrective action" },
    ],
  },
  {
    controlKey: "refusals-visible-to-audit",
    name: "Refusals visible to audit",
    description: "Every denied consequential action is written once, at the moment of refusal, into the append-only refusal record an auditor can read.",
    evidenceObjectTypes: ["refused_action_record"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 73 — Reporting of serious incidents" },
      { framework: "NIST AI RMF", reference: "MANAGE 4.1 — Post-deployment monitoring and incident response" },
      { framework: "ISO/IEC 42001", reference: "Clause 10.2 — Nonconformity and corrective action" },
    ],
  },
  {
    controlKey: "minimum-sufficient-step-proposed",
    name: "Smallest sufficient step proposed first",
    description: "Before any governed send, the smallest preparatory step is proposed and decided on the record; a proposal never names the governed send itself.",
    evidenceObjectTypes: ["action_proposal"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 14 — Human oversight" },
      { framework: "ISO/IEC 42001", reference: "Clause 6.1 — Actions to address risks and opportunities" },
    ],
  },
  {
    controlKey: "release-rehearsed",
    name: "Release rehearsed before it is run",
    description: "A preflight runs the gate's own checks against the action as it stands and records the predicted blockers, without authorizing anything.",
    evidenceObjectTypes: ["release_preflight"],
    frameworkRefs: [
      { framework: "EU AI Act", reference: "Article 9 — Risk management system" },
      { framework: "NIST AI RMF", reference: "MEASURE 2.6 — AI system performance or assurance criteria are measured" },
    ],
  },
]);

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const CONTROL_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_NAME = 200;
const MAX_DESCRIPTION = 2000;
const MAX_TYPES = 10;
const MAX_FRAMEWORK_REFS = 20;
const MAX_FRAMEWORK = 100;
const MAX_REFERENCE = 300;

function requireText(value: unknown, code: string, field: string, max: number): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length === 0) throw new ControlLibraryError(code, `${field} is required.`);
  if (text.length > max) throw new ControlLibraryError(code, `${field} exceeds ${max} characters.`);
  return text;
}

export interface CreateControlInput {
  tenantId: string;
  controlKey: string;
  name: string;
  description: string;
  evidenceObjectTypes: string[];
  frameworkRefs: ControlFrameworkRef[];
  createdBy: string;
  nowIso: string;
}

/** Validate a control definition for writing. Pure: the same checks run for the standard library and for institution controls. */
export function validateControlInput(input: CreateControlInput): CreateControlInput {
  if (typeof input.controlKey !== "string" || !CONTROL_KEY_PATTERN.test(input.controlKey) || input.controlKey.length > 100) {
    throw new ControlLibraryError("CONTROL_KEY_INVALID", "controlKey must be a lowercase slug of letters, digits and hyphens, at most 100 characters.");
  }
  if (!Array.isArray(input.evidenceObjectTypes) || input.evidenceObjectTypes.length === 0) {
    throw new ControlLibraryError("CONTROL_EVIDENCE_TYPES_REQUIRED", "A control must name at least one evidence object type; a control nothing can evidence is a slogan, not a control.");
  }
  if (input.evidenceObjectTypes.length > MAX_TYPES) {
    throw new ControlLibraryError("CONTROL_EVIDENCE_TYPES_TOO_MANY", `A control names at most ${MAX_TYPES} evidence object types.`);
  }
  const types = [...new Set(input.evidenceObjectTypes)];
  for (const type of types) {
    if (!(EVIDENCE_OBJECT_TYPES as readonly string[]).includes(type)) {
      throw new ControlLibraryError("CONTROL_EVIDENCE_TYPE_UNKNOWN", `Unknown evidence object type "${String(type)}". Known types: ${EVIDENCE_OBJECT_TYPES.join(", ")}.`);
    }
  }
  if (!Array.isArray(input.frameworkRefs) || input.frameworkRefs.length > MAX_FRAMEWORK_REFS) {
    throw new ControlLibraryError("CONTROL_FRAMEWORK_REFS_TOO_MANY", `A control carries at most ${MAX_FRAMEWORK_REFS} framework references.`);
  }
  const refs = (input.frameworkRefs ?? []).map((ref) => ({
    framework: requireText(ref?.framework, "CONTROL_FRAMEWORK_INVALID", "Each framework reference's framework", MAX_FRAMEWORK),
    reference: requireText(ref?.reference, "CONTROL_FRAMEWORK_INVALID", "Each framework reference's reference", MAX_REFERENCE),
  }));
  return {
    tenantId: requireText(input.tenantId, "CONTROL_TENANT_REQUIRED", "tenantId", 200),
    controlKey: input.controlKey,
    name: requireText(input.name, "CONTROL_NAME_REQUIRED", "name", MAX_NAME),
    description: requireText(input.description, "CONTROL_DESCRIPTION_REQUIRED", "description", MAX_DESCRIPTION),
    evidenceObjectTypes: types,
    frameworkRefs: refs,
    createdBy: requireText(input.createdBy, "CONTROL_ACTOR_REQUIRED", "createdBy", 200),
    nowIso: input.nowIso,
  };
}

// ---------------------------------------------------------------------------
// Library reads and writes
// ---------------------------------------------------------------------------

const CONTROL_COLUMNS =
  "id, tenant_id AS \"tenantId\", control_key AS \"controlKey\", name, description, evidence_object_types AS \"evidenceObjectTypes\", framework_refs AS \"frameworkRefs\", origin, record_hash AS \"recordHash\", created_by AS \"createdBy\", created_at AS \"createdAt\"";

interface ControlRow {
  id: string;
  tenantId: string;
  controlKey: string;
  name: string;
  description: string;
  evidenceObjectTypes: string;
  frameworkRefs: string;
  origin: string;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

function parseControl(row: ControlRow): ControlDefinition {
  let types: unknown;
  let refs: unknown;
  try {
    types = JSON.parse(row.evidenceObjectTypes);
    refs = JSON.parse(row.frameworkRefs);
  } catch {
    throw new ControlLibraryError("CONTROL_RECORD_CORRUPT", `Stored control ${row.id} has unparseable JSON fields.`);
  }
  if (!Array.isArray(types) || types.some((t) => typeof t !== "string") || !Array.isArray(refs)) {
    throw new ControlLibraryError("CONTROL_RECORD_CORRUPT", `Stored control ${row.id} has malformed fields.`);
  }
  return {
    controlId: row.id,
    tenantId: row.tenantId,
    controlKey: row.controlKey,
    name: row.name,
    description: row.description,
    evidenceObjectTypes: types as string[],
    frameworkRefs: refs as ControlFrameworkRef[],
    origin: row.origin as ControlDefinition["origin"],
    recordHash: row.recordHash,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

async function insertControl(store: Store, input: CreateControlInput, origin: ControlDefinition["origin"]): Promise<ControlDefinition> {
  const controlId = newId("control");
  const hash = recordHash({
    tenantId: input.tenantId,
    controlKey: input.controlKey,
    name: input.name,
    description: input.description,
    evidenceObjectTypes: input.evidenceObjectTypes,
    frameworkRefs: input.frameworkRefs,
    origin,
  });
  await store.run(
    "INSERT INTO control_library (id, tenant_id, control_key, name, description, evidence_object_types, framework_refs, origin, record_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    controlId,
    input.tenantId,
    input.controlKey,
    input.name,
    input.description,
    JSON.stringify(input.evidenceObjectTypes),
    JSON.stringify(input.frameworkRefs),
    origin,
    hash,
    input.createdBy,
    input.nowIso,
  );
  const row = await store.get<ControlRow>(`SELECT ${CONTROL_COLUMNS} FROM control_library WHERE id = ?`, controlId);
  if (!row) throw new ControlLibraryError("CONTROL_RECORD_CORRUPT", "The control was written but could not be read back.");
  return parseControl(row);
}

/**
 * Seed the standard library for a tenant that does not have it yet.
 * Idempotent: existing controls (by key) are left untouched, so an
 * institution's own control with a standard key is never overwritten.
 */
export async function ensureStandardControls(store: Store, tenantId: string, nowIso: string): Promise<void> {
  const existing = await store.all<{ control_key: string }>("SELECT control_key FROM control_library WHERE tenant_id = ?", tenantId);
  const present = new Set(existing.map((r) => r.control_key));
  for (const control of STANDARD_CONTROLS) {
    if (present.has(control.controlKey)) continue;
    await insertControl(
      store,
      validateControlInput({
        tenantId,
        controlKey: control.controlKey,
        name: control.name,
        description: control.description,
        evidenceObjectTypes: [...control.evidenceObjectTypes],
        frameworkRefs: control.frameworkRefs.map((r) => ({ ...r })),
        createdBy: "system",
        nowIso,
      }),
      "standard",
    );
  }
}

/** The tenant's full library — standard controls plus its own — in key order. Seeds the standard library on first read. */
export async function listControls(store: Store, tenantId: string, nowIso: string): Promise<ControlDefinition[]> {
  await ensureStandardControls(store, tenantId, nowIso);
  const rows = await store.all<ControlRow>(`SELECT ${CONTROL_COLUMNS} FROM control_library WHERE tenant_id = ? ORDER BY control_key`, tenantId);
  return rows.map(parseControl);
}

/** Add an institution control. Refuses a key the tenant already holds: definitions are corrected by adding a new key, never by rewriting. */
export async function createControl(store: Store, rawInput: CreateControlInput): Promise<ControlDefinition> {
  const input = validateControlInput(rawInput);
  await ensureStandardControls(store, input.tenantId, input.nowIso);
  const existing = await store.get<{ id: string }>("SELECT id FROM control_library WHERE tenant_id = ? AND control_key = ?", input.tenantId, input.controlKey);
  if (existing) {
    throw new ControlLibraryError("CONTROL_KEY_TAKEN", `This institution already has a control with key "${input.controlKey}". Control definitions are append-only: add the corrected control under a new key.`);
  }
  return insertControl(store, input, "institution");
}

// ---------------------------------------------------------------------------
// Coverage: computed from the matter's own records, never stored.
// ---------------------------------------------------------------------------

async function evidenceForType(store: Store, matterId: string, objectType: string): Promise<ControlEvidence[]> {
  const source = EVIDENCE_SOURCES[objectType];
  if (!source) return [];
  if (source.hashColumn) {
    const rows = await store.all<{ id: string; h: string }>(
      `SELECT id, ${source.hashColumn} AS "h" FROM ${source.table} WHERE matter_id = ? ORDER BY ${source.orderColumn ?? "created_at"}, id LIMIT ${MAX_EVIDENCE_PER_CONTROL}`,
      matterId,
    );
    return rows.map((r) => ({ objectType, objectId: r.id, evidenceHash: r.h }));
  }
  const parts = source.hashParts ?? [];
  const columns = ["id", ...parts].join(", ");
  // Hash-less record tables do not all carry created_at (refused action
  // records carry occurred_at), so the computed-hash branch orders by id.
  const rows = await store.all<Record<string, unknown>>(`SELECT ${columns} FROM ${source.table} WHERE matter_id = ? ORDER BY id LIMIT ${MAX_EVIDENCE_PER_CONTROL}`, matterId);
  return rows.map((r) => ({
    objectType,
    objectId: String(r["id"]),
    evidenceHash: sha256Hex([objectType, String(r["id"]), ...parts.map((p) => String(r[p] ?? ""))].join("\n")),
  }));
}

async function countForType(store: Store, matterId: string, objectType: string): Promise<number> {
  const source = EVIDENCE_SOURCES[objectType];
  if (!source) return 0;
  const row = await store.get<{ n: number | string }>(`SELECT COUNT(*) AS "n" FROM ${source.table} WHERE matter_id = ?`, matterId);
  return Number(row?.n ?? 0);
}

/**
 * Compute one matter's coverage against the tenant's whole library.
 * A control is satisfied exactly when at least one object of at least one
 * of its evidence object types exists in the matter's record; otherwise
 * it is missing, with the types that would evidence it named. Nothing is
 * written by this function except the standard-library seeding listControls
 * performs — coverage itself has no write path.
 */
export async function computeMatterCoverage(store: Store, tenantId: string, matterId: string, nowIso: string): Promise<MatterControlCoverage> {
  const controls = await listControls(store, tenantId, nowIso);
  const satisfied: SatisfiedControl[] = [];
  const missing: MissingControl[] = [];
  for (const control of controls) {
    const evidence: ControlEvidence[] = [];
    let evidenceCount = 0;
    for (const objectType of control.evidenceObjectTypes) {
      evidenceCount += await countForType(store, matterId, objectType);
      if (evidence.length < MAX_EVIDENCE_PER_CONTROL) {
        const found = await evidenceForType(store, matterId, objectType);
        evidence.push(...found.slice(0, MAX_EVIDENCE_PER_CONTROL - evidence.length));
      }
    }
    if (evidenceCount > 0) {
      satisfied.push({ controlId: control.controlId, controlKey: control.controlKey, evidence, evidenceCount });
    } else {
      missing.push({ controlId: control.controlId, controlKey: control.controlKey, evidenceObjectTypes: [...control.evidenceObjectTypes] });
    }
  }
  return {
    matterId,
    tenantId,
    requiredControlIds: controls.map((c) => c.controlId),
    satisfied,
    missing,
    computedAt: nowIso,
    notice: COVERAGE_NOTICE,
  };
}
