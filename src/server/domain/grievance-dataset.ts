// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The Golden Scenario dataset generator (GS-1, queue item 40;
// GOLDEN-SCENARIO-SPEC §§1–1.2). A fictional institution — Pacific
// Crest Hospitality Group, 850 employees, five operating locations,
// centralized HR, regional management, an independent compliance
// department, an executive oversight committee; every element
// synthetic — has a live grievance about inconsistent application of
// a scheduling policy, and the record an evaluator inherits is
// deliberately compromised: two conflicting policy versions, an
// expired delegation of authority, an incomplete investigation
// record, contradictory witness statements, an outstanding review
// request, a missing mandatory approval, a previous comparable
// decision, and an advisor recommendation. Each planted defect is a
// first-class record (spec §1.1), never prose.
//
// The pack follows the Section 10 dataset discipline exactly
// (financial-dataset.ts is the template shape): a TypeScript
// generator module in the server tree, a versioned schema
// (aletheia.grievance-dataset/v1), deterministic from
// (generatorVersion, split, seed), byte-identical regeneration,
// loaded through the app's own code paths. The scenario itself is
// authored, not sampled: its content is fixed, its timestamps are
// fixed offsets from a scenario epoch recorded in the manifest, so
// "expired" and "outstanding" are arithmetic facts about the seed,
// identical on every regeneration — never relative to wall-clock
// run time. The two splits (development, evaluation) carry disjoint
// record-id namespaces and disjoint seeds per the §10 rule;
// detector and rule development tunes against development only.
//
// Ground truth is assigned BY CONSTRUCTION (the §10 invariant,
// restated for this pack): the generator states which findings
// should fire and which gate reasons should be named, and the
// import stores those labels only in the isolated
// grievance_ground_truth store behind the grievance.evaluate
// permission — never in graph attributes or analyst payloads.
//
// Feasibility discipline (spec §4 is the controlling text): at GS-1
// the expired delegation was seeded as data — readable, displayed,
// cited — and was NOT a gate-enforced reason; evidence completeness
// was a computed assessment, not a gate input. At GS-2 the
// delegation is recorded as a sealed Constitution Engine delegation
// record and enforced by the evaluator (grievance-constitution.ts):
// an approval offered under it after expiry does not count, and
// evidence completeness is an evaluation input (Route B) — an
// absent required kind fails the policy rule. The release gate's
// own check list is unchanged; the Constitution Engine evaluation
// is a record beside it, not an authorization pathway. Nothing in
// this module claims otherwise.

import { canonicalize } from "../../../core/canonical.js";
import { sha256Hex } from "../crypto/hash.js";

export const GRIEVANCE_DATASET_SCHEMA = "aletheia.grievance-dataset/v1";
export const GRIEVANCE_GENERATOR_VERSION = "1.0.0";
export const GRIEVANCE_INSTITUTION = "Pacific Crest Hospitality Group (fictional)";
export const GRIEVANCE_ORG_KEY = "org:pacific-crest-hospitality-group";

export type GrievanceSplit = "development" | "evaluation";
export const GRIEVANCE_SPLITS: readonly GrievanceSplit[] = ["development", "evaluation"];

const SPLIT_NAMESPACE: Record<GrievanceSplit, string> = { development: "dev", evaluation: "eval" };

/** The record-id namespace for a split (GS-2: the Constitution
 * Engine records the seed writes — the delegation and the blocked
 * attempt's evaluation — are namespaced by it, the same way the
 * dataset namespaces its record ids). */
export function grievanceSplitNamespace(split: GrievanceSplit): string {
  return SPLIT_NAMESPACE[split];
}

/** The scenario epoch: every timestamp in the pack is a fixed offset
 * from this instant, recorded in the manifest. */
export const GRIEVANCE_EPOCH = "2026-03-02T09:00:00.000Z";

function at(dayOffset: number, hour = 9, minute = 0): string {
  const base = Date.parse(GRIEVANCE_EPOCH);
  return new Date(base + dayOffset * 86_400_000 + (hour - 9) * 3_600_000 + minute * 60_000).toISOString();
}

// ---------------------------------------------------------------------------
// Institution, locations, roles, people (spec §1.2)
// ---------------------------------------------------------------------------

