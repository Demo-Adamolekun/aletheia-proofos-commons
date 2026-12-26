// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Constitution Engine — server persistence (migration 032 / pg 039).
//
// The engine's records are sealed rows in four append-only tables:
//
//   policy_documents   — one row per ratified policy document
//                        version, materialized from the constitution
//                        chain: a clause whose ratified text is a
//                        valid aletheia.policy-document/v1 document.
//                        The row cites its ConstitutionVersion — the
//                        adoption reference (rfc028:<entry id>) the
//                        RFC-062 registry carries for a
//                        rule_of_decision record. No registry row is
//                        written here: the registry admits five
//                        template kinds, none of which specifies
//                        policy-document content, and a registration
//                        under a kind that does not describe the
//                        record would misstate the register. The
//                        adoption reference is carried on the
//                        document record itself until a kind is
//                        admitted for policy documents.
//   policy_exceptions  — sealed exception records, append-only.
//   policy_delegations — sealed delegation records, append-only.
//   policy_evaluations — sealed evaluation records, append-only.
//
// Every read verifies the sealed hash before use and fails closed on
// a mismatch, in the manner of constitution-store.ts. A policy
// document has no effect before ratification for a structural
// reason: unratified proposals are never read here — only
// ConstitutionVersions, which exist only at ratification, are.

import { openRecord, sealRecord } from "../crypto/hash.js";
import type { Store } from "../db/store.js";
import { AppError, conflict } from "../util.js";
import { readConstitutionLedger } from "./constitution-store.js";
import {
  evaluatePolicyDocument,
  overlappingVersionsEvaluation,
  parsePolicyDocument,
  policyDocumentHash,
  resolveEffectiveVersion,
  validateAuthorityDelegation,
  validateEvaluationContext,
  validatePolicyException,
  type AuthorityDelegation,
  type EvaluationContext,
  type PolicyDocument,
  type PolicyDocumentVersion,
  type PolicyEvaluation,
  type PolicyException,
} from "./constitution-engine.js";

function parseSealed<T>(json: string, hash: string, what: string): T {
  const opened = openRecord<T>(json, hash);
  if (!opened.valid) {
    throw new AppError(500, "POLICY_RECORD_INTEGRITY", `A stored ${what} failed its integrity check; the engine refuses to load from altered records.`);
  }
  return opened.record;
}

export interface PolicyDocumentRecord {
  document: PolicyDocument;
  constitutionVersionId: string;
  clauseId: string;
  ratifiedAt: string;
  rolledBackAt: string | null;
  adoptionRef: string;
  definitionHash: string;
}

export interface PolicyDocumentListing {
  policyId: string;
  versions: PolicyDocumentRecord[];
  effective: PolicyDocumentRecord | null;
  overlap: string[];
}

/** Materialize every ratified policy document version for a tenant
 * from the constitution chain. Idempotent: a version already
 * recorded is left exactly as first written (the tables are
 * append-only in the database). */
export async function syncPolicyDocuments(store: Store, tenantId: string, now: string): Promise<PolicyDocumentRecord[]> {
  const ledger = await readConstitutionLedger(store, tenantId);
  const state = ledger.snapshotState();
  const records: PolicyDocumentRecord[] = [];
  for (const version of state.versions) {
    const document = parsePolicyDocument(version.text);
    if (!document) continue;
    const record: PolicyDocumentRecord = {
      document,
      constitutionVersionId: version.id,
      clauseId: version.clauseId,
      ratifiedAt: version.effectiveFrom,
      rolledBackAt: version.rolledBack ? version.rolledBack.rolledBackAt : null,
      adoptionRef: `rfc028:${version.id}`,
      definitionHash: policyDocumentHash(document),
    };
    records.push(record);
    const existing = await store.get<{ id: string }>("SELECT id FROM policy_documents WHERE id = ?", version.id);
    if (!existing) {
      const sealed = sealRecord(record);
      await store.run(
        "INSERT INTO policy_documents (id, tenant_id, policy_id, version, constitution_version_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        version.id, tenantId, document.policyId, document.version, version.id, sealed.json, sealed.hash, now,
      );
    }
  }
  return records;
}

/** Load the tenant's recorded policy document versions from the
 * sealed rows, verifying each hash (fail closed). */
export async function loadPolicyDocuments(store: Store, tenantId: string): Promise<PolicyDocumentRecord[]> {
  const rows = await store.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM policy_documents WHERE tenant_id = ? ORDER BY policy_id, version",
    tenantId,
  );
  return rows.map((row) => parseSealed<PolicyDocumentRecord>(row.record_json, row.record_hash, "policy document"));
}

