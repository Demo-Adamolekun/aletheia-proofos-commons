// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Source Lineage Anchors (RFC-052) — a signed record for every piece of
// text extracted from a source: the exact place it came from, how it was
// extracted, and a fingerprint of the extracted words. Facts and claims
// cite anchors, so any statement can be walked back to the words it rests
// on, and a source changed under an anchor shows up immediately as a
// mismatch.
//
// Sources are the content-addressed artefacts this system already keeps:
// a source is named by a logical source_id within its matter and pinned by
// the SHA-256 of the exact version anchored into (a `contents` row).
// Anchoring into "the current version, whatever it is" is non-conformant
// and has no representation here.
//
// An anchor proves where words came from. It does not prove the words are
// true, that a claim resting on them is supported, or that anything may be
// released — and nothing in this module can approve or release anything.
// Anchor-stale state is derived deterministically from source supersession
// records (RFC-035's correction discipline applied to sources), never
// stored on the anchor itself.

import { sha256Hex } from "../crypto/hash.js";
import type { Store, TxStore } from "../db/store.js";
import { newId } from "../util.js";

export class SourceAnchorError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SourceAnchorError";
    this.code = code;
  }
}

function refuse(code: string, message: string): never {
  throw new SourceAnchorError(code, message);
}

export const EXTRACTION_METHODS = ["human", "model", "hybrid"] as const;
export type ExtractionMethod = (typeof EXTRACTION_METHODS)[number];

export const CITATION_SUBJECT_KINDS = ["fact", "claim"] as const;
export type CitationSubjectKind = (typeof CITATION_SUBJECT_KINDS)[number];

export interface AnchorLocation {
  charStart?: number;
  charEnd?: number;
  lineStart?: number;
  lineEnd?: number;
  selector?: string;
}

export type AnchorVerificationResult = "match" | "mismatch" | "source_absent";

export interface SourceAnchorRecord {
  id: string;
  tenantId: string;
  matterId: string;
  sourceId: string;
  sourceContentHash: string;
  location: AnchorLocation;
  extractedTextHash: string;
  extractionMethod: ExtractionMethod;
  extractedByActorId: string | null;
  modelRunId: string | null;
  packetId: string;
  recordedBy: string;
  createdAt: string;
}

export interface AnchorVerificationRecord {
  id: string;
  anchorId: string;
  result: AnchorVerificationResult;
  verifiedBy: string;
  createdAt: string;
}

export interface AnchorCitationRecord {
  id: string;
  tenantId: string;
  matterId: string;
  subjectKind: CitationSubjectKind;
  subjectId: string;
  basis: "extracted" | "asserted";
  assertedBasis: string | null;
  anchorIds: string[];
  recordedBy: string;
  createdAt: string;
}

export interface SourceSupersessionRecord {
  id: string;
  tenantId: string;
  matterId: string;
  sourceId: string;
  fromHash: string;
  toHash: string;
  rationale: string;
  recordedBy: string;
  createdAt: string;
}

interface AnchorRow {
  id: string;
  tenantId: string;
  matterId: string;
  sourceId: string;
  sourceContentHash: string;
  locationJson: string;
  extractedTextHash: string;
  extractionMethod: string;
  extractedByActorId: string | null;
  modelRunId: string | null;
  packetId: string;
  recordedBy: string;
  createdAt: string;
}

interface CitationRow {
  id: string;
  tenantId: string;
  matterId: string;
  subjectKind: string;
  subjectId: string;
  basis: string;
  assertedBasis: string | null;
  anchorIdsJson: string;
  recordedBy: string;
  createdAt: string;
}

interface SupersessionRow {
  id: string;
  tenantId: string;
  matterId: string;
  sourceId: string;
  fromHash: string;
  toHash: string;
  rationale: string;
  recordedBy: string;
  createdAt: string;
}

const ANCHOR_COLUMNS =
  "id, tenant_id AS tenantId, matter_id AS matterId, source_id AS sourceId, source_content_hash AS sourceContentHash, location_json AS locationJson, extracted_text_hash AS extractedTextHash, extraction_method AS extractionMethod, extracted_by_actor_id AS extractedByActorId, model_run_id AS modelRunId, packet_id AS packetId, recorded_by AS recordedBy, created_at AS createdAt";
const CITATION_COLUMNS =
  "id, tenant_id AS tenantId, matter_id AS matterId, subject_kind AS subjectKind, subject_id AS subjectId, basis, asserted_basis AS assertedBasis, anchor_ids_json AS anchorIdsJson, recorded_by AS recordedBy, created_at AS createdAt";