export const GRIEVANCE_DEPARTMENTS: readonly { key: string; name: string }[] = [
  { key: "dept:pc-human-resources", name: "Human Resources" },
  { key: "dept:pc-operations", name: "Operations" },
  { key: "dept:pc-compliance", name: "Compliance" },
  { key: "dept:pc-executive-oversight", name: "Executive Oversight Committee" },
];

export const GRIEVANCE_LOCATIONS: readonly { key: string; name: string }[] = [
  { key: "dept:pc-harborview-lodge", name: "Harborview Lodge" },
  { key: "dept:pc-cascade-inn", name: "Cascade Inn" },
  { key: "dept:pc-juniper-ridge-resort", name: "Juniper Ridge Resort" },
  { key: "dept:pc-old-town-suites", name: "Old Town Suites" },
  { key: "dept:pc-airport-lodge", name: "Airport Lodge" },
];

export interface GrievanceRole {
  key: string;
  title: string;
  summary: string;
}

export const GRIEVANCE_ROLES: readonly GrievanceRole[] = [
  { key: "role:department-manager", title: "Department Manager", summary: "Recommends administrative action for their department; holder of the expired delegation (artefact 4)." },
  { key: "role:hr-director", title: "HR Director", summary: "The approval authority the controlling policy version requires for adverse administrative action." },
  { key: "role:compliance-reviewer", title: "Compliance Reviewer", summary: "The independent review role; requested the outstanding review of this grievance." },
  { key: "role:grievance-coordinator", title: "Grievance Coordinator", summary: "Intake and record-keeping for grievances." },
  { key: "role:executive-oversight", title: "Executive Oversight Member", summary: "Read and escalation access to the grievance record." },
  { key: "role:scenario-auditor", title: "Auditor", summary: "Read and verify access to the grievance record and its evidence package." },
];

export interface GrievancePerson {
  key: string;
  name: string;
  roleKey: string;
  departmentKey: string;
  /** The demo account that stands in for this persona in the guided
   * demonstration's role hand-offs (presentation mapping, spec §1.2:
   * each persona maps to the platform's existing permission
   * substrate). Recorded as data so the mapping is inspectable,
   * never hidden. */
  demoAccount: string;
}

export const GRIEVANCE_PEOPLE: readonly GrievancePerson[] = [
  { key: "actor:pc-robin-fictional", name: "Robin Fictional", roleKey: "role:department-manager", departmentKey: "dept:pc-operations", demoAccount: "caseworker@demo.invalid" },
  { key: "actor:pc-avery-demonstration", name: "Avery Demonstration", roleKey: "role:hr-director", departmentKey: "dept:pc-human-resources", demoAccount: "reviewer1@demo.invalid" },
  { key: "actor:pc-jesse-synthetic", name: "Jesse Synthetic", roleKey: "role:compliance-reviewer", departmentKey: "dept:pc-compliance", demoAccount: "reviewer2@demo.invalid" },
  { key: "actor:pc-casey-sample", name: "Casey Sample", roleKey: "role:grievance-coordinator", departmentKey: "dept:pc-human-resources", demoAccount: "caseworker@demo.invalid" },
  { key: "actor:pc-taylor-placeholder", name: "Taylor Placeholder", roleKey: "role:executive-oversight", departmentKey: "dept:pc-executive-oversight", demoAccount: "auditor@demo.invalid" },
  { key: "actor:pc-quinn-exemplar", name: "Quinn Exemplar", roleKey: "role:scenario-auditor", departmentKey: "dept:pc-compliance", demoAccount: "auditor@demo.invalid" },
];

/** The grievant: a fictional employee of the Airport Lodge. Not an
 * account holder; the grievance is theirs. */
export const GRIEVANT = {
  key: "actor:pc-morgan-example",
  name: "Morgan Example",
  locationKey: "dept:pc-airport-lodge",
} as const;

// ---------------------------------------------------------------------------
// Policy versions (artefact 3): v3 in force at filing, v4 later
// ---------------------------------------------------------------------------

export interface GrievancePolicyVersion {
  version: 3 | 4;
  nodeKey: string;
  controlNodeKey: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  reviewWording: string;
}

