// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Policy as Code PC1 — server persistence (migration 036 / pg 043).
//
// Three tables:
//
//   policy_drafts               — the authoring working copies. A
//                                 draft is mutable while it is a
//                                 draft (authoring is editing); its
//                                 row carries the record as canonical
//                                 JSON plus its SHA-256, verified on
//                                 every read, failing closed. Once a
//                                 draft is proposed into the RFC-028
//                                 lifecycle it is frozen here — from
//                                 then on the lifecycle's own records
//                                 are the record, as the engine's
//                                 policy_documents materialization
//                                 already assumes.
//   policy_conflict_queue       — one append-only sealed row per
//                                 conflict finding, keyed by the
//                                 finding's fingerprint for the
//                                 draft. Entries are never edited or
//                                 deleted; an entry's standing
//                                 (open / accepted / superseded) is
//                                 computed at read from the draft's
//                                 current findings and the
//                                 dispositions table.
//   policy_conflict_dispositions — append-only sealed dispositions:
//                                 an authorized human's recorded
//                                 acceptance, with rationale, of a
//                                 queue entry whose class allows
//                                 acceptance.
//
// Proposing a draft is the one bridge to effect: it runs the static
// checks once more, refuses while any material conflict stands
// unresolved (open and blocking), and otherwise creates the RFC-028
// clause amendment whose text is the document JSON — the exact
// shape the Constitution Engine consumes at ratification. PC1 adds
// no shortcut around that lifecycle and no second lifecycle.

import { openRecord, sealRecord } from "../crypto/hash.js";
import type { Store } from "../db/store.js";
import { AppError, conflict } from "../util.js";
import type { ConstitutionActor } from "./constitution.js";
import { withConstitutionLedger } from "./constitution-store.js";
import { listAuthorityDelegations, listPolicyExceptions, loadPolicyDocuments } from "./constitution-engine-store.js";
import {
  checkPolicyDraft,
  validatePolicyDraft,
  type PolicyCheckContext,
  type PolicyConflictFinding,
  type PolicyDraft,
} from "./policy-authoring.js";

function parseSealed<T>(json: string, hash: string, what: string): T {
  const opened = openRecord<T>(json, hash);
  if (!opened.valid) {
    throw new AppError(500, "POLICY_AUTHORING_RECORD_INTEGRITY", `A stored ${what} failed its integrity check; policy authoring refuses to load from altered records.`);
  }
  return opened.record;
}

export interface StoredPolicyDraft {
  draft: PolicyDraft;
  findings: PolicyConflictFinding[];
}

export interface PolicyConflictQueueEntry {
  id: string;
  tenantId: string;
  draftId: string;
  policyId: string;
  finding: PolicyConflictFinding;
  detectedAt: string;
}

export type PolicyConflictStanding = "open" | "accepted" | "superseded";

export interface PolicyConflictQueueListing extends PolicyConflictQueueEntry {
  standing: PolicyConflictStanding;
  disposition: PolicyConflictDisposition | null;
}

export interface PolicyConflictDisposition {
  schema: "aletheia.policy-conflict-disposition/v1";
  id: string;
  tenantId: string;
  queueEntryId: string;
  disposition: "accepted";
  rationale: string;
  disposedBy: string;
  disposedAt: string;
}

/** Assemble the recorded context the static checks run over for one
 * draft: ratified versions of the same policy, the tenant's other
 * drafts of it, its recorded exceptions, and its delegations. */
async function checkContext(store: Store, draft: PolicyDraft, siblingDrafts: PolicyDraft[]): Promise<PolicyCheckContext> {
  const ratified = (await loadPolicyDocuments(store, draft.tenantId)).filter((r) => r.document.policyId === draft.document.policyId).map((r) => r.document);
  const others = [...ratified, ...siblingDrafts.filter((d) => d.id !== draft.id).map((d) => d.document)];
  const exceptions = await listPolicyExceptions(store, draft.tenantId, draft.document.policyId);
  const delegations = await listAuthorityDelegations(store, draft.tenantId);
  return { otherVersions: others, exceptions, delegations };
}