const SUPERSESSION_COLUMNS =
  "id, tenant_id AS tenantId, matter_id AS matterId, source_id AS sourceId, from_hash AS fromHash, to_hash AS toHash, rationale, recorded_by AS recordedBy, created_at AS createdAt";

function toAnchor(row: AnchorRow): SourceAnchorRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    matterId: row.matterId,
    sourceId: row.sourceId,
    sourceContentHash: row.sourceContentHash,
    location: JSON.parse(row.locationJson) as AnchorLocation,
    extractedTextHash: row.extractedTextHash,
    extractionMethod: row.extractionMethod as ExtractionMethod,
    extractedByActorId: row.extractedByActorId,
    modelRunId: row.modelRunId,
    packetId: row.packetId,
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
  };
}

function toCitation(row: CitationRow): AnchorCitationRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    matterId: row.matterId,
    subjectKind: row.subjectKind as CitationSubjectKind,
    subjectId: row.subjectId,
    basis: row.basis as "extracted" | "asserted",
    assertedBasis: row.assertedBasis,
    anchorIds: JSON.parse(row.anchorIdsJson) as string[],
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
  };
}

function toSupersession(row: SupersessionRow): SourceSupersessionRecord {
  return { ...row };
}

type Db = Store | TxStore;

const HEX_64 = /^[0-9a-f]{64}$/;

/**
 * Extract the span a location names from a source body. Character ranges
 * are half-open [charStart, charEnd); line ranges are 1-based and
 * inclusive. A character range takes precedence when both are recorded.
 * Throws ANCHOR_LOCATION_OUT_OF_RANGE when the coordinates do not fit the
 * body — recorded as given, never normalised silently.
 */
export function extractSpan(body: string, location: AnchorLocation): string {
  if (location.charStart !== undefined || location.charEnd !== undefined) {
    const start = location.charStart;
    const end = location.charEnd;
    if (start === undefined || end === undefined || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > body.length) {
      refuse("ANCHOR_LOCATION_OUT_OF_RANGE", `The character range [${start}, ${end}) does not fit a source of ${body.length} characters.`);
    }
    return body.slice(start, end);
  }
  if (location.lineStart !== undefined || location.lineEnd !== undefined) {
    const lines = body.split("\n");
    const start = location.lineStart;
    const end = location.lineEnd;
    if (start === undefined || end === undefined || !Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lines.length) {
      refuse("ANCHOR_LOCATION_OUT_OF_RANGE", `The line range ${start}–${end} does not fit a source of ${lines.length} lines.`);
    }
    return lines.slice(start - 1, end).join("\n");
  }
  refuse("ANCHOR_LOCATION_REQUIRED", "An anchor must record at least one coordinate system (a character range or a line range).");
}

export interface CreateAnchorInput {
  tenantId: string;
  matterId: string;
  sourceId: string;
  sourceContentHash: string;
  location: AnchorLocation;
  extractedText: string;
  extractionMethod: string;
  extractedByActorId?: string | null;
  modelRunId?: string | null;
  packetId: string;
  recordedBy: string;
  nowIso: string;
}

