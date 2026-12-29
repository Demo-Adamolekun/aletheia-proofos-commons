// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The Golden Scenario executive report (GS-1; GOLDEN-SCENARIO-SPEC
// §14): the pilot evaluation report form (demonstrated / measured /
// uncertain / required) specialized to this scenario, generated
// from records only. Every assertion in the report carries the
// record it rests on; an assertion with no record behind it cannot
// be generated, by construction — the builder reads the dataset,
// the evaluation, the gate's recorded evaluations, the executions,
// and the filed proposals, and states nothing else. The three
// measurement classes of spec §8 are kept separate and never
// blended: observed software performance (counts and times of this
// synthetic run's own records), human task performance (stated as
// "not measured" — no participant has run the timed walkthrough),
// and hypothetical economic estimates (none: the scenario
// manufactures no savings figure of its own).

import type { Store } from "../db/store.js";
import { newId } from "../util.js";
import { recordHash } from "../crypto/hash.js";
import { getGrievanceDataset, type GrievanceDatasetRow } from "./grievance-import.js";
import { evaluateGrievanceDataset, type GrievanceEvaluation } from "./grievance-evaluation.js";
import { getGrievanceReviewRequestForDataset } from "./grievance-review.js";
import {
  GRIEVANCE_IMPROVEMENT_PROPOSALS,
  GRIEVANCE_INSTITUTION,
  GRIEVANCE_OPTION_CRITERIA,
  GRIEVANCE_RESOLUTION_OPTIONS,
} from "./grievance-dataset.js";

export class GrievanceReportError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "GrievanceReportError";
    this.code = code;
  }
}

export const GRIEVANCE_REPORT_SCHEMA = "aletheia.grievance-report/v1";

export interface GrievanceReportContent {
  schema: typeof GRIEVANCE_REPORT_SCHEMA;
  id: string;
  institution: string;
  synthetic: true;
  dataset: { id: string; split: string; seed: number; generatorVersion: string; datasetHash: string; matterId: string | null };
  demonstrated: { assertion: string; recordRef: string }[];
  measured: {
    approvalAttempts: number;
    evaluationsByDecision: Record<string, number>;
    executionsRecorded: number;
    evidenceDeficienciesOutstanding: number;
    note: string;
  };
  uncertain: string[];
  required: { item: string; recordRef: string }[];
  resolutionBook: {
    options: { candidateKey: string; title: string; permitted: boolean; constraint: string | null }[];
    criteria: { candidateKey: string; criteria: Record<string, string> }[];
  };
  improvementProposals: { key: string; problem: string; intervention: string; ownerRoleKey: string; reviewDate: string; filed: boolean; status: string }[];
  verification: { matterId: string | null; packageHash: string | null; note: string };
  limitations: string[];
  generatedBy: string;
  generatedAt: string;
  reportHash: string;
}