async function loadDraftRow(store: Store, tenantId: string, draftId: string): Promise<StoredPolicyDraft | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM policy_drafts WHERE tenant_id = ? AND id = ?", tenantId, draftId);
  if (!row) return null;
  return parseSealed<StoredPolicyDraft>(row.record_json, row.record_hash, "policy draft");
}

export async function listPolicyDrafts(store: Store, tenantId: string): Promise<StoredPolicyDraft[]> {
  const rows = await store.all<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM policy_drafts WHERE tenant_id = ? ORDER BY created_at, id", tenantId);
  return rows.map((row) => parseSealed<StoredPolicyDraft>(row.record_json, row.record_hash, "policy draft"));
}

export async function getPolicyDraft(store: Store, tenantId: string, draftId: string): Promise<StoredPolicyDraft | null> {
  return loadDraftRow(store, tenantId, draftId);
}

/** Record any findings of the draft's latest check that the queue
 * does not already carry for this draft. Append-only: entries are
 * never removed when a later check stops reporting them — their
 * standing becomes "superseded" at read instead. */
async function enqueueFindings(store: Store, draft: PolicyDraft, findings: PolicyConflictFinding[], now: string): Promise<void> {
  for (const finding of findings) {
    const id = `${draft.id}--${finding.fingerprint.replace("sha256:", "")}`;
    const existing = await store.get<{ id: string }>("SELECT id FROM policy_conflict_queue WHERE id = ?", id);
    if (existing) continue;
    const entry: PolicyConflictQueueEntry = { id, tenantId: draft.tenantId, draftId: draft.id, policyId: draft.document.policyId, finding, detectedAt: now };
    const sealed = sealRecord(entry);
    await store.run(
      "INSERT INTO policy_conflict_queue (id, tenant_id, draft_id, policy_id, fingerprint, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      entry.id, entry.tenantId, entry.draftId, entry.policyId, finding.fingerprint, sealed.json, sealed.hash, now,
    );
  }
}

async function persistDraft(store: Store, stored: StoredPolicyDraft, insert: boolean): Promise<StoredPolicyDraft> {
  const sealed = sealRecord(stored);
  if (insert) {
    await store.run(
      "INSERT INTO policy_drafts (id, tenant_id, policy_id, version, status, record_json, record_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      stored.draft.id, stored.draft.tenantId, stored.draft.document.policyId, stored.draft.document.version, stored.draft.status, sealed.json, sealed.hash, stored.draft.createdAt, stored.draft.updatedAt,
    );
  } else {
    await store.run(
      "UPDATE policy_drafts SET status = ?, record_json = ?, record_hash = ?, updated_at = ? WHERE tenant_id = ? AND id = ?",
      stored.draft.status, sealed.json, sealed.hash, stored.draft.updatedAt, stored.draft.tenantId, stored.draft.id,
    );
  }
  await enqueueFindings(store, stored.draft, stored.findings, stored.draft.updatedAt);
  return stored;
}

/** Create a draft: validate (the engine's document validator plus
 * the authoring metadata), run the static checks, queue the
 * findings. A draft has no effect; creating one changes nothing
 * outside the authoring tables. */
export async function createPolicyDraft(store: Store, input: unknown): Promise<StoredPolicyDraft> {
  const draft = validatePolicyDraft(input);
  if (draft.status !== "draft" || draft.proposalId !== null) {
    throw conflict("POLICY_DRAFT_STATE", "A new draft starts as a draft with no proposal; effect comes only through the lifecycle.");
  }
  const existing = await loadDraftRow(store, draft.tenantId, draft.id);
  if (existing) throw conflict("POLICY_DRAFT_EXISTS", "That draft id is already recorded; drafts are edited, never recreated under the same id.");
  const siblings = (await listPolicyDrafts(store, draft.tenantId)).map((s) => s.draft).filter((d) => d.document.policyId === draft.document.policyId);
  const findings = checkPolicyDraft(draft, await checkContext(store, draft, siblings));
  return persistDraft(store, { draft, findings }, true);
}