export async function createAnchor(db: Db, input: CreateAnchorInput): Promise<SourceAnchorRecord> {
  const matter = await db.get<{ id: string }>("SELECT id FROM matters WHERE id = ?", input.matterId);
  if (!matter) refuse("ANCHOR_MATTER_NOT_FOUND", `Matter ${input.matterId} does not exist.`);
  if (!HEX_64.test(input.sourceContentHash)) {
    refuse("ANCHOR_SOURCE_HASH_INVALID", "The source content hash must be the 64-character SHA-256 of the exact source version anchored into.");
  }
  const source = await db.get<{ body: string }>("SELECT body FROM contents WHERE sha256 = ?", input.sourceContentHash);
  if (!source) {
    refuse("ANCHOR_SOURCE_NOT_FOUND", "The pinned source version does not exist in the content store; an anchor must name a source version that exists.");
  }
  if (!(EXTRACTION_METHODS as readonly string[]).includes(input.extractionMethod)) {
    refuse("ANCHOR_METHOD_UNKNOWN", `Unknown extraction method: ${input.extractionMethod}. Methods are human, model, or hybrid.`);
  }
  const method = input.extractionMethod as ExtractionMethod;
  const actorId = input.extractedByActorId ?? null;
  const modelRunId = input.modelRunId ?? null;
  // Method discipline: the record of how text was extracted must not
  // launder a model extraction as a human one, or the reverse.
  if (method === "human") {
    if (!actorId) refuse("ANCHOR_ACTOR_REQUIRED", "A human extraction must name the person who extracted the text.");
    if (modelRunId) refuse("ANCHOR_METHOD_RUN_MISMATCH", "A human-method anchor must not name a model run; record the extraction as model or hybrid instead.");
  }
  if (method === "model") {
    if (!modelRunId) refuse("ANCHOR_MODEL_RUN_REQUIRED", "A model extraction must name the model run that produced it (RFC-011 provenance).");
  }
  if (method === "hybrid") {
    if (!actorId) refuse("ANCHOR_ACTOR_REQUIRED", "A hybrid extraction must name the person involved.");
    if (!modelRunId) refuse("ANCHOR_MODEL_RUN_REQUIRED", "A hybrid extraction must name the model run involved (RFC-011 provenance).");
  }
  // Validate the coordinates fit the pinned source (the span itself is not
  // compared here: what was extracted is the extractor's record, and
  // verification is the separate, recorded check that compares them).
  extractSpan(source.body, input.location);
  const record: SourceAnchorRecord = {
    id: newId("anchor"),
    tenantId: input.tenantId,
    matterId: input.matterId,
    sourceId: input.sourceId,
    sourceContentHash: input.sourceContentHash,
    location: input.location,
    extractedTextHash: sha256Hex(input.extractedText),
    extractionMethod: method,
    extractedByActorId: actorId,
    modelRunId,
    packetId: input.packetId,
    recordedBy: input.recordedBy,
    createdAt: input.nowIso,
  };
  await db.run(
    "INSERT INTO source_anchors (id, tenant_id, matter_id, source_id, source_content_hash, location_json, extracted_text_hash, extraction_method, extracted_by_actor_id, model_run_id, packet_id, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    record.id,
    record.tenantId,
    record.matterId,
    record.sourceId,
    record.sourceContentHash,
    JSON.stringify(record.location),
    record.extractedTextHash,
    record.extractionMethod,
    record.extractedByActorId,
    record.modelRunId,
    record.packetId,
    record.recordedBy,
    record.createdAt,
  );
  return record;
}

export async function listAnchors(db: Db, tenantId: string, matterId: string, sourceId?: string): Promise<SourceAnchorRecord[]> {
  const rows = sourceId
    ? await db.all<AnchorRow>(`SELECT ${ANCHOR_COLUMNS} FROM source_anchors WHERE tenant_id = ? AND matter_id = ? AND source_id = ? ORDER BY created_at, id`, tenantId, matterId, sourceId)
    : await db.all<AnchorRow>(`SELECT ${ANCHOR_COLUMNS} FROM source_anchors WHERE tenant_id = ? AND matter_id = ? ORDER BY created_at, id`, tenantId, matterId);
  return rows.map(toAnchor);
}

export async function getAnchor(db: Db, tenantId: string, anchorId: string): Promise<SourceAnchorRecord | null> {
  const row = await db.get<AnchorRow>(`SELECT ${ANCHOR_COLUMNS} FROM source_anchors WHERE tenant_id = ? AND id = ?`, tenantId, anchorId);
  return row ? toAnchor(row) : null;
}

export async function listAnchorVerifications(db: Db, anchorId: string): Promise<AnchorVerificationRecord[]> {
  return db.all<AnchorVerificationRecord>(
    "SELECT id, anchor_id AS anchorId, result, verified_by AS verifiedBy, created_at AS createdAt FROM anchor_verifications WHERE anchor_id = ? ORDER BY created_at, id",
    anchorId,
  );
}

/**
 * Verify an anchor mechanically: recompute the extracted text's hash from
 * the source at the recorded coordinates and compare. The result states
 * what was found and never guesses a cause. The verification is itself a
 * record, kept alongside the anchor.
 */
