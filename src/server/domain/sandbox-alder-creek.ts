// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The Alder Creek institution wrapper (SB-1; SANDBOX-SPEC §1, pack 5).
// The financial institution pack IS Alder Creek Community Bank: the
// Section 10 dataset — its transactions, two policy versions, and
// ground-truth-shaped scenario matter — is the pack's core, and this
// wrapper adds the institution structure, personnel, and challenges
// around it. It authors no second bank dataset and generates no
// transaction records of its own; the institution, org key, dataset
// schema, and policy versions are imported from financial-dataset.ts,
// never restated, so the wrap cannot drift from the dataset it wraps.
// Content transcribed from the staged pack definition
// (packs/alder-creek.json, SB-1 staging).

import {
  FINANCIAL_DATASET_SCHEMA,
  FINANCIAL_GENERATOR_VERSION,
  FINANCIAL_INSTITUTION,
  FINANCIAL_ORG_KEY,
  FINANCIAL_POLICY_VERSIONS,
} from "./financial-dataset.js";
import { generatePack, type SandboxPack, type SandboxPackDefinition } from "./sandbox-pack.js";

export const ALDER_CREEK_PACK: SandboxPackDefinition = {
  packId: "alder-creek",
  displayName: FINANCIAL_INSTITUTION,
  version: "1.0.0",
  synthetic: true,
  departments: [
    { key: "dept:retail-banking", name: "Retail Banking" },
    { key: "dept:commercial-lending", name: "Commercial Lending" },
    { key: "dept:operations", name: "Operations" },
    { key: "dept:compliance", name: "Compliance" },
  ],
  personnel: [
    { name: "SYNTHETIC: M. Okafor", role: "Branch Operations Manager", synthetic: true },
    { name: "SYNTHETIC: J. Lindqvist", role: "Commercial Loan Officer", synthetic: true },
    { name: "SYNTHETIC: R. Alvarez", role: "Compliance Lead", synthetic: true },
    { name: "SYNTHETIC: T. Nguyen", role: "Senior Teller", synthetic: true },
  ],
  authority: {
    propose: ["Commercial Loan Officer", "Branch Operations Manager"],
    approve: ["Compliance Lead"],
    execute: ["Senior Teller", "Branch Operations Manager"],
    review: ["Compliance Lead"],
    note: "Two independent approvals for any transaction above the dataset policy threshold, per the Section 10 generator's stated rule; the pack adds no rule of its own.",
  },
  // Inherited from the Section 10 dataset: the two policy versions
  // with their effective windows, referenced from the generator's own
  // constants — the pack does not restate or alter them.
  policies: [
    {
      id: "ACBB-DUAL-APPROVAL",
      versions: FINANCIAL_POLICY_VERSIONS.map((v) => ({
        version: String(v.version),
        effectiveFrom: v.effectiveFrom,
        effectiveTo: v.effectiveTo,
        superseded: v.version === 1,
      })),
    },
  ],
  procedures: [
    { id: "proc:acbb-dual-approval", title: "Dual-approval review for above-threshold transactions" },
    { id: "proc:acbb-exception-approval", title: "Exception approval and recording" },
  ],
  // The dataset's labelled transactions are the pack's record history;
  // the wrapper authors no historical decisions of its own.
  historicalDecisions: [],
  groundTruth: [],
  evidence: [
    {
      id: "evidence:acbb-dataset",
      title: "Section 10 transaction evidence set (receipt and counterparty-record flags carried on each dataset record)",
      relatedDecisionId: null,
    },
  ],
  challenges: [
    {
      id: "challenge:acbb-approval-sequence",
      title: "Recurring approval-sequence findings in the operations handoff",
      description:
        "Approval-sequence findings recur in the operations handoff between Retail Banking and Compliance (structural; counted from the dataset's own records at generation time).",
    },
    {
      id: "challenge:acbb-recommendation-as-authorization",
      title: "A recommendation treated as an authorization",
      description: "A recommendation generated for a lending decision was treated as if it were an authorization (scenario 4's home ground).",
    },
  ],
  baselineMetricDefinitions: [
    { id: "metric:acbb-personnel", label: "Pack personnel records (synthetic)", kind: "count", collection: "personnel" },
    { id: "metric:acbb-challenges", label: "Standing challenges in the pack", kind: "count", collection: "challenges" },
    { id: "metric:acbb-policy-versions", label: "Policy versions carried by the pack", kind: "count", collection: "policyVersions" },
  ],
  datasetWrap: {
    datasetSchema: FINANCIAL_DATASET_SCHEMA,
    generatorVersion: FINANCIAL_GENERATOR_VERSION,
    institution: FINANCIAL_INSTITUTION,
    orgKey: FINANCIAL_ORG_KEY,
  },
};

export function generateAlderCreekPack(seed: number): SandboxPack {
  return generatePack(ALDER_CREEK_PACK, seed);
}