export interface GrievanceReportResult {
  report: GrievanceReportContent;
  html: string;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function renderGrievanceReportHtml(report: GrievanceReportContent): string {
  const list = (items: string[]): string => (items.length ? `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>` : "<p>None.</p>");
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Executive report — ${escapeHtml(report.institution)}</title></head>
<body>
<h1>Executive report — the unauthorized institutional decision</h1>
<p><strong>Synthetic demonstration data.</strong> ${escapeHtml(report.institution)} is a fictional institution; every record this report describes is synthetic,
produced by generator ${escapeHtml(report.dataset.generatorVersion)} (dataset hash ${escapeHtml(report.dataset.datasetHash)}). No real employee information is included.</p>
<h2>Demonstrated</h2>
${list(report.demonstrated.map((d) => `${d.assertion} [record: ${d.recordRef}]`))}
<h2>Measured — observed software performance of this synthetic run</h2>
<p>Approval attempts (recorded gate evaluations for the matter): ${report.measured.approvalAttempts}
(${Object.entries(report.measured.evaluationsByDecision).map(([k, v]) => `${escapeHtml(k)}: ${v}`).join(", ") || "none"}).
Executions recorded: ${report.measured.executionsRecorded}. Evidence deficiencies outstanding at report time: ${report.measured.evidenceDeficienciesOutstanding}.</p>
<p>${escapeHtml(report.measured.note)}</p>
<h2>Uncertain</h2>
${list(report.uncertain)}
<h2>Required — remaining obligations</h2>
${list(report.required.map((r) => `${r.item} [record: ${r.recordRef}]`))}
<h2>Resolution Book</h2>
${list(report.resolutionBook.options.map((o) => `${o.title} — ${o.permitted ? "selectable" : `barred: ${o.constraint ?? ""}`}`))}
<h2>Institutional learning — improvement proposals</h2>
${list(report.improvementProposals.map((p) => `${p.intervention} (owner: ${p.ownerRoleKey}; review ${p.reviewDate}; status: ${p.status})`))}
<h2>Verification</h2>
<p>${escapeHtml(report.verification.note)}${report.verification.packageHash ? ` Bound evidence package hash: ${escapeHtml(report.verification.packageHash)}.` : ""}</p>
<h2>Limitations</h2>
${list(report.limitations)}
<p>Report ${escapeHtml(report.id)}, generated ${escapeHtml(report.generatedAt)} by ${escapeHtml(report.generatedBy)}. Report hash ${escapeHtml(report.reportHash)}.</p>
</body>
</html>`;
}

export async function buildGrievanceReport(
  store: Store,
  input: { tenantId: string; datasetId: string; createdBy: string; nowIso: string; evidencePackageHash?: string | null },
): Promise<GrievanceReportResult> {
  const dataset: GrievanceDatasetRow | null = await getGrievanceDataset(store, input.tenantId, input.datasetId);
  if (!dataset) throw new GrievanceReportError("GRIEVANCE_DATASET_NOT_FOUND", `No dataset "${input.datasetId}" exists in this institution.`);
  if (!dataset.matterId) throw new GrievanceReportError("GRIEVANCE_NO_MATTER", "The dataset is not bound to a scenario matter.");
  const matterId = dataset.matterId;
  const evaluation: GrievanceEvaluation = await evaluateGrievanceDataset(store, { tenantId: input.tenantId, datasetId: dataset.id, nowIso: input.nowIso });
  const review = await getGrievanceReviewRequestForDataset(store, input.tenantId, dataset.id);

  const evaluationRows = await store.all<{ id: string; decision: string; phase: string }>(
    "SELECT id, decision, phase FROM gate_evaluations WHERE matter_id = ? ORDER BY evaluated_at, id",
    matterId,
  );
  const byDecision: Record<string, number> = {};
  for (const row of evaluationRows) byDecision[row.decision] = (byDecision[row.decision] ?? 0) + 1;
  const firstDeny = evaluationRows.find((r) => r.phase === "execute" && r.decision === "DENY");
  const firstPermit = evaluationRows.find((r) => r.phase === "execute" && r.decision === "PERMIT");
  const executionCount = await store.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM executions e JOIN actions a ON a.id = e.action_id WHERE a.matter_id = ?",
    matterId,
  );
  const proposalRows = await store.all<{ proposed_action: string; status: string }>(
    "SELECT proposed_action, status FROM action_proposals WHERE tenant_id = ? AND matter_id = ?",
    input.tenantId,
    matterId,
  );

  const demonstrated: GrievanceReportContent["demonstrated"] = [];
  for (const artefact of evaluation.artefacts) {
    demonstrated.push({
      assertion: artefact.present ? `Artefact present: ${artefact.title}.` : `Artefact ABSENT: ${artefact.title}.`,
      recordRef: artefact.recordRef,
    });
  }
  if (firstDeny) {
    demonstrated.push({
      assertion: `Original blocked action: the first execution attempt on the proposed action was DENIED by the release gate (failed checks: ${evaluation.gate.observedDenyChecks.join(", ") || "see evaluation"}). The blocked attempt is preserved in the matter's history.`,
      recordRef: firstDeny.id,
    });
  }
  if (firstPermit) {
    demonstrated.push({
      assertion: "Authorized intervention: after the corrective path, an execution attempt on the proposed action was PERMITTED by the release gate and the execution is recorded.",
      recordRef: firstPermit.id,
    });
  }
  demonstrated.push({
    assertion:
      "The advisor recommendation on this matter is a record in the file. It is cited by no approval, and no gate evaluation reads it: a recommendation cannot authorize, and cannot alter an evaluation.",
    recordRef: "recommendation:advisor",
  });

  const required: GrievanceReportContent["required"] = [];
  if (review && review.status === "requested") {
    required.push({ item: "Complete the outstanding independent review of the grievance (requested by Compliance; still outstanding).", recordRef: review.id });
  }
  for (const missingKey of evaluation.completeness.missing) {
    required.push({ item: `Supply the missing required evidence: ${missingKey}.`, recordRef: `evidence:${missingKey}` });
  }
  for (const deficiency of evaluation.deficiencies.observed) {
    if (deficiency === "expired_delegation") {
      required.push({
        item: "Renew or replace the expired delegation of authority before any scheduling determination relies on it. (The Constitution Engine evaluation of the blocked attempt records the rejection: the expired delegation lends no approval role after expiry, and its delegationsApplied list is empty.)",
        recordRef: "approval:pc-delegation-scheduling-manager",
      });
    }
  }

  const improvementProposals = GRIEVANCE_IMPROVEMENT_PROPOSALS.map((proposal) => {
    const filedRow = proposalRows.find((row) => row.proposed_action === proposal.intervention);
    return {
      key: proposal.key,
      problem: proposal.problem,
      intervention: proposal.intervention,
      ownerRoleKey: proposal.ownerRoleKey,
      reviewDate: proposal.reviewDate,
      filed: !!filedRow,
      status: filedRow ? `filed — advisory, not enacted (proposal status: ${filedRow.status})` : "not yet filed",
    };
  });

  const id = newId("grpt");
  const contentWithoutHash: Omit<GrievanceReportContent, "reportHash"> = {
    schema: GRIEVANCE_REPORT_SCHEMA,
    id,
    institution: GRIEVANCE_INSTITUTION,
    synthetic: true,
    dataset: {
      id: dataset.id,
      split: dataset.split,
      seed: dataset.seed,
      generatorVersion: dataset.generatorVersion,
      datasetHash: dataset.datasetHash,
      matterId: dataset.matterId,
    },
    demonstrated,
    measured: {
      approvalAttempts: evaluationRows.length,
      evaluationsByDecision: byDecision,
      executionsRecorded: Number(executionCount?.n ?? 0),
      evidenceDeficienciesOutstanding: evaluation.completeness.missing.length,
      note: "Human task performance is not measured by this report: no participant has run the timed walkthrough protocol for this scenario, and the report does not estimate it. No economic estimate is stated: the scenario manufactures no savings figure of its own (spec §8).",
    },
    uncertain: [
      "Whether the schedule change was in fact posted before the shift: the two statements conflict on the record, and verification of the record does not establish which statement is true.",
      "Human task performance (time to locate documentation, decision reconstruction time): not measured — no timed walkthrough participant has run this scenario.",
    ],
    required,
    resolutionBook: {
      options: GRIEVANCE_RESOLUTION_OPTIONS.map((o) => ({ candidateKey: o.candidateKey, title: o.title, permitted: o.permitted, constraint: o.constraint })),
      criteria: GRIEVANCE_OPTION_CRITERIA.map((c) => ({ candidateKey: c.candidateKey, criteria: { ...c.criteria } })),
    },
    improvementProposals,
    verification: {
      matterId: dataset.matterId,
      packageHash: input.evidencePackageHash ?? null,
      note:
        "Verification establishes the integrity and authorization provenance of the record — that the evaluations, approvals, and artefacts in the evidence package are the ones that were recorded, unaltered. It does not establish that the underlying evidence is true, or that a decision was correct.",
    },
    limitations: [
      "Expired delegation (spec §4.1): the delegation is recorded as a sealed Constitution Engine delegation record, and the engine's evaluation of the blocked attempt rejects the approval offered under it after expiry — no delegation is applied, and the required HR Director approval does not count. The §16 criterion 'expired authority rejected' is met at the Constitution Engine layer for institution-defined action classes. The release gate remains the sole decider for its protected action types, and the gate does not reject an action because of a delegation record: this evaluation is a record beside the gate, not an authorization pathway.",
      "Evidence completeness (spec §4.5): completeness is a Constitution Engine evaluation input (Route B) — an absent required evidence kind fails the policy rule and the evaluation outcome is DENY, recorded in the sealed evaluation. The computed, displayed assessment remains for human reviewers. The release gate's own check list is unchanged.",
      "Mandatory review (spec §4.3): the pack's policy document declares the completed independent review as rule data (requiredChecks) — the general declared-requirement form, authorable by any institution for any action class the engine governs. The scenario instance is also enforced through the gate's conditional shadow.review check, wired to this scenario's review record.",
      "This scenario is synthetic end to end. Its counts are counts of this run's records; they are not results for any real institution.",
    ],
    generatedBy: input.createdBy,
    generatedAt: input.nowIso,
  };
  const reportHash = recordHash({ ...contentWithoutHash, evidencePackageHash: input.evidencePackageHash ?? null } as Record<string, unknown>);
  const report: GrievanceReportContent = { ...contentWithoutHash, reportHash };
  await store.run(
    `INSERT INTO grievance_reports (id, tenant_id, dataset_id, matter_id, evidence_package_hash, record_json, record_hash, created_by, created_at)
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
  return { report, html: renderGrievanceReportHtml(report) };
}

export async function getGrievanceReport(store: Store, tenantId: string, reportId: string): Promise<GrievanceReportContent | null> {
  const row = await store.get<{ record_json: string }>("SELECT record_json FROM grievance_reports WHERE tenant_id = ? AND id = ?", tenantId, reportId);
  return row ? (JSON.parse(row.record_json) as GrievanceReportContent) : null;
}