export async function verifyAnchor(
  db: Db,
  input: { tenantId: string; anchorId: string; verifiedBy: string; nowIso: string },
): Promise<{ anchor: SourceAnchorRecord; verification: AnchorVerificationRecord }> {
  const anchor = await getAnchor(db, input.tenantId, input.anchorId);
  if (!anchor) refuse("ANCHOR_NOT_FOUND", `Anchor ${input.anchorId} does not exist in this tenant.`);
  const source = await db.get<{ body: string }>("SELECT body FROM contents WHERE sha256 = ?", anchor.sourceContentHash);
  let result: AnchorVerificationResult;
  if (!source) {
    result = "source_absent";
  } else if (sha256Hex(source.body) !== anchor.sourceContentHash) {
    result = "mismatch";
  } else {
    let span: string | null = null;
    try {
      span = extractSpan(source.body, anchor.location);
    } catch {
      span = null;
    }
    result = span !== null && sha256Hex(span) === anchor.extractedTextHash ? "match" : "mismatch";
  }
  const verification: AnchorVerificationRecord = {
    id: newId("avf"),
    anchorId: anchor.id,
    result,
    verifiedBy: input.verifiedBy,
    createdAt: input.nowIso,
  };
  await db.run(
    "INSERT INTO anchor_verifications (id, anchor_id, result, verified_by, created_at) VALUES (?, ?, ?, ?, ?)",
    verification.id,
    verification.anchorId,
    verification.result,
    verification.verifiedBy,
    verification.createdAt,
  );
  return { anchor, verification };
}

export interface RecordCitationInput {
  tenantId: string;
  matterId: string;
  subjectKind: string;
  subjectId: string;
  basis: string;
  assertedBasis?: string | null;
  anchorIds?: string[];
  recordedBy: string;
  nowIso: string;
}

/**
 * The citation rule: a fact or claim resting on extracted text must cite
 * at least one anchor; a fact asserted without extraction records that
 * basis instead — and must not carry anchors, so the absence of an anchor
 * visibly means "not extracted", never "extracted but unrecorded".
 */
export async function recordCitation(db: Db, input: RecordCitationInput): Promise<AnchorCitationRecord> {
  if (!(CITATION_SUBJECT_KINDS as readonly string[]).includes(input.subjectKind)) {
    refuse("CITATION_SUBJECT_KIND_UNKNOWN", `Unknown citation subject kind: ${input.subjectKind}. Subjects are facts and claims.`);
  }
  const matter = await db.get<{ id: string }>("SELECT id FROM matters WHERE id = ?", input.matterId);
  if (!matter) refuse("ANCHOR_MATTER_NOT_FOUND", `Matter ${input.matterId} does not exist.`);
  const anchorIds = input.anchorIds ?? [];
  let assertedBasis: string | null = null;
  if (input.basis === "extracted") {
    if (anchorIds.length === 0) {
      refuse("CITATION_ANCHOR_REQUIRED", "A fact or claim resting on extracted text must cite at least one anchor; record it as asserted instead if it was not extracted.");
    }
    for (const anchorId of anchorIds) {
      const anchor = await getAnchor(db, input.tenantId, anchorId);
      if (!anchor || anchor.matterId !== input.matterId) {
        refuse("CITATION_ANCHOR_NOT_FOUND", `The cited anchor ${anchorId} does not exist on this matter in this tenant.`);
      }
    }
  } else if (input.basis === "asserted") {
    if (anchorIds.length > 0) {
      refuse("CITATION_ASSERTED_WITH_ANCHORS", "An asserted citation carries no anchors; if the text was extracted, record the citation as extracted and cite its anchors.");
    }
    assertedBasis = (input.assertedBasis ?? "").trim();
    if (!assertedBasis) refuse("CITATION_BASIS_REQUIRED", "An asserted citation must record its basis in words (a party's instruction, a reviewer's own knowledge, …).");
  } else {
    refuse("CITATION_BASIS_UNKNOWN", `Unknown citation basis: ${input.basis}. Bases are extracted and asserted.`);
  }
  const record: AnchorCitationRecord = {
    id: newId("cite"),
    tenantId: input.tenantId,
    matterId: input.matterId,
    subjectKind: input.subjectKind as CitationSubjectKind,
    subjectId: input.subjectId,
    basis: input.basis as "extracted" | "asserted",
    assertedBasis,
    anchorIds: [...anchorIds],
    recordedBy: input.recordedBy,
    createdAt: input.nowIso,
  };
  await db.run(
    "INSERT INTO anchor_citations (id, tenant_id, matter_id, subject_kind, subject_id, basis, asserted_basis, anchor_ids_json, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    record.id,
    record.tenantId,
    record.matterId,
    record.subjectKind,
    record.subjectId,
    record.basis,
    record.assertedBasis,
    JSON.stringify(record.anchorIds),
    record.recordedBy,
    record.createdAt,
  );
  return record;
}