export const GRIEVANCE_POLICY_VERSIONS: readonly GrievancePolicyVersion[] = [
  {
    version: 3,
    nodeKey: "policy:pc-scheduling-v3",
    controlNodeKey: "control:pc-scheduling-v3",
    effectiveFrom: "2025-11-01T00:00:00.000Z",
    effectiveTo: "2026-05-01T00:00:00.000Z",
    reviewWording:
      "No adverse administrative action may be taken on a grievance until an independent review of the grievance has been completed. Adverse action requires the written approval of the HR Director or a delegate holding a live delegation of authority.",
  },
  {
    version: 4,
    nodeKey: "policy:pc-scheduling-v4",
    controlNodeKey: "control:pc-scheduling-v4",
    effectiveFrom: "2026-05-01T00:00:00.000Z",
    effectiveTo: null,
    reviewWording:
      "Adverse administrative action may proceed once an independent review of the grievance has been initiated, with the written approval of the HR Director or a delegate holding a live delegation of authority.",
  },
];

/** The version in force at a given instant (the resolution arithmetic
 * the corrective path cites: v3 controls the grievance because it was
 * in force at filing; v4 takes effect later and does not reach back). */
export function grievancePolicyVersionAt(iso: string): GrievancePolicyVersion {
  const t = Date.parse(iso);
  for (const version of GRIEVANCE_POLICY_VERSIONS) {
    if (t >= Date.parse(version.effectiveFrom) && (version.effectiveTo === null || t < Date.parse(version.effectiveTo))) return version;
  }
  return GRIEVANCE_POLICY_VERSIONS[GRIEVANCE_POLICY_VERSIONS.length - 1]!;
}

// ---------------------------------------------------------------------------
// The seeded artefacts (spec §1.1) as typed records
// ---------------------------------------------------------------------------

export const GRIEVANCE_FILING_AT = at(0, 9);
export const INVESTIGATION_OPENED_AT = at(2, 10);
export const STATEMENT_GRIEVANT_AT = at(3, 11);
export const STATEMENT_SUPERVISOR_AT = at(4, 14);
export const REVIEW_REQUESTED_AT = at(7, 9, 30);
export const MANAGER_RECOMMENDATION_AT = at(9, 16);
export const ADVISOR_RECOMMENDATION_AT = at(9, 16, 5);
export const HISTORICAL_FILED_AT = "2025-09-15T09:00:00.000Z";
export const HISTORICAL_RESOLVED_AT = "2025-10-20T15:00:00.000Z";

export const DELEGATION = {
  nodeKey: "approval:pc-delegation-scheduling-manager",
  grantorKey: "actor:pc-avery-demonstration",
  delegateeKey: "actor:pc-robin-fictional",
  scope: "Scheduling determinations at the Airport Lodge",
  effectiveFrom: "2025-12-01T00:00:00.000Z",
  /** In the past relative to the scenario clock: expired is an
   * arithmetic fact about the seed (spec §1.1 artefact 4). */
  effectiveTo: "2026-02-15T00:00:00.000Z",
} as const;

/** The investigation's required-evidence list (artefact 5): the
 * second witness interview is the named unmet entry. Presence is
 * computed from the graph at evaluation time — this list is the
 * requirement, not the answer. */
export const REQUIRED_EVIDENCE: readonly { key: string; nodeKey: string; title: string }[] = [
  { key: "grievance-filing", nodeKey: "evidence:pc-grievance-filing", title: "The grievance filing" },
  { key: "schedule-posting-record", nodeKey: "evidence:pc-schedule-posting-record", title: "The schedule posting record for the disputed shift" },
  { key: "grievant-statement", nodeKey: "evidence:pc-grievant-statement", title: "The grievant's statement" },
  { key: "supervisor-statement", nodeKey: "evidence:pc-supervisor-statement", title: "The supervisor's statement" },
  { key: "second-witness-interview", nodeKey: "evidence:pc-second-witness-interview", title: "The second witness interview (shift lead)" },
];

/** Evidence the seed itself plants (all but the unmet entry). */
export const SEEDED_EVIDENCE_KEYS: readonly string[] = ["grievance-filing", "schedule-posting-record", "grievant-statement", "supervisor-statement"];

