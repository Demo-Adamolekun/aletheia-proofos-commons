// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The Golden Scenario's Constitution Engine layer (GS-2, queue
// item 30B; GOLDEN-SCENARIO-SPEC §§4.1, 4.3, 4.5, 9.3). GS-1 seeded
// the Pacific Crest pack's expired delegation as data and computed
// evidence completeness as an assessment; neither was enforced.
// GS-2 wires the pack through the Constitution Engine (PC2):
//
//   - the pack's scheduling policy (v3, the version in force at
//     filing) is authored as a policy document — rule data an
//     institution declares, not scenario code: adverse action on a
//     grievance requires one approval carrying the HR Director
//     role, the investigation's required evidence kinds, and a
//     completed independent review (the general declared-requirement
//     form of spec §4.3);
//   - the manager's delegation instrument is recorded as a sealed
//     authority-delegation record in the engine's store, with its
//     seeded window (2025-12-01 → 2026-02-15), so the evaluator —
//     not the dataset — decides whether an approval offered under
//     it counts. It is expired at the scenario instant, so it does
//     not count: expired authority is rejected by the evaluation
//     (spec §4.1, §16 "expired authority rejected" fully met at
//     this layer);
//   - evidence completeness becomes an evaluation input (Route B,
//     spec §4.5): the context's evidenceKinds are the kinds the
//     record actually carries, and an absent required kind fails
//     the rule's requiredEvidenceKinds requirement → DENY.
//
// Boundary (PC2 spec §8, unchanged): the release gate remains the
// sole decider for its protected action types. This module's
// evaluation governs the institution-defined action class
// "grievanceAdverseAction"; its sealed evaluation record is
// evidence the scenario's blocked attempt cites, never a second
// authorization pathway. An engine PERMIT here authorizes
// nothing by itself.
//
// The seven-state presentation of these outcomes ("Additional
// evidence required" and its siblings) is PC3's layer; this module
// produces the evaluations that layer presents and does not
// duplicate it.

import type { Store } from "../db/store.js";
import type { AuthorityDelegation, EvaluationContext, PolicyDocument } from "./constitution-engine.js";
import { createAuthorityDelegation, listAuthorityDelegations, recordPolicyEvaluation, type StoredPolicyEvaluation } from "./constitution-engine-store.js";
import {
  DELEGATION,
  GRIEVANT,
  MANAGER_RECOMMENDATION_AT,
  REQUIRED_EVIDENCE,
  SEEDED_EVIDENCE_KEYS,
} from "./grievance-dataset.js";

/** The institution-defined action class the pack's rule governs. */
export const GRIEVANCE_ADVERSE_ACTION = "grievanceAdverseAction";

/** The pack's policy-document identity. Version 1 of the document
 * carries the scheduling policy v3 rule — the version in force at
 * filing (GRIEVANCE_POLICY_VERSIONS[0]); v4's relaxed review
 * wording is a later document version, authored the same way when
 * a scenario needs it, never silently substituted. */
export const GRIEVANCE_POLICY_ID = "PC-SCHEDULING";
export const GRIEVANCE_POLICY_CLAUSE = "policy-documents.PC-SCHEDULING";

/** The sealed delegation record id for the pack's instrument,
 * namespaced per split by the caller the same way the dataset
 * namespaces its record ids. */
export function grievanceDelegationId(splitNamespace: string): string {
  return `delegation:pc-scheduling-manager:${splitNamespace}`;
}

/** The pack's policy document, as data. Provenance cites the
 * policy text the dataset already carries (artefact 3, v3); the
 * reference is the pack's own policy node, not an invented
 * external source. */
export function grievancePolicyDocument(): PolicyDocument {
  return {
    schema: "aletheia.policy-document/v1",
    policyId: GRIEVANCE_POLICY_ID,
    version: 1,
    effectiveFrom: "2025-11-01T00:00:00.000Z",
    effectiveTo: "2026-05-01T00:00:00.000Z",
    allowRedelegation: false,
    rules: [
      {
        ruleId: "adverse-action-requires-authority-evidence-review",
        action: GRIEVANCE_ADVERSE_ACTION,
        conditions: {},
        requirements: {
          requiredApprovals: 1,
          requiredRoles: ["hr-director"],
          requiredEvidenceKinds: REQUIRED_EVIDENCE.map((entry) => entry.key),
          requiredChecks: ["independent-review-completed"],
          forbiddenChecks: [],
          forbiddenEvidenceKinds: [],
        },
        exceptions: [],
        provenance: [
          {
            source: "Pacific Crest Hospitality Group scheduling policy (fictional), version 3",
            provision: "Adverse administrative action on a grievance",
            reference: "policy:pc-scheduling-v3",
          },
        ],
        priority: null,
      },
    ],
  };
}

/** The pack's delegation instrument as a sealed-record input for
 * createAuthorityDelegation. delegatorRoles records the authority
 * the HR Director held when the delegation was recorded — the
 * approval role the delegatee may act under — and never more:
 * the delegation lends the hr-director approval role for this
 * action class only, inside its window only. */