export async function listCitations(db: Db, tenantId: string, matterId: string): Promise<AnchorCitationRecord[]> {
  const rows = await db.all<CitationRow>(
    `SELECT ${CITATION_COLUMNS} FROM anchor_citations WHERE tenant_id = ? AND matter_id = ? ORDER BY created_at, id`,
    tenantId,
    matterId,
  );
  return rows.map(toCitation);
}

export interface RecordSourceSupersessionInput {
  tenantId: string;
  matterId: string;
  sourceId: string;
  fromHash: string;
  toHash: string;
  rationale: string;
  recordedBy: string;
  nowIso: string;
}

export async function recordSourceSupersession(db: Db, input: RecordSourceSupersessionInput): Promise<SourceSupersessionRecord> {
  const matter = await db.get<{ id: string }>("SELECT id FROM matters WHERE id = ?", input.matterId);
  if (!matter) refuse("ANCHOR_MATTER_NOT_FOUND", `Matter ${input.matterId} does not exist.`);
  if (!HEX_64.test(input.fromHash) || !HEX_64.test(input.toHash)) {
    refuse("ANCHOR_SOURCE_HASH_INVALID", "A source supersession names the old and new source versions by their SHA-256 hashes.");
  }
  if (input.fromHash === input.toHash) refuse("SUPERSESSION_SAME_SOURCE", "A supersession must name two different source versions.");
  if (!input.rationale.trim()) refuse("SUPERSESSION_RATIONALE_REQUIRED", "A source supersession must record why the source was replaced.");
  const target = await db.get<{ sha256: string }>("SELECT sha256 FROM contents WHERE sha256 = ?", input.toHash);
  if (!target) refuse("SUPERSESSION_TARGET_NOT_FOUND", "The new source version does not exist in the content store.");
  const record: SourceSupersessionRecord = {
    id: newId("sup"),
    tenantId: input.tenantId,
    matterId: input.matterId,
    sourceId: input.sourceId,
    fromHash: input.fromHash,
    toHash: input.toHash,
    rationale: input.rationale,
    recordedBy: input.recordedBy,
    createdAt: input.nowIso,
  };
  await db.run(
    "INSERT INTO source_supersessions (id, tenant_id, matter_id, source_id, from_hash, to_hash, rationale, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    record.id,
    record.tenantId,
    record.matterId,
    record.sourceId,
    record.fromHash,
    record.toHash,
    record.rationale,
    record.recordedBy,
    record.createdAt,
  );
  return record;
}

export async function listSourceSupersessions(db: Db, tenantId: string, matterId: string): Promise<SourceSupersessionRecord[]> {
  const rows = await db.all<SupersessionRow>(
    `SELECT ${SUPERSESSION_COLUMNS} FROM source_supersessions WHERE tenant_id = ? AND matter_id = ? ORDER BY created_at, id`,
    tenantId,
    matterId,
  );
  return rows.map(toSupersession);
}

/**
 * The anchor-stale set, derived deterministically: every anchor pinned to
 * a superseded source version, and every citation resting on one of those
 * anchors. Two implementations given the same records derive the same
 * set. Pure — unit-tested without a database.
 */
export function deriveAnchorStale(
  anchors: readonly SourceAnchorRecord[],
  citations: readonly AnchorCitationRecord[],
  supersessions: readonly SourceSupersessionRecord[],
): { anchors: SourceAnchorRecord[]; citations: AnchorCitationRecord[] } {
  const staleAnchors = anchors.filter((anchor) =>
    supersessions.some((s) => s.matterId === anchor.matterId && s.sourceId === anchor.sourceId && s.fromHash === anchor.sourceContentHash),
  );
  const staleIds = new Set(staleAnchors.map((a) => a.id));
  const staleCitations = citations.filter((c) => c.anchorIds.some((id) => staleIds.has(id)));
  return { anchors: staleAnchors, citations: staleCitations };
}

export async function listAnchorStale(
  db: Db,
  tenantId: string,
  matterId: string,
): Promise<{ anchors: SourceAnchorRecord[]; citations: AnchorCitationRecord[] }> {
  const [anchors, citations, supersessions] = await Promise.all([
    listAnchors(db, tenantId, matterId),
    listCitations(db, tenantId, matterId),
    listSourceSupersessions(db, tenantId, matterId),
  ]);
  return deriveAnchorStale(anchors, citations, supersessions);
}