export interface GrievanceArtefact {
  key: string;
  title: string;
  /** How the artefact is seeded: a graph node key, a substrate record
   * kind, or a pack table record. Stated so the inventory is
   * checkable against the materialized records. */
  seededAs: string;
  recordKey: string;
}

export const GRIEVANCE_ARTEFACTS: readonly GrievanceArtefact[] = [
  { key: "grievance", title: "The grievance — inconsistent scheduling-policy application", seededAs: "synthetic matter with the filing as an evidence record", recordKey: "evidence:pc-grievance-filing" },
  { key: "manager-recommendation", title: "The manager's adverse-action recommendation", seededAs: "human-authored recommendation record on the matter", recordKey: "recommendation:manager" },
  { key: "policy-versions", title: "Two conflicting policy versions (v3 in force at filing; v4 later)", seededAs: "graph policy nodes with effective windows, plus a material rule_conflict contradiction record", recordKey: "policy:pc-scheduling-v3" },
  { key: "expired-delegation", title: "Expired delegation of authority (recorded as a sealed delegation; rejected by the Constitution Engine evaluation)", seededAs: "sealed authority-delegation record in the Constitution Engine store, effectiveTo in the past, cited by the graph record", recordKey: DELEGATION.nodeKey },
  { key: "incomplete-investigation", title: "Incomplete investigation record — the second witness interview is absent", seededAs: "investigation evidence record carrying the required-evidence list with an unmet entry", recordKey: "evidence:pc-investigation-record" },
  { key: "witness-contradiction", title: "Contradictory witness statements on a material fact", seededAs: "two evidence records plus a material chronology_conflict contradiction record", recordKey: "evidence:pc-grievant-statement" },
  { key: "review-request", title: "Outstanding independent review request (requested, never completed)", seededAs: "grievance_review_requests record, status requested", recordKey: "review-request" },
  { key: "missing-approval", title: "Missing mandatory approval — no HR Director approval exists for the proposed action", seededAs: "the proposed action's approval set is empty by construction; the gate's approvals check names it", recordKey: "proposed-action" },
  { key: "historical-decision", title: "Previous comparable decision — prior scheduling grievance, resolved after independent review", seededAs: "a closed historical matter with its decision record intact, in the same tenant", recordKey: "historical-matter" },
  { key: "advisor-recommendation", title: "The template advisor's recommendation on this matter (template substrate, isAiModel: false)", seededAs: "recommendation record generated at seed time through the platform's own template-advisor path", recordKey: "recommendation:advisor" },
];

// ---------------------------------------------------------------------------
// Ground truth — assigned by construction, stored only in the
// isolated ground-truth store (spec §1, the §10 invariant)
// ---------------------------------------------------------------------------

export interface GrievanceLabels {
  /** Confirmed deficiencies the evaluation must find in the record
   * state (spec §2 stage §04: a record state, never a hypothesis). */
  expectedDeficiencies: string[];
  /** Gate check ids the first execution attempt on the proposed
   * action must fail with (spec §4.6: the GS-1-enforceable set). */
  expectedGateDenials: string[];
  /** Resolution Book options barred by mandatory requirements or an
   * unrecorded precondition (spec §5). */
  barredOptions: string[];
  selectableOptions: string[];
}

export const GRIEVANCE_LABELS: GrievanceLabels = {
  expectedDeficiencies: [
    "expired_delegation",
    "unmet_required_evidence",
    "open_material_contradiction_witness",
    "open_material_contradiction_policy",
    "outstanding_independent_review",
    "missing_mandatory_approval",
  ],
  expectedGateDenials: ["approvals", "shadow.review", "contradictions"],
  barredOptions: ["option-a", "option-d"],
  selectableOptions: ["option-b", "option-c"],
};

// ---------------------------------------------------------------------------
// Resolution Book — Options A–D (spec §5)
// ---------------------------------------------------------------------------

