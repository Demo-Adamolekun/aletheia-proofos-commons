// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Legal Analysis Record (RFC-075): one per matter, versioned, advisory
// work product, human-owned. It is NEVER a gate input, NEVER in a manifest
// or evidence package, and NEVER shown to a verifier. The pure rules live
// in core/legal-analysis.js; this module only persists versions and
// records adoption as a matter event (the supervision-record composition
// point, RFC-039).

import { adoptElementInIssues, completenessReport, normalizeAnalysisInput, renderAnalysis } from "../../../core/legal-analysis.js";
import { type AppContext, nowIso } from "../context.js";
import { matterScope } from "../events.js";
import { openRecord, recordHash, sealRecord } from "../crypto/hash.js";
import { AppError, badRequest, newId, notFound } from "../util.js";
import type { SessionUser } from "../auth/users.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getMatterRowAsync } from "./matters.js";

export interface LegalAnalysisRecord {
  schema: "aletheia.legal-analysis/v1";
  type: "legal_analysis";
  analysisId: string;
  tenantId: string;
  matterId: string;
  version: number;
  issues: ReturnType<typeof normalizeAnalysisInput>["issues"];
  remedy: ReturnType<typeof normalizeAnalysisInput>["remedy"];
  preservationDuties: ReturnType<typeof normalizeAnalysisInput>["preservationDuties"];
  analysisHash: string;
  createdAt: string;
  updatedAt: string;
}

export type LegalAnalysisView = ReturnType<typeof renderAnalysis> & { recordHash: string; integrityVerified: boolean };

function toView(row: { record_json: string; record_hash: string }): LegalAnalysisView {
  const { record, valid } = openRecord<LegalAnalysisRecord>(row.record_json, row.record_hash);
  return { ...renderAnalysis(record), recordHash: row.record_hash, integrityVerified: valid };
}

async function latestRow(db: Store | TxStore, matterId: string) {
  return (await db.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM legal_analyses WHERE matter_id = ? ORDER BY version DESC LIMIT 1",
    matterId,
  )) ?? null;
}

export async function getLegalAnalysisAsync(db: Store | TxStore, matterId: string): Promise<LegalAnalysisView | null> {
  const row = await latestRow(db, matterId);
  return row ? toView(row) : null;
}

export async function listLegalAnalysisVersionsAsync(db: Store | TxStore, matterId: string): Promise<LegalAnalysisView[]> {
  return (await db.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM legal_analyses WHERE matter_id = ? ORDER BY version DESC",
    matterId,
  )).map(toView);
}

export async function putLegalAnalysisAsync(app: AppContext, matterId: string, input: unknown, user: SessionUser): Promise<LegalAnalysisView> {
  const db = app.store;
  const now = nowIso(app);
  let normalized: ReturnType<typeof normalizeAnalysisInput>;
  try {
    normalized = normalizeAnalysisInput(input);
  } catch (error) {
    throw badRequest("ANALYSIS_VALIDATION", (error as Error).message);
  }
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    const existingRow = await latestRow(tx, matterId);
    const existing = existingRow ? openRecord<LegalAnalysisRecord>(existingRow.record_json, existingRow.record_hash).record : null;
    const version = existing ? existing.version + 1 : 1;
    const analysisId = existing?.analysisId ?? newId("analysis");
    // Assign stable ids to any issue/claim/element that arrived without one.
    const issues = normalized.issues.map((issue: any) => ({
      ...issue,
      issueId: issue.issueId || newId("issue"),
      claims: issue.claims.map((claim: any) => ({
        ...claim,
        claimId: claim.claimId || newId("claim"),
        elements: claim.elements.map((el: any) => ({ ...el, elementId: el.elementId || newId("element") })),
      })),
    }));
    const base: Omit<LegalAnalysisRecord, "analysisHash"> = {
      schema: "aletheia.legal-analysis/v1",
      type: "legal_analysis",
      analysisId,
      tenantId: matter.tenant_id ?? "default",
      matterId,
      version,
      issues,
      remedy: normalized.remedy,
      preservationDuties: normalized.preservationDuties,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const record: LegalAnalysisRecord = { ...base, analysisHash: `sha256:${recordHash(base)}` };
    const sealed = sealRecord(record);
    await tx.run(
      "INSERT INTO legal_analyses (id, analysis_id, matter_id, version, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      newId("lar"), analysisId, matterId, version, sealed.json, sealed.hash, now,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "legal_analysis.version_recorded",
      actor: { kind: "user", userId: user.id },
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { analysisId, version, recordHash: sealed.hash, advisoryOnly: true },
    });
    return { ...renderAnalysis(record), recordHash: sealed.hash, integrityVerified: true };
  });
}

export async function adoptLegalAnalysisElementAsync(app: AppContext, matterId: string, elementId: string, user: SessionUser): Promise<LegalAnalysisView> {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    const row = await latestRow(tx, matterId);
    if (!row) throw notFound("Legal analysis");
    const current = openRecord<LegalAnalysisRecord>(row.record_json, row.record_hash).record;
    let issues: LegalAnalysisRecord["issues"];
    try {
      // The session user is a named human reviewer. No adviser adoption
      // operation exists: core refuses any non-human adopter.
      issues = adoptElementInIssues(current.issues, elementId, { kind: "human", id: user.id }) as LegalAnalysisRecord["issues"];
    } catch (error) {
      const code = (error as { code?: string }).code ?? "ANALYSIS_ADOPTION_REFUSED";
      throw new AppError(code === "ANALYSIS_ELEMENT_NOT_FOUND" ? 404 : 400, code, (error as Error).message);
    }
    const version = current.version + 1;
    const base: Omit<LegalAnalysisRecord, "analysisHash"> = {
      schema: current.schema, type: current.type, analysisId: current.analysisId,
      tenantId: matter.tenant_id ?? current.tenantId, matterId, version, issues,
      remedy: current.remedy, preservationDuties: current.preservationDuties,
      createdAt: current.createdAt, updatedAt: now,
    };
    const record: LegalAnalysisRecord = { ...base, analysisHash: `sha256:${recordHash(base)}` };
    const sealed = sealRecord(record);
    await tx.run(
      "INSERT INTO legal_analyses (id, analysis_id, matter_id, version, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      newId("lar"), record.analysisId, matterId, version, sealed.json, sealed.hash, now,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "legal_analysis.element_adopted",
      actor: { kind: "user", userId: user.id },
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { analysisId: record.analysisId, version, elementId, adoptedBy: user.id, recordHash: sealed.hash, supervision: "adoption recorded as a matter event (RFC-039 composition point)" },
    });
    return { ...renderAnalysis(record), recordHash: sealed.hash, integrityVerified: true };
  });
}

export async function legalAnalysisCheckAsync(db: Store | TxStore, matterId: string) {
  const view = await getLegalAnalysisAsync(db, matterId);
  if (!view) throw notFound("Legal analysis");
  return completenessReport(view as unknown as LegalAnalysisRecord);
}
