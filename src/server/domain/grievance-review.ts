// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The Golden Scenario's independent-review record (GS-1;
// GOLDEN-SCENARIO-SPEC §1.1 artefact 7, §4.3). Compliance requested
// an independent review of the Pacific Crest grievance; at seed time
// the request is outstanding — requested, never completed.
//
// The record's second job is the §4.3 wiring: while a review request
// for a matter is outstanding, the release gate's snapshot builders
// (proofspine/snapshot.ts and proofspine/snapshot-pg.ts) attach the
// gate's conditional shadowReview field for that matter's actions,
// so the existing conditional shadow.review check (RFC-016)
// participates and names itself. Matters with no review request
// carry no field and replay exactly as before — the established
// conditional-check precedent. When the review is completed, the
// record states the action revision it reviewed; the gate then
// passes the check only for that exact revision (a later amendment
// re-opens the requirement, by the check's own version binding).
//
// The general form — a policy-declared requirement that any
// institution can author for any action class — is Constitution
// Engine scope (PC2/PC3) and lands at GS-2. This module is the
// scenario instance, honestly scoped.

import type { Store, TxStore } from "../db/store.js";
import { newId } from "../util.js";

export interface GrievanceReviewRequest {
  id: string;
  tenantId: string;
  datasetId: string;
  matterId: string;
  status: "requested" | "completed";
  requestedAt: string;
  requestedByRole: string;
  completedBy: string | null;
  completedAt: string | null;
  reviewedRevision: number | null;
  /** The completing reviewer's finding, in their own words, recorded
   * at completion (migration 041/049). Null while the review is
   * outstanding: a completion without a finding is refused by the
   * completion route, so a completed record always carries one. */
  finding: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ReviewRequestDbRow {
  id: string;
  tenant_id: string;
  dataset_id: string;
  matter_id: string;
  status: string;
  requested_at: string;
  requested_by_role: string;
  completed_by: string | null;
  completed_at: string | null;
  reviewed_revision: number | null;
  finding: string | null;
  created_at: string;
  updated_at: string;
}

function rowToReviewRequest(row: ReviewRequestDbRow): GrievanceReviewRequest {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    datasetId: row.dataset_id,
    matterId: row.matter_id,
    status: row.status === "completed" ? "completed" : "requested",
    requestedAt: row.requested_at,
    requestedByRole: row.requested_by_role,
    completedBy: row.completed_by,
    completedAt: row.completed_at,
    reviewedRevision: row.reviewed_revision === null ? null : Number(row.reviewed_revision),
    finding: row.finding ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const REVIEW_COLUMNS =
  "id, tenant_id, dataset_id, matter_id, status, requested_at, requested_by_role, completed_by, completed_at, reviewed_revision, finding, created_at, updated_at";

export async function createGrievanceReviewRequest(
  store: Store,
  input: { tenantId: string; datasetId: string; matterId: string; requestedAt: string; requestedByRole: string; nowIso: string },
): Promise<GrievanceReviewRequest> {
  const id = newId("grr");
  await store.run(
    `INSERT INTO grievance_review_requests (${REVIEW_COLUMNS.replace(/, /g, ", ")})
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.tenantId,
    input.datasetId,
    input.matterId,
    "requested",
    input.requestedAt,
    input.requestedByRole,
    null,
    null,
    null,
    null,
    input.nowIso,
    input.nowIso,
  );
  const row = await store.get<ReviewRequestDbRow>(`SELECT ${REVIEW_COLUMNS} FROM grievance_review_requests WHERE id = ?`, id);
  if (!row) throw new Error("grievance review request was not readable after insert");
  return rowToReviewRequest(row);
}

/** The latest review request for a matter, or null when none exists. */
export async function getGrievanceReviewRequestForMatter(
  db: Store | TxStore,
  tenantId: string,
  matterId: string,
): Promise<GrievanceReviewRequest | null> {
  const row = await db.get<ReviewRequestDbRow>(
    `SELECT ${REVIEW_COLUMNS} FROM grievance_review_requests WHERE tenant_id = ? AND matter_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    tenantId,
    matterId,
  );
  return row ? rowToReviewRequest(row) : null;
}

export async function getGrievanceReviewRequestForDataset(
  db: Store | TxStore,
  tenantId: string,
  datasetId: string,
): Promise<GrievanceReviewRequest | null> {
  const row = await db.get<ReviewRequestDbRow>(
    `SELECT ${REVIEW_COLUMNS} FROM grievance_review_requests WHERE tenant_id = ? AND dataset_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    tenantId,
    datasetId,
  );
  return row ? rowToReviewRequest(row) : null;
}

/**
 * Complete the review (the corrective path's review act, spec §09):
 * the completing user records that the independent review of the
 * grievance has been completed for the action revision currently in
 * force, together with their finding — the reviewer's own words,
 * required: a completion that carries no finding is refused here
 * and at the route, so the record can never stand as a review that
 * says nothing. Completion is a state change on this record only —
 * it authorizes nothing by itself; the gate reads the resulting
 * state the next time it evaluates.
 */
export async function completeGrievanceReview(
  store: Store,
  input: { tenantId: string; datasetId: string; completedBy: string; completedAt: string; reviewedRevision: number; finding: string },
): Promise<GrievanceReviewRequest> {
  const existing = await getGrievanceReviewRequestForDataset(store, input.tenantId, input.datasetId);
  if (!existing) throw new Error(`no grievance review request exists for dataset ${input.datasetId}`);
  if (existing.status === "completed") return existing;
  if (input.finding.trim().length === 0) {
    throw new Error("completing the independent review requires the reviewer's finding, in their own words");
  }
  await store.run(
    "UPDATE grievance_review_requests SET status = 'completed', completed_by = ?, completed_at = ?, reviewed_revision = ?, finding = ?, updated_at = ? WHERE id = ?",
    input.completedBy,
    input.completedAt,
    input.reviewedRevision,
    input.finding,
    input.completedAt,
    existing.id,
  );
  const row = await getGrievanceReviewRequestForDataset(store, input.tenantId, input.datasetId);
  if (!row) throw new Error("grievance review request was not readable after completion");
  return row;
}

/**
 * The gate snapshot field for a matter's action, or undefined when
 * the matter carries no grievance review request (the field stays
 * absent and the evaluation replays under legacy behaviour — the
 * RFC-016 conditional-check precedent). A database that predates
 * the grievance tables degrades the same way: the read is guarded
 * and any failure leaves the field absent.
 *
 * `read` is the caller's row reader with the placeholder style of
 * its own builder (`?` for the store builders, `$n` for the
 * Postgres gate builder); this helper owns only the semantics.
 */
export async function grievanceShadowReviewField(
  read: (sql: string, ...params: unknown[]) => Promise<{ status: string; reviewed_revision: number | null } | undefined>,
  tenantId: string,
  matterId: string,
  actionRevision: number,
  style: "?" | "$n",
): Promise<{ status: string; pathVersion: number; reviewedVersion: number | null } | undefined> {
  try {
    const sql =
      style === "?"
        ? "SELECT status, reviewed_revision FROM grievance_review_requests WHERE tenant_id = ? AND matter_id = ? ORDER BY created_at DESC, id DESC LIMIT 1"
        : "SELECT status, reviewed_revision FROM grievance_review_requests WHERE tenant_id = $1 AND matter_id = $2 ORDER BY created_at DESC, id DESC LIMIT 1";
    const row = await read(sql, tenantId, matterId);
    if (!row) return undefined;
    if (row.status === "completed") {
      return { status: "clear", pathVersion: actionRevision, reviewedVersion: row.reviewed_revision === null ? null : Number(row.reviewed_revision) };
    }
    return { status: "incomplete", pathVersion: actionRevision, reviewedVersion: null };
  } catch {
    return undefined;
  }
}