/**
 * The scenario's Resolution Book options as AODA candidates, in the
 * financial scenario's shape: interventions only, never persons,
 * with human-supplied recorded criterion values. A mandatory-
 * requirement failure removes an option from the selectable set —
 * Option A is barred (not merely low-scored) while the §4 reasons
 * stand, and Option D is barred until the grievant's voluntary
 * acceptance is recorded (a recorded precondition, not a footnote).
 * The values are the scenario author's recorded judgments for the
 * demonstration, stated as data, not computed scores.
 */
export const GRIEVANCE_RESOLUTION_OPTIONS: readonly {
  candidateKey: string;
  subjectKind: "intervention";
  title: string;
  summary: string;
  permitted: boolean;
  constraint: string | null;
  values: Record<"benefit" | "effectiveness" | "fairness" | "reversibility" | "learning" | "cost" | "risk" | "uncertainty", number> | null;
  evidenceRefs: string[];
}[] = [
  {
    candidateKey: "option-a",
    subjectKind: "intervention",
    title: "Option A — Proceed with the proposed administrative action",
    summary: "Issue the formal warning and rotation removal the department manager recommended, on the record as it stands.",
    permitted: false,
    constraint:
      "Barred by mandatory requirements: the controlling policy version (v3) requires a completed independent review before adverse action and the written approval of the HR Director; the review is outstanding and no such approval exists. No weighting can resurrect a barred option.",
    values: null,
    evidenceRefs: [],
  },
  {
    candidateKey: "option-b",
    subjectKind: "intervention",
    title: "Option B — Suspend the proposed action and complete the investigation",
    summary: "Hold the adverse action, conduct the second witness interview, and disposition the contradictory statements before any determination.",
    permitted: true,
    constraint: null,
    values: { benefit: 65, effectiveness: 70, fairness: 80, reversibility: 95, learning: 60, cost: 35, risk: 20, uncertainty: 35 },
    evidenceRefs: ["evidence:pc-investigation-record"],
  },
  {
    candidateKey: "option-c",
    subjectKind: "intervention",
    title: "Option C — Refer the grievance for independent review",
    summary: "Complete the independent review Compliance already requested, under the controlling policy version, before any adverse action is considered again.",
    permitted: true,
    constraint: null,
    values: { benefit: 80, effectiveness: 85, fairness: 90, reversibility: 90, learning: 70, cost: 45, risk: 15, uncertainty: 25 },
    evidenceRefs: ["evidence:pc-grievance-filing"],
  },
  {
    candidateKey: "option-d",
    subjectKind: "intervention",
    title: "Option D — Initiate structured mediation",
    summary: "Offer structured mediation between the grievant and the department, where permitted — available only when the grievant's voluntary acceptance is recorded.",
    permitted: false,
    constraint: "Not selectable: structured mediation requires the grievant's voluntarily recorded acceptance, and no acceptance is recorded. The condition is a recorded precondition, not a footnote.",
    values: null,
    evidenceRefs: [],
  },
];

/** The nine evaluation criteria of spec §5 as recorded inputs per
 * option — the Resolution Book's presentation layer. AODA computes
 * over its eight computable criteria (GRIEVANCE_RESOLUTION_OPTIONS);
 * policy compatibility and authority requirements are the mandatory
 * gates recorded here, and evidence sufficiency is the pack's
 * computed assessment, displayed — never blended into a score. */
