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
import { recordHash } from "../crypto/hash.js";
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

// ---------------------------------------------------------------------------
// Windowed predicted-vs-observed recurrence report (R-09a; Milestone 11
// part (a)). A pure builder over recorded forecast/outcome pairs: it
// reads the records it is given and computes from them — it writes
// nothing, retains nothing, and never modifies the records or any
// earlier report. Comparing a forecast with the outcome that later
// arrived is the Learning Loop's first forecast-error step; model
// promotion on the strength of it is a separate, governed question
// this module does not touch.
// ---------------------------------------------------------------------------

export const WINDOWED_RECURRENCE_REPORT_SCHEMA = "aletheia.windowed-recurrence-report/v1" as const;

/** One recorded forecast and the outcome that later arrived. */
export interface ForecastRecord {
  windowId: string;
  predictedProbability: number;
  observed: 0 | 1 | boolean;
}

// Figures are carried as integer micro-units (value × 1,000,000,
// rounded) so the report can be content-hashed under the platform's
// integer-only canonical form — the same six-decimal precision the
// science service uses when it rounds its reported figures.
export interface RecurrenceWindowSummary {
  windowId: string;
  forecasts: number;
  meanPredictedMicro: number;
  observedRateMicro: number;
  brierScoreMicro: number;
  meanAbsoluteErrorMicro: number;
  /** Mean predicted minus observed rate: positive reads as over-prediction. */
  calibrationGapMicro: number;
}

export interface RecurrenceTotals {
  forecasts: number;
  meanPredictedMicro: number;
  observedRateMicro: number;
  brierScoreMicro: number;
  meanAbsoluteErrorMicro: number;
  calibrationGapMicro: number;
}

export interface WindowedRecurrenceReport {
  schema: typeof WINDOWED_RECURRENCE_REPORT_SCHEMA;
  reportId: string;
  tenantId: string;
  function: "recurrence";
  windows: RecurrenceWindowSummary[];
  overall: RecurrenceTotals;
  forecastError: { brierScoreMicro: number; meanAbsoluteErrorMicro: number };
  contentHash: string;
}

interface WindowAccumulator {
  forecasts: number;
  sumPredicted: number;
  sumObserved: number;
  sumBrier: number;
  sumAbsolute: number;
}

function accumulate(acc: WindowAccumulator, predicted: number, observed: number): void {
  acc.forecasts += 1;
  acc.sumPredicted += predicted;
  acc.sumObserved += observed;
  acc.sumBrier += (predicted - observed) ** 2;
  acc.sumAbsolute += Math.abs(predicted - observed);
}

const MICRO = 1_000_000;

function micro(value: number): number {
  return Math.round(value * MICRO);
}

function summarize(acc: WindowAccumulator): RecurrenceTotals {
  return {
    forecasts: acc.forecasts,
    meanPredictedMicro: micro(acc.sumPredicted / acc.forecasts),
    observedRateMicro: micro(acc.sumObserved / acc.forecasts),
    brierScoreMicro: micro(acc.sumBrier / acc.forecasts),
    meanAbsoluteErrorMicro: micro(acc.sumAbsolute / acc.forecasts),
    calibrationGapMicro: micro(acc.sumPredicted / acc.forecasts - acc.sumObserved / acc.forecasts),
  };
}

/**
 * Build the windowed report from recorded forecast/outcome pairs.
 * Records are grouped by window and accumulated in a canonical order,
 * so the same records produce the same report — and the same content
 * hash — whatever order they are supplied in. The input is not
 * mutated.
 */
export function buildWindowedRecurrenceReport(input: {
  tenantId: string;
  records: readonly ForecastRecord[];
}): WindowedRecurrenceReport {
  if (typeof input.tenantId !== "string" || input.tenantId.trim() === "") {
    throw new LearningSignalsError("WINDOWED_REPORT_TENANT", "A windowed recurrence report requires a tenant id.");
  }
  if (!Array.isArray(input.records) || input.records.length === 0) {
    throw new LearningSignalsError("WINDOWED_REPORT_EMPTY", "A windowed recurrence report requires at least one recorded forecast.");
  }
  const normalized = input.records.map((record, index) => {
    const observed = record?.observed === true ? 1 : record?.observed === false ? 0 : record?.observed;
    if (
      typeof record?.windowId !== "string" ||
      record.windowId.trim() === "" ||
      typeof record.predictedProbability !== "number" ||
      !Number.isFinite(record.predictedProbability) ||
      record.predictedProbability < 0 ||
      record.predictedProbability > 1 ||
      (observed !== 0 && observed !== 1)
    ) {
      throw new LearningSignalsError(
        "WINDOWED_REPORT_INVALID_RECORD",
        `Forecast record ${index} is not a usable forecast/outcome pair (window id, probability in [0, 1], observed 0 or 1 required).`,
      );
    }
    return { windowId: record.windowId, predicted: record.predictedProbability, observed };
  });
  normalized.sort(
    (a, b) =>
      a.windowId.localeCompare(b.windowId) || a.predicted - b.predicted || a.observed - b.observed,
  );
  const byWindow = new Map<string, WindowAccumulator>();
  const overallAcc: WindowAccumulator = { forecasts: 0, sumPredicted: 0, sumObserved: 0, sumBrier: 0, sumAbsolute: 0 };
  for (const record of normalized) {
    let acc = byWindow.get(record.windowId);
    if (!acc) {
      acc = { forecasts: 0, sumPredicted: 0, sumObserved: 0, sumBrier: 0, sumAbsolute: 0 };
      byWindow.set(record.windowId, acc);
    }
    accumulate(acc, record.predicted, record.observed);
    accumulate(overallAcc, record.predicted, record.observed);
  }
  const windows: RecurrenceWindowSummary[] = [...byWindow.entries()].map(([windowId, acc]) => ({
    windowId,
    ...summarize(acc),
  }));
  const overall = summarize(overallAcc);
  const content = {
    schema: WINDOWED_RECURRENCE_REPORT_SCHEMA,
    tenantId: input.tenantId,
    function: "recurrence" as const,
    windows,
    overall,
    forecastError: { brierScoreMicro: overall.brierScoreMicro, meanAbsoluteErrorMicro: overall.meanAbsoluteErrorMicro },
  };
  const contentHash = recordHash(content);
  return { ...content, reportId: `wrr_${contentHash.slice(0, 32)}`, contentHash };
}

/** Recompute a windowed report's content hash from its body. */
export function verifyWindowedRecurrenceReport(report: WindowedRecurrenceReport): boolean {
  const content = {
    schema: report.schema,
    tenantId: report.tenantId,
    function: report.function,
    windows: report.windows,
    overall: report.overall,
    forecastError: report.forecastError,
  };
  return recordHash(content) === report.contentHash && report.reportId === `wrr_${report.contentHash.slice(0, 32)}`;
}
