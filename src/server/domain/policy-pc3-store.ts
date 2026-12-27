// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Policy as Code PC3 — server persistence (migration 037 / pg 044).
//
// Three append-only tables hold this layer's sealed records:
//
//   policy_simulation_reports    — simulation reports: a draft
//                                  policy document evaluated against
//                                  synthetic scenarios, with the
//                                  version in effect as baseline.
//                                  Simulating a draft never brings
//                                  it into effect.
//   policy_translation_proposals — translation proposals: source
//                                  provisions, the proposed draft,
//                                  computed coverage, ambiguities.
//   policy_translation_validations — recorded human validations of
//                                  proposals. A validation must
//                                  disposition every ambiguity in
//                                  the proposal, and a proposal is
//                                  validated at most once. A
//                                  validated proposal still takes
//                                  effect only through the RFC-028
//                                  ratification lifecycle — nothing
//                                  here writes to the constitution
//                                  chain.
//
// Every read verifies the sealed hash before use and fails closed
// on a mismatch, in the manner of constitution-engine-store.ts.

import { openRecord, sealRecord } from "../crypto/hash.js";
import type { Store } from "../db/store.js";
import { AppError, badRequest, conflict } from "../util.js";
import { resolveEffectiveVersion, validatePolicyDocument } from "./constitution-engine.js";
import { listAuthorityDelegations, listPolicyDocuments, listPolicyExceptions } from "./constitution-engine-store.js";
import { simulatePolicyDraft, validateSimulationScenarios, type PolicySimulationContent } from "./policy-simulation.js";
import {
  buildTranslationProposal,
  validatePolicyProvisions,
  validateTranslationValidation,
  type PolicyTranslator,
  type TranslationProposalContent,
  type TranslationValidation,
} from "./policy-translation.js";

function parseSealed<T>(json: string, hash: string, what: string): T {
  const opened = openRecord<T>(json, hash);
  if (!opened.valid) {
    throw new AppError(500, "POLICY_RECORD_INTEGRITY", `A stored ${what} failed its integrity check; the policy layer refuses to load from altered records.`);
  }
  return opened.record;
}

export interface StoredPolicySimulation {
  id: string;
  tenantId: string;
  recordedAt: string;
  report: PolicySimulationContent;
}

export interface StoredTranslationProposal {
  id: string;
  tenantId: string;
  recordedAt: string;
  submittedBy: string;
  proposal: TranslationProposalContent;
}

export interface StoredTranslationValidation {
  validation: TranslationValidation;
}

/** Resolve the baseline for a simulation: the version of the same
 * policy in effect at the instant, from the tenant's ratified
 * documents (null where none is in effect — an overlap resolves to
 * no baseline rather than a silent pick, mirroring the engine). */
async function baselineDocument(store: Store, tenantId: string, policyId: string, atInstant: string, now: string): Promise<ReturnType<typeof validatePolicyDocument> | null> {
  const listings = await listPolicyDocuments(store, tenantId, atInstant, now);
  const listing = listings.find((l) => l.policyId === policyId);
  if (!listing) return null;
  const resolution = resolveEffectiveVersion(
    listing.versions.map((r) => ({ document: r.document, constitutionVersionId: r.constitutionVersionId, ratifiedAt: r.ratifiedAt, rolledBackAt: r.rolledBackAt })),
    atInstant,
  );
  return resolution.status === "one" ? resolution.version.document : null;
}

export async function recordPolicySimulation(
  store: Store,
  input: { tenantId: string; draftDocument: unknown; scenarios: unknown; atInstant: string; reportId: string; now: string },
): Promise<StoredPolicySimulation> {
  const draft = validatePolicyDocument(input.draftDocument);
  const scenarios = validateSimulationScenarios(input.scenarios);
  const baseline = await baselineDocument(store, input.tenantId, draft.policyId, input.atInstant, input.now);
  const exceptions = await listPolicyExceptions(store, input.tenantId, draft.policyId);
  const delegations = await listAuthorityDelegations(store, input.tenantId);
  const report = simulatePolicyDraft({ draft, baseline, scenarios, atInstant: input.atInstant, exceptions, delegations });
  const stored: StoredPolicySimulation = { id: input.reportId, tenantId: input.tenantId, recordedAt: input.now, report };
  const sealed = sealRecord(stored);
  await store.run(
    "INSERT INTO policy_simulation_reports (id, tenant_id, policy_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    stored.id, stored.tenantId, report.policyId, sealed.json, sealed.hash, stored.recordedAt,
  );
  return stored;
}