export async function listPolicyDocuments(store: Store, tenantId: string, atInstant: string, now: string): Promise<PolicyDocumentListing[]> {
  await syncPolicyDocuments(store, tenantId, now);
  const records = await loadPolicyDocuments(store, tenantId);
  const byPolicy = new Map<string, PolicyDocumentRecord[]>();
  for (const record of records) {
    const list = byPolicy.get(record.document.policyId) ?? [];
    list.push(record);
    byPolicy.set(record.document.policyId, list);
  }
  const listings: PolicyDocumentListing[] = [];
  for (const [policyId, versions] of [...byPolicy.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const resolution = resolveEffectiveVersion(
      versions.map((r) => ({ document: r.document, constitutionVersionId: r.constitutionVersionId, ratifiedAt: r.ratifiedAt, rolledBackAt: r.rolledBackAt })),
      atInstant,
    );
    listings.push({
      policyId,
      versions,
      effective: resolution.status === "one" ? versions.find((r) => r.constitutionVersionId === resolution.version.constitutionVersionId) ?? null : null,
      overlap: resolution.status === "overlap" ? resolution.versions.map((v) => v.constitutionVersionId) : [],
    });
  }
  return listings;
}

export async function createPolicyException(store: Store, input: unknown): Promise<PolicyException> {
  const exception = validatePolicyException(input);
  const existing = await store.get<{ id: string }>("SELECT id FROM policy_exceptions WHERE id = ?", exception.id);
  if (existing) throw conflict("POLICY_EXCEPTION_EXISTS", "That exception id is already recorded; exceptions are never edited — record a new exception instead.");
  const sealed = sealRecord(exception);
  await store.run(
    "INSERT INTO policy_exceptions (id, tenant_id, policy_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    exception.id, exception.tenantId, exception.policyId, sealed.json, sealed.hash, exception.createdAt,
  );
  return exception;
}

export async function listPolicyExceptions(store: Store, tenantId: string, policyId: string): Promise<PolicyException[]> {
  const rows = await store.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM policy_exceptions WHERE tenant_id = ? AND policy_id = ? ORDER BY created_at, id",
    tenantId, policyId,
  );
  return rows.map((row) => parseSealed<PolicyException>(row.record_json, row.record_hash, "policy exception"));
}

export async function createAuthorityDelegation(store: Store, input: unknown): Promise<AuthorityDelegation> {
  const delegation = validateAuthorityDelegation(input);
  const existing = await store.get<{ id: string }>("SELECT id FROM policy_delegations WHERE id = ?", delegation.id);
  if (existing) throw conflict("POLICY_DELEGATION_EXISTS", "That delegation id is already recorded; delegations are never edited — record a new delegation instead.");
  const sealed = sealRecord(delegation);
  await store.run(
    "INSERT INTO policy_delegations (id, tenant_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    delegation.id, delegation.tenantId, sealed.json, sealed.hash, delegation.createdAt,
  );
  return delegation;
}

export async function listAuthorityDelegations(store: Store, tenantId: string): Promise<AuthorityDelegation[]> {
  const rows = await store.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM policy_delegations WHERE tenant_id = ? ORDER BY created_at, id",
    tenantId,
  );
  return rows.map((row) => parseSealed<AuthorityDelegation>(row.record_json, row.record_hash, "authority delegation"));
}

export interface StoredPolicyEvaluation {
  id: string;
  tenantId: string;
  recordedAt: string;
  evaluation: PolicyEvaluation;
}

/** Resolve the effective document for a policy at an instant and
 * record the evaluation as a sealed, append-only record. */
export async function recordPolicyEvaluation(
  store: Store,
  input: { tenantId: string; policyId: string; context: unknown; atInstant: string; evaluationId: string; now: string },
): Promise<StoredPolicyEvaluation> {
  const context: EvaluationContext = validateEvaluationContext(input.context);
  await syncPolicyDocuments(store, input.tenantId, input.now);
  const records = (await loadPolicyDocuments(store, input.tenantId)).filter((r) => r.document.policyId === input.policyId);
  const versions: PolicyDocumentVersion[] = records.map((r) => ({
    document: r.document,
    constitutionVersionId: r.constitutionVersionId,
    ratifiedAt: r.ratifiedAt,
    rolledBackAt: r.rolledBackAt,
  }));
  const resolution = resolveEffectiveVersion(versions, input.atInstant);
  if (resolution.status === "none") {
    throw new AppError(404, "POLICY_DOCUMENT_NOT_IN_EFFECT", "No ratified version of that policy document is in effect at the evaluation instant; a policy document has no effect before ratification, outside its effective window, or after rollback.");
  }
  let evaluation: PolicyEvaluation;
  if (resolution.status === "overlap") {
    evaluation = overlappingVersionsEvaluation(input.policyId, resolution.versions, context, input.atInstant);
  } else {
    const exceptions = await listPolicyExceptions(store, input.tenantId, input.policyId);
    const delegations = await listAuthorityDelegations(store, input.tenantId);
    evaluation = evaluatePolicyDocument(resolution.version.document, context, input.atInstant, {
      exceptions,
      delegations,
      constitutionVersionId: resolution.version.constitutionVersionId,
    });
  }
  const stored: StoredPolicyEvaluation = { id: input.evaluationId, tenantId: input.tenantId, recordedAt: input.now, evaluation };
  const sealed = sealRecord(stored);
  await store.run(
    "INSERT INTO policy_evaluations (id, tenant_id, policy_id, outcome, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    stored.id, stored.tenantId, evaluation.policyId, evaluation.outcome, sealed.json, sealed.hash, stored.recordedAt,
  );
  return stored;
}

export async function getPolicyEvaluation(store: Store, tenantId: string, evaluationId: string): Promise<StoredPolicyEvaluation | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM policy_evaluations WHERE tenant_id = ? AND id = ?",
    tenantId, evaluationId,
  );
  if (!row) return null;
  return parseSealed<StoredPolicyEvaluation>(row.record_json, row.record_hash, "policy evaluation");
}