/** Edit a draft that is still a draft. A proposed draft is frozen:
 * its document is before the lifecycle, and changing it here would
 * fork the record the ratifiers see. */
export async function updatePolicyDraft(store: Store, tenantId: string, draftId: string, input: { document: unknown; metadata: unknown }, now: string): Promise<StoredPolicyDraft> {
  const current = await loadDraftRow(store, tenantId, draftId);
  if (!current) throw new AppError(404, "POLICY_DRAFT_NOT_FOUND", "No policy draft with that id exists for this institution.");
  if (current.draft.status !== "draft") {
    throw conflict("POLICY_DRAFT_FROZEN", "That draft has been proposed into the constitution lifecycle and is frozen here; author a new draft to change it.");
  }
  const draft = validatePolicyDraft({ ...current.draft, document: input.document, metadata: input.metadata, updatedAt: now });
  const siblings = (await listPolicyDrafts(store, tenantId)).map((s) => s.draft).filter((d) => d.document.policyId === draft.document.policyId);
  const findings = checkPolicyDraft(draft, await checkContext(store, draft, siblings));
  return persistDraft(store, { draft, findings }, false);
}

export async function listPolicyConflictQueue(store: Store, tenantId: string): Promise<PolicyConflictQueueListing[]> {
  const rows = await store.all<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM policy_conflict_queue WHERE tenant_id = ? ORDER BY created_at, id", tenantId);
  const entries = rows.map((row) => parseSealed<PolicyConflictQueueEntry>(row.record_json, row.record_hash, "policy conflict queue entry"));
  const dispositionRows = await store.all<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM policy_conflict_dispositions WHERE tenant_id = ? ORDER BY created_at, id", tenantId);
  const dispositions = new Map<string, PolicyConflictDisposition>();
  for (const row of dispositionRows) {
    const disposition = parseSealed<PolicyConflictDisposition>(row.record_json, row.record_hash, "policy conflict disposition");
    dispositions.set(disposition.queueEntryId, disposition);
  }
  const drafts = new Map<string, StoredPolicyDraft>();
  for (const stored of await listPolicyDrafts(store, tenantId)) drafts.set(stored.draft.id, stored);
  return entries.map((entry) => {
    const disposition = dispositions.get(entry.id) ?? null;
    const current = drafts.get(entry.draftId);
    const stillFound = current !== undefined && current.findings.some((f) => f.fingerprint === entry.finding.fingerprint);
    const standing: PolicyConflictStanding = disposition ? "accepted" : stillFound ? "open" : "superseded";
    return { ...entry, standing, disposition };
  });
}

/** Accept a queue entry, with a recorded rationale, as a sealed
 * disposition. Only classes the spec allows to be accepted can be:
 * circular approvals and impossible conditions are refusals at
 * validation and must be amended away. Accepting never edits the
 * draft and never resolves anything by itself beyond recording the
 * authorized human's disposition — the system resolves no material
 * conflict on its own. */
