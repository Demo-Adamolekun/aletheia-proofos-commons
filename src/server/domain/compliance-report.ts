// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The professional compliance report (Section 10, step 16; spec
// §5.5): a sealed report record generated from recorded data only —
// the dataset manifest, the policies in force, the findings AOCA
// recorded, the classifications, the measurements where an outcome
// dataset exists, and the verification status of the evidence
// package the report is bound to by hash. The report contains no
// number the system did not derive from records, and its
// methodology section names the generator version and the label
// definitions so a reader can judge what the numbers mean. It
// renders deterministically to HTML and JSON companions of the same
// content object.

import type { Store } from "../db/store.js";
import { newId } from "../util.js";
import { recordHash } from "../crypto/hash.js";
import { FINANCIAL_INSTITUTION, FINANCIAL_POLICY_VERSIONS } from "./financial-dataset.js";
import { getFinancialDataset } from "./financial-import.js";
import { summarizeDatasetFindings, measureRemediation, type FinancialMeasurement } from "./financial-measurement.js";
import { LABEL_EXPECTED_RULES } from "./financial-evaluation.js";

export class ComplianceReportError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ComplianceReportError";
    this.code = code;
  }
}

export const COMPLIANCE_REPORT_SCHEMA = "aletheia.compliance-report/v1";

export interface ComplianceReportContent {
  schema: typeof COMPLIANCE_REPORT_SCHEMA;
  id: string;
  institution: string;
  synthetic: true;
  dataset: {
    id: string;
    split: string;
    seed: number;
    generatorVersion: string;
    datasetHash: string;
    recordCount: number;
    governedTransactions: number;
    classDistribution: Record<string, number>;
  };
  policies: { nodeKey: string; version: number; thresholdCents: number; effectiveFrom: string; effectiveTo: string | null }[];
  findings: {
    byRule: Record<string, number>;
    executionsByRule: Record<string, number>;
    legitimateExceptions: number;
    recurringFailureFindings: number;
  };
  evidenceCompleteness: { complete: number; governed: number; rate: number };
  measurement: FinancialMeasurement | null;
  deliberations: { recorded: number; note: string } | null;
  evidencePackage: { matterId: string | null; packageHash: string | null };
  methodology: {
    generatorVersion: string;
    labelDefinitions: Record<string, readonly string[]>;
    note: string;
  };
  generatedBy: string;
  generatedAt: string;
  reportHash: string;
}