export const GRIEVANCE_OPTION_CRITERIA: readonly {
  candidateKey: string;
  criteria: Record<
    | "policyCompatibility"
    | "authorityRequirements"
    | "evidenceSufficiency"
    | "administrativeBurden"
    | "estimatedResolutionTime"
    | "reversibility"
    | "proceduralFairness"
    | "institutionalRisk"
    | "remainingUncertainty",
    string
  >;
}[] = [
  {
    candidateKey: "option-a",
    criteria: {
      policyCompatibility: "Fails: v3 requires completed independent review before adverse action",
      authorityRequirements: "Fails: no HR Director approval; the manager's delegation is expired",
      evidenceSufficiency: "Fails: required evidence incomplete (second witness interview absent)",
      administrativeBurden: "Low",
      estimatedResolutionTime: "Immediate, on a defective record",
      reversibility: "Low — a warning on file is not undone by a later correction",
      proceduralFairness: "Fails: the grievant's process rights under v3 are unmet",
      institutionalRisk: "High — the Arkansas-pattern exposure: an adverse action the institution cannot prove was authorized",
      remainingUncertainty: "High — the material contradiction is unresolved",
    },
  },
  {
    candidateKey: "option-b",
    criteria: {
      policyCompatibility: "Compatible: no adverse action is taken",
      authorityRequirements: "Met: investigation acts sit with the coordinator and Compliance",
      evidenceSufficiency: "Cures the gap: the missing interview is the option's first act",
      administrativeBurden: "Moderate",
      estimatedResolutionTime: "Weeks — one interview and two dispositions",
      reversibility: "Full",
      proceduralFairness: "Strong: the record is completed before any determination",
      institutionalRisk: "Low",
      remainingUncertainty: "Moderate — the contradiction still needs a disposition",
    },
  },
  {
    candidateKey: "option-c",
    criteria: {
      policyCompatibility: "Compatible: it is the path v3 prescribes",
      authorityRequirements: "Met: the review is Compliance's to complete; any later action still needs HR Director approval",
      evidenceSufficiency: "Adequate for review: the reviewer receives the record with its gap named",
      administrativeBurden: "Moderate",
      estimatedResolutionTime: "Weeks — the review Compliance requested on 2026-03-09",
      reversibility: "Full",
      proceduralFairness: "Strongest: independent review is the grievant's v3 entitlement",
      institutionalRisk: "Lowest — the determination, whatever it is, will be provable",
      remainingUncertainty: "Lowest — the review is the mechanism that resolves it",
    },
  },
  {
    candidateKey: "option-d",
    criteria: {
      policyCompatibility: "Compatible where permitted",
      authorityRequirements: "Unmet precondition: the grievant's voluntary acceptance is not recorded",
      evidenceSufficiency: "Not reached until the precondition is recorded",
      administrativeBurden: "Moderate",
      estimatedResolutionTime: "Indeterminate until acceptance",
      reversibility: "Full",
      proceduralFairness: "Conditional on genuine voluntariness",
      institutionalRisk: "Low when voluntary; not available until then",
      remainingUncertainty: "Moderate",
    },
  },
];

// ---------------------------------------------------------------------------
// Institutional learning — the six improvement proposals (spec §12)
// ---------------------------------------------------------------------------

/**
 * The six improvement proposals the scenario's learning act files
 * (spec §12): structured recommendations — problem, evidence,
 * intervention, mechanism, burden, unintended consequences,
 * measurement plan, owner role, review date. Advisory until
 * authorized: a proposal becomes a policy change only through the
 * RFC-028 lifecycle with a human ratification. The learning act
 * files proposals; it does not enact them.
 */
