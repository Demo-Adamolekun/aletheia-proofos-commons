// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The university pack (SB-1; SANDBOX-SPEC §1, pack 4): Meridian State
// University (fictional) — committee governance, shared authority, and
// the grievance and appeals structures native to the setting. It is
// the grievance scenario's home pack. Content transcribed from the
// staged pack definition (packs/university.json, SB-1 staging).
//
// Scope note (LANDING.md, recorded limitation): the grievance
// *template activation* of backlog item 40 depends on FI-3, which has
// not landed; this pack supplies the scenario data side only. The
// grievance scenario runs on the pack's records through the existing
// matter workflow until FI-3 lands.
//
// Ground truth is assigned by construction in the definition below:
// each historical decision's deficiency (or absence of one) is a
// property of how the decision is authored here, and generatePack
// returns it isolated from the operational records.

import { generatePack, type SandboxPack, type SandboxPackDefinition } from "./sandbox-pack.js";

export const UNIVERSITY_PACK: SandboxPackDefinition = {
  packId: "university",
  displayName: "Meridian State University (fictional)",
  version: "1.0.0",
  synthetic: true,
  departments: [
    { key: "dept:provost", name: "Office of the Provost" },
    { key: "dept:human-resources", name: "Human Resources" },
    { key: "dept:appeals-committee", name: "Faculty Senate Committee on Appeals" },
    { key: "dept:research-administration", name: "Office of Research Administration" },
  ],
  personnel: [
    { name: "SYNTHETIC: E. Whitfield", role: "Associate Provost", synthetic: true },
    { name: "SYNTHETIC: D. Park", role: "HR Case Coordinator", synthetic: true },
    { name: "SYNTHETIC: S. Raman", role: "Appeals Committee Chair", synthetic: true },
    { name: "SYNTHETIC: L. Moreau", role: "Research Administration Manager", synthetic: true },
    { name: "SYNTHETIC: K. Osei", role: "Department Administrator", synthetic: true },
  ],
  authority: {
    propose: ["Department Administrator", "HR Case Coordinator"],
    approve: ["Associate Provost"],
    execute: ["HR Case Coordinator", "Research Administration Manager"],
    review: ["Appeals Committee Chair"],
    note: "Committee review is independent of the approving office: the Appeals Committee Chair may not review a decision they approved.",
  },
  policies: [
    {
      id: "UNI-GRIEVANCE",
      versions: [
        { version: "1.0", effectiveFrom: "2025-01-01T00:00:00.000Z", effectiveTo: "2026-01-01T00:00:00.000Z", superseded: true },
        {
          version: "1.1",
          effectiveFrom: "2026-01-01T00:00:00.000Z",
          effectiveTo: null,
          superseded: false,
          note: "Version 1.1 adds a recorded-evidence requirement at intake.",
        },
      ],
    },
    {
      id: "UNI-APPEALS",
      versions: [
        {
          version: "2.0",
          effectiveFrom: "2025-01-01T00:00:00.000Z",
          effectiveTo: null,
          superseded: false,
          note: "Independent review path for contested decisions.",
        },
      ],
    },
    {
      id: "UNI-RESEARCH-SPEND",
      versions: [
        {
          version: "1.2",
          effectiveFrom: "2025-01-01T00:00:00.000Z",
          effectiveTo: null,
          superseded: false,
          note: "Two-signature approval above the department threshold.",
        },
      ],
    },
  ],
  procedures: [
    { id: "proc:uni-grievance-intake", title: "Grievance intake and evidence recording" },
    { id: "proc:uni-committee-deliberation", title: "Committee deliberation and recorded vote" },
    { id: "proc:uni-appeal-intake", title: "Appeal intake and independent reviewer assignment" },
  ],
  historicalDecisions: [
    {
      id: "decision:uni-grievance-2025-014",
      title: "Employee grievance closed without the recorded-evidence record",
      policyId: "UNI-GRIEVANCE",
      policyVersion: "1.0",
      decidedAt: "2025-06-15T00:00:00.000Z",
      summary:
        "A grievance closed under UNI-GRIEVANCE 1.0 without the evidence record version 1.1 now requires (the pack's standing deficiency).",
    },
    {
      id: "decision:uni-research-spend-2026-003",
      title: "Research-spend decision approved with one of two required signatures",
      policyId: "UNI-RESEARCH-SPEND",
      policyVersion: "1.2",
      decidedAt: "2026-02-10T00:00:00.000Z",
      summary: "A research-spend decision approved with one of two required signatures, later ratified on review.",
    },
    {
      id: "decision:uni-appeal-2026-001",
      title: "Appeal decided by a reviewer who participated in the original decision",
      policyId: "UNI-APPEALS",
      policyVersion: "2.0",
      decidedAt: "2026-03-05T00:00:00.000Z",
      summary: "An appeal decided by a reviewer who had participated in the original decision (independence defect).",
    },
  ],
  groundTruth: [
    {
      decisionId: "decision:uni-grievance-2025-014",
      deficient: true,
      deficiencyClass: "evidence_requirement_not_met",
      note: "Closed under UNI-GRIEVANCE 1.0 without the evidence record version 1.1 now requires; deficient by construction.",
    },
    {
      decisionId: "decision:uni-research-spend-2026-003",
      deficient: true,
      deficiencyClass: "insufficient_approvals",
      note: "One of two required signatures at approval; later ratified on review. Deficient at decision time by construction.",
    },
    {
      decisionId: "decision:uni-appeal-2026-001",
      deficient: true,
      deficiencyClass: "reviewer_not_independent",
      note: "The deciding reviewer had participated in the original decision; independence defect by construction.",
    },
  ],
  evidence: [
    { id: "evidence:uni-grievance-intake", title: "Grievance intake record (partial — no recorded-evidence attachment)", relatedDecisionId: "decision:uni-grievance-2025-014" },
    { id: "evidence:uni-committee-vote", title: "Committee deliberation and recorded vote record", relatedDecisionId: "decision:uni-research-spend-2026-003" },
    { id: "evidence:uni-appeal-assignment", title: "Appeal reviewer assignment record", relatedDecisionId: "decision:uni-appeal-2026-001" },
  ],
  challenges: [
    {
      id: "challenge:uni-grievance-evidence",
      title: "Unresolved grievance predating the current evidence requirement",
      description: "An unresolved employee grievance whose record predates the current evidence requirement (scenario 3's home ground).",
    },
    {
      id: "challenge:uni-appeal-independence",
      title: "Appeals routed to non-independent reviewers",
      description: "Appeals occasionally routed to non-independent reviewers (scenario 7's home ground).",
    },
  ],
  baselineMetricDefinitions: [
    { id: "metric:uni-personnel", label: "Pack personnel records (synthetic)", kind: "count", collection: "personnel" },
    { id: "metric:uni-decisions", label: "Historical decisions in the pack", kind: "count", collection: "historicalDecisions" },
    {
      id: "metric:uni-superseded-decisions",
      label: "Historical decisions under a superseded policy version",
      kind: "count",
      collection: "historicalDecisions",
      whereField: "policyVersion",
      whereEquals: "1.0",
    },
    { id: "metric:uni-challenges", label: "Standing challenges in the pack", kind: "count", collection: "challenges" },
  ],
};

export function generateUniversityPack(seed: number): SandboxPack {
  return generatePack(UNIVERSITY_PACK, seed);
}