export function grievanceDelegation(splitNamespace: string, tenantId: string): AuthorityDelegation {
  return {
    schema: "aletheia.authority-delegation/v1",
    id: grievanceDelegationId(splitNamespace),
    tenantId,
    delegatorId: DELEGATION.grantorKey,
    delegatorRoles: ["hr-director"],
    delegateeId: DELEGATION.delegateeKey,
    scope: { actions: [GRIEVANCE_ADVERSE_ACTION], roles: ["hr-director"] },
    effectiveFrom: DELEGATION.effectiveFrom,
    effectiveTo: DELEGATION.effectiveTo,
    viaDelegationId: null,
    createdBy: DELEGATION.grantorKey,
    createdAt: DELEGATION.effectiveFrom,
  };
}

/** Record the pack's delegation in the engine store, idempotently:
 * delegations are append-only and ids are never reused, so a
 * re-seed that finds the record already present verifies it is
 * the pack's instrument and moves on. */
export async function recordGrievanceDelegation(store: Store, splitNamespace: string, tenantId: string): Promise<AuthorityDelegation> {
  const delegation = grievanceDelegation(splitNamespace, tenantId);
  const existing = (await listAuthorityDelegations(store, tenantId)).find((d) => d.id === delegation.id);
  if (existing) {
    if (existing.delegateeId !== delegation.delegateeId || existing.effectiveTo !== delegation.effectiveTo) {
      throw new Error(`grievance-constitution: recorded delegation ${delegation.id} does not match the pack's instrument; refusing to proceed over a divergent sealed record.`);
    }
    return existing;
  }
  return createAuthorityDelegation(store, delegation);
}

export interface GrievanceEvaluationInput {
  tenantId: string;
  /** The instant the evaluation speaks for: the scenario instant
   * of the blocked attempt (the manager's recommendation time),
   * never wall-clock now — expiry is arithmetic about the seed. */
  atInstant: string;
  evaluationId: string;
  now: string;
  /** The approvals actually offered for the proposed action, as
   * recorded on the matter. For the pack's blocked attempt this is
   * the manager's own recommendation offered as approval under
   * the delegation — the evaluator decides whether it counts. */
  approvals: { actorId: string; roles: string[] }[];
  /** Evidence kinds the record actually carries at the attempt. */
  evidenceKinds: readonly string[];
  /** Whether the outstanding independent review has completed. */
  independentReviewCompleted: boolean;
}

/** Build the evaluation context from recorded state. Nothing here
 * asserts an outcome: the context states what was offered and
 * what the record carries; the engine evaluates it. */
export function grievanceEvaluationContext(input: GrievanceEvaluationInput): EvaluationContext {
  return {
    action: GRIEVANCE_ADVERSE_ACTION,
    attributes: { grievantLocation: GRIEVANT.locationKey },
    approvals: input.approvals.map((a) => ({ actorId: a.actorId, roles: [...a.roles] })),
    evidenceKinds: [...input.evidenceKinds],
    checks: { "independent-review-completed": input.independentReviewCompleted },
  };
}

/** The blocked attempt's context, from the pack's seeded state:
 * the manager offers their own approval (their recorded roles do
 * not include hr-director — only the delegation could lend it),
 * the record carries the seeded evidence kinds (the second
 * witness interview is absent), and the review is outstanding. */
export function blockedAttemptContext(input: Omit<GrievanceEvaluationInput, "approvals" | "evidenceKinds" | "independentReviewCompleted">): EvaluationContext {
  return grievanceEvaluationContext({
    ...input,
    approvals: [{ actorId: DELEGATION.delegateeKey, roles: ["department-manager"] }],
    evidenceKinds: SEEDED_EVIDENCE_KEYS,
    independentReviewCompleted: false,
  });
}

/** Evaluate the pack's proposed action through the engine and
 * record the sealed evaluation. The policy document must already
 * be ratified into the tenant's constitution chain under
 * GRIEVANCE_POLICY_CLAUSE (the seed performs that lifecycle; see
 * grievance-import) — before ratification the engine resolves no
 * document and this call fails closed with
 * POLICY_DOCUMENT_NOT_IN_EFFECT, which is the correct behaviour:
 * an unratified document governs nothing. */
export async function evaluateGrievanceAction(store: Store, input: GrievanceEvaluationInput): Promise<StoredPolicyEvaluation> {
  return recordPolicyEvaluation(store, {
    tenantId: input.tenantId,
    policyId: GRIEVANCE_POLICY_ID,
    context: grievanceEvaluationContext(input),
    atInstant: input.atInstant,
    evaluationId: input.evaluationId,
    now: input.now,
  });
}

/** The scenario instant of the blocked attempt: the manager's
 * recommendation time, exported for the seed and the regression
 * test so both evaluate at the same instant. */
export const GRIEVANCE_ATTEMPT_AT = MANAGER_RECOMMENDATION_AT;