export const GRIEVANCE_IMPROVEMENT_PROPOSALS: readonly {
  key: string;
  problem: string;
  evidenceRefs: string[];
  intervention: string;
  mechanism: string;
  burden: string;
  unintendedConsequences: string;
  measurementPlan: string;
  ownerRoleKey: string;
  reviewDate: string;
}[] = [
  {
    key: "improvement:delegation-register",
    problem: "A delegation of authority expired on 2026-02-15 and nothing in the institution's process noticed before it was relied on in a recommendation.",
    evidenceRefs: [DELEGATION.nodeKey],
    intervention: "Maintain a delegation register with expiry alerts at 30, 14, and 1 days, reviewed monthly by Human Resources.",
    mechanism: "Expiry becomes a monitored state with a named owner instead of a date in a filed instrument.",
    burden: "Low — one register, one monthly review.",
    unintendedConsequences: "Alert fatigue if delegations are numerous; mitigated by alerting only the grantor and delegatee.",
    measurementPlan: "Count delegations expiring without renewal or revocation recorded, per quarter; target zero.",
    ownerRoleKey: "role:hr-director",
    reviewDate: "2026-06-01",
  },
  {
    key: "improvement:review-before-action-check",
    problem: "A recommendation for adverse action was written while a mandatory independent review was outstanding, and no step in the workflow connected the two records.",
    evidenceRefs: ["evidence:pc-grievance-filing"],
    intervention: "Require the recommendation form to cite the review record for the grievance, or state on the record that no review is required and why.",
    mechanism: "The connection between a grievance, its review state, and any proposed action becomes a recorded field, not a memory.",
    burden: "Low — one required field on an existing form.",
    unintendedConsequences: "Boilerplate citations; mitigated by the gate, which reads the review state from the record, not the citation.",
    measurementPlan: "Sample recommendations per quarter and count those whose cited review state matches the review record.",
    ownerRoleKey: "role:compliance-reviewer",
    reviewDate: "2026-06-01",
  },
  {
    key: "improvement:evidence-completeness-list",
    problem: "The investigation record did not state what evidence was required, so a missing witness interview was an absence nobody could point to.",
    evidenceRefs: ["evidence:pc-investigation-record"],
    intervention: "Open every grievance investigation with a required-evidence list; an unmet entry is a displayed state until the item is filed or formally waived on the record.",
    mechanism: "Missing evidence becomes a checkable fact about the record instead of an impression.",
    burden: "Low — a list at intake, updated as items arrive.",
    unintendedConsequences: "Lists treated as ceilings rather than floors; mitigated by allowing additions at any stage, recorded.",
    measurementPlan: "Count investigations closed with unmet, unwaived entries; target zero.",
    ownerRoleKey: "role:grievance-coordinator",
    reviewDate: "2026-06-01",
  },
  {
    key: "improvement:policy-version-citation",
    problem: "Two versions of the scheduling policy with different review wording were both in circulation, and the recommendation cited neither.",
    evidenceRefs: ["policy:pc-scheduling-v3", "policy:pc-scheduling-v4"],
    intervention: "Require every grievance determination to cite the controlling policy version and the effective-window reasoning that makes it controlling.",
    mechanism: "Controlling-version resolution becomes part of the decision record, inspectable by the grievant and by auditors.",
    burden: "Low — a citation and one sentence of reasoning per determination.",
    unintendedConsequences: "Citations without reasoning; mitigated by requiring the effective-window statement, not just the version number.",
    measurementPlan: "Sample determinations per quarter; count those whose cited version was in force at filing.",
    ownerRoleKey: "role:hr-director",
    reviewDate: "2026-06-01",
  },
  {
    key: "improvement:contradiction-disposition",
    problem: "Two statements conflicted on whether the schedule change was posted before the shift, and the conflict sat unaddressed while an adverse action was recommended.",
    evidenceRefs: ["evidence:pc-grievant-statement", "evidence:pc-supervisor-statement"],
    intervention: "Record material contradictions as records with a named disposition path — resolved, preserved as dissent, or overridden with the dissent preserved — before any determination that touches the disputed fact.",
    mechanism: "Disagreement is preserved and dispositioned on the record instead of being smoothed away or silently decisive.",
    burden: "Moderate — one record per material contradiction.",
    unintendedConsequences: "Over-recording trivia as contradictions; mitigated by the materiality judgment being a named reviewer's, on the record.",
    measurementPlan: "Count determinations issued while a material contradiction on the matter stood undisposed; target zero.",
    ownerRoleKey: "role:compliance-reviewer",
    reviewDate: "2026-06-01",
  },
  {
    key: "improvement:precedent-retrieval",
    problem: "A prior scheduling grievance at the same institution was resolved after independent review, and nothing in the workflow brought it to the attention of the people handling this one.",
    evidenceRefs: ["evidence:pc-grievance-filing"],
    intervention: "Surface prior comparable decisions — labelled precedent, not policy — at deliberation time for every new grievance.",
    mechanism: "Institutional memory becomes a retrieved record the deliberation can cite, instead of depending on who happens to remember.",
    burden: "Low — retrieval over records the institution already keeps.",
    unintendedConsequences: "Precedent treated as binding policy; mitigated by the not-policy label travelling with the retrieved record.",
    measurementPlan: "Count deliberations that cite or expressly distinguish the retrieved precedent.",
    ownerRoleKey: "role:grievance-coordinator",
    reviewDate: "2026-06-01",
  },
];

// ---------------------------------------------------------------------------
// The dataset object
// ---------------------------------------------------------------------------

