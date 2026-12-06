// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-028 — Constitution Amendment Lifecycle, server persistence.
//
// domain/constitution.ts is the pure lifecycle ledger; this module is its
// store-backed surface (migration 027 / pg 033). Every transition runs
// the same way: hydrate the tenant's ledger from sealed rows, apply the
// ledger transition, and append the state delta in one transaction —
//
//   * a new or changed proposal appends its next sealed snapshot
//     (constitution_proposals is append-only; reads take the highest seq);
//   * a new ConstitutionVersion is written exactly once, in its
//     as-ratified form, together with the ledger's sealed copy — the row
//     is immutable in the database, so what was ratified is what is kept;
//   * the only changes a version can undergo afterwards — supersession
//     and rollback — are appended as event rows
//     (constitution_version_events) and reapplied at hydration, in order;
//   * a new Human Ratification Event appends its row.
//
// Hydration verifies every sealed row's hash before use: a tampered row
// fails the load (fail closed) rather than quietly amending the rule-book
// from altered records. Nothing here weakens the ledger's own rules —
// human-only transitions, self-ratification refusal, and the canonization
// preconditions are all enforced inside the ledger, on hydrated state.

import { openRecord, sealRecord } from "../crypto/hash.js";
import type { Store, TxStore } from "../db/store.js";
import { AppError, newId } from "../util.js";
import {
  ConstitutionLedger,
  type ConstitutionLedgerState,
  type ConstitutionVersion,
  type ConstitutionalPatchProposal,
  type HumanRatificationEvent,
  type RolledBackMarker,
} from "./constitution.js";

interface VersionEventRecord {
  versionId: string;
  kind: "superseded" | "rolled_back";
  effectiveTo: string;
  rolledBack: RolledBackMarker | null;
}

function parseSealed<T>(json: string, hash: string, what: string): T {
  const opened = openRecord<T>(json, hash);
  if (!opened.valid) {
    throw new AppError(500, "CONSTITUTION_RECORD_INTEGRITY", `A stored constitution ${what} failed its integrity check; the ledger refuses to load from altered records.`);
  }
  return opened.record;
}

/** Hydrate one tenant's ledger from the store. Fails closed on any
 * sealed row whose hash does not verify. */
export async function loadConstitutionLedger(store: Store | TxStore, tenantId: string): Promise<ConstitutionLedger> {
  const proposalRows = await store.all<{ proposal_id: string; seq: number; record_json: string; record_hash: string }>(
    "SELECT proposal_id, seq, record_json, record_hash FROM constitution_proposals WHERE tenant_id = ? ORDER BY proposal_id, seq",
    tenantId,
  );
  const latestByProposal = new Map<string, ConstitutionalPatchProposal>();
  for (const row of proposalRows) {
    latestByProposal.set(row.proposal_id, parseSealed<ConstitutionalPatchProposal>(row.record_json, row.record_hash, "proposal snapshot"));
  }

  const versionRows = await store.all<{ id: string; record_json: string; record_hash: string; sealed_json: string; sealed_hash: string }>(
    "SELECT id, record_json, record_hash, sealed_json, sealed_hash FROM constitution_versions WHERE tenant_id = ? ORDER BY version",
    tenantId,
  );
  const versions: ConstitutionVersion[] = [];
  const sealedVersions: Record<string, { json: string; hash: string }> = {};
  for (const row of versionRows) {
    versions.push(parseSealed<ConstitutionVersion>(row.record_json, row.record_hash, "version"));
    // The sealed copy must itself verify — it is the integrity anchor
    // storedVersion() checks against.
    parseSealed<ConstitutionVersion>(row.sealed_json, row.sealed_hash, "sealed version");
    sealedVersions[row.id] = { json: row.sealed_json, hash: row.sealed_hash };
  }

  const eventRows = await store.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM constitution_version_events WHERE tenant_id = ? ORDER BY event_seq",
    tenantId,
  );
  for (const row of eventRows) {
    const event = parseSealed<VersionEventRecord>(row.record_json, row.record_hash, "version event");
    const version = versions.find((v) => v.id === event.versionId);
    if (!version) {
      throw new AppError(500, "CONSTITUTION_RECORD_INTEGRITY", "A constitution version event names a version that is not stored; the ledger refuses to load.");
    }
    version.effectiveTo = event.effectiveTo;
    if (event.kind === "rolled_back") version.rolledBack = event.rolledBack;
  }

  const ratificationRows = await store.all<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM constitution_ratifications WHERE tenant_id = ? ORDER BY created_at, id",
    tenantId,
  );
  const ratifications = ratificationRows.map((row) => parseSealed<HumanRatificationEvent>(row.record_json, row.record_hash, "ratification event"));

  return ConstitutionLedger.fromState({
    proposals: [...latestByProposal.values()],
    versions,
    ratifications,
    sealedVersions,
  });
}