export async function disposePolicyConflict(
  store: Store,
  input: { tenantId: string; queueEntryId: string; dispositionId: string; rationale: string; disposedBy: string; now: string },
): Promise<PolicyConflictDisposition> {
  const row = await store.get<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM policy_conflict_queue WHERE tenant_id = ? AND id = ?", input.tenantId, input.queueEntryId);
  if (!row) throw new AppError(404, "POLICY_CONFLICT_NOT_FOUND", "No conflict queue entry with that id exists for this institution.");
  const entry = parseSealed<PolicyConflictQueueEntry>(row.record_json, row.record_hash, "policy conflict queue entry");
  if (!entry.finding.acceptable) {
    throw conflict("POLICY_CONFLICT_NOT_ACCEPTABLE", `A ${entry.finding.conflictClass} finding is a refusal at validation: it cannot be accepted with a rationale; amend the draft so the check no longer reports it.`);
  }
  const listings = await listPolicyConflictQueue(store, input.tenantId);
  const listing = listings.find((l) => l.id === entry.id);
  if (!listing || listing.standing !== "open") {
    throw conflict("POLICY_CONFLICT_NOT_OPEN", "That conflict queue entry is not open; a superseded or already-dispositioned entry takes no new disposition.");
  }
  const disposition: PolicyConflictDisposition = {
    schema: "aletheia.policy-conflict-disposition/v1",
    id: input.dispositionId,
    tenantId: input.tenantId,
    queueEntryId: entry.id,
    disposition: "accepted",
    rationale: input.rationale,
    disposedBy: input.disposedBy,
    disposedAt: input.now,
  };
  const sealed = sealRecord(disposition);
  await store.run(
    "INSERT INTO policy_conflict_dispositions (id, tenant_id, queue_entry_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    disposition.id, disposition.tenantId, disposition.queueEntryId, sealed.json, sealed.hash, disposition.disposedAt,
  );
  return disposition;
}

/** The draft's currently blocking findings that stand unresolved:
 * reported by the latest check and not accepted by a disposition. */
export async function unresolvedBlockingFindings(store: Store, tenantId: string, draftId: string): Promise<PolicyConflictFinding[]> {
  const current = await loadDraftRow(store, tenantId, draftId);
  if (!current) throw new AppError(404, "POLICY_DRAFT_NOT_FOUND", "No policy draft with that id exists for this institution.");
  const queue = await listPolicyConflictQueue(store, tenantId);
  const accepted = new Set(queue.filter((l) => l.draftId === draftId && l.standing === "accepted").map((l) => l.finding.fingerprint));
  return current.findings.filter((f) => f.blocking && !accepted.has(f.fingerprint));
}

/** Propose a draft into the RFC-028 lifecycle. Refused while any
 * material conflict stands unresolved. The proposal is an ordinary
 * clause amendment — clause `policy-documents.<policyId>`, text the
 * document JSON — proposed by the calling human with a human
 * origin; shadow review, commit, verification, and ratification by
 * a different human proceed through the constitution routes exactly
 * as for any amendment, and the document takes effect only at
 * ratification, when the engine materializes it. */
export async function proposePolicyDraft(
  store: Store,
  input: { tenantId: string; draftId: string; changeReason: string; actor: ConstitutionActor; originRef: string; now: string },
): Promise<StoredPolicyDraft> {
  const current = await loadDraftRow(store, input.tenantId, input.draftId);
  if (!current) throw new AppError(404, "POLICY_DRAFT_NOT_FOUND", "No policy draft with that id exists for this institution.");
  if (current.draft.status !== "draft") throw conflict("POLICY_DRAFT_FROZEN", "That draft has already been proposed into the constitution lifecycle.");
  const unresolved = await unresolvedBlockingFindings(store, input.tenantId, input.draftId);
  if (unresolved.length > 0) {
    throw conflict(
      "POLICY_CONFLICTS_UNRESOLVED",
      `This draft carries ${unresolved.length} unresolved material conflict(s) (${unresolved.map((f) => f.conflictClass).join(", ")}); an unresolved material conflict blocks activation — amend the draft or record an acceptance where the class allows it before proposing.`,
    );
  }
  const proposal = await withConstitutionLedger(store, input.tenantId, input.now, (ledger) =>
    ledger.propose(
      {
        tenantId: input.tenantId,
        clauseId: `policy-documents.${current.draft.document.policyId}`,
        proposedText: JSON.stringify(current.draft.document),
        changeReason: input.changeReason,
        proposedBy: input.actor,
        advisoryOrigin: { originKind: "human", originRef: input.originRef, debateRecordId: null },
        emergencyWindow: null,
      },
      input.now,
    ),
  );
  const draft: PolicyDraft = { ...current.draft, status: "proposed", proposalId: proposal.id, updatedAt: input.now };
  return persistDraft(store, { draft, findings: current.findings }, false);
}