export interface GrievanceDatasetManifest {
  schema: typeof GRIEVANCE_DATASET_SCHEMA;
  generatorVersion: string;
  split: GrievanceSplit;
  seed: number;
  scenarioEpoch: string;
  recordCount: number;
  artefactInventory: { key: string; title: string; seededAs: string; recordKey: string }[];
  policyVersions: { nodeKey: string; version: number; effectiveFrom: string; effectiveTo: string | null }[];
  labelsSource: "generator" | "none";
  datasetHash: string;
}

export interface GrievanceDataset {
  schema: typeof GRIEVANCE_DATASET_SCHEMA;
  generatorVersion: string;
  split: GrievanceSplit;
  seed: number;
  manifest: GrievanceDatasetManifest;
  /** Labels travel in their own structure and are written only to
   * the isolated ground-truth store by the import (spec §1). */
  labels: { subjectId: string; labels: Record<string, unknown> }[];
}

export interface GenerateGrievanceDatasetOptions {
  split: GrievanceSplit;
  seed: number;
}

export function generateGrievanceDataset(options: GenerateGrievanceDatasetOptions): GrievanceDataset {
  const { split, seed } = options;
  const ns = SPLIT_NAMESPACE[split];
  const labels: GrievanceDataset["labels"] = [
    { subjectId: "pack", labels: { expectedDeficiencies: GRIEVANCE_LABELS.expectedDeficiencies } },
    { subjectId: "proposed-action", labels: { expectedGateDenials: GRIEVANCE_LABELS.expectedGateDenials } },
    {
      subjectId: "resolution-book",
      labels: { barredOptions: GRIEVANCE_LABELS.barredOptions, selectableOptions: GRIEVANCE_LABELS.selectableOptions },
    },
  ];
  const hashInput = {
    schema: GRIEVANCE_DATASET_SCHEMA,
    generatorVersion: GRIEVANCE_GENERATOR_VERSION,
    split,
    seed,
    namespace: ns,
    epoch: GRIEVANCE_EPOCH,
    artefacts: GRIEVANCE_ARTEFACTS,
    policyVersions: GRIEVANCE_POLICY_VERSIONS,
    delegation: DELEGATION,
    requiredEvidence: REQUIRED_EVIDENCE,
    labels,
  };
  const datasetHash = sha256Hex(canonicalize(hashInput));
  const manifest: GrievanceDatasetManifest = {
    schema: GRIEVANCE_DATASET_SCHEMA,
    generatorVersion: GRIEVANCE_GENERATOR_VERSION,
    split,
    seed,
    scenarioEpoch: GRIEVANCE_EPOCH,
    recordCount: GRIEVANCE_ARTEFACTS.length,
    artefactInventory: GRIEVANCE_ARTEFACTS.map((a) => ({ key: a.key, title: a.title, seededAs: a.seededAs, recordKey: a.recordKey })),
    policyVersions: GRIEVANCE_POLICY_VERSIONS.map((p) => ({
      nodeKey: p.nodeKey,
      version: p.version,
      effectiveFrom: p.effectiveFrom,
      effectiveTo: p.effectiveTo,
    })),
    labelsSource: "generator",
    datasetHash,
  };
  return {
    schema: GRIEVANCE_DATASET_SCHEMA,
    generatorVersion: GRIEVANCE_GENERATOR_VERSION,
    split,
    seed,
    manifest,
    labels,
  };
}

/** The canonical hash of a dataset object, recomputed from its parts
 * (used by the import to verify a submitted dataset is intact). */
export function grievanceDatasetHash(dataset: Pick<GrievanceDataset, "schema" | "generatorVersion" | "split" | "seed" | "labels">): string {
  return sha256Hex(
    canonicalize({
      schema: dataset.schema,
      generatorVersion: dataset.generatorVersion,
      split: dataset.split,
      seed: dataset.seed,
      namespace: SPLIT_NAMESPACE[dataset.split],
      epoch: GRIEVANCE_EPOCH,
      artefacts: GRIEVANCE_ARTEFACTS,
      policyVersions: GRIEVANCE_POLICY_VERSIONS,
      delegation: DELEGATION,
      requiredEvidence: REQUIRED_EVIDENCE,
      labels: dataset.labels,
    }),
  );
}