export interface ComplianceReportResult {
  report: ComplianceReportContent;
  html: string;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function ruleRows(byRule: Record<string, number>): string {
  const entries = Object.entries(byRule).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (entries.length === 0) return "<tr><td colspan=\"2\">No findings recorded.</td></tr>";
  return entries.map(([rule, count]) => `<tr><td>${escapeHtml(rule)}</td><td>${count}</td></tr>`).join("");
}

/** Render the report content as a standalone HTML document. The
 * rendering is a pure function of the content object, so the HTML
 * and JSON companions cannot drift apart. */
export function renderComplianceReportHtml(report: ComplianceReportContent): string {
  const measurement = report.measurement
    ? `<h2>Outcomes and measurement</h2>
<p>Labelled violations of a governed transaction: ${report.measurement.labelled.preViolations} of ${report.measurement.labelled.preGoverned} governed transactions
(${report.measurement.labelled.preRatePer1000.toFixed(2)} per 1,000) in the pre-intervention window, and ${report.measurement.labelled.outcomeViolations} of
${report.measurement.labelled.outcomeGoverned} (${report.measurement.labelled.outcomeRatePer1000.toFixed(2)} per 1,000) in the outcome window — a change of
${report.measurement.labelled.rateChangePer1000.toFixed(2)} per 1,000. Recurrence groups: ${report.measurement.recurrence.preGroups} before,
${report.measurement.recurrence.outcomeGroups} after. These are observations over two recorded windows; this report does not state that an intervention caused them.</p>`
    : "<h2>Outcomes and measurement</h2><p>No outcome dataset is linked to this dataset; no measurement is stated.</p>";
  const deliberations = report.deliberations
    ? `<h2>Deliberation</h2><p>${report.deliberations.recorded} deliberation record(s) are recorded for the scenario matter. ${escapeHtml(report.deliberations.note)}</p>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Compliance report — ${escapeHtml(report.institution)}</title></head>
<body>
<h1>Compliance report — ${escapeHtml(report.institution)}</h1>
<p><strong>Synthetic demonstration data.</strong> Every record this report describes is synthetic, produced by generator
${escapeHtml(report.dataset.generatorVersion)} (dataset hash ${escapeHtml(report.dataset.datasetHash)}). No real customer information is included.</p>
<h2>Dataset</h2>
<p>Split ${escapeHtml(report.dataset.split)}, seed ${report.dataset.seed}: ${report.dataset.recordCount} records evaluated,
${report.dataset.governedTransactions} governed by the policies in force.</p>
<h2>Policies in force</h2>
<table><thead><tr><th>Policy</th><th>Version</th><th>Threshold</th><th>Effective</th></tr></thead><tbody>
${report.policies.map((p) => `<tr><td>${escapeHtml(p.nodeKey)}</td><td>${p.version}</td><td>$${(p.thresholdCents / 100).toLocaleString("en-US")}</td><td>${escapeHtml(p.effectiveFrom)}${p.effectiveTo ? ` – ${escapeHtml(p.effectiveTo)}` : " onward"}</td></tr>`).join("")}
</tbody></table>
<h2>Findings by class</h2>
<table><thead><tr><th>Rule</th><th>Findings</th></tr></thead><tbody>
${ruleRows(report.findings.byRule)}
</tbody></table>
<p>Legitimate exceptions classified: ${report.findings.legitimateExceptions}. Recurring-failure findings: ${report.findings.recurringFailureFindings}.</p>
<h2>Evidence completeness</h2>
<p>${report.evidenceCompleteness.complete} of ${report.evidenceCompleteness.governed} governed transactions carry the required evidence
(${(report.evidenceCompleteness.rate * 100).toFixed(1)}%).</p>
${deliberations}
${measurement}
<h2>Evidence package</h2>
<p>${report.evidencePackage.packageHash ? `This report is bound to evidence package hash ${escapeHtml(report.evidencePackage.packageHash)} for matter ${escapeHtml(report.evidencePackage.matterId ?? "")}.` : "No evidence package hash was supplied when this report was generated; the report is bound to the dataset hash above."}</p>
<h2>Methodology</h2>
<p>${escapeHtml(report.methodology.note)}</p>
<p>Report ${escapeHtml(report.id)}, generated ${escapeHtml(report.generatedAt)} by ${escapeHtml(report.generatedBy)}. Report hash ${escapeHtml(report.reportHash)}.</p>
</body>
</html>`;
}

export async function buildComplianceReport(
  store: Store,
  input: {
    tenantId: string;
    datasetId: string;
    createdBy: string;
    nowIso: string;
    evidencePackageHash?: string | null;
    deliberationCount?: number | null;
  },
): Promise<ComplianceReportResult> {
  const dataset = await getFinancialDataset(store, input.tenantId, input.datasetId);
  if (!dataset) throw new ComplianceReportError("FINANCIAL_DATASET_NOT_FOUND", `No dataset "${input.datasetId}" exists in this institution.`);
  const summary = await summarizeDatasetFindings(store, input.tenantId, dataset);

  let measurement: FinancialMeasurement | null = null;
  const outcomeRow = await store.get<{ id: string }>(
    "SELECT id FROM financial_datasets WHERE tenant_id = ? AND outcome_for_dataset_id = ? ORDER BY created_at LIMIT 1",
    input.tenantId,
    dataset.id,
  );
  if (outcomeRow) {
    measurement = await measureRemediation(store, { tenantId: input.tenantId, preDatasetId: dataset.id, outcomeDatasetId: outcomeRow.id, nowIso: input.nowIso });
  }

  const id = newId("rpt");
  const contentWithoutHash: Omit<ComplianceReportContent, "reportHash"> = {
    schema: COMPLIANCE_REPORT_SCHEMA,
    id,
    institution: FINANCIAL_INSTITUTION,
    synthetic: true,
    dataset: {
      id: dataset.id,
      split: dataset.split,
      seed: dataset.seed,
      generatorVersion: dataset.generatorVersion,
      datasetHash: dataset.datasetHash,
      recordCount: dataset.recordCount,
      governedTransactions: summary.governedTransactions,
      classDistribution: dataset.manifest.classDistribution,
    },
    policies: FINANCIAL_POLICY_VERSIONS.map((p) => ({
      nodeKey: p.nodeKey,
      version: p.version,
      thresholdCents: p.thresholdCents,
      effectiveFrom: p.effectiveFrom,
      effectiveTo: p.effectiveTo,
    })),
    findings: {
      byRule: summary.findingsByRule,
      executionsByRule: summary.executionsByRule,
      legitimateExceptions: summary.legitimateExceptions,
      recurringFailureFindings: summary.recurringFailureFindings,
    },
    evidenceCompleteness: {
      complete: summary.evidenceComplete,
      governed: summary.governedTransactions,
      rate: summary.evidenceCompletenessRate,
    },
    measurement,
    deliberations:
      input.deliberationCount === null || input.deliberationCount === undefined
        ? null
        : { recorded: input.deliberationCount, note: "Deliberation records are cited by their own hashes in the console; dissent is preserved as recorded." },
    evidencePackage: { matterId: dataset.matterId, packageHash: input.evidencePackageHash ?? null },
    methodology: {
      generatorVersion: dataset.generatorVersion,
      labelDefinitions: LABEL_EXPECTED_RULES,
      note:
        "Findings are produced by deterministic detection over the recorded graph state (AOCA). Ground truth for synthetic datasets is assigned by construction " +
        "by the generator and held in an isolated store the detector never reads; the label definitions above state the finding rules each label class expects. " +
        "Measurements compare recorded windows and state both counts; they do not claim an intervention caused a change.",
    },
    generatedBy: input.createdBy,
    generatedAt: input.nowIso,
  };
  // The canonical record form admits only safe integers (the same
  // constraint that binds edge confidence into graph hashes in
  // string form), so the report hash is computed over a projection
  // in which rates — the report's only non-integer numbers — are
  // string-encoded. The stored content keeps the numeric values;
  // the hash binds exactly the projection below.
  const sealable = (value: unknown): unknown => {
    if (typeof value === "number") return Number.isSafeInteger(value) ? value : String(value);
    if (Array.isArray(value)) return value.map(sealable);
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, sealable(entry)]));
    }
    return value;
  };
  const reportHash = recordHash(sealable({ ...contentWithoutHash, evidencePackageHash: input.evidencePackageHash ?? null }) as Record<string, unknown>);
  const report: ComplianceReportContent = { ...contentWithoutHash, reportHash };
  await store.run(
    `INSERT INTO compliance_reports (id, tenant_id, dataset_id, matter_id, evidence_package_hash, record_json, record_hash, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.tenantId,
    dataset.id,
    dataset.matterId,
    input.evidencePackageHash ?? null,
    JSON.stringify(report),
    reportHash,
    input.createdBy,
    input.nowIso,
  );
  return { report, html: renderComplianceReportHtml(report) };
}

export async function getComplianceReport(store: Store, tenantId: string, reportId: string): Promise<ComplianceReportContent | null> {
  const row = await store.get<{ record_json: string }>("SELECT record_json FROM compliance_reports WHERE tenant_id = ? AND id = ?", tenantId, reportId);
  return row ? (JSON.parse(row.record_json) as ComplianceReportContent) : null;
}