export async function getPolicySimulationReport(store: Store, tenantId: string, reportId: string): Promise<StoredPolicySimulation | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM policy_simulation_reports WHERE tenant_id = ? AND id = ?",
    tenantId, reportId,
  );
  if (!row) return null;
  return parseSealed<StoredPolicySimulation>(row.record_json, row.record_hash, "policy simulation report");
}

export async function createTranslationProposal(
  store: Store,
  input: { tenantId: string; proposalId: string; policyId: string; version: number; provisions: unknown; translator: PolicyTranslator; submittedBy: string; now: string },
): Promise<StoredTranslationProposal> {
  const provisions = validatePolicyProvisions(input.provisions);
  const proposal = buildTranslationProposal({ policyId: input.policyId, version: input.version, provisions, translator: input.translator });
  const stored: StoredTranslationProposal = { id: input.proposalId, tenantId: input.tenantId, recordedAt: input.now, submittedBy: input.submittedBy, proposal };
  const sealed = sealRecord(stored);
  await store.run(
    "INSERT INTO policy_translation_proposals (id, tenant_id, policy_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    stored.id, stored.tenantId, proposal.policyId, sealed.json, sealed.hash, stored.recordedAt,
  );
  return stored;
}

export async function getTranslationProposal(store: Store, tenantId: string, proposalId: string): Promise<StoredTranslationProposal | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM policy_translation_proposals WHERE tenant_id = ? AND id = ?",
    tenantId, proposalId,
  );
  if (!row) return null;
  return parseSealed<StoredTranslationProposal>(row.record_json, row.record_hash, "policy translation proposal");
}

export async function getTranslationValidation(store: Store, tenantId: string, proposalId: string): Promise<TranslationValidation | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM policy_translation_validations WHERE tenant_id = ? AND proposal_id = ? ORDER BY created_at, id LIMIT 1",
    tenantId, proposalId,
  );
  if (!row) return null;
  return parseSealed<TranslationValidation>(row.record_json, row.record_hash, "policy translation validation");
}

/**
 * Record a named administrator's validation of a translation
 * proposal. Refuses when the proposal does not exist, when it has
 * already been validated, or when any ambiguity record in the
 * proposal is left without a disposition — the ambiguity rule is
 * enforced here, at the only point it can be.
 */
export async function recordTranslationValidation(
  store: Store,
  input: { tenantId: string; proposalId: string; validationId: string; validatorId: string; note: unknown; ambiguityDispositions: unknown; now: string },
): Promise<TranslationValidation> {
  const stored = await getTranslationProposal(store, input.tenantId, input.proposalId);
  if (!stored) throw new AppError(404, "POLICY_TRANSLATION_NOT_FOUND", "No translation proposal with that id exists for this institution.");
  const existing = await getTranslationValidation(store, input.tenantId, input.proposalId);
  if (existing) throw conflict("POLICY_TRANSLATION_ALREADY_VALIDATED", "That translation proposal already carries a recorded validation; a new proposal is the path to a new validation.");
  const validation = validateTranslationValidation({
    id: input.validationId,
    tenantId: input.tenantId,
    proposalId: input.proposalId,
    validatorId: input.validatorId,
    confirmedAt: input.now,
    note: input.note,
    ambiguityDispositions: input.ambiguityDispositions,
    createdBy: input.validatorId,
    createdAt: input.now,
  });
  const dispositioned = new Set(validation.ambiguityDispositions.map((d) => d.ambiguityId));
  const missing = stored.proposal.ambiguities.filter((a) => !dispositioned.has(a.id));
  if (missing.length > 0) {
    throw badRequest(
      "POLICY_TRANSLATION_AMBIGUITIES_UNDISPOSITIONED",
      `The validation leaves ${missing.length} ambiguity record(s) without a disposition (${missing.map((a) => a.id).join(", ")}); every ambiguity a translation carries must be dispositioned by the validating administrator, not resolved silently.`,
    );
  }
  const sealed = sealRecord(validation);
  await store.run(
    "INSERT INTO policy_translation_validations (id, tenant_id, proposal_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    validation.id, validation.tenantId, validation.proposalId, sealed.json, sealed.hash, validation.createdAt,
  );
  return validation;
}
