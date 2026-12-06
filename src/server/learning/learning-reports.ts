// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Retained learning-report snapshots (RFC-046): generation, listing, and
// hash-verified reads over the learning_reports table. A snapshot is
// corrected only by a superseding snapshot for the same period — this
// module has no update or delete path. Because a report's id derives from
// its canonical content, generating the same period over the same records
// stores exactly one row (INSERT OR IGNORE on the id).

import type { Store } from "../db/store.js";
import {
  computeLearningReport,
  verifyReportContentHash,
  LearningSignalsError,
  type CohortFloor,
  type InstitutionalLearningReport,
} from "./learning-signals.js";

export interface LearningReportSummary {
  reportId: string;
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  reportHash: string;
  signalCount: number;
  suppressedCount: number;
  createdAt: string;
}

interface ReportRow {
  id: string;
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  reportJson: string;
  reportHash: string;
  createdBy: string;
  createdAt: string;
}

// Column aliases in this module's SELECTs are double-quoted on purpose:
// PostgreSQL folds unquoted identifiers to lowercase, so AS tenantId
// returns the key "tenantid" and every camelCase field reads back
// undefined (SQLite preserves the case, which hid this until PG).
const ROW_COLUMNS = "id, tenant_id AS \"tenantId\", period_start AS \"periodStart\", period_end AS \"periodEnd\", report_json AS \"reportJson\", report_hash AS \"reportHash\", created_by AS \"createdBy\", created_at AS \"createdAt\"";

function parseSnapshot(row: ReportRow): InstitutionalLearningReport {
  let report: InstitutionalLearningReport;
  try {
    report = JSON.parse(row.reportJson) as InstitutionalLearningReport;
  } catch {
    throw new LearningSignalsError("LEARNING_REPORT_CORRUPT", `Stored learning report ${row.id} is not valid JSON.`);
  }
  if (report.contentHash !== row.reportHash || !verifyReportContentHash(report)) {
    throw new LearningSignalsError("LEARNING_REPORT_INTEGRITY", `Stored learning report ${row.id} failed its content-hash check. The snapshot is evidence of tampering or corruption, not a report.`);
  }
  return report;
}

/** Generate the report for a tenant + period and retain it as a snapshot. */
export async function generateLearningReportSnapshot(
  store: Store,
  input: { tenantId: string; periodStart: string; periodEnd: string; cohortFloor: CohortFloor; actorUserId: string; nowIso: string },
): Promise<{ report: InstitutionalLearningReport; created: boolean }> {
  const report = await computeLearningReport(store, {
    tenantId: input.tenantId,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    cohortFloor: input.cohortFloor,
    generatedAt: input.nowIso,
  });
  const result = await store.run(
    "INSERT OR IGNORE INTO learning_reports (id, tenant_id, period_start, period_end, report_json, report_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    report.reportId,
    report.tenantId,
    report.periodStart,
    report.periodEnd,
    JSON.stringify(report),
    report.contentHash,
    input.actorUserId,
    input.nowIso,
  );
  return { report, created: result.changes > 0 };
}

export async function listLearningReportSnapshots(store: Store, tenantId: string): Promise<LearningReportSummary[]> {
  const rows = await store.all<ReportRow>(
    `SELECT ${ROW_COLUMNS} FROM learning_reports WHERE tenant_id = ? ORDER BY period_end DESC, created_at DESC`,
    tenantId,
  );
  return rows.map((row) => {
    const report = parseSnapshot(row);
    return {
      reportId: row.id,
      tenantId: row.tenantId,
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      reportHash: row.reportHash,
      signalCount: report.signals.length,
      suppressedCount: report.suppressedCells.length,
      createdAt: row.createdAt,
    };
  });
}

export async function getLearningReportSnapshot(store: Store, tenantId: string, reportId: string): Promise<InstitutionalLearningReport | null> {
  const row = await store.get<ReportRow>(`SELECT ${ROW_COLUMNS} FROM learning_reports WHERE tenant_id = ? AND id = ?`, tenantId, reportId);
  if (!row) return null;
  return parseSnapshot(row);
}