/** Append the delta between two ledger states. Runs inside the caller's
 * transaction; the ledger transition between the snapshots has already
 * enforced every lifecycle rule. */
async function persistDelta(tx: TxStore, tenantId: string, before: ConstitutionLedgerState, after: ConstitutionLedgerState, now: string): Promise<void> {
  const beforeProposals = new Map(before.proposals.map((p) => [p.id, sealRecord(p).json]));
  for (const proposal of after.proposals) {
    const sealed = sealRecord(proposal);
    if (beforeProposals.get(proposal.id) === sealed.json) continue;
    const maxRow = await tx.get<{ max_seq: number | null }>(
      "SELECT MAX(seq) AS max_seq FROM constitution_proposals WHERE proposal_id = ?",
      proposal.id,
    );
    const seq = (maxRow?.max_seq ?? 0) + 1;
    await tx.run(
      "INSERT INTO constitution_proposals (proposal_id, tenant_id, clause_id, seq, status, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      proposal.id, tenantId, proposal.clauseId, seq, proposal.status, sealed.json, sealed.hash, now,
    );
  }

  const beforeVersions = new Map(before.versions.map((v) => [v.id, v]));
  for (const version of after.versions) {
    const prior = beforeVersions.get(version.id);
    if (!prior) {
      // First sight of a version is its canonization moment: the record
      // as ratified (effectiveTo / rolledBack still null) is what is
      // written, immutably, with the ledger's sealed copy.
      const sealed = sealRecord(version);
      const ledgerSeal = after.sealedVersions[version.id];
      if (!ledgerSeal) throw new AppError(500, "CONSTITUTION_SEAL_MISSING", "A canonized version carries no sealed copy; refusing to persist it unsealed.");
      await tx.run(
        "INSERT INTO constitution_versions (id, tenant_id, clause_id, version, proposal_id, record_json, record_hash, sealed_json, sealed_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        version.id, tenantId, version.clauseId, version.version, version.proposalId, sealed.json, sealed.hash, ledgerSeal.json, ledgerSeal.hash, version.effectiveFrom,
      );
      continue;
    }
    const superseded = prior.effectiveTo === null && version.effectiveTo !== null && version.rolledBack === null;
    const rolledBack = prior.rolledBack === null && version.rolledBack !== null;
    if (rolledBack) {
      const event: VersionEventRecord = { versionId: version.id, kind: "rolled_back", effectiveTo: version.effectiveTo ?? version.rolledBack!.rolledBackAt, rolledBack: version.rolledBack };
      const sealed = sealRecord(event);
      await tx.run(
        "INSERT INTO constitution_version_events (id, version_id, tenant_id, kind, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        newId("CVE"), version.id, tenantId, event.kind, sealed.json, sealed.hash, now,
      );
    } else if (superseded) {
      const event: VersionEventRecord = { versionId: version.id, kind: "superseded", effectiveTo: version.effectiveTo!, rolledBack: null };
      const sealed = sealRecord(event);
      await tx.run(
        "INSERT INTO constitution_version_events (id, version_id, tenant_id, kind, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        newId("CVE"), version.id, tenantId, event.kind, sealed.json, sealed.hash, now,
      );
    }
  }

  const beforeRatifications = new Set(before.ratifications.map((e) => e.id));
  for (const event of after.ratifications) {
    if (beforeRatifications.has(event.id)) continue;
    const sealed = sealRecord(event);
    await tx.run(
      "INSERT INTO constitution_ratifications (id, proposal_id, tenant_id, clause_id, decision, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      event.id, event.proposalId, tenantId, event.clauseId, event.decision, sealed.json, sealed.hash, event.createdAt,
    );
  }
}

/** Run one ledger transition for a tenant, persisted atomically. The
 * transition function receives the hydrated ledger and the timestamp the
 * routes resolved; its return value is the caller's result. A refused
 * transition (the ledger throws) persists nothing. */
export async function withConstitutionLedger<T>(store: Store, tenantId: string, now: string, transition: (ledger: ConstitutionLedger) => T): Promise<T> {
  return await store.transaction(async (tx) => {
    const ledger = await loadConstitutionLedger(tx, tenantId);
    const before = ledger.snapshotState();
    const result = transition(ledger);
    const after = ledger.snapshotState();
    await persistDelta(tx, tenantId, before, after, now);
    return result;
  });
}

/** Read-only access to a tenant's hydrated ledger (no transaction). */
export async function readConstitutionLedger(store: Store, tenantId: string): Promise<ConstitutionLedger> {
  return loadConstitutionLedger(store, tenantId);
}
